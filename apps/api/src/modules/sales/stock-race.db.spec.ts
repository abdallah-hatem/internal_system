import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PortalNotifier } from '../notifications/portal-notifier.service';
import { businessToday } from '../../common/dates';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { DeliveriesService } from '../shipping/deliveries.service';
import { InventoryService } from '../inventory/inventory.service';
import { StockDamagesService } from '../inventory/stock-damages.service';
import { OrderRequestsService } from '../portal/order-requests.service';
import { PaymentsService } from '../payments/payments.service';
import { SalesService } from './sales.service';

/**
 * Stock never goes below zero (BUSINESS_LOGIC §3, owner 2026-11-29 "fix
 * both"), against a real Postgres, with writers racing.
 *
 * Confirming a sale read the shelf and then took the units with a plain
 * decrement, without a lock: two confirms at once both read 5 and both took
 * 5, and the batch ended at -5. A shop's request held stock the same way, so
 * two holds — or a hold and a damage — could promise more than was there.
 * Each race here runs the two writers with `Promise.allSettled` on separate
 * connections: exactly one wins, the other gets a coded refusal, and the
 * batch is never below zero nor held beyond its shelf.
 *
 * The stock is built the way the business makes it (CLAUDE.md §4): an order,
 * a leg, a delivery and a checked-in receipt.
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest stock-race.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const daysAgo = (n: number) =>
  businessToday(new Date(Date.now() - n * 86_400_000));

suite('stock never goes below zero (Postgres, racing writers)', () => {
  jest.setTimeout(120_000);

  let prisma: PrismaClient;
  let deliveries: DeliveriesService;
  let inventory: InventoryService;
  let sales: SalesService;
  let damages: StockDamagesService;
  let requests: OrderRequestsService;
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn(),
    } as unknown as NotificationsService;
    const costing = new CostingService(db);
    const cycles = new CyclesService(db, audit, notifications);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    inventory = new InventoryService(db, audit, notifications, costing, cycles);
    const payments = new PaymentsService(db, audit);
    sales = new SalesService(db, audit, payments, {
      createForMultipleUsers: () => Promise.resolve({ count: 0 }),
    });
    damages = new StockDamagesService(db, audit, notifications);
    requests = new OrderRequestsService(db, {
      orderRequestSubmitted: jest.fn().mockResolvedValue(undefined),
    } as unknown as PortalNotifier);
    const tag = randomUUID().slice(0, 8);
    actor = (
      await prisma.user.create({
        data: {
          email: `race-${tag}@example.test`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
          partner: { create: { displayName: `Race ${tag}` } },
        },
      })
    ).id;
  });
  afterAll(() => prisma.$disconnect());
  beforeEach(() => quietRunningCosts(prisma));

  // ─── Fixture ────────────────────────────────────────────────────────

  /** `units` of one product on a checked-in batch, and two verified shops. */
  async function shelfOf(units: number) {
    const tag = randomUUID().slice(0, 8);
    const cycle = await prisma.importCycle.create({
      data: {
        code: `RACE-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'ARRIVED_EGYPT',
      },
    });
    const supplier = await prisma.supplier.create({
      data: { name: `Race ${tag}`, country: 'AE' },
    });
    const product = await prisma.product.create({
      data: { sku: `RACE-${tag}`, name: `Brake pads ${tag}` },
    });
    await prisma.productPrice.create({
      data: {
        productId: product.id,
        channel: 'B2B',
        currency: 'EGP',
        amount: 500,
        effectiveFrom: new Date(Date.now() - 86_400_000),
      },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date(`${daysAgo(30)}T00:00:00Z`),
        status: 'CONFIRMED',
      },
    });
    const item = await prisma.purchaseOrderItem.create({
      data: {
        purchaseOrderId: po.id,
        productId: product.id,
        orderedQty: units,
        unitPrice: 300,
        lineTotal: 300 * units,
      },
    });
    const leg = await prisma.shippingLeg.create({
      data: {
        cycleId: cycle.id,
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        departedOn: new Date(`${daysAgo(20)}T00:00:00Z`),
        status: 'IN_TRANSIT',
        costBasis: 'FLAT',
        amount: '0',
        amountEgp: '0',
      },
    });
    await prisma.shipmentDeparture.create({
      data: {
        legId: leg.id,
        departedOn: new Date(`${daysAgo(20)}T00:00:00Z`),
        lines: { create: [{ purchaseOrderItemId: item.id, qty: units }] },
      },
    });
    const { data: delivery } = await deliveries.recordDelivery(
      leg.id,
      {
        arrivedOn: daysAgo(12),
        lines: [{ purchaseOrderItemId: item.id, qty: units }],
      },
      actor,
    );
    const d = delivery as unknown as {
      id: string;
      lines: { id: string; qty: unknown }[];
    };
    await inventory.verifyStock(
      cycle.id,
      {
        deliveryId: d.id,
        receivedOn: daysAgo(10),
        items: d.lines.map((l) => ({
          deliveryLineId: l.id,
          receivedQty: Number(l.qty),
        })),
      },
      actor,
    );
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { cycleId: cycle.id, productId: product.id },
    });
    const shop = () =>
      prisma.customer.create({
        data: {
          type: 'B2B',
          displayName: `Race shop ${randomUUID().slice(0, 8)}`,
          verificationStatus: 'VERIFIED',
        },
      });
    return { cycle, product, batch, shopA: await shop(), shopB: await shop() };
  }

  type World = Awaited<ReturnType<typeof shelfOf>>;

  /** A draft for `qty` — a draft takes nothing, so any number can wait. */
  async function draft(w: World, shopId: string, qty: number) {
    const { data } = (await sales.create(
      {
        customerId: shopId,
        channel: 'B2B',
        currency: 'EGP',
        items: [{ productId: w.product.id, quantity: qty, unitPrice: 500 }],
      },
      actor,
    )) as { data: { id: string; version: number } };
    return data;
  }
  const confirm = (o: { id: string; version: number }) =>
    sales.confirmOrder(o.id, actor, o.version);
  const mark = (w: World, qty: number) =>
    damages.mark(w.batch.id, { qty, note: 'dropped' }, actor);
  const hold = (w: World, shopId: string, qty: number) =>
    requests.submit(shopId, {
      items: [{ productId: w.product.id, quantity: qty }],
    });

  /** The batch as it stands, and its live holds. */
  async function state(w: World) {
    const b = await prisma.inventoryBatch.findUniqueOrThrow({
      where: { id: w.batch.id },
    });
    const held = await prisma.inventoryReservation.aggregate({
      where: { batchId: w.batch.id, status: 'ACTIVE' },
      _sum: { qty: true },
    });
    return {
      saleable: D(b.saleableQty).toNumber(),
      remaining: D(b.remainingQty).toNumber(),
      held: D(held._sum.qty ?? 0).toNumber(),
    };
  }

  /** Exactly one of the two won; the code the other was refused with. */
  async function oneWins(race: [Promise<unknown>, Promise<unknown>]) {
    const settled = await Promise.allSettled(race);
    const won = settled.filter((s) => s.status === 'fulfilled');
    const lost = settled.filter(
      (s): s is PromiseRejectedResult => s.status === 'rejected',
    );
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    const e: unknown = lost[0].reason;
    // A coded refusal, never a database error surfacing as a 500.
    expect(e).toBeInstanceOf(HttpException);
    const body = (e as HttpException).getResponse() as { code: string };
    return {
      winner: settled[0].status === 'fulfilled' ? 0 : 1,
      code: body.code,
    };
  }

  async function neverBelowZero(w: World) {
    const s = await state(w);
    expect(s.saleable).toBeGreaterThanOrEqual(0);
    expect(s.remaining).toBeGreaterThanOrEqual(0);
    expect(s.held).toBeLessThanOrEqual(s.saleable);
    return s;
  }

  // ─── Happy paths still work ─────────────────────────────────────────

  it('a sale, a damage and a hold, one after another, each take what they asked', async () => {
    const w = await shelfOf(10);
    await confirm(await draft(w, w.shopA.id, 4));
    expect(await state(w)).toEqual({ saleable: 6, remaining: 6, held: 0 });
    await mark(w, 1);
    expect(await state(w)).toEqual({ saleable: 5, remaining: 5, held: 0 });
    await hold(w, w.shopB.id, 3);
    expect(await state(w)).toEqual({ saleable: 5, remaining: 5, held: 3 });
    // What is not held still sells, and only that.
    await confirm(await draft(w, w.shopA.id, 2));
    expect(await state(w)).toEqual({ saleable: 3, remaining: 3, held: 3 });
  });

  it('the cycle page is told exactly what each batch can have marked (sellable less holds)', async () => {
    const w = await shelfOf(6);
    await hold(w, w.shopA.id, 4);
    const { data } = await damages.forCycle(w.cycle.id);
    expect(data.damageable[w.batch.id]).toBe('2');
    await hold(w, w.shopB.id, 2);
    expect(
      (await damages.forCycle(w.cycle.id)).data.damageable[w.batch.id],
    ).toBe('0');
  });

  // ─── The races ──────────────────────────────────────────────────────

  it('two confirms for the last 5 units: one sells, the other is refused, the batch ends at 0', async () => {
    for (let round = 0; round < 3; round++) {
      const w = await shelfOf(5);
      const a = await draft(w, w.shopA.id, 5);
      const b = await draft(w, w.shopB.id, 5);
      const { code } = await oneWins([confirm(a), confirm(b)]);
      expect(code).toBe('INSUFFICIENT_STOCK');
      expect(await neverBelowZero(w)).toEqual({
        saleable: 0,
        remaining: 0,
        held: 0,
      });
      // Exactly one order confirmed, with exactly 5 drawn.
      const drawn = await prisma.saleItemAllocation.aggregate({
        where: { inventoryBatchId: w.batch.id },
        _sum: { qty: true },
      });
      expect(D(drawn._sum.qty ?? 0).toNumber()).toBe(5);
    }
  });

  it('two create-and-confirm sales for 3 of 5 each: one sells, the other is refused', async () => {
    const w = await shelfOf(5);
    const sell = (shopId: string) =>
      sales.create(
        {
          customerId: shopId,
          channel: 'B2B',
          currency: 'EGP',
          items: [{ productId: w.product.id, quantity: 3, unitPrice: 500 }],
          confirm: true,
        },
        actor,
      );
    const { code } = await oneWins([sell(w.shopA.id), sell(w.shopB.id)]);
    expect(['INSUFFICIENT_STOCK', 'NOT_ENOUGH_STOCK']).toContain(code);
    expect(await neverBelowZero(w)).toEqual({
      saleable: 2,
      remaining: 2,
      held: 0,
    });
  });

  it('a sale and a damage for the same last 5 units: one takes them, never both', async () => {
    for (let round = 0; round < 3; round++) {
      const w = await shelfOf(5);
      const order = await draft(w, w.shopA.id, 5);
      const { winner, code } = await oneWins([confirm(order), mark(w, 5)]);
      expect(code).toBe(
        winner === 0 ? 'STOCK_DAMAGE_MORE_THAN_ON_SHELF' : 'INSUFFICIENT_STOCK',
      );
      expect(await neverBelowZero(w)).toEqual({
        saleable: 0,
        remaining: 0,
        held: 0,
      });
      expect(
        await prisma.stockDamage.count({ where: { batchId: w.batch.id } }),
      ).toBe(winner === 1 ? 1 : 0);
    }
  });

  it('a shop’s hold and a damage for the same last 5 units: never more promised than is there', async () => {
    for (let round = 0; round < 3; round++) {
      const w = await shelfOf(5);
      const { winner, code } = await oneWins([
        hold(w, w.shopA.id, 5),
        mark(w, 5),
      ]);
      expect(code).toBe(
        winner === 0 ? 'STOCK_DAMAGE_MORE_THAN_ON_SHELF' : 'NOT_ENOUGH_STOCK',
      );
      expect(await neverBelowZero(w)).toEqual(
        winner === 0
          ? { saleable: 5, remaining: 5, held: 5 }
          : { saleable: 0, remaining: 0, held: 0 },
      );
    }
  });

  it('two shops holding the last 5 units at once: one hold, the other refused', async () => {
    const w = await shelfOf(5);
    const { code } = await oneWins([
      hold(w, w.shopA.id, 5),
      hold(w, w.shopB.id, 5),
    ]);
    expect(code).toBe('NOT_ENOUGH_STOCK');
    expect(await neverBelowZero(w)).toEqual({
      saleable: 5,
      remaining: 5,
      held: 5,
    });
  });

  it('a hold and a confirm for the same last 5 units: never both', async () => {
    const w = await shelfOf(5);
    const order = await draft(w, w.shopA.id, 5);
    const { winner, code } = await oneWins([
      confirm(order),
      hold(w, w.shopB.id, 5),
    ]);
    expect(code).toBe(winner === 0 ? 'NOT_ENOUGH_STOCK' : 'INSUFFICIENT_STOCK');
    await neverBelowZero(w);
  });

  // ─── The limits, and the second time ────────────────────────────────

  it('a draft saved before a shop held the stock cannot confirm those held units', async () => {
    const w = await shelfOf(5);
    const order = await draft(w, w.shopA.id, 5);
    await hold(w, w.shopB.id, 4);
    const e = await confirm(order).catch((err: HttpException) => err);
    expect(e).toBeInstanceOf(HttpException);
    expect(((e as HttpException).getResponse() as { code: string }).code).toBe(
      'INSUFFICIENT_STOCK',
    );
    expect(await state(w)).toEqual({ saleable: 5, remaining: 5, held: 4 });
  });

  it('the database itself refuses a batch below zero (CHECK constraints)', async () => {
    const w = await shelfOf(2);
    await expect(
      prisma.inventoryBatch.update({
        where: { id: w.batch.id },
        data: { saleableQty: { decrement: 3 } },
      }),
    ).rejects.toThrow(/saleable_qty_not_negative|check constraint/i);
    await expect(
      prisma.inventoryBatch.update({
        where: { id: w.batch.id },
        data: { remainingQty: { decrement: 3 } },
      }),
    ).rejects.toThrow(/remaining_qty_not_negative|check constraint/i);
    expect(await state(w)).toEqual({ saleable: 2, remaining: 2, held: 0 });
  });
});
