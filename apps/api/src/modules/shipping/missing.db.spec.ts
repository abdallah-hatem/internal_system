import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { InventoryService } from '../inventory/inventory.service';
import { DeliveriesService } from './deliveries.service';
import { HandoversService } from './handovers.service';
import { ShippingService } from './shipping.service';
import { MissingService } from './missing.service';
import { ProductsService } from '../products/products.service';
import { PurchasesService } from '../purchases/purchases.service';
import { WebsiteService } from '../website/website.service';
import { addDays } from '../../common/samples';
import { businessToday } from '../../common/dates';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';

/**
 * Pieces that did not arrive and nobody knows yet what became of them
 * (BUSINESS_LOGIC §1, owner 2026-12-30), against a real Postgres: what is
 * decided about them is written through the shipment's own arrivals, receipts,
 * losses and refunds.
 *
 * Runs only when INTEGRATION_DATABASE_URL points at a THROWAWAY database
 * with the migrations applied — an agent's own (`scripts/agent-env.sh`):
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest missing.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('missing, not sure yet (Postgres)', () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let shipping: ShippingService;
  let deliveries: DeliveriesService;
  let handovers: HandoversService;
  let inventory: InventoryService;
  let analytics: AnalyticsService;
  let cycles: CyclesService;
  let purchases: PurchasesService;
  let missing: MissingService;
  const tell = jest.fn();
  /** Two core partners; SHADY pays freight from his pocket. */
  let ABDALLAH: string;
  let SHADY: string;
  let INVESTOR: string;

  async function partner(name: string) {
    const id = randomUUID();
    await prisma.user.create({
      data: {
        id,
        email: `handover-${name}-${id}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
        partner: { create: { displayName: `${name} ${id.slice(0, 4)}` } },
      },
    });
    return id;
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: tell,
      create: jest.fn(),
    } as unknown as NotificationsService;
    const costing = new CostingService(db);
    cycles = new CyclesService(db, audit, notifications, costing);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    shipping = new ShippingService(db, audit, costing, deliveries);
    handovers = new HandoversService(db, audit, costing, cycles, deliveries);
    inventory = new InventoryService(db, audit, notifications, costing, cycles);
    analytics = new AnalyticsService(db);
    purchases = new PurchasesService(db, audit, notifications);
    missing = new MissingService(
      db,
      audit,
      deliveries,
      handovers,
      inventory,
      purchases,
      notifications,
    );
    ABDALLAH = await partner('Abdallah');
    SHADY = await partner('Shady');
    INVESTOR = randomUUID();
    await prisma.user.create({
      data: {
        id: INVESTOR,
        email: `handover-investor-${INVESTOR}@example.test`,
        passwordHash: 'x',
        role: 'TEMP_INVESTOR',
      },
    });
  });
  afterAll(() => prisma.$disconnect());
  beforeEach(() => quietRunningCosts(prisma));

  // ─── Fixtures, through the services ─────────────────────────────────────

  /**
   * CYC-2026-0002's shape: a China cycle whose 400 pieces all reached Ajman.
   * A: 250 pieces for 25,000 EGP (100 each), B: 150 for 15,000 (100 each).
   * Leg 1 free. Two partners fund it 50/50. Leg 2 added in handovers.
   */
  async function inAjman(opts: { leg1Egp?: number } = {}) {
    const tag = randomUUID().slice(0, 8);
    const supplier = await prisma.supplier.create({
      data: { name: `Handover ${tag}`, country: 'CN' },
    });
    const cycle = await prisma.importCycle.create({
      data: {
        code: `HO-${tag}`,
        originType: 'CHINA',
        currency: 'EGP',
        status: 'PREPARING',
      },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date('2026-09-20T00:00:00Z'),
        status: 'CONFIRMED',
      },
    });
    const items = [];
    const products = [];
    for (const [i, qty] of [250, 150].entries()) {
      const product = await prisma.product.create({
        data: { sku: `HO-${tag}-${i}`, name: `Handover part ${tag}-${i}` },
      });
      products.push(product);
      items.push(
        await prisma.purchaseOrderItem.create({
          data: {
            purchaseOrderId: po.id,
            productId: product.id,
            orderedQty: qty,
            unitPrice: 100,
            lineTotal: qty * 100,
          },
        }),
      );
    }
    for (const who of [ABDALLAH, SHADY]) {
      const p = await prisma.cycleParticipant.create({
        data: {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: who,
          contributionAmount: 20_000,
        },
      });
      await prisma.financialTransaction.create({
        data: {
          type: 'CAPITAL_CONTRIBUTION',
          category: 'contribution',
          direction: 'INFLOW',
          amount: 20_000,
          currency: 'EGP',
          cycleId: cycle.id,
          relatedType: 'CYCLE_PARTICIPANT',
          relatedId: p.id,
          createdBy: ABDALLAH,
        },
      });
    }
    const { data: leg1 } = await shipping.createLeg(
      cycle.id,
      {
        sequence: 1,
        departedOn: '2026-10-01',
        costBasis: 'FLAT',
        amount: opts.leg1Egp ?? 0,
      },
      ABDALLAH,
    );
    await deliveries.recordDelivery(
      leg1.id,
      {
        arrivedOn: '2026-11-01',
        lines: items.map((it, i) => ({
          purchaseOrderItemId: it.id,
          qty: [250, 150][i],
        })),
      },
      ABDALLAH,
    );
    const provider = await prisma.provider.create({
      data: { name: `Gulf Freight ${tag}` },
    });
    const { data: leg2 } = await shipping.createLeg(
      cycle.id,
      { sequence: 2, usesHandovers: true },
      ABDALLAH,
    );
    return {
      cycle,
      leg1,
      leg2,
      items,
      products,
      provider,
      A: items[0].id,
      B: items[1].id,
    };
  }
  type World = Awaited<ReturnType<typeof inAjman>>;

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      const body = e.getResponse() as {
        code: string;
        params?: Record<string, unknown>;
      };
      return body.code === 'NOT_FOUND'
        ? `NOT_FOUND:${String(body.params?.entity)}`
        : body.code;
    }
    throw new Error('expected a refusal, got success');
  }

  const handOver = (
    w: World,
    over: Partial<Parameters<HandoversService['create']>[1]> = {},
  ) =>
    handovers
      .create(
        w.leg2.id,
        {
          handedOverOn: '2026-11-03',
          providerId: w.provider.id,
          freightAmount: 6000,
          freightCurrency: 'AED',
          freightRateToEgp: 15,
          ...over,
        },
        ABDALLAH,
      )
      .then((r) => r.data);

  const arrive = (
    w: World,
    handoverId: string | undefined,
    lines: [string, number][],
    arrivedOn = '2026-11-10',
  ) =>
    handovers
      .recordArrival(
        w.leg2.id,
        {
          handoverId,
          arrivedOn,
          lines: lines.map(([purchaseOrderItemId, qty]) => ({
            purchaseOrderItemId,
            qty,
          })),
        },
        ABDALLAH,
      )
      .then((r) => r.data);

  const shipment = async (w: World) =>
    (await cycles.getShipment(w.cycle.id)).data as unknown as {
      missing: {
        id: string;
        qty: number;
        costEgp: string;
        paidEgp: string | null;
        leftEgp: string;
      }[];
      missingRiskEgp: string;
      canBeMissing: {
        legId: string;
        lines: { purchaseOrderItemId: string; qty: number }[];
      }[];
    };
  const canMiss = async (w: World, id: string) =>
    (await shipment(w)).canBeMissing
      .find((l) => l.legId === w.leg2.id)!
      .lines.find((l) => l.purchaseOrderItemId === id)?.qty ?? 0;

  const mark = (
    w: World,
    qty = 1,
    over: Partial<Parameters<MissingService['mark']>[1]> = {},
    legId = w.leg2.id,
  ) =>
    missing
      .mark(
        legId,
        {
          holder: 'SHIPPING_PROVIDER',
          missingSince: '2026-11-24',
          lines: [{ purchaseOrderItemId: w.A, qty }],
          ...over,
        },
        ABDALLAH,
      )
      .then((r) => r.data[0]);

  /** Count `qty` of the leg's newest delivery of A onto the shelf. */
  async function receive(w: World, legId: string, qty: number) {
    const delivery = await prisma.shipmentDelivery.findFirstOrThrow({
      where: { legId },
      orderBy: { createdAt: 'desc' },
      include: { lines: true },
    });
    const line = delivery.lines.find((l) => l.purchaseOrderItemId === w.A)!;
    return inventory.verifyStock(
      w.cycle.id,
      {
        deliveryId: delivery.id,
        receivedOn: '2026-11-25',
        items: [{ deliveryLineId: line.id, receivedQty: qty }],
      },
      ABDALLAH,
    );
  }

  /** 100 handed over free of freight, 60 of A in stock: 40 of the lot still to come. */
  async function short(freightAmount = 0) {
    const w = await inAjman();
    const h = await handOver(w, { pieces: 100, freightAmount });
    await arrive(w, h.id, [[w.A, 60]]);
    await receive(w, w.leg2.id, 60);
    return { ...w, h };
  }
  const onShelf = async (w: World) =>
    Number(
      (
        await prisma.inventoryBatch.aggregate({
          where: { cycleId: w.cycle.id, productId: w.products[0].id },
          _sum: { receivedQty: true },
        })
      )._sum.receivedQty ?? 0,
    );
  const losses = (w: World) =>
    prisma.shipmentLoss.findMany({
      where: { leg: { cycleId: w.cycle.id } },
      include: { refunds: true },
    });
  const rows = (w: World) =>
    prisma.missingGoods.findMany({
      where: { leg: { cycleId: w.cycle.id } },
      orderBy: { createdAt: 'asc' },
    });
  const cycleProfit = async (w: World) =>
    (await analytics.getCycleProfitability()).data.find(
      (c: { cycleCode: string }) => c.cycleCode === w.cycle.code,
    ) as { profit: number; lossesEgp?: number } | undefined;
  const pay = (over: Record<string, unknown> = {}) => ({
    amount: 40,
    currency: 'EGP',
    fxRateToEgp: 1,
    recordedOn: '2026-12-01',
    ...over,
  });

  // ─── Marking ────────────────────────────────────────────────────────────

  it('Marking changes no figure: nothing lost, nothing on the shelf, only what is at risk', async () => {
    const w = await short();
    const before = await cycleProfit(w);
    await mark(w);
    const s = await shipment(w);
    expect(s.missing).toEqual([
      expect.objectContaining({ qty: 1, costEgp: '100.00', leftEgp: '100.00' }),
    ]);
    expect(s.missingRiskEgp).toBe('100.00');
    expect(await losses(w)).toHaveLength(0);
    expect(await cycleProfit(w)).toEqual(before);
    expect(await onShelf(w)).toBe(60);
  });

  it('Never more than could be missing: over the lot, twice over, zero, a fraction below nothing', async () => {
    const w = await short();
    // 190 of A are unaccounted for, but the lot has only 40 to come.
    expect(await canMiss(w, w.A)).toBe(40);
    expect(await refusal(mark(w, 41))).toBe('MISSING_EXCEEDS');
    await mark(w, 30);
    expect(await canMiss(w, w.A)).toBe(10);
    expect(await canMiss(w, w.B)).toBe(10);
    expect(await refusal(mark(w, 11))).toBe('MISSING_EXCEEDS');
    for (const qty of [0, -1, NaN])
      expect(await refusal(mark(w, qty))).toBe('QTY_NOT_POSITIVE');
    // Each fits alone, not together.
    expect(
      await refusal(
        mark(w, 1, {
          lines: [
            { purchaseOrderItemId: w.A, qty: 6 },
            { purchaseOrderItemId: w.B, qty: 6 },
          ],
        }),
      ),
    ).toBe('MISSING_DECIDE_FIRST');
    expect(await rows(w)).toHaveLength(1);
  });

  it('Refuses a day to come, nobody named, a strange reminder, another cycle, a leg that is not one', async () => {
    const w = await short();
    const other = await short();
    const bad = (over: object) => refusal(mark(w, 1, over));
    expect(await bad({ missingSince: '2099-01-01' })).toBe('DATE_IN_FUTURE');
    expect(await bad({ holder: 'NOBODY' })).toBe('VALIDATION_FAILED');
    expect(await bad({ remindEveryDays: 3 })).toBe('VALIDATION_FAILED');
    expect(await bad({ note: 'x'.repeat(501) })).toBe('VALIDATION_FAILED');
    expect(
      await bad({ lines: [{ purchaseOrderItemId: other.A, qty: 1 }] }),
    ).toBe('NOT_FOUND:purchaseOrderItem');
    expect(await refusal(mark(w, 1, {}, randomUUID()))).toBe(
      'NOT_FOUND:shippingLeg',
    );
    expect(await refusal(mark(w, 1, {}, 'nope'))).toBe('NOT_FOUND:shippingLeg');
  });

  it('A leg everything arrived on has nothing to mark; a settling cycle refuses', async () => {
    const w = await short();
    expect(await refusal(mark(w, 1, {}, w.leg1.id))).toBe('MISSING_EXCEEDS');
    await prisma.importCycle.update({
      where: { id: w.cycle.id },
      data: { status: 'SETTLEMENT' },
    });
    expect(await refusal(mark(w))).toBe('CYCLE_SETTLING');
  });

  it('A plain leg: on the way can be missing, and a count cannot quietly find it', async () => {
    const w = await inAjman();
    await prisma.shippingLeg.delete({ where: { id: w.leg2.id } });
    const { data: leg } = await shipping.createLeg(
      w.cycle.id,
      { sequence: 2, departedOn: '2026-11-03', amount: 0 },
      ABDALLAH,
    );
    await mark(w, 2, {}, leg.id);
    const deliver = (qty: number) =>
      deliveries.recordDelivery(
        leg.id,
        {
          arrivedOn: '2026-11-20',
          lines: [{ purchaseOrderItemId: w.A, qty }],
        },
        ABDALLAH,
      );
    // 249 of 250 arrive: one of the two marked is among them, not found when
    // it was counted. So the count, not the delivery, is where it shows.
    await deliver(249);
    expect(await refusal(receive(w, leg.id, 249))).toBe('MISSING_DECIDE_FIRST');
    await receive(w, leg.id, 248);
    expect(await onShelf(w)).toBe(248);
    const [row] = await rows(w);
    await missing.arrived(row.id, { arrivedOn: '2026-12-01' }, ABDALLAH);
    expect(await onShelf(w)).toBe(250);
  });

  it('All arrived cannot decide for a missing piece, nor a count find it', async () => {
    const w = await short();
    await mark(w);
    const all = (qty: number) =>
      handovers.allArrived(
        w.h.id,
        { lost: [{ purchaseOrderItemId: w.A, qty }] },
        ABDALLAH,
      );
    expect(await refusal(all(40))).toBe('MISSING_DECIDE_FIRST');
    await arrive(w, w.h.id, [[w.A, 40]]);
    expect(await refusal(receive(w, w.leg2.id, 40))).toBe(
      'MISSING_DECIDE_FIRST',
    );
    await receive(w, w.leg2.id, 39);
    expect(await onShelf(w)).toBe(99);
  });

  // ─── It arrived ─────────────────────────────────────────────────────────

  it('Arrived: into stock at its normal cost, once', async () => {
    const w = await short();
    const row = await mark(w, 3);
    const bad = (body: object) =>
      refusal(missing.arrived(row.id, body, ABDALLAH));
    expect(await bad({ qty: 4 })).toBe('MISSING_COUNT_TOO_MANY');
    expect(await bad({ qty: 0 })).toBe('QTY_NOT_POSITIVE');
    expect(await bad({ arrivedOn: '2099-01-01' })).toBe('DATE_IN_FUTURE');
    expect((await rows(w)).map((r) => r.closedAt)).toEqual([null]);

    await missing.arrived(
      row.id,
      { qty: 1, arrivedOn: '2026-12-01' },
      ABDALLAH,
    );
    expect(await onShelf(w)).toBe(61);
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { cycleId: w.cycle.id },
    });
    expect(Number(batch.landedUnitCostEgp)).toBe(100);
    expect((await shipment(w)).missing).toEqual([
      expect.objectContaining({ id: row.id, qty: 2 }),
    ]);
    await missing.arrived(row.id, { arrivedOn: '2026-12-01' }, ABDALLAH);
    expect(await onShelf(w)).toBe(63);
    expect(await losses(w)).toHaveLength(0);
    expect(await bad({})).toBe('MISSING_ALREADY_DECIDED');
  });

  // ─── It is lost, and back ───────────────────────────────────────────────

  it('Lost: the full cost off the profit, the handover still open for the rest; taking it back marks it missing again', async () => {
    const w = await short();
    const row = await mark(w);
    await missing.lost(row.id, {}, ABDALLAH);
    const [loss] = await losses(w);
    expect(Number(loss.costEgp)).toBe(100);
    expect(loss.departureId).toBe(w.h.id);
    expect((await shipment(w)).missing).toEqual([]);
    expect(await canMiss(w, w.A)).toBe(39);
    expect(await refusal(missing.lost(row.id, {}, ABDALLAH))).toBe(
      'MISSING_ALREADY_DECIDED',
    );

    await deliveries.takeBackLoss(loss.id, ABDALLAH);
    expect(await losses(w)).toHaveLength(0);
    expect((await shipment(w)).missing).toEqual([
      expect.objectContaining({ id: row.id, qty: 1 }),
    ]);
    expect(await canMiss(w, w.A)).toBe(39);
  });

  it('All arrived after a loss counts only the rest, and undoing it leaves that loss alone', async () => {
    const w = await short();
    const row = await mark(w);
    await missing.lost(row.id, {}, ABDALLAH);
    const [loss] = await losses(w);
    await handovers.allArrived(
      w.h.id,
      { lost: [{ purchaseOrderItemId: w.A, qty: 39 }] },
      ABDALLAH,
    );
    expect(await refusal(deliveries.takeBackLoss(loss.id, ABDALLAH))).toBe(
      'HANDOVER_ALL_ARRIVED',
    );
    await handovers.undoAllArrived(w.h.id, ABDALLAH);
    expect((await losses(w)).map((l) => l.id)).toEqual([loss.id]);
    expect(await canMiss(w, w.A)).toBe(39);
  });

  // ─── They paid ──────────────────────────────────────────────────────────

  it('Paid in part and waiting: on the list for the rest, then never past the cost', async () => {
    const w = await short();
    const row = await mark(w);
    await missing.paid(row.id, pay({ more: true }), ABDALLAH);
    let s = await shipment(w);
    expect(s.missing).toEqual([
      expect.objectContaining({
        id: row.id,
        paidEgp: '40.00',
        leftEgp: '60.00',
      }),
    ]);
    // Already in the profit as a loss, so no longer a risk on top.
    expect(s.missingRiskEgp).toBe('0.00');
    // It was paid for: it cannot also arrive, be lost again or be unmarked.
    for (const say of [
      () => missing.arrived(row.id, {}, ABDALLAH),
      () => missing.lost(row.id, {}, ABDALLAH),
      () => missing.remove(row.id, ABDALLAH),
    ])
      expect(await refusal(say())).toBe('MISSING_PAID_FOR');
    expect(
      await refusal(missing.paid(row.id, pay({ amount: 61 }), ABDALLAH)),
    ).toBe('REFUND_EXCEEDS_LOSS');
    // Asked to wait for more, but nothing is left to wait for.
    await missing.paid(row.id, pay({ amount: 60, more: true }), ABDALLAH);
    s = await shipment(w);
    expect(s.missing).toEqual([]);
    const [loss] = await losses(w);
    expect(loss.refunds.map((r) => Number(r.amount)).sort()).toEqual([40, 60]);
    expect(
      loss.refunds.every((r) => r.payerShippingProviderId === w.provider.id),
    ).toBe(true);
  });

  it('A refused payment writes nothing: too much, nothing, a day to come, a stranger', async () => {
    const w = await short();
    const row = await mark(w);
    const bad = (over: Record<string, unknown>) =>
      refusal(missing.paid(row.id, pay(over), ABDALLAH));
    expect(await bad({ amount: 101 })).toBe('REFUND_EXCEEDS_LOSS');
    expect(await bad({ amount: 0 })).not.toBe('');
    expect(await bad({ amount: -5 })).not.toBe('');
    expect(await bad({ recordedOn: '2099-01-01' })).toBe('DATE_IN_FUTURE');
    expect(await bad({ payer: 'NOBODY' })).toBe('VALIDATION_FAILED');
    expect(await losses(w)).toHaveLength(0);
    expect(await rows(w)).toEqual([
      expect.objectContaining({ lossId: null, closedAt: null }),
    ]);
  });

  it('The supplier can be the one who pays; "that is all" ends the wait', async () => {
    const w = await short();
    const row = await mark(w, 1, { holder: 'SUPPLIER' });
    expect(await refusal(missing.done(row.id, ABDALLAH))).toBe(
      'MISSING_NOT_DECIDED',
    );
    await missing.paid(row.id, pay({ more: true }), ABDALLAH);
    const [loss] = await losses(w);
    expect(loss.refunds[0].payerShippingProviderId).toBeNull();
    await missing.done(row.id, ABDALLAH);
    expect((await shipment(w)).missing).toEqual([]);
  });

  // ─── Settling ───────────────────────────────────────────────────────────

  it('Everything missing counted as lost at once; none left is refused', async () => {
    const w = await short();
    await mark(w, 2);
    await mark(w, 1, { lines: [{ purchaseOrderItemId: w.B, qty: 1 }] });
    // 340 others are still to come: nothing is booked for a cycle that could
    // not be settled anyway.
    expect(await refusal(missing.loseAll(w.cycle.id, ABDALLAH))).toBe(
      'SHIPMENT_NOT_ACCOUNTED',
    );
    expect(await losses(w)).toHaveLength(0);
    // The same cycle, had it only ever been these pieces.
    await prisma.purchaseOrderItem.update({
      where: { id: w.A },
      data: { orderedQty: 62, lineTotal: 6200 },
    });
    await prisma.purchaseOrderItem.update({
      where: { id: w.B },
      data: { orderedQty: 1, lineTotal: 100 },
    });
    await prisma.shipmentDeliveryLine.updateMany({
      where: { purchaseOrderItemId: w.A, delivery: { legId: w.leg1.id } },
      data: { qty: 62 },
    });
    await prisma.shipmentDeliveryLine.updateMany({
      where: { purchaseOrderItemId: w.B, delivery: { legId: w.leg1.id } },
      data: { qty: 1 },
    });
    await prisma.shipmentDepartureLine.updateMany({
      where: { purchaseOrderItemId: w.A, departure: { legId: w.leg1.id } },
      data: { qty: 62 },
    });
    await prisma.shipmentDepartureLine.updateMany({
      where: { purchaseOrderItemId: w.B, departure: { legId: w.leg1.id } },
      data: { qty: 1 },
    });
    expect((await missing.loseAll(w.cycle.id, ABDALLAH)).data.lost).toBe(2);
    expect((await losses(w)).map((l) => Number(l.costEgp)).sort()).toEqual([
      100, 200,
    ]);
    expect(await refusal(missing.loseAll(w.cycle.id, ABDALLAH))).toBe(
      'MISSING_NONE',
    );
  });

  it('Two answers for one piece sent at once: only one is written', async () => {
    const w = await short();
    const row = await mark(w);
    const done = await Promise.allSettled([
      missing.lost(row.id, {}, ABDALLAH),
      missing.arrived(row.id, { arrivedOn: '2026-12-01' }, ABDALLAH),
    ]);
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await losses(w)).length + (await onShelf(w)) - 60).toBe(1);
  });

  // ─── Reminder, edit, remove ─────────────────────────────────────────────

  it('Reminds when its days have passed, once a day, never when not asked or decided', async () => {
    const w = await short();
    const row = await mark(w, 1, { remindEveryDays: 14 });
    await mark(w, 1);
    const mine = () =>
      tell.mock.calls.filter(
        (c: [string[], { payload: { cycleId: string } }]) =>
          c[1].payload?.cycleId === w.cycle.id &&
          (c[1] as { eventType?: string }).eventType ===
            'GOODS_MISSING_REMINDER',
      ).length;
    await missing.remind(addDays(businessToday(), 13));
    expect(mine()).toBe(0);
    const day = addDays(businessToday(), 14);
    await missing.remind(day);
    await missing.remind(day);
    expect(mine()).toBe(1);
    await missing.remind(addDays(day, 13));
    expect(mine()).toBe(1);
    await missing.lost(row.id, {}, ABDALLAH);
    await missing.remind(addDays(day, 14));
    expect(mine()).toBe(1);
  });

  it('The dashboard: only what still needs an answer, on cycles still running, the longest missing first', async () => {
    const said = async () =>
      (await analytics.getDashboardKPIs()).data.missingGoods;
    const before = await said();
    const more = async () => {
      const now = await said();
      return [now.pieces - before.pieces, now.records - before.records];
    };
    const w = await short();
    expect(await more()).toEqual([0, 0]);
    // Missing before anything else in this database, so it is the one named.
    const since = addDays(before.first?.missingSince ?? '2026-01-02', -1);
    const row = await mark(w, 2, { missingSince: since });
    expect(await more()).toEqual([2, 1]);
    expect((await said()).first).toMatchObject({
      cycleId: w.cycle.id,
      cycleCode: w.cycle.code,
      missingSince: since,
    });
    // One of the two is paid for in part and the rest of its money is waited
    // for: what became of it is known, so only the other needs an answer.
    await missing.paid(row.id, pay({ qty: 1, more: true }), ABDALLAH);
    expect(await more()).toEqual([1, 1]);
    // Nothing can be answered on a cycle that is over.
    const status = async (to: 'CANCELLED' | 'IN_TRANSIT_TO_EGYPT') =>
      prisma.importCycle.update({
        where: { id: w.cycle.id },
        data: { status: to },
      });
    await status('CANCELLED');
    expect(await more()).toEqual([0, 0]);
    expect((await said()).first?.cycleId).not.toBe(w.cycle.id);
    await status('IN_TRANSIT_TO_EGYPT');
    expect(await more()).toEqual([1, 1]);
    const [left] = (await shipment(w)).missing.filter(
      (m) => m.paidEgp === null,
    );
    await missing.lost(left.id, {}, ABDALLAH);
    expect(await more()).toEqual([0, 0]);
  });

  it('Edited and unmarked: still on the way', async () => {
    const w = await short();
    const row = await mark(w);
    const { data } = await missing.update(
      row.id,
      { holder: 'SUPPLIER', note: '  asked  ', remindEveryDays: 7 },
      ABDALLAH,
    );
    expect(data).toMatchObject({ holder: 'SUPPLIER', note: 'asked' });
    await missing.remove(row.id, ABDALLAH);
    expect(await canMiss(w, w.A)).toBe(40);
    expect(await refusal(missing.remove(row.id, ABDALLAH))).toBe(
      'NOT_FOUND:missingGoods',
    );
  });

  // ─── What is on the way, per product (§3, owner 2026-12-30) ─────────────

  describe('what is on the way', () => {
    /** The same answer on the Products tab, the Website CMS and the product's page. */
    async function coming(w: World, i = 0) {
      const db = prisma as unknown as PrismaService;
      const none = {} as never;
      const products = new ProductsService(db, none, none);
      const { id, name } = w.products[i];
      const row = (await products.findAll({ search: name })).data.find(
        (p) => p.id === id,
      )!;
      const cms = (
        await new WebsiteService(db, none, none).listProductsForCms({
          search: name,
        })
      ).data.find((p) => p.id === id)!;
      const page = (await products.findById(id)).data as unknown as {
        comingOrders: { cycleId: string; parts: object[] }[];
      };
      const { coming: card } = row as unknown as {
        coming: { more: number } | null;
      };
      expect(cms.coming).toEqual(card);
      if (!card) {
        expect(page.comingOrders).toEqual([]);
        return null;
      }
      const { more, ...first } = card;
      expect(page.comingOrders[0].parts[0]).toEqual(first);
      expect(page.comingOrders[0].cycleId).toBe(w.cycle.id);
      const { pieces, place, since } = first as unknown as Record<
        string,
        string
      >;
      return `${pieces} ${place} ${since} +${more}`;
    }

    it('follows the goods from the UAE to our shelf', async () => {
      const w = await inAjman();
      expect(await coming(w)).toBe('250 UAE 2026-11-01 +0');
      // 100 of the 400 with the forwarder: of which product nobody knows.
      const h = await handOver(w, { pieces: 100 });
      expect(await coming(w)).toBe('250 UAE_OR_TO_EGYPT 2026-11-01 +0');
      await handOver(w, { pieces: 300, handedOverOn: '2026-11-05' });
      expect(await coming(w)).toBe('250 TO_EGYPT 2026-11-03 +0');
      await arrive(w, h.id, [[w.A, 60]]);
      expect(await coming(w)).toBe('60 EGYPT 2026-11-10 +190');
      expect(await coming(w, 1)).toBe('150 TO_EGYPT 2026-11-03 +0');
      await receive(w, w.leg2.id, 60);
      expect(await coming(w)).toBe('190 TO_EGYPT 2026-11-03 +0');
      await mark(w, 10);
      expect(await coming(w)).toBe('180 TO_EGYPT 2026-11-03 +0');
    });

    it.each(['CLOSED', 'CANCELLED'] as const)(
      'a cycle that is %s has nothing on the way',
      async (status) => {
        const w = await inAjman();
        await prisma.importCycle.update({
          where: { id: w.cycle.id },
          data: { status },
        });
        expect(await coming(w)).toBeNull();
      },
    );

    it('an order that is still a draft is not on the way', async () => {
      const w = await inAjman();
      await prisma.purchaseOrder.updateMany({
        where: { cycleId: w.cycle.id },
        data: { status: 'DRAFT' },
      });
      expect(await coming(w)).toBeNull();
    });

    it('an investor is told nothing about it', async () => {
      const w = await inAjman();
      const products = new ProductsService(
        prisma as unknown as PrismaService,
        {} as never,
        {} as never,
      );
      const viewer = { id: INVESTOR, role: 'TEMP_INVESTOR' } as const;
      const list = (
        await products.findAll({ search: w.products[0].name }, viewer)
      ).data;
      expect(list).toHaveLength(1);
      expect(list[0]).not.toHaveProperty('coming');
      expect(
        (await products.findById(w.products[0].id, viewer)).data,
      ).not.toHaveProperty('comingOrders');
    });
  });
});
