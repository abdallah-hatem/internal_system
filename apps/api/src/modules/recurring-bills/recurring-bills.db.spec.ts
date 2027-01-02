import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CostPaymentsService } from '../cost-payments/cost-payments.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { LedgerService } from '../ledger/ledger.service';
import { DeliveriesService } from '../shipping/deliveries.service';
import { HandoversService } from '../shipping/handovers.service';
import { ShippingService } from '../shipping/shipping.service';
import { ComingPaymentsService } from './coming-payments.service';
import { RecurringBillsService } from './recurring-bills.service';
import type { BillDto, PayBillDto } from './dto';
import { businessToday } from '../../common/dates';
import { nextDueDay } from '../../common/recurring-bills';
import { addDays } from '../../common/samples';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';

/**
 * Bills that repeat and what is still to pay (BUSINESS_LOGIC §9, §12, owner
 * 2027-01-01: "can this be a section or added somehow to the dashboard … and
 * maybe for the server rent i need a reminder"), on a real Postgres.
 *
 *   INTEGRATION_DATABASE_URL=… npx jest recurring-bills.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('repeating bills and coming payments (Postgres)', () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let bills: RecurringBillsService;
  let coming: ComingPaymentsService;
  let costs: CostPaymentsService;
  let ledger: LedgerService;
  let shipping: ShippingService;
  let deliveries: DeliveriesService;
  let handovers: HandoversService;
  let ME: string;
  const tell = jest.fn();
  const today = businessToday();

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: tell,
      create: jest.fn(),
    } as unknown as NotificationsService;
    const costing = new CostingService(db);
    const cycles = new CyclesService(db, audit, notifications, costing);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    shipping = new ShippingService(db, audit, costing, deliveries);
    handovers = new HandoversService(db, audit, costing, cycles, deliveries);
    ledger = new LedgerService(db, audit);
    costs = new CostPaymentsService(db, audit);
    bills = new RecurringBillsService(db, audit, ledger, notifications);
    coming = new ComingPaymentsService(db, costs, bills);
    ME = (
      await prisma.user.create({
        data: {
          email: `bills-${randomUUID()}@example.test`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
          partner: { create: { displayName: 'Bills partner' } },
        },
      })
    ).id;
    await prisma.currencyRate.upsert({
      where: { code: 'AED' },
      create: { code: 'AED', rateToEgp: 14.5 },
      update: { rateToEgp: 14.5 },
    });
  });
  afterAll(async () => {
    await quietRunningCosts(prisma);
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    tell.mockClear();
    await quietRunningCosts(prisma);
    await prisma.recurringBill.updateMany({
      where: { stoppedAt: null },
      data: { stoppedAt: new Date() },
    });
  });

  const rent = (over: Partial<BillDto> = {}): BillDto => ({
    name: 'Server rent',
    category: 'server',
    amount: 645,
    currency: 'EGP',
    every: 'MONTH',
    nextDueOn: addDays(today, 5),
    remindDaysBefore: 3,
    ...over,
  });
  const add = async (over: Partial<BillDto> = {}) =>
    (await bills.create(rent(over), ME)).data;
  const pay = (
    b: { id: string; nextDueOn: string },
    over: Partial<PayBillDto> = {},
  ) =>
    bills.pay(
      b.id,
      { dueOn: b.nextDueOn, amount: 645, currency: 'EGP', ...over },
      ME,
    );
  const now = async (id: string) =>
    (await bills.list()).data.find((b) => b.id === id);
  const expenses = (name: string) =>
    prisma.financialTransaction.findMany({
      where: { reason: name, reversalOfId: null },
    });
  async function code(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    return 'not refused';
  }

  it('paying it is one ordinary expense, and the bill moves to next month', async () => {
    const name = `Rent ${randomUUID()}`;
    const b = await add({ name });
    const { data } = await pay(b, { amount: 651.5 });
    const rows = await expenses(name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: data.ledgerTransactionId,
      type: 'EXPENSE',
      category: 'server',
      direction: 'OUTFLOW',
      cycleId: null,
      relatedType: null,
      paidByUserId: null,
    });
    // What was really paid, not the usual amount; the bill keeps its own.
    expect(rows[0].amount.toFixed(2)).toBe('651.50');
    expect(await now(b.id)).toMatchObject({
      amount: '645.00',
      nextDueOn: nextDueDay(b.nextDueOn, 'MONTH', Number(b.nextDueOn.slice(8))),
      due: false,
    });
  });

  it('a bill by itself is no expense: nothing is written until it is paid', async () => {
    const name = `Quiet ${randomUUID()}`;
    await add({ name });
    expect(await expenses(name)).toEqual([]);
  });

  it('paid twice at once, it is one expense and one month', async () => {
    const name = `Twice ${randomUUID()}`;
    const b = await add({ name });
    const both = await Promise.allSettled([pay(b), pay(b)]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await expenses(name)).toHaveLength(1);
    expect(await code(pay(b))).toBe('BILL_ALREADY_PAID');
    expect(await expenses(name)).toHaveLength(1);
  });

  it('undone in the ledger, its day is to pay again, and it can be paid again', async () => {
    const name = `Undo ${randomUUID()}`;
    const b = await add({ name });
    const { data } = await pay(b);
    await ledger.reverse(data.ledgerTransactionId, 'wrong month', ME);
    expect((await now(b.id))?.nextDueOn).toBe(b.nextDueOn);
    await pay(b);
    expect((await now(b.id))?.nextDueOn).not.toBe(b.nextDueOn);
  });

  it('an older month undone after a newer one was paid leaves the bill where it is', async () => {
    const b = await add({ nextDueOn: addDays(today, -40) });
    const first = await pay(b);
    const second = (await now(b.id))!;
    await pay(second);
    const at = (await now(b.id))!.nextDueOn;
    await ledger.reverse(first.data.ledgerTransactionId, 'wrong', ME);
    expect((await now(b.id))!.nextDueOn).toBe(at);
  });

  it('a month behind is paid one month at a time', async () => {
    const b = await add({ nextDueOn: addDays(today, -40) });
    expect(b).toMatchObject({ late: true, due: true });
    await pay(b);
    const next = (await now(b.id))!;
    expect(next.nextDueOn).toBe(
      nextDueDay(b.nextDueOn, 'MONTH', Number(b.nextDueOn.slice(8))),
    );
    expect(next.late).toBe(true);
  });

  it('a payment that is refused moves nothing', async () => {
    const name = `Refused ${randomUUID()}`;
    const b = await add({ name });
    const investor = await prisma.user.create({
      data: {
        email: `inv-${randomUUID()}@example.test`,
        passwordHash: 'x',
        role: 'TEMP_INVESTOR',
      },
    });
    expect(await code(pay(b, { amount: 0 }))).toBe(
      'LEDGER_AMOUNT_NOT_POSITIVE',
    );
    expect(await code(pay(b, { amount: -5 }))).toBe(
      'LEDGER_AMOUNT_NOT_POSITIVE',
    );
    expect(await code(pay(b, { paidOn: addDays(today, 1) }))).toBe(
      'DATE_IN_FUTURE',
    );
    expect(await code(pay(b, { currency: 'AED' }))).toBe(
      'LEDGER_RATE_NOT_POSITIVE',
    );
    expect(await code(pay(b, { paidByUserId: investor.id }))).toBe(
      'LEDGER_PAYER_NOT_PARTNER',
    );
    expect(await code(pay(b, { dueOn: addDays(today, 6) }))).toBe(
      'BILL_ALREADY_PAID',
    );
    expect(
      await code(
        bills.pay(
          'not-an-id',
          { dueOn: today, amount: 1, currency: 'EGP' },
          ME,
        ),
      ),
    ).toBe('NOT_FOUND');
    expect(
      await code(
        bills.pay(
          randomUUID(),
          { dueOn: today, amount: 1, currency: 'EGP' },
          ME,
        ),
      ),
    ).toBe('NOT_FOUND');
    expect(await expenses(name)).toEqual([]);
    expect((await now(b.id))?.nextDueOn).toBe(b.nextDueOn);
  });

  it('paid by a partner from his pocket, his account is credited as any expense is', async () => {
    const b = await add({ name: `Pocket ${randomUUID()}` });
    const { data } = await pay(b, { paidByUserId: ME });
    const credit = await prisma.partnerAccountMovement.findFirst({
      where: {
        expenseEntryId: data.ledgerTransactionId,
        partnerUserId: ME,
      },
    });
    expect(credit?.amountEgp.toFixed(2)).toBe('645.00');
  });

  it('what a bill may not be', async () => {
    const refuse = (over: Partial<BillDto>) =>
      code(bills.create(rent(over), ME));
    expect(await refuse({ name: '   ' })).toBe('VALIDATION_FAILED');
    expect(await refuse({ amount: 0 })).toBe('LEDGER_AMOUNT_NOT_POSITIVE');
    expect(await refuse({ amount: 0.001 })).toBe('LEDGER_AMOUNT_NOT_POSITIVE');
    expect(await refuse({ amount: -645 })).toBe('LEDGER_AMOUNT_NOT_POSITIVE');
    expect(await refuse({ category: 'purchase' })).toBe(
      'LEDGER_CATEGORY_NOT_MANUAL',
    );
    expect(await refuse({ category: 'interest' })).toBe(
      'LEDGER_CATEGORY_WRONG_KIND',
    );
    // A cost of one cycle's goods does not come every month.
    expect(await refuse({ category: 'extra_freight' })).toBe(
      'LEDGER_CYCLE_REQUIRED',
    );
    expect(await refuse({ currency: 'pounds' })).toBe('VALIDATION_FAILED');
    expect(await refuse({ nextDueOn: addDays(today, 401) })).toBe(
      'BILL_DAY_TOO_FAR',
    );
    expect(await refuse({ nextDueOn: '2027-02-30' })).not.toBe('not refused');
  });

  it('edited, a bill for the 31st standing on a shorter month stays one for the 31st', async () => {
    const b = await add();
    await prisma.recurringBill.update({
      where: { id: b.id },
      data: { dueDay: 31, nextDueOn: new Date('2027-02-28T00:00:00Z') },
    });
    await bills.update(
      b.id,
      rent({ name: 'New name', nextDueOn: '2027-02-28' }),
      ME,
    );
    const row = await prisma.recurringBill.findUniqueOrThrow({
      where: { id: b.id },
    });
    expect(row).toMatchObject({ name: 'New name', dueDay: 31 });
    // Given another day, it is for that day from now on.
    const day = addDays(today, 9);
    await bills.update(b.id, rent({ nextDueOn: day }), ME);
    expect(
      (await prisma.recurringBill.findUniqueOrThrow({ where: { id: b.id } }))
        .dueDay,
    ).toBe(Number(day.slice(8)));
  });

  it('stopped, it is gone from the list, reminds nobody and cannot be paid; what was paid stays', async () => {
    const name = `Stop ${randomUUID()}`;
    const b = await add({ name, nextDueOn: today });
    await pay(b);
    const next = (await now(b.id))!;
    await bills.stop(b.id, ME);
    expect(await now(b.id)).toBeUndefined();
    expect(await code(pay(next))).toBe('NOT_FOUND');
    expect(await code(bills.stop(b.id, ME))).toBe('NOT_FOUND');
    expect(await code(bills.update(b.id, rent(), ME))).toBe('NOT_FOUND');
    await bills.remind(addDays(next.nextDueOn, 3));
    expect(tell).not.toHaveBeenCalled();
    expect(await expenses(name)).toHaveLength(1);
  });

  it('the partners are told before, on the day and after it, once a morning however often it runs', async () => {
    const b = await add({ name: 'Server rent' });
    const codes = () =>
      (tell.mock.calls as [string[], { code: string }][]).map(
        ([, message]) => message.code,
      );
    await bills.remind(today);
    expect(codes()).toEqual([]);
    await Promise.all(
      [1, 2, 3].map(() => bills.remind(addDays(b.nextDueOn, -3))),
    );
    expect(codes()).toEqual(['BILL_SOON']);
    await bills.remind(b.nextDueOn);
    await bills.remind(b.nextDueOn);
    await bills.remind(addDays(b.nextDueOn, 7));
    expect(codes()).toEqual(['BILL_SOON', 'BILL_TODAY', 'BILL_LATE']);
    const [who, what] = tell.mock.calls[0] as [string[], { params: object }];
    expect(who).toContain(ME);
    expect(what.params).toEqual({
      name: 'Server rent',
      amount: '645.00',
      currency: 'EGP',
      dueOn: b.nextDueOn,
    });
    // Paid, next month starts afresh.
    tell.mockClear();
    await pay(b);
    await bills.remind(addDays(b.nextDueOn, 8));
    expect(codes()).toEqual([]);
  });

  // ── What is still to pay ──

  /** A China cycle, 100 pieces in Dubai, its goods 1,000 AED and its first leg 200 AED, nothing paid. */
  async function cycle() {
    const tag = randomUUID().slice(0, 8);
    const c = await prisma.importCycle.create({
      data: {
        code: `TP-${tag}`,
        originType: 'CHINA',
        currency: 'AED',
        status: 'PREPARING',
      },
    });
    const supplier = await prisma.supplier.create({
      data: { name: `S ${tag}`, country: 'CN' },
    });
    const product = await prisma.product.create({
      data: { sku: `TP-${tag}`, name: `P ${tag}` },
    });
    const order = await prisma.purchaseOrder.create({
      data: {
        cycleId: c.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'AED',
        fxRateToEgp: 14,
        orderedOn: new Date('2026-11-01T00:00:00Z'),
        status: 'CONFIRMED',
        items: {
          create: {
            productId: product.id,
            orderedQty: 100,
            unitPrice: 10,
            lineTotal: 1000,
          },
        },
      },
      include: { items: true },
    });
    const { data: leg1 } = await shipping.createLeg(
      c.id,
      {
        sequence: 1,
        departedOn: '2026-11-05',
        costBasis: 'FLAT',
        amount: 200,
        currency: 'AED',
        fxRateToEgp: 14,
      },
      ME,
    );
    await deliveries.recordDelivery(
      leg1.id,
      {
        arrivedOn: '2026-11-20',
        lines: [{ purchaseOrderItemId: order.items[0].id, qty: 100 }],
      },
      ME,
    );
    return { c, order, leg1 };
  }
  const rowsOf = async (cycleId: string) =>
    (await coming.read()).data.rows
      .filter((r) => r.cycle?.id === cycleId)
      .map((r) => [
        r.kind,
        r.amount,
        r.currency,
        r.amountEgp,
        r.pieces ?? null,
      ]);

  it('goods, freight and the trip nobody priced yet, each until it is paid', async () => {
    const { c, order, leg1 } = await cycle();
    const handOver = async (
      w: { c: { id: string } },
      pieces: number,
      freight: number,
    ) => {
      const { data: leg } = await shipping.createLeg(
        w.c.id,
        { sequence: 2, usesHandovers: true },
        ME,
      );
      return handovers.create(
        leg.id,
        {
          handedOverOn: today,
          freightAmount: freight,
          freightCurrency: 'AED',
          freightRateToEgp: 14.8,
          paidAmount: 0,
          pieces,
        },
        ME,
      );
    };
    // The last handover anywhere sets what a piece costs: 20 AED.
    await handOver(await cycle(), 100, 2000);

    // One cycle, no days: by name, the route before the order's PO number.
    expect(await rowsOf(c.id)).toEqual([
      ['SHIPPING', '200.00', 'AED', '2900.00', null],
      ['SUPPLIER', '1000.00', 'AED', '14500.00', null],
      ['ONWARD_FREIGHT', '2000.00', 'AED', '29000.00', 100],
    ]);

    await costs.record(
      { kind: 'ORDER', id: order.id },
      { paidOn: today, amount: 400 },
      ME,
    );
    await costs.record(
      { kind: 'LEG', id: leg1.id },
      { paidOn: today, amount: 200 },
      ME,
    );
    expect(await rowsOf(c.id)).toEqual([
      ['SUPPLIER', '600.00', 'AED', '8700.00', null],
      ['ONWARD_FREIGHT', '2000.00', 'AED', '29000.00', 100],
    ]);

    // Part handed over: that freight is owed, and only the rest is a guess.
    const { data: h } = await handOver({ c }, 60, 1200);
    await costs.record(
      { kind: 'ORDER', id: order.id },
      { paidOn: today, amount: 600 },
      ME,
    );
    expect(await rowsOf(c.id)).toEqual([
      ['HANDOVER', '1200.00', 'AED', '17400.00', null],
      ['ONWARD_FREIGHT', '800.00', 'AED', '11600.00', 40],
    ]);
    await handovers.addPayment(
      h.id,
      { paidOn: today, amount: 1200, rateToEgp: 14.5 },
      ME,
    );
    expect(await rowsOf(c.id)).toEqual([
      ['ONWARD_FREIGHT', '800.00', 'AED', '11600.00', 40],
    ]);

    // A cancelled cycle is owed nothing.
    await prisma.importCycle.update({
      where: { id: c.id },
      data: { status: 'CANCELLED' },
    });
    expect(await rowsOf(c.id)).toEqual([]);
  });

  it('a bill is coming from a month before its day; one a year away is not yet', async () => {
    const month = await add({ nextDueOn: addDays(today, 31) });
    const year = await add({ every: 'YEAR', nextDueOn: addDays(today, 32) });
    const ids = async () =>
      (await coming.read()).data.rows
        .filter((r) => r.kind === 'BILL')
        .map((r) => r.id);
    expect(await ids()).toEqual([month.id]);
    expect((await bills.list()).data.map((b) => b.id)).toEqual([
      month.id,
      year.id,
    ]);
    const { data } = await coming.read(addDays(today, 1));
    expect(data.rows.filter((r) => r.kind === 'BILL')).toHaveLength(2);
  });

  it('a down payment is said beside the accounts until an order takes it, it is given back or it is reversed', async () => {
    const read = async () => (await coming.read()).data;
    const was = await read();
    const held = async () =>
      Number((await read()).downPaymentsEgp) - Number(was.downPaymentsEgp);
    const customer = await prisma.customer.create({
      data: { type: 'B2B', displayName: 'Pays before he buys' },
    });
    const pay = (amount: number, currency = 'EGP') =>
      prisma.payment.create({
        data: {
          customerId: customer.id,
          amount,
          currency,
          receivedOn: new Date(`${today}T00:00:00Z`),
        },
      });
    const first = await pay(1000.5);
    await pay(70, 'USD');
    const now = await read();
    expect(await held()).toBe(1000.5);
    expect(now.accountsEgp).toBe(was.accountsEgp);
    expect(now.afterEgp).toBe(was.afterEgp);
    expect(Number(now.afterWithDownPaymentsEgp)).toBeCloseTo(
      Number(now.afterEgp) + Number(now.downPaymentsEgp),
      2,
    );

    const order = await prisma.saleOrder.create({
      data: {
        orderNo: `DP-${randomUUID().slice(0, 8)}`,
        customerId: customer.id,
        channel: 'B2B',
        status: 'CONFIRMED',
        currency: 'EGP',
        subtotal: 400,
        total: 400,
        outstanding: 0,
      },
    });
    await prisma.paymentAllocation.create({
      data: { paymentId: first.id, saleOrderId: order.id, amount: 400 },
    });
    expect(await held()).toBe(600.5);
    await prisma.balanceGiveBack.create({
      data: {
        customerId: customer.id,
        amount: 100,
        givenOn: new Date(`${today}T00:00:00Z`),
        parts: { create: { paymentId: first.id, amount: 100 } },
      },
    });
    expect(await held()).toBe(500.5);
    await prisma.payment.update({
      where: { id: first.id },
      data: { status: 'REVERSED' },
    });
    expect(await held()).toBe(0);
  });
});
