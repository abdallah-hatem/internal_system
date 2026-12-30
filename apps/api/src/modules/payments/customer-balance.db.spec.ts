import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import { cashPosition } from '../../common/cash-position';
import { cashFromSalesEgp } from '../../common/cash-from-sales';
import { owedBy } from '../../common/customer-balance';
import { creditOf, customersMoney } from '../../common/customer-credit';
import {
  buildStatement,
  loadStatementSource,
  narrowToBranch,
} from '../../common/customer-statement';
import { businessToday } from '../../common/dates';
import { profitOnCollected } from '../../common/profit-on-collected';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { ReturnsService } from '../returns/returns.service';
import { OrderHistoryService } from '../sales/order-history.service';
import { SalesService } from '../sales/sales.service';
import { CustomerBalanceService } from './customer-balance.service';
import { PaymentsService } from './payments.service';

/**
 * A customer's balance with us (BUSINESS_LOGIC §7c, owner 2026-12-30): "he
 * gives us a down payment while still not receiving anything or receiving some
 * products but not yet agreed on any of their prices".
 *
 * Runs only against a THROWAWAY database (CLAUDE.md rule 6).
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const daysAgo = (n: number) =>
  new Date(Date.parse(businessToday()) - n * 86_400_000)
    .toISOString()
    .slice(0, 10);

suite("a customer's balance against Postgres", () => {
  let prisma: PrismaClient;
  let db: PrismaService;
  let sales: SalesService;
  let payments: PaymentsService;
  let balance: CustomerBalanceService;
  let returns: ReturnsService;
  let actor: string;
  const log = jest.fn();
  const told = jest.fn(() => Promise.resolve({ count: 1 }));

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    db = prisma as unknown as PrismaService;
    const audit = {
      log: async (row: Record<string, unknown>) => {
        log(row);
        await prisma.auditLog.create({
          data: JSON.parse(JSON.stringify(row)) as never,
        });
      },
    } as unknown as AuditService;
    const bell = { createForMultipleUsers: told };
    payments = new PaymentsService(db, audit, bell);
    sales = new SalesService(db, audit, payments, bell);
    balance = new CustomerBalanceService(db, audit, payments, bell);
    returns = new ReturnsService(db, audit, bell);
    const [user] = await Promise.all(
      ['me', 'other'].map((who) =>
        prisma.user.create({
          data: {
            email: `balance-${who}-${randomUUID()}@example.com`,
            passwordHash: 'x',
            role: 'CORE_PARTNER',
          },
        }),
      ),
    );
    actor = user.id;
  });
  afterAll(() => prisma.$disconnect());
  beforeEach(() => {
    log.mockClear();
    told.mockClear();
  });

  async function stock(units = 500, cost = 100) {
    const tag = randomUUID().slice(0, 8);
    const cycle = await prisma.importCycle.create({
      data: {
        code: `BAL-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'SELLING',
      },
    });
    const product = await prisma.product.create({
      data: { sku: `BAL-${tag}`, name: `Headset ${tag}`, status: 'ACTIVE' },
    });
    const batch = await prisma.inventoryBatch.create({
      data: {
        cycleId: cycle.id,
        productId: product.id,
        receivedQty: units,
        remainingQty: units,
        saleableQty: units,
        landedUnitCostEgp: cost,
        verificationStatus: 'VERIFIED',
        createdAt: new Date(Date.now() - 60 * 86_400_000),
      },
    });
    return { product, batch };
  }
  const shop = (over: Record<string, unknown> = {}) =>
    prisma.customer.create({
      data: {
        type: 'B2B',
        displayName: `Shop ${randomUUID().slice(0, 6)}`,
        verificationStatus: 'VERIFIED',
        ...over,
      },
    });
  const pay = (
    customerId: string,
    amount: number,
    over: Partial<Parameters<PaymentsService['create']>[0]> = {},
    key?: string,
  ) =>
    payments.create(
      {
        customerId,
        amount,
        currency: 'EGP',
        method: 'CASH',
        keepExtra: true,
        ...over,
      },
      actor,
      key,
    );
  type Sold = {
    data: {
      id: string;
      orderNo: string;
      version: number;
      status: string;
      fromBalance: string;
      outstanding: unknown;
    };
  };
  const sell = (
    customerId: string,
    productId: string,
    quantity: number,
    unitPrice: number,
    over: Record<string, unknown> = {},
  ) =>
    sales.create(
      {
        customerId,
        channel: 'B2B',
        currency: 'EGP',
        items: [{ productId, quantity, unitPrice }],
        confirm: true,
        ...over,
      },
      actor,
    ) as Promise<Sold>;
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    throw new Error('expected a refusal, got success');
  };
  const order = (id: string) =>
    prisma.saleOrder.findUniqueOrThrow({ where: { id } });
  const stand = async (id: string) => ({
    owes: await owedBy(prisma, id),
    withUs: await creditOf(prisma, id),
  });
  const statement = async (id: string, range = {}) =>
    buildStatement(
      { id, displayName: 'x', phone: null },
      await loadStatementSource(prisma, id),
      range,
    );
  /** The statement must close on both stored figures, whatever happened. */
  const agrees = async (id: string) => {
    const s = await statement(id);
    expect({ owes: s.closingBalance, withUs: s.closingWithUs }).toEqual(
      await stand(id),
    );
    return s;
  };
  const money = async () => ({
    cash: Number((await cashPosition(prisma)).cashOnHand),
    collected: Number(await cashFromSalesEgp(prisma)),
    customers: Number(await customersMoney(prisma)),
    profit: Number((await profitOnCollected(prisma)).totalProfitEgp),
  });
  const change = async (work: () => Promise<unknown>) => {
    const before = await money();
    await work();
    const after = await money();
    return Object.fromEntries(
      Object.entries(after).map(([k, v]) => [
        k,
        Math.round((v - before[k as keyof typeof before]) * 100) / 100,
      ]),
    );
  };

  it('the owner’s case: goods with no price, 100,000 down, then a 300,000 order', async () => {
    const { product, batch } = await stock(500, 500);
    const him = await shop();

    // Goods go out with no price agreed: samples, worth nothing as a sale.
    const samples = await change(() =>
      sell(him.id, product.id, 118, 0, {
        samples: true,
        confirm: undefined,
        orderedOn: daysAgo(20),
      }),
    );
    expect(samples).toEqual({ cash: 0, collected: 0, customers: 0, profit: 0 });

    // The money comes in: cash and nothing else.
    expect(
      await change(() =>
        pay(him.id, 100_000, { receivedOn: daysAgo(18), note: ' for 400 ' }),
      ),
    ).toEqual({
      cash: 100_000,
      collected: 100_000,
      customers: 100_000,
      profit: 0,
    });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '100000.00' });
    const view = (await balance.view(him.id)).data;
    expect(view.samples).toEqual({ units: 118, costEgp: '59000.00' });
    expect(view.downPayments).toMatchObject([
      { amount: '100000.00', left: '100000.00', note: 'for 400', orders: [] },
    ]);
    await agrees(him.id);

    // They buy all of them at a price: a sale of 300,000, 100,000 of it paid.
    const open = await prisma.saleOrder.findFirstOrThrow({
      where: { customerId: him.id, status: 'SAMPLES' },
    });
    let sold: Sold;
    expect(
      await change(async () => {
        sold = await sales.convertSamples(
          open.id,
          {
            items: [{ productId: product.id, quantity: 200, unitPrice: 1500 }],
            payFromBalance: true,
          },
          actor,
        );
      }),
    ).toEqual({
      cash: 0,
      collected: 0,
      customers: -100_000,
      profit: 300_000 - 200 * 500,
    });
    expect(sold!.data).toMatchObject({
      status: 'PARTIALLY_PAID',
      fromBalance: '100000.00',
    });
    expect(Number(sold!.data.outstanding)).toBe(200_000);
    expect(await stand(him.id)).toEqual({ owes: '200000.00', withUs: '0.00' });
    expect(
      Number(
        (
          await prisma.inventoryBatch.findUniqueOrThrow({
            where: { id: batch.id },
          })
        ).remainingQty,
      ),
    ).toBe(300);

    // The statement shows it on the days it happened.
    const s = await agrees(him.id);
    expect(s.rows.map((r) => [r.kind, r.effect, r.withUs])).toEqual([
      ['PAYMENT', '0.00', '100000.00'],
      ['SALE', '300000.00', '100000.00'],
      ['BALANCE_USED', '-100000.00', '0.00'],
    ]);
    // A statement up to a day before the sale still reads as it did then.
    const then = await statement(him.id, { to: daysAgo(10) });
    expect([then.closingBalance, then.closingWithUs]).toEqual([
      '0.00',
      '100000.00',
    ]);

    // He pays the rest, and everything is level.
    await pay(him.id, 200_000, { keepExtra: false, applyOldestFirst: true });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
    expect((await order(open.id)).status).toBe('PAID');
    await agrees(him.id);
  });

  it('three prices agreed at three times: each buy takes what is left', async () => {
    const [a, b, c] = await Promise.all([stock(), stock(), stock()]);
    const him = await shop();
    const left = (await sales.create(
      {
        customerId: him.id,
        channel: 'B2B',
        currency: 'EGP',
        samples: true,
        items: [
          { productId: a.product.id, quantity: 30, unitPrice: 0 },
          { productId: b.product.id, quantity: 49, unitPrice: 0 },
          { productId: c.product.id, quantity: 39, unitPrice: 0 },
        ],
      },
      actor,
    )) as Sold;
    await pay(him.id, 100_000);
    const buy = (productId: string, quantity: number, unitPrice: number) =>
      sales.convertSamples(
        left.data.id,
        {
          items: [{ productId, quantity, unitPrice }],
          keepAsSample: [a.product.id, b.product.id, c.product.id],
          payFromBalance: true,
        },
        actor,
      ) as unknown as Promise<Sold>;
    expect((await buy(a.product.id, 30, 1500)).data.fromBalance).toBe(
      '45000.00',
    );
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '55000.00' });
    // Not all of the second kind: the other 9 stay with him, unpriced.
    expect((await buy(b.product.id, 40, 1300)).data.fromBalance).toBe(
      '52000.00',
    );
    expect((await balance.view(him.id)).data.samples.units).toBe(48);
    const last = await buy(c.product.id, 39, 1000);
    expect(last.data).toMatchObject({
      fromBalance: '3000.00',
      status: 'PARTIALLY_PAID',
    });
    expect(await stand(him.id)).toEqual({ owes: '36000.00', withUs: '0.00' });
    await agrees(him.id);
  });

  it('old debt is paid first, and only the rest is kept', async () => {
    const { product } = await stock();
    const him = await shop();
    const older = await sell(him.id, product.id, 1, 300, {
      orderedOn: daysAgo(9),
    });
    const newer = await sell(him.id, product.id, 1, 200, {
      orderedOn: daysAgo(3),
    });
    // Received between the two sales: the later one is paid from the balance.
    const paid = await pay(him.id, 1000, { receivedOn: daysAgo(6) });
    expect(paid.data.kept).toBe('500.00');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '500.00' });
    const parts = await prisma.paymentAllocation.findMany({
      where: { paymentId: paid.data.id },
    });
    const on = (id: string) => parts.find((p) => p.saleOrderId === id)!;
    expect(on(older.data.id).appliedOn).toBeNull();
    expect(on(newer.data.id).appliedOn?.toISOString().slice(0, 10)).toBe(
      daysAgo(3),
    );
    await agrees(him.id);
  });

  it('a chosen order is paid first, then the oldest, then kept', async () => {
    const { product } = await stock();
    const him = await shop();
    const a = await sell(him.id, product.id, 1, 300, { orderedOn: daysAgo(5) });
    const b = await sell(him.id, product.id, 1, 300, { orderedOn: daysAgo(4) });
    await pay(him.id, 400, { orderId: b.data.id });
    expect((await order(b.data.id)).status).toBe('PAID');
    expect(Number((await order(a.data.id)).outstanding)).toBe(200);
    expect(await code(pay(him.id, 50, { orderId: b.data.id }))).toBe(
      'ORDER_OWES_NOTHING',
    );
    const other = await shop();
    expect(await code(pay(other.id, 50, { orderId: a.data.id }))).toBe(
      'NOT_FOUND',
    );
    expect(await stand(other.id)).toEqual({ owes: '0.00', withUs: '0.00' });
  });

  it('without the switch, more than he owes is refused as it always was', async () => {
    const { product } = await stock();
    const him = await shop();
    expect(await code(pay(him.id, 100, { keepExtra: false }))).toBe(
      'CUSTOMER_OWES_NOTHING',
    );
    await sell(him.id, product.id, 1, 300);
    expect(await code(pay(him.id, 300.01, { keepExtra: false }))).toBe(
      'PAYMENT_EXCEEDS_OWED',
    );
    expect((await pay(him.id, 300.01)).data.kept).toBe('0.01');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.01' });
  });

  it('refuses zero, a minus, tomorrow, an unchecked customer, the walk-in and dollars', async () => {
    const him = await shop();
    const tomorrow = daysAgo(-1);
    expect(await code(pay(him.id, 0))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await code(pay(him.id, -5))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await code(pay(him.id, 5, { receivedOn: tomorrow }))).toBe(
      'DATE_IN_FUTURE',
    );
    expect(await code(pay(him.id, 5, { currency: 'USD' }))).toBe(
      'BALANCE_EGP_ONLY',
    );
    expect(await code(pay(randomUUID(), 5))).toBe('NOT_FOUND');
    const unchecked = await shop({ verificationStatus: 'UNVERIFIED' });
    expect(await code(pay(unchecked.id, 5))).toBe('CUSTOMER_NOT_VERIFIED');
    const walkIn =
      (await prisma.customer.findFirst({ where: { isWalkIn: true } })) ??
      (await shop({ isWalkIn: true }));
    expect(await code(pay(walkIn.id, 5))).toBe('WALK_IN_RESERVED');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
  });

  it('the same request twice records the money once, one after the other or at once', async () => {
    const him = await shop();
    const key = randomUUID();
    const first = await pay(him.id, 100_000, { reference: 'INSTA-1' }, key);
    const again = await pay(him.id, 100_000, { reference: 'INSTA-1' }, key);
    expect(again.data.id).toBe(first.data.id);
    const twin = randomUUID();
    const both = await Promise.all([
      pay(him.id, 7, { reference: 'x' }, twin),
      pay(him.id, 7, { reference: 'x' }, twin),
    ]);
    expect(both[0].data.id).toBe(both[1].data.id);
    // The key is the request's, never the receipt number people read.
    const plain = await pay(him.id, 1, {}, randomUUID());
    expect(plain.data.reference).toBeNull();
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '100008.00' });
  });

  it('left off, a new order uses none of his balance; he can use it later', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 500);
    const a = await sell(him.id, product.id, 1, 300, { orderedOn: daysAgo(2) });
    const b = await sell(him.id, product.id, 1, 300);
    expect(a.data.fromBalance).toBe('0.00');
    expect(await stand(him.id)).toEqual({ owes: '600.00', withUs: '500.00' });
    await agrees(him.id);
    const used = await balance.use(him.id, b.data.id, actor);
    expect(used.data).toMatchObject({
      used: '300.00',
      orders: [{ id: b.data.id, amount: '300.00' }],
    });
    expect((await balance.use(him.id, undefined, actor)).data.used).toBe(
      '200.00',
    );
    expect(await stand(him.id)).toEqual({ owes: '100.00', withUs: '0.00' });
    expect(await code(balance.use(him.id, undefined, actor))).toBe(
      'BALANCE_EMPTY',
    );
    expect(await code(balance.use(him.id, b.data.id, actor))).toBe(
      'ORDER_OWES_NOTHING',
    );
    await agrees(him.id);
  });

  it('never pays another customer’s order, nor from another’s balance', async () => {
    const { product } = await stock();
    const [rich, poor] = await Promise.all([shop(), shop()]);
    await pay(rich.id, 1000);
    const his = await sell(poor.id, product.id, 1, 300, {
      payFromBalance: true,
    });
    expect(his.data.fromBalance).toBe('0.00');
    expect(await code(balance.use(rich.id, his.data.id, actor))).toBe(
      'NOT_FOUND',
    );
    expect(await code(balance.use(poor.id, undefined, actor))).toBe(
      'BALANCE_EMPTY',
    );
    expect(await stand(rich.id)).toEqual({ owes: '0.00', withUs: '1000.00' });
  });

  it('a draft, samples and a walk-in cannot take his balance; a confirmed draft can', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 1000);
    for (const over of [
      { confirm: false },
      { samples: true, confirm: undefined },
      { walkIn: true, customerId: undefined },
    ]) {
      expect(
        await code(
          sell(him.id, product.id, 1, 300, { ...over, payFromBalance: true }),
        ),
      ).toBe('VALIDATION_FAILED');
    }
    expect(
      await code(sell(him.id, product.id, 1, 300, { payFromBalance: 'yes' })),
    ).toBe('VALIDATION_FAILED');
    const draft = await sell(him.id, product.id, 1, 300, { confirm: false });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '1000.00' });
    const done = (await sales.confirmOrder(
      draft.data.id,
      actor,
      draft.data.version,
      true,
    )) as unknown as Sold;
    expect(done.data).toMatchObject({ status: 'PAID', fromBalance: '300.00' });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '700.00' });
  });

  it('Confirm & paid takes his balance first and only the rest in cash', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 100);
    const grew = await change(() =>
      sell(him.id, product.id, 1, 300, { paid: true, payFromBalance: true }),
    );
    expect(grew).toMatchObject({ cash: 200, collected: 200, customers: -100 });
    // All of it from the balance: no payment of zero is written.
    await pay(him.id, 300);
    const before = await prisma.payment.count({
      where: { customerId: him.id },
    });
    await sell(him.id, product.id, 1, 300, {
      paid: true,
      payFromBalance: true,
    });
    expect(await prisma.payment.count({ where: { customerId: him.id } })).toBe(
      before,
    );
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
  });

  it('a refused sale leaves his balance alone', async () => {
    const { product } = await stock(5);
    const him = await shop();
    await pay(him.id, 1000);
    expect(
      await code(sell(him.id, product.id, 6, 100, { payFromBalance: true })),
    ).toBe('NOT_ENOUGH_STOCK');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '1000.00' });
  });

  it('cancelling an order paid from his balance gives the balance back, once', async () => {
    const { product, batch } = await stock(10);
    const him = await shop();
    await pay(him.id, 1000);
    const made = await sell(him.id, product.id, 4, 200, {
      payFromBalance: true,
    });
    expect(made.data.status).toBe('PAID');
    expect(await change(() => sales.cancelOrder(made.data.id, actor))).toEqual({
      cash: 0,
      collected: 0,
      customers: 800,
      profit: -(800 - 400),
    });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '1000.00' });
    expect(Number((await order(made.data.id)).outstanding)).toBe(0);
    expect(
      Number(
        (
          await prisma.inventoryBatch.findUniqueOrThrow({
            where: { id: batch.id },
          })
        ).remainingQty,
      ),
    ).toBe(10);
    expect(await code(sales.cancelOrder(made.data.id, actor))).toBe(
      'ORDER_ALREADY_CLOSED',
    );
    await agrees(him.id);
    const history = await new OrderHistoryService(db).history(made.data.id);
    const events = (history.data as { events?: unknown[] }).events ?? [];
    expect(JSON.stringify(events.length ? events : history.data)).toContain(
      '"800.00"',
    );
  });

  it('a new order that takes his samples is paid from his balance; more than the sample draws the shelf; a cancel gives the money back whole', async () => {
    const { product, batch } = await stock(50, 100);
    const him = await shop();
    const left = await sell(him.id, product.id, 30, 0, {
      samples: true,
      confirm: undefined,
    });
    await pay(him.id, 40_000);
    const shelf = async () =>
      Number(
        (
          await prisma.inventoryBatch.findUniqueOrThrow({
            where: { id: batch.id },
          })
        ).remainingQty,
      );
    expect(await shelf()).toBe(20);

    // 35 at 1,000: the 30 he holds and 5 more from the shelf.
    let sold: Sold;
    expect(
      await change(async () => {
        sold = await (sales.create(
          {
            customerId: him.id,
            channel: 'B2B',
            currency: 'EGP',
            confirm: true,
            payFromBalance: true,
            items: [
              {
                productId: product.id,
                quantity: 35,
                unitPrice: 1000,
                fromSamplesOrderId: left.data.id,
              },
            ],
          },
          actor,
        ) as Promise<Sold>);
      }),
    ).toEqual({
      cash: 0,
      collected: 0,
      customers: -35_000,
      profit: 35_000 - 35 * 100,
    });
    expect(sold!.data).toMatchObject({
      status: 'PAID',
      fromBalance: '35000.00',
    });
    expect(await shelf()).toBe(15);
    const bought = (await balance.view(him.id)).data;
    expect(bought).toMatchObject({ balance: '5000.00', owes: '0.00' });
    expect(bought.samples.units).toBe(0);
    await agrees(him.id);

    expect(
      await change(() => sales.cancelOrder(sold!.data.id, actor)),
    ).toMatchObject({ cash: 0, collected: 0, customers: 35_000 });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '40000.00' });
    // The 30 he had are still with him, unpriced; the 5 are on our shelf.
    expect((await balance.view(him.id)).data.samples).toEqual({
      units: 30,
      costEgp: '3000.00',
    });
    expect(await shelf()).toBe(20);
    await agrees(him.id);
  });

  it('money paid on the order itself still stops a cancel', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 100);
    const made = await sell(him.id, product.id, 1, 300, {
      payFromBalance: true,
    });
    await pay(him.id, 50, { keepExtra: false, orderId: made.data.id });
    expect(await code(sales.cancelOrder(made.data.id, actor))).toBe(
      'ORDER_PAID_CANNOT_CANCEL',
    );
    expect(await stand(him.id)).toEqual({ owes: '150.00', withUs: '0.00' });
  });

  it('gives back no more than he has, not before it came, and once per request', async () => {
    const him = await shop();
    const give = (over: Record<string, unknown> = {}, key?: string) =>
      balance.giveBack(
        him.id,
        { amount: 10, method: 'CASH', ...over },
        actor,
        key,
      );
    expect(await code(give())).toBe('BALANCE_EMPTY');
    await pay(him.id, 100, { receivedOn: daysAgo(10) });
    await pay(him.id, 50, { receivedOn: daysAgo(2) });
    expect(await code(give({ amount: 0 }))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await code(give({ amount: -1 }))).toBe('AMOUNT_NOT_POSITIVE');
    expect(await code(give({ amount: 150.01 }))).toBe('BALANCE_NOT_ENOUGH');
    expect(await code(give({ givenOn: daysAgo(-1) }))).toBe('DATE_IN_FUTURE');
    expect(await code(give({ givenOn: daysAgo(11) }))).toBe(
      'GIVE_BACK_BEFORE_RECEIVED',
    );
    expect(await code(give({ amount: 101, givenOn: daysAgo(5) }))).toBe(
      'GIVE_BACK_BEFORE_RECEIVED',
    );
    const key = randomUUID();
    expect(
      await change(async () => {
        const [a, b] = await Promise.all([
          give({ amount: 120 }, key),
          give({ amount: 120 }, key),
        ]);
        expect(a.data.id).toBe(b.data.id);
      }),
    ).toEqual({ cash: -120, collected: -120, customers: -120, profit: 0 });
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '30.00' });
    expect(told).toHaveBeenCalledTimes(3); // two payments, one give-back
    await agrees(him.id);
  });

  it('two people giving it all back at once: one of them is refused', async () => {
    const him = await shop();
    await pay(him.id, 100);
    const results = await Promise.allSettled(
      [1, 2].map(() => balance.giveBack(him.id, { amount: 100 }, actor)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
  });

  it('a sale and a give-back at once never spend the same pound twice', async () => {
    const { product } = await stock();
    for (let i = 0; i < 4; i++) {
      const him = await shop();
      await pay(him.id, 300);
      await Promise.allSettled([
        sell(him.id, product.id, 1, 300, { payFromBalance: true }),
        balance.giveBack(him.id, { amount: 300 }, actor),
        sell(him.id, product.id, 1, 300, { payFromBalance: true }),
      ]);
      const now = await stand(him.id);
      expect(now.withUs).toBe('0.00');
      expect(['300.00', '600.00']).toContain(now.owes);
      await agrees(him.id);
    }
  });

  it('undoing a give-back brings the balance back, once, for that customer only', async () => {
    const [him, other] = await Promise.all([shop(), shop()]);
    await pay(him.id, 100);
    const made = await balance.giveBack(him.id, { amount: 40 }, actor);
    const undo = (who: string, reason = 'typed twice') =>
      balance.undoGiveBack(who, made.data.id, reason, actor);
    expect(await code(undo(other.id))).toBe('NOT_FOUND');
    expect(await code(undo(him.id, '  '))).toBe('REVERSAL_REASON_REQUIRED');
    expect(await change(() => undo(him.id))).toEqual({
      cash: 40,
      collected: 40,
      customers: 40,
      profit: 0,
    });
    expect(await code(undo(him.id))).toBe('GIVE_BACK_ALREADY_UNDONE');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '100.00' });
    await agrees(him.id);
  });

  it('reversing a down payment already used makes those orders owed again', async () => {
    const { product } = await stock();
    const him = await shop();
    const paid = await pay(him.id, 500);
    const made = await sell(him.id, product.id, 1, 300, {
      payFromBalance: true,
    });
    await payments.reverse(paid.data.id, 'the transfer never came', actor);
    expect(await stand(him.id)).toEqual({ owes: '300.00', withUs: '0.00' });
    expect((await order(made.data.id)).status).toBe('PARTIALLY_PAID');
    const s = await agrees(him.id);
    expect(s.rows.at(-1)).toMatchObject({
      kind: 'REVERSAL',
      amount: '500.00',
      effect: '300.00',
    });
    // Nothing came for it after all, so it can be cancelled, and gives nothing back.
    await sales.cancelOrder(made.data.id, actor);
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
    await agrees(him.id);
  });

  it('a payment partly given back cannot be reversed until that is undone', async () => {
    const him = await shop();
    const paid = await pay(him.id, 500);
    const back = await balance.giveBack(him.id, { amount: 100 }, actor);
    expect(await code(payments.reverse(paid.data.id, 'x', actor))).toBe(
      'PAYMENT_GIVEN_BACK',
    );
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '400.00' });
    await balance.undoGiveBack(him.id, back.data.id, 'mistake', actor);
    await payments.reverse(paid.data.id, 'x', actor);
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
    await agrees(him.id);
  });

  it('goods returned from an order paid from his balance are refunded in cash', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 1000);
    const made = await sell(him.id, product.id, 5, 200, {
      payFromBalance: true,
    });
    const line = await prisma.saleItem.findFirstOrThrow({
      where: { saleOrderId: made.data.id },
    });
    expect(
      await change(() =>
        returns.create(
          {
            saleOrderId: made.data.id,
            reason: 'two too many',
            items: [{ saleItemId: line.id, qty: 2 }],
          },
          actor,
        ),
      ),
    ).toMatchObject({ cash: -400, collected: -400, customers: 0 });
    expect(await code(sales.cancelOrder(made.data.id, actor))).toBe(
      'ORDER_PARTLY_RETURNED',
    );
    await agrees(him.id);
  });

  it('several payments and piastres add up exactly', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 0.1, { receivedOn: daysAgo(3) });
    await pay(him.id, 0.2, { receivedOn: daysAgo(2) });
    const made = await sell(him.id, product.id, 1, 0.3, {
      payFromBalance: true,
    });
    expect(made.data).toMatchObject({ status: 'PAID', fromBalance: '0.30' });
    expect((await order(made.data.id)).status).toBe('PAID');
    expect(await stand(him.id)).toEqual({ owes: '0.00', withUs: '0.00' });
    await agrees(him.id);
  });

  it('an order dated before the money came is paid on the day the money came', async () => {
    const { product } = await stock();
    const him = await shop();
    await pay(him.id, 300, { receivedOn: daysAgo(2) });
    await sell(him.id, product.id, 1, 300, {
      orderedOn: daysAgo(8),
      payFromBalance: true,
    });
    const s = await agrees(him.id);
    expect(s.rows.map((r) => [r.kind, r.date])).toEqual([
      ['SALE', daysAgo(8)],
      ['PAYMENT', daysAgo(2)],
      ['BALANCE_USED', daysAgo(2)],
    ]);
  });

  it('branches: one balance pays any of them, and each statement still adds up', async () => {
    const { product } = await stock();
    const him = await shop();
    const [x, y] = await Promise.all(
      ['Giza', 'Tanta'].map((name) =>
        prisma.customerBranch.create({
          data: { customerId: him.id, name: `${name} ${randomUUID()}` },
        }),
      ),
    );
    await sell(him.id, product.id, 1, 300, {
      branchId: x.id,
      orderedOn: daysAgo(4),
    });
    // For Tanta, which owes nothing yet: Giza's old debt is paid, the rest kept.
    const paid = await pay(him.id, 1000, {
      branchId: y.id,
      receivedOn: daysAgo(3),
    });
    expect(paid.data.kept).toBe('700.00');
    await sell(him.id, product.id, 1, 900, {
      branchId: y.id,
      payFromBalance: true,
    });
    expect(await stand(him.id)).toEqual({ owes: '200.00', withUs: '0.00' });
    await agrees(him.id);
    const source = await loadStatementSource(prisma, him.id);
    const of = (id: string) =>
      buildStatement(
        { id: him.id, displayName: 'x', phone: null },
        narrowToBranch(source, id),
      );
    expect(of(x.id).closingBalance).toBe('0.00');
    const tanta = of(y.id);
    expect(tanta.closingBalance).toBe('200.00');
    expect(tanta.closingWithUs).toBeNull();
    expect(tanta.rows.map((r) => r.kind)).toEqual(['SALE', 'BALANCE_USED']);
  });

  it('the Payments list and the page say what is still his', async () => {
    const { product } = await stock();
    const him = await shop();
    const paid = await pay(him.id, 500, { note: 'deposit' });
    await sell(him.id, product.id, 1, 300, { payFromBalance: true });
    await balance.giveBack(him.id, { amount: 50 }, actor);
    const row = (await payments.findAll({ customerId: him.id })).data[0];
    expect(row).toMatchObject({ left: '150.00', note: 'deposit' });
    expect(row.allocations[0].appliedOn).toBe(businessToday());
    expect((await payments.findById(paid.data.id)).data.left).toBe('150.00');
    expect((await balance.view(him.id)).data).toMatchObject({
      balance: '150.00',
      downPayments: [{ used: '300.00', givenBack: '50.00', left: '150.00' }],
      givenBack: [{ amount: '50.00', status: 'RECORDED' }],
    });
    expect(await code(balance.view(randomUUID()))).toBe('NOT_FOUND');
    expect(await code(balance.view('nonsense'))).toBe('NOT_FOUND');
  });
});
