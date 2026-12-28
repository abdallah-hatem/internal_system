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
import { DeliveriesService } from '../shipping/deliveries.service';
import { HandoversService } from '../shipping/handovers.service';
import { ShippingService } from '../shipping/shipping.service';
import { InventoryService } from '../inventory/inventory.service';
import { LendersService } from '../lenders/lenders.service';
import { cashPosition } from '../../common/cash-position';
import { businessToday } from '../../common/dates';
import { CostPaymentsService } from './cost-payments.service';

/**
 * Cash by the day it was paid (BUSINESS_LOGIC §9, owner 2026-12-28): "stop
 * counting arrivals as cash paid out, and count the money on the day you
 * actually paid the supplier and the shipping company".
 *
 * Runs only against a THROWAWAY database (CLAUDE.md rule 6), named in
 * INTEGRATION_DATABASE_URL.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

suite('cash by the day it was paid (Postgres)', () => {
  let prisma: PrismaClient;
  let payments: CostPaymentsService;
  let analytics: AnalyticsService;
  let costing: CostingService;
  let cycles: CyclesService;
  let deliveries: DeliveriesService;
  let handovers: HandoversService;
  let shipping: ShippingService;
  let inventory: InventoryService;
  let lenders: LendersService;
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: jest.fn(),
      create: jest.fn(),
    } as unknown as NotificationsService;
    costing = new CostingService(db);
    cycles = new CyclesService(db, audit, notifications);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    handovers = new HandoversService(db, audit, costing, cycles, deliveries);
    shipping = new ShippingService(db, audit, costing, deliveries);
    inventory = new InventoryService(db, audit, notifications, costing, cycles);
    lenders = new LendersService(db, audit, notifications, costing);
    analytics = new AnalyticsService(db);
    payments = new CostPaymentsService(db, audit);
    actor = (await partner()).id;
  });
  afterAll(() => prisma.$disconnect());

  // ─── Fixtures ───────────────────────────────────────────────────────

  function partner() {
    const tag = randomUUID().slice(0, 8);
    return prisma.user.create({
      data: {
        email: `cash-${tag}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
        partner: { create: { displayName: `Cash ${tag}` } },
      },
    });
  }

  /** 40 pieces at 10 AED (400 AED at 15) on a leg of 100 AED, all departed. */
  async function boughtCycle(status = 'ARRIVED_EGYPT') {
    const tag = randomUUID().slice(0, 8);
    const cycle = await prisma.importCycle.create({
      data: {
        code: `CASH-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'AED',
        status: status as never,
      },
    });
    const supplier = await prisma.supplier.create({
      data: { name: `Cash ${tag}`, country: 'AE' },
    });
    const product = await prisma.product.create({
      data: { sku: `CASH-${tag}`, name: `Cash part ${tag}` },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'AED',
        fxRateToEgp: 15,
        orderedOn: day(daysAgo(60)),
        status: 'CONFIRMED',
        items: {
          create: [
            {
              productId: product.id,
              orderedQty: 40,
              unitPrice: 10,
              lineTotal: 400,
            },
          ],
        },
      },
      include: { items: true },
    });
    const leg = await prisma.shippingLeg.create({
      data: {
        cycleId: cycle.id,
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        costBasis: 'FLAT',
        currency: 'AED',
        fxRateToEgp: 15,
        amount: 100,
        amountEgp: 1500,
        departedOn: day(daysAgo(20)),
        status: 'IN_TRANSIT',
        departures: {
          create: [
            {
              departedOn: day(daysAgo(20)),
              lines: {
                create: [{ purchaseOrderItemId: po.items[0].id, qty: 40 }],
              },
            },
          ],
        },
      },
    });
    return { cycle, po, leg, item: po.items[0] };
  }

  async function receive(c: Awaited<ReturnType<typeof boughtCycle>>) {
    const { data } = await deliveries.recordDelivery(
      c.leg.id,
      {
        arrivedOn: daysAgo(5),
        lines: [{ purchaseOrderItemId: c.item.id, qty: 40 }],
      },
      actor,
    );
    const d = data as unknown as { id: string; lines: { id: string }[] };
    await inventory.verifyStock(
      c.cycle.id,
      {
        deliveryId: d.id,
        items: [{ deliveryLineId: d.lines[0].id, receivedQty: 40 }],
      },
      actor,
    );
  }

  const cashOf = async (within = {}) => {
    const c = await cashPosition(prisma, within);
    return {
      in: c.cashIn.toFixed(2),
      out: c.cashOut.toFixed(2),
      hand: c.cashOnHand.toFixed(2),
    };
  };
  const cycleCash = (cycleId: string) => cashOf({ cycleId });
  const onDay = (cycleId: string, d: string) =>
    cashOf({ cycleId, occurredOn: day(d) });

  /** Every figure that is not cash: profit, cost and stock. */
  async function profitFigures(cycleId: string) {
    const { cashOutEgp: _cash, ...pnl } = (await analytics.getProfitAndLoss())
      .data;
    const cost = await costing.cycleCost(cycleId);
    const batches = await prisma.inventoryBatch.findMany({
      where: { cycleId },
      select: { landedUnitCostEgp: true, remainingQty: true },
    });
    return JSON.stringify({
      pnl,
      byCycle: await analytics.getCycleProfitability(),
      cost,
      batches,
    });
  }

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    throw new Error('expected a refusal');
  }

  const payOrder = (id: string, amount: number, extra = {}) =>
    payments.record(
      { kind: 'ORDER', id },
      { amount, paidOn: daysAgo(50), rateToEgp: 15.5, ...extra },
      actor,
    );
  const payLeg = (id: string, amount: number, extra = {}) =>
    payments.record(
      { kind: 'LEG', id },
      { amount, paidOn: daysAgo(18), rateToEgp: 15.5, ...extra },
      actor,
    );
  const costsOf = async (cycleId: string) =>
    (await payments.forCycle(cycleId)).data.costs.map((c) => [c.kind, c.toPay]);

  // ─── The figure ─────────────────────────────────────────────────────

  it('goods arriving is not cash paid out; paying the supplier and the shipper is, on the day it was paid', async () => {
    const c = await boughtCycle();
    await receive(c);
    // The arrival is in the books (the goods' cost), and no money left.
    expect(
      await prisma.financialTransaction.count({
        where: { cycleId: c.cycle.id, type: 'PURCHASE_COST' },
      }),
    ).toBe(1);
    expect(await cycleCash(c.cycle.id)).toEqual({
      in: '0.00',
      out: '0.00',
      hand: '0.00',
    });

    await payOrder(c.po.id, 400);
    await payLeg(c.leg.id, 100);
    expect((await onDay(c.cycle.id, daysAgo(50))).out).toBe('6200.00');
    expect((await onDay(c.cycle.id, daysAgo(18))).out).toBe('1550.00');
    expect((await onDay(c.cycle.id, businessToday())).out).toBe('0.00');
    expect((await cycleCash(c.cycle.id)).out).toBe('7750.00');
  });

  it('paying, and undoing it, moves no profit, no cost and no stock value', async () => {
    const c = await boughtCycle();
    await receive(c);
    const before = await profitFigures(c.cycle.id);
    const { data } = await payOrder(c.po.id, 250);
    await payLeg(c.leg.id, 100);
    expect(await profitFigures(c.cycle.id)).toBe(before);
    await payments.undo(data.id, actor);
    expect(await profitFigures(c.cycle.id)).toBe(before);
    expect((await cycleCash(c.cycle.id)).out).toBe('1550.00');
  }, 60_000); // reads every figure of the business, three times

  it('a friend who paid the supplier: cash leaves when he is repaid, once', async () => {
    const c = await boughtCycle('PURCHASING');
    const { data: friend } = await lenders.create(
      { name: `Friend ${randomUUID().slice(0, 6)}` },
      actor,
    );
    const { data: f } = await lenders.finance(
      c.po.id,
      { lenderId: friend.id, amount: 500, paidOn: daysAgo(40) },
      actor,
    );
    expect(await cycleCash(c.cycle.id)).toEqual({
      in: '0.00',
      out: '0.00',
      hand: '0.00',
    });
    // He paid goods and shipping: nothing is left for the business to pay.
    expect(await costsOf(c.cycle.id)).toEqual([
      ['ORDER', '0.00'],
      ['LEG', '0.00'],
    ]);
    expect(await refusal(payOrder(c.po.id, 1))).toBe(
      'COST_PAYMENT_EXCEEDS_UNPAID',
    );
    await lenders.repay(
      f.id,
      { amountEgp: 3200, rateToEgp: 16, paidOn: daysAgo(10) },
      actor,
    );
    expect((await onDay(c.cycle.id, daysAgo(10))).out).toBe('3200.00');
    expect((await cycleCash(c.cycle.id)).in).toBe('0.00');
  });

  it('a friend cannot have paid what the business already paid', async () => {
    const c = await boughtCycle('PURCHASING');
    await payOrder(c.po.id, 400);
    const { data: friend } = await lenders.create(
      { name: `Friend ${randomUUID().slice(0, 6)}` },
      actor,
    );
    const pays = (amount: number) =>
      lenders.finance(c.po.id, { lenderId: friend.id, amount }, actor);
    expect(await refusal(pays(101))).toBe('FINANCING_ALREADY_PAID');
    await pays(100); // the shipping, which nobody had paid
    expect(await costsOf(c.cycle.id)).toEqual([
      ['ORDER', '0.00'],
      ['LEG', '0.00'],
    ]);
  });

  // ─── The limits ─────────────────────────────────────────────────────

  it('refuses more than is still to pay, in one payment or in two, and at the same moment', async () => {
    const c = await boughtCycle();
    expect(await refusal(payOrder(c.po.id, 400.01))).toBe(
      'COST_PAYMENT_EXCEEDS_UNPAID',
    );
    await payOrder(c.po.id, 300);
    expect(await refusal(payOrder(c.po.id, 100.01))).toBe(
      'COST_PAYMENT_EXCEEDS_UNPAID',
    );
    const both = await Promise.allSettled([
      payOrder(c.po.id, 100),
      payOrder(c.po.id, 100),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await costsOf(c.cycle.id))[0]).toEqual(['ORDER', '0.00']);
  });

  it('refuses zero, a negative, a third decimal, a day not arrived, no day, and a rate of nothing', async () => {
    const c = await boughtCycle();
    const tomorrow = new Date(Date.now() + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(await refusal(payOrder(c.po.id, 0))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await refusal(payOrder(c.po.id, -5))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await refusal(payOrder(c.po.id, 1.005))).toBe('VALIDATION_FAILED');
    expect(await refusal(payOrder(c.po.id, 5, { paidOn: tomorrow }))).toBe(
      'DATE_IN_FUTURE',
    );
    expect(await refusal(payOrder(c.po.id, 5, { paidOn: '2026-02-30' }))).toBe(
      'BAD_DATE',
    );
    expect(await refusal(payOrder(c.po.id, 5, { paidOn: undefined }))).toBe(
      'BAD_DATE',
    );
    expect(await refusal(payOrder(c.po.id, 5, { rateToEgp: 0 }))).toBe(
      'RATE_NOT_POSITIVE',
    );
    expect((await cycleCash(c.cycle.id)).out).toBe('0.00');
  });

  it('refuses an order that does not exist, a leg given as an order, and a cancelled cycle', async () => {
    const c = await boughtCycle();
    expect(await refusal(payOrder(randomUUID(), 5))).toBe('NOT_FOUND');
    expect(await refusal(payOrder('not-an-id', 5))).toBe('NOT_FOUND');
    expect(await refusal(payOrder(c.leg.id, 5))).toBe('NOT_FOUND');
    expect(await refusal(payments.undo(randomUUID(), actor))).toBe('NOT_FOUND');
    await prisma.importCycle.update({
      where: { id: c.cycle.id },
      data: { status: 'CANCELLED' },
    });
    expect(await refusal(payOrder(c.po.id, 5))).toBe('COST_PAYMENT_CANCELLED');
  });

  it('a closed cycle still takes one: what was paid months ago can be entered now', async () => {
    const c = await boughtCycle('CLOSED');
    await payOrder(c.po.id, 400);
    expect((await onDay(c.cycle.id, daysAgo(50))).out).toBe('6200.00');
  });

  // ─── The second time ────────────────────────────────────────────────

  it('undone once: the cash comes off on its own day, the amount is to pay again, a second undo is refused', async () => {
    const c = await boughtCycle();
    const { data } = await payOrder(c.po.id, 400);
    await payments.undo(data.id, actor);
    expect(await cycleCash(c.cycle.id)).toEqual({
      in: '0.00',
      out: '0.00',
      hand: '0.00',
    });
    expect((await costsOf(c.cycle.id))[0]).toEqual(['ORDER', '400.00']);
    expect(await refusal(payments.undo(data.id, actor))).toBe(
      'COST_PAYMENT_ALREADY_UNDONE',
    );
    await payOrder(c.po.id, 400);
    expect((await cycleCash(c.cycle.id)).out).toBe('6200.00');
  });

  it('a leg’s cost cannot be corrected below what was paid of it, or to another currency', async () => {
    const c = await boughtCycle();
    await payLeg(c.leg.id, 60);
    const edit = (data: object) => shipping.updateLeg(c.leg.id, data, actor);
    expect(await refusal(edit({ amount: 59 }))).toBe('LEG_COST_BELOW_PAID');
    expect(await refusal(edit({ currency: 'USD' }))).toBe(
      'LEG_COST_BELOW_PAID',
    );
    await edit({ amount: 60 });
    expect((await costsOf(c.cycle.id))[1]).toEqual(['LEG', '0.00']);
  });

  it('a cycle with a payment on it cannot be cancelled until the payment is undone', async () => {
    const c = await boughtCycle('PURCHASING');
    const { data } = await payOrder(c.po.id, 10);
    const cancel = () => cycles.transition(c.cycle.id, 'CANCELLED', actor);
    expect(await refusal(cancel())).toBe('CYCLE_HAS_COST_PAYMENTS');
    await payments.undo(data.id, actor);
    await cancel();
  });

  // ─── Handover freight ───────────────────────────────────────────────

  describe('freight paid on a handover', () => {
    async function handedOver(paidByUserId?: string) {
      const c = await boughtCycle('IN_TRANSIT');
      await prisma.shipmentDeparture.deleteMany({ where: { legId: c.leg.id } });
      await prisma.shippingLeg.update({
        where: { id: c.leg.id },
        data: { departedOn: null, status: 'PENDING', amount: 0, amountEgp: 0 },
      });
      const { data } = await handovers.create(
        c.leg.id,
        {
          handedOverOn: daysAgo(9),
          freightAmount: 100,
          freightCurrency: 'AED',
          freightRateToEgp: 15,
          pieces: 40,
          paidByUserId,
        },
        actor,
      );
      return { ...c, handover: data as unknown as { id: string } };
    }
    const paymentOf = (id: string) =>
      prisma.handoverFreightPayment.findFirstOrThrow({
        where: { departureId: id },
      });

    it('is cash on the day it was paid; corrected it moves, undone it goes', async () => {
      const c = await handedOver();
      expect((await onDay(c.cycle.id, daysAgo(9))).out).toBe('1500.00');
      const p = await paymentOf(c.handover.id);
      await handovers.updatePayment(
        p.id,
        { amount: 40, paidOn: daysAgo(3), rateToEgp: 16 },
        actor,
      );
      expect((await onDay(c.cycle.id, daysAgo(9))).out).toBe('0.00');
      expect((await onDay(c.cycle.id, daysAgo(3))).out).toBe('640.00');
      expect((await cycleCash(c.cycle.id)).out).toBe('640.00');
      // Only its note changed: no money moved, and none is written.
      const rows = () =>
        prisma.financialTransaction.count({ where: { cycleId: c.cycle.id } });
      const before = await rows();
      await handovers.updatePayment(p.id, { note: 'bank' }, actor);
      expect(await rows()).toBe(before);
      await handovers.removePayment(p.id, actor);
      expect(await cycleCash(c.cycle.id)).toEqual({
        in: '0.00',
        out: '0.00',
        hand: '0.00',
      });
    });

    it('paid by a partner himself, no business cash moves until he is repaid', async () => {
      const him = await partner();
      const c = await handedOver(him.id);
      expect((await cycleCash(c.cycle.id)).out).toBe('0.00');
      // It was the business after all: now it is cash, and nothing is owed.
      const p = await paymentOf(c.handover.id);
      await handovers.updatePayment(p.id, { paidByUserId: null }, actor);
      expect((await cycleCash(c.cycle.id)).out).toBe('1500.00');
    });

    it('is paid on the handover, never on the leg as well', async () => {
      const c = await handedOver();
      expect(await refusal(payLeg(c.leg.id, 5))).toBe('LEG_PAID_BY_HANDOVER');
      expect(await costsOf(c.cycle.id)).toEqual([['ORDER', '400.00']]);
      await handovers.remove(c.handover.id, actor);
      expect((await cycleCash(c.cycle.id)).out).toBe('0.00');
    });
  });
});
