import { readFileSync } from 'fs';
import { join } from 'path';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { Prisma } from '@prisma/client';
import type {
  ShopReturnCondition,
  ShopReturnLine,
} from '../../shared-contract/shop';
import { AnalyticsService } from '../analytics/analytics.service';
import { SettlementsService } from '../settlements/settlements.service';
import { codeOf, dbSuite, shopWorld } from './shop-world.for-spec';

/**
 * Return, on a finished shop order (BUSINESS_LOGIC §24, owner 2026-12-27: "it
 * should be delivered normally then refund is an extra step return that can
 * happen to any finished order"), against a real Postgres.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-return.db
 */
dbSuite('Return on a finished shop order (Postgres)', () => {
  const w = shopWorld();
  const { prisma, office } = w;
  beforeAll(w.open);
  afterAll(w.close);
  beforeEach(() => {
    w.send.mockClear();
    w.logged.mockClear();
  });

  type Units = Partial<Record<ShopReturnCondition, number>>;
  /** What came back per line of the order, in order. */
  const linesOf = async (id: string, per: Units[]) => {
    const sale = await w.saleOf(id);
    return per.flatMap((units, i): ShopReturnLine[] =>
      Object.entries(units).map(([condition, qty]) => ({
        saleItemId: sale.items[i].id,
        qty,
        condition: condition as ShopReturnCondition,
      })),
    );
  };
  /** Quoted, sent back and pressed, as the page does it. */
  const giveBack = async (
    id: string,
    per: Units[],
    over: Record<string, unknown> = {},
  ) => {
    const lines = await linesOf(id, per);
    const giveFeeBack = (over.giveFeeBack as boolean | undefined) ?? false;
    const quote = await office.returnQuote(id, { lines, giveFeeBack });
    return office.return(
      id,
      {
        version: await w.version(id),
        reason: 'Did not fit',
        lines,
        giveFeeBack,
        refunded: true,
        refundEgp: quote.totalEgp,
        ...over,
      },
      w.ids.partner,
      '',
    );
  };
  /** Everything a return may write, to see that a refused one wrote nothing. */
  const books = async (id: string) => {
    const [o, sale] = [await w.row(id), await w.saleOf(id)];
    return JSON.stringify({
      status: o.status,
      version: o.version,
      reason: o.reason,
      events: o.events.length,
      sale: [sale.status, sale.outstanding, sale.returns.length],
      fees: await w.fees(id),
      shelf: await Promise.all(sale.items.map((i) => w.shelf(i.productId))),
    });
  };
  const refundsPaid = async (id: string) =>
    (
      await prisma.financialTransaction.findMany({
        where: {
          type: 'REFUND_PAID',
          relatedId: { in: (await w.saleOf(id)).returns.map((r) => r.id) },
        },
      })
    ).reduce((n, r) => n + Number(r.amount), 0);

  // ── What it does ────────────────────────────────────────────────────

  it.each(['COD', 'INSTAPAY'] as const)(
    'all of a delivered order (%s), good: returned, the units sellable again, the goods refunded and the fee kept',
    async (method) => {
      const id = await w.orderAt(method, 'DELIVERED', {
        lines: [{ qty: 3, stock: 5 }],
      });
      const { items } = await w.saleOf(id);
      expect(await w.shelf(items[0].productId)).toBe(2);
      const { whatsappText } = await giveBack(id, [{ GOOD: 3 }]);
      const sale = await w.saleOf(id);
      expect((await w.row(id)).status).toBe('RETURNED');
      expect([sale.status, Number(sale.outstanding)]).toEqual(['RETURNED', 0]);
      expect(await w.shelf(items[0].productId)).toBe(5);
      expect(await refundsPaid(id)).toBe(300);
      expect(await w.fees(id)).toEqual(['INFLOW 75']);

      const buyer = await w.buyerSees(id);
      expect(buyer.returnedAs).toBe('RETURNED');
      expect(buyer.cameBack).toEqual({
        lines: [expect.objectContaining({ qty: 3 })],
        sentBackEgp: '300.00',
        feeSentBack: false,
      });
      expect(whatsappText).toContain('300.00 EGP back to you.');
      expect(whatsappText).not.toMatch(/accepted|delivery fee/);
      expect((await w.seen(id)).returnable).toBeNull();
    },
  );

  it('part of it: stays delivered, says what came back, and the rest can come back later', async () => {
    const id = await w.orderAt('INSTAPAY', 'DELIVERED', {
      lines: [
        { qty: 2, price: 100 },
        { qty: 1, price: 250 },
      ],
    });
    const { whatsappText, order } = await giveBack(id, [{ GOOD: 1 }]);
    expect(order.status).toBe('DELIVERED');
    expect(order.reason).toBeNull();
    expect(whatsappText).toContain('× 1. We sent 100.00 EGP back to you.');
    expect(whatsappText).not.toContain('Thank you');
    expect(order.returnable!.lines.map((l) => l.out)).toEqual([1, 1]);
    // One delivery on the buyer's page, not two.
    expect(
      (await w.buyerSees(id)).timeline.filter((s) => s.status === 'DELIVERED'),
    ).toHaveLength(1);
    const step = order.history.at(-1)!;
    expect(step).toMatchObject({ status: 'DELIVERED', note: 'Did not fit' });
    expect(order.returns!.find((r) => r.id === step.returnId)).toMatchObject({
      sentBackEgp: '100.00',
      lines: [expect.objectContaining({ qty: 1, condition: 'GOOD' })],
    });

    const rest = await giveBack(id, [{ GOOD: 1 }, { DAMAGED: 1 }], {
      giveFeeBack: true,
    });
    expect(rest.order.status).toBe('RETURNED');
    // This time's money in the message, the whole of it on the page.
    expect(rest.whatsappText).toContain(
      'We sent 425.00 EGP back to you, the delivery fee included.',
    );
    expect(rest.order.cameBack).toMatchObject({
      sentBackEgp: '525.00',
      feeSentBack: true,
    });
    expect(rest.order.history.at(-1)!.money).toBe('FEE_GIVEN_BACK');
  });

  it('a line split over good, damaged and lost: only the good one is ever sellable', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', {
      lines: [{ qty: 3, stock: 3 }],
    });
    const { items } = await w.saleOf(id);
    const { order } = await giveBack(id, [{ GOOD: 1, DAMAGED: 1, LOST: 1 }]);
    expect(order.status).toBe('RETURNED');
    expect(await w.shelf(items[0].productId)).toBe(1);
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId: items[0].productId },
    });
    expect(Number(batch.remainingQty)).toBe(1);
    expect(
      order.returns![0].lines.map((l) => `${l.qty} ${l.condition}`).sort(),
    ).toEqual(['1 DAMAGED', '1 GOOD', '1 LOST']);
    // The buyer is told how many, never in what condition.
    expect(JSON.stringify(await w.buyerSees(id))).not.toMatch(/DAMAGED|LOST/);
    // The cost of the two that are gone stays spent.
    const ret = (await w.saleOf(id)).returns[0];
    expect([Number(ret.refundEgp), Number(ret.cogsReversedEgp)]).toEqual([
      300, 40,
    ]);
  });

  it('InstaPay, still with the courier: all of it at once, never "refused at the door"', async () => {
    const id = await w.orderAt('INSTAPAY', 'SHIPPED', {
      lines: [{ qty: 2 }, { qty: 1 }],
    });
    expect((await w.seen(id)).returnable).toMatchObject({
      whole: true,
      feeEgp: '75.00',
    });
    const before = await books(id);
    for (const part of [[{ GOOD: 2 }], [{ GOOD: 1 }, { GOOD: 1 }]]) {
      expect(await codeOf(giveBack(id, part))).toBe('SHOP_RETURN_WHOLE');
    }
    expect(await books(id)).toBe(before);
    const { order, whatsappText } = await giveBack(id, [
      { GOOD: 2 },
      { DAMAGED: 1 },
    ]);
    expect([order.status, order.returnedAs]).toEqual(['RETURNED', 'RETURNED']);
    expect(whatsappText).not.toMatch(/accepted|delivered/);
  });

  it('InstaPay, lost by the courier: the buyer is told so, and gets everything back', async () => {
    const id = await w.orderAt('INSTAPAY', 'SHIPPED', {
      lines: [{ qty: 2 }],
      email: 'rider@example.com',
    });
    const { order, whatsappText } = await giveBack(id, [{ LOST: 2 }], {
      giveFeeBack: true,
    });
    expect(order.returnedAs).toBe('LOST');
    expect(whatsappText).toContain(
      'The courier lost your order ' +
        order.number +
        ', so it will not reach you. We sent 275.00 EGP back to you, the delivery fee included.',
    );
    expect(w.send.mock.calls.at(-1)![1]).toContain('lost on the way');
    expect(await w.fees(id)).toEqual(['INFLOW 75', 'OUTFLOW 75']);
  });

  it('Arabic says the same in Arabic', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', {
      lines: [{ qty: 2 }],
      locale: 'ar',
    });
    const { whatsappText } = await giveBack(id, [{ GOOD: 1 }], {
      giveFeeBack: true,
    });
    expect(whatsappText).toMatch(
      /عاد إلينا من طلبك SF-\d{7}: سماعة \w+ × 1\. أعدنا إليك 175\.00 جنيه، شاملةً رسوم التوصيل\./,
    );
  });

  // ── What it refuses ─────────────────────────────────────────────────

  it('only a finished order: never one that has not shipped, was refused, cancelled, or already returned', async () => {
    const lines = [
      {
        saleItemId: '11111111-1111-4111-8111-111111111111',
        qty: 1,
        condition: 'GOOD',
      },
    ];
    const press = async (id: string) =>
      codeOf(
        office.return(
          id,
          {
            version: await w.version(id),
            reason: 'Did not fit',
            lines,
            giveFeeBack: false,
            refunded: true,
            refundEgp: '100.00',
          },
          w.ids.partner,
          '',
        ),
      );
    const waiting = await w.placed('COD');
    const paid = await w.orderAt('INSTAPAY', 'READY');
    // Cash still with the courier is "Refused at the door": nothing was paid.
    const cash = await w.orderAt('COD', 'SHIPPED');
    const back = await w.orderAt('COD', 'DELIVERED');
    await giveBack(back, [{ GOOD: 1 }]);
    for (const id of [waiting, paid, cash, back]) {
      expect(await press(id)).toBe('SHOP_ORDER_WRONG_STATUS');
      expect(
        await codeOf(office.returnQuote(id, { lines, giveFeeBack: false })),
      ).toBe('SHOP_ORDER_WRONG_STATUS');
    }
    expect(await codeOf(office.returnQuote('nonsense', {}))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('more than is out, nothing at all, and units of somebody else: refused, and nothing written', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    const other = await w.orderAt('COD', 'DELIVERED');
    const before = await books(id);
    expect(await codeOf(giveBack(id, [{ GOOD: 3 }]))).toBe(
      'RETURN_EXCEEDS_RETURNABLE',
    );
    // Two units, said twice: once good and once damaged.
    expect(await codeOf(giveBack(id, [{ GOOD: 2, DAMAGED: 1 }]))).toBe(
      'RETURN_EXCEEDS_RETURNABLE',
    );
    expect(await codeOf(giveBack(id, []))).toBe('SHOP_RETURN_NOTHING');
    const foreign = await linesOf(other, [{ GOOD: 1 }]);
    expect(
      await codeOf(
        office.returnQuote(id, { lines: foreign, giveFeeBack: false }),
      ),
    ).toBe('SALE_ITEM_NOT_IN_ORDER');
    for (const qty of [0, -1, 1.5, '1', null]) {
      const lines = [{ ...foreign[0], qty }];
      expect(
        await codeOf(office.returnQuote(id, { lines, giveFeeBack: false })),
      ).toBe('VALIDATION_FAILED');
    }
    expect(await books(id)).toBe(before);
  });

  it('the money: not said to be sent, or not the amount shown, is refused and nothing is written', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    const before = await books(id);
    for (const refunded of [undefined, false]) {
      expect(await codeOf(giveBack(id, [{ GOOD: 1 }], { refunded }))).toBe(
        'SHOP_RETURN_SEND_MONEY',
      );
    }
    for (const refundEgp of ['0', '99.99', '200.00', '175.00']) {
      expect(await codeOf(giveBack(id, [{ GOOD: 1 }], { refundEgp }))).toBe(
        'SHOP_REFUND_CHANGED',
      );
    }
    expect(await codeOf(giveBack(id, [{ GOOD: 1 }], { reason: ' ' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(await books(id)).toBe(before);
  });

  it('the fee: given back once, never when it was free or never paid', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 3 }] });
    await giveBack(id, [{ DAMAGED: 1 }], { giveFeeBack: true });
    expect((await w.seen(id)).returnable!.feeEgp).toBeNull();
    const before = await books(id);
    expect(
      await codeOf(giveBack(id, [{ GOOD: 1 }], { giveFeeBack: true })),
    ).toBe('SHOP_FEE_NOT_WITH_US');
    expect(await books(id)).toBe(before);
    await giveBack(id, [{ GOOD: 2 }]);
    expect(await w.fees(id)).toEqual(['INFLOW 75', 'OUTFLOW 75']);

    const free = await w.orderAt('INSTAPAY', 'DELIVERED', { fee: 0 });
    expect((await w.seen(free)).returnable!.feeEgp).toBeNull();
    expect(
      await codeOf(giveBack(free, [{ GOOD: 1 }], { giveFeeBack: true })),
    ).toBe('SHOP_FEE_NOT_WITH_US');
    const { order } = await giveBack(free, [{ GOOD: 1 }]);
    expect(order.cameBack).toMatchObject({
      sentBackEgp: '100.00',
      feeSentBack: false,
    });
  });

  it('its payment was reversed on the Payments page: no money to send back, so it is not said to be', async () => {
    const id = await w.orderAt('COD', 'DELIVERED');
    const [{ paymentId }] = (await w.saleOf(id)).paymentAllocations;
    await w.payments.reverse(
      paymentId,
      'The courier never paid us',
      w.ids.partner,
    );
    const before = await books(id);
    expect(await codeOf(giveBack(id, [{ GOOD: 1 }]))).toBe(
      'SHOP_SALE_STILL_OWES',
    );
    expect(await books(id)).toBe(before);
  });

  it('a failure in the middle leaves the order, the sale, the shelf and the books as they were', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    const before = await books(id);
    const real = w.returns.createWithin.bind(w.returns);
    const spy = jest
      .spyOn(w.returns, 'createWithin')
      .mockImplementation(async (tx, dto, actor) => {
        await real(tx, dto, actor);
        throw new Error('the lights went out');
      });
    await expect(giveBack(id, [{ GOOD: 1 }])).rejects.toThrow('lights');
    spy.mockRestore();
    expect(await books(id)).toBe(before);
    expect(w.logged).not.toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'SaleReturn' }),
    );
    await giveBack(id, [{ GOOD: 1 }]);
    expect(w.logged).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SHOP_RETURN', entityId: id }),
    );
  });

  // ── Twice, and two at once ──────────────────────────────────────────

  const settle = (work: Promise<unknown>[]) => Promise.all(work.map(codeOf));

  it('two partners at once: one return, one refund', async () => {
    for (let i = 0; i < 4; i++) {
      const id = await w.orderAt('INSTAPAY', 'DELIVERED', {
        lines: [{ qty: 2 }],
      });
      const once = {
        version: await w.version(id),
        reason: 'Did not fit',
        lines: await linesOf(id, [{ GOOD: 1 }]),
        giveFeeBack: true,
        refunded: true,
        refundEgp: '175.00',
      };
      const press = () => office.return(id, once, w.ids.partner, '');
      const codes = await settle([press(), press()]);
      expect(codes.sort()).toEqual(['STALE_VERSION', undefined]);
      expect(await refundsPaid(id)).toBe(100);
      expect(await w.fees(id)).toEqual(['INFLOW 75', 'OUTFLOW 75']);
      // Pressed again on the page they still have open.
      expect(await codeOf(press())).toBe('STALE_VERSION');
    }
  });

  it('against a return recorded by hand at the same moment: no unit comes back twice', async () => {
    for (let i = 0; i < 6; i++) {
      const id = await w.orderAt('COD', 'DELIVERED', {
        lines: [{ qty: 2, stock: 2 }],
      });
      const [{ productId }] = (await w.saleOf(id)).items;
      const codes = await settle([
        giveBack(id, [{ GOOD: 2 }]),
        w.returnByHand(id, 1),
      ]);
      expect(codes.filter((c) => c === undefined)).toHaveLength(1);
      const sale = await w.saleOf(id);
      const back = sale.items[0].returnItems.reduce((n, r) => n + +r.qty, 0);
      expect(await w.shelf(productId)).toBe(back);
      expect(back).toBeLessThanOrEqual(2);
      expect((await w.row(id)).status).toBe(
        back === 2 ? 'RETURNED' : 'DELIVERED',
      );
      expect(await refundsPaid(id)).toBe(back * 100);
    }
  });

  // ── With returns recorded by hand ───────────────────────────────────

  it('a return recorded by hand shows on both pages, and is not offered again', async () => {
    const id = await w.orderAt('INSTAPAY', 'DELIVERED', {
      lines: [{ qty: 3 }],
    });
    await w.returnByHand(id, 1, false);
    const office1 = await w.seen(id);
    expect(office1.status).toBe('DELIVERED');
    expect(office1.returns).toEqual([
      expect.objectContaining({
        sentBackEgp: '100.00',
        lines: [expect.objectContaining({ qty: 1, condition: 'DAMAGED' })],
      }),
    ]);
    expect(office1.returnable!.lines.map((l) => l.out)).toEqual([2]);
    expect((await w.buyerSees(id)).cameBack).toMatchObject({
      sentBackEgp: '100.00',
    });
    expect(await codeOf(giveBack(id, [{ GOOD: 3 }]))).toBe(
      'RETURN_EXCEEDS_RETURNABLE',
    );
    const { order } = await giveBack(id, [{ GOOD: 2 }]);
    expect([order.status, order.cameBack!.sentBackEgp]).toEqual([
      'RETURNED',
      '300.00',
    ]);
  });

  it('all of it was returned by hand: Return only closes the order, and can still give the fee back', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    await w.returnByHand(id, 2);
    expect((await w.seen(id)).returnable).toEqual({
      whole: false,
      lines: [],
      feeEgp: '75.00',
    });
    expect(await codeOf(giveBack(id, [{ GOOD: 1 }]))).toBe(
      'ONLY_CONFIRMED_RETURNABLE',
    );
    const { order } = await giveBack(id, [], { giveFeeBack: true });
    expect(order.status).toBe('RETURNED');
    expect(order.cameBack).toMatchObject({
      lines: [expect.objectContaining({ qty: 2 })],
      sentBackEgp: '275.00',
      feeSentBack: true,
    });
    expect((await w.saleOf(id)).returns).toHaveLength(1);
  });

  it('a cash order partly returned before it was delivered: only what the buyer kept and paid for comes back', async () => {
    const id = await w.orderAt('COD', 'SHIPPED', { lines: [{ qty: 3 }] });
    await w.returnByHand(id, 1);
    // Nothing was paid yet, so nothing was sent back for it.
    expect((await w.buyerSees(id)).cameBack).toMatchObject({
      lines: [expect.objectContaining({ qty: 1 })],
      sentBackEgp: '0.00',
    });
    await office.deliver(
      id,
      { version: await w.version(id), cashEgp: '275.00' },
      w.ids.partner,
      '',
    );
    expect(await codeOf(giveBack(id, [{ GOOD: 3 }]))).toBe(
      'RETURN_EXCEEDS_RETURNABLE',
    );
    const { order } = await giveBack(id, [{ GOOD: 2 }]);
    expect(order.status).toBe('RETURNED');
    expect(order.cameBack).toMatchObject({
      lines: [expect.objectContaining({ qty: 3 })],
      sentBackEgp: '200.00',
    });
    expect(await refundsPaid(id)).toBe(200);
  });

  // ── Refused at the door asks the condition too ──────────────────────

  describe('refused at the door: the condition of what came back', () => {
    const refuse = async (id: string, over: Record<string, unknown>) =>
      office.returned(
        id,
        { version: await w.version(id), reason: 'Would not take it', ...over },
        w.ids.partner,
        '',
      );

    it('not owed (faulty, or our mistake): the condition must be said, never assumed good', async () => {
      const id = await w.orderAt('COD', 'SHIPPED', {
        lines: [{ qty: 2, stock: 2 }],
      });
      const [{ productId }] = (await w.saleOf(id)).items;
      const before = await books(id);
      expect(await codeOf(refuse(id, { fee: 'NOT_OWED' }))).toBe(
        'SHOP_CONDITION_REQUIRED',
      );
      // Said for one of the two only.
      expect(
        await codeOf(
          refuse(id, {
            fee: 'NOT_OWED',
            lines: await linesOf(id, [{ DAMAGED: 1 }]),
          }),
        ),
      ).toBe('SHOP_RETURN_WHOLE');
      expect(await books(id)).toBe(before);
      const { order } = await refuse(id, {
        fee: 'NOT_OWED',
        lines: await linesOf(id, [{ DAMAGED: 1, GOOD: 1 }]),
      });
      expect([order.status, order.returnedAs]).toEqual(['RETURNED', 'REFUSED']);
      expect(await w.shelf(productId)).toBe(1);
      expect(order.history.at(-1)).toMatchObject({
        money: 'FEE_NOT_OWED',
        returnId: order.returns![0].id,
      });
    });

    it.each(['PAID', 'NOT_PAID'])(
      '%s: good unless the partner says otherwise',
      async (fee) => {
        const id = await w.orderAt('COD', 'SHIPPED', {
          lines: [{ qty: 2, stock: 2 }],
        });
        const [{ productId }] = (await w.saleOf(id)).items;
        await refuse(id, { fee });
        expect(await w.shelf(productId)).toBe(2);
      },
    );

    it('the courier lost it: no fee was paid, none is asked, and the buyer did not refuse it', async () => {
      const id = await w.orderAt('COD', 'SHIPPED', {
        lines: [{ qty: 1 }, { qty: 2 }],
      });
      const lines = await linesOf(id, [{ LOST: 1 }, { LOST: 2 }]);
      expect(await codeOf(refuse(id, { fee: 'PAID', lines }))).toBe(
        'SHOP_LOST_FEE_PAID',
      );
      // Lost in part only: the rest reached the door, so the fee is asked.
      expect(
        await codeOf(
          refuse(id, { lines: await linesOf(id, [{ LOST: 1 }, { GOOD: 2 }]) }),
        ),
      ).toBe('SHOP_FEE_ANSWER_REQUIRED');
      const { order, whatsappText } = await refuse(id, { lines });
      expect([order.returnedAs, order.refusedFeePaid]).toEqual(['LOST', false]);
      expect(whatsappText).toContain('You have nothing to pay.');
      expect(whatsappText).not.toContain('accepted');
      expect(await w.fees(id)).toEqual([]);
    });

    it('a failure in the middle leaves the parcel with the courier and no fee taken', async () => {
      const id = await w.orderAt('COD', 'SHIPPED');
      const before = await books(id);
      const spy = jest
        .spyOn(w.returns, 'createWithin')
        .mockRejectedValue(new Error('the lights went out'));
      await expect(refuse(id, { fee: 'PAID' })).rejects.toThrow('lights');
      spy.mockRestore();
      expect(await books(id)).toBe(before);
    });
  });

  // ── The figures ─────────────────────────────────────────────────────

  it("today's online sales: a returned order leaves the figure, part of one does not", async () => {
    const now = new Date();
    const before = await office.todaySummary(now);
    const whole = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 3 }] });
    const part = await w.orderAt('INSTAPAY', 'DELIVERED', {
      lines: [{ qty: 2 }],
    });
    const since = async () => {
      const s = await office.todaySummary(now);
      return [
        Number(s.todaySalesEgp) - Number(before.todaySalesEgp),
        s.todaySalesCount - before.todaySalesCount,
      ];
    };
    expect(await since()).toEqual([500, 2]);
    await giveBack(part, [{ GOOD: 1 }]);
    expect(await since()).toEqual([500, 2]);
    await giveBack(whole, [{ GOOD: 3 }], { giveFeeBack: true });
    expect(await since()).toEqual([200, 1]);
  });

  it('the books: what came in less what went back is what the buyer is left having paid', async () => {
    const id = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 3 }] });
    await giveBack(id, [{ GOOD: 1 }], { giveFeeBack: true });
    const sale = await w.saleOf(id);
    const rows = await prisma.financialTransaction.findMany({
      where: {
        OR: [
          { relatedType: 'SHOP_ORDER', relatedId: id },
          { relatedId: { in: sale.returns.map((r) => r.id) } },
          {
            relatedId: { in: sale.paymentAllocations.map((a) => a.paymentId) },
          },
        ],
      },
    });
    const net = (types: string[]) =>
      rows
        .filter((r) => types.includes(r.type))
        .reduce(
          (n, r) => n + (r.direction === 'INFLOW' ? 1 : -1) * Number(r.amount),
          0,
        );
    // Cash: 375 came in, 175 went back. Other income: the fee is back to nothing.
    expect(net(['PAYMENT_RECEIVED', 'REFUND_PAID', 'DELIVERY_FEE'])).toBe(200);
    expect(net(['DELIVERY_FEE'])).toBe(0);
    expect(Number(sale.outstanding)).toBe(0);
  });

  it('what it leaves behind passes scripts/check-data.sh, which sees each thing it must never leave', async () => {
    const script = readFileSync(
      join(__dirname, '../../../../../scripts/check-data.sh'),
      'utf8',
    );
    const check = (n: string) => {
      const from = script.indexOf(`SELECT ${n}, '`);
      expect(from).toBeGreaterThan(0);
      const rest = script.slice(from);
      const sql = rest
        .slice(0, rest.search(/\n( {2}--|SQL| {2}UNION ALL)/))
        .replace(/^SELECT [\d.]+, '[^']*',/, 'SELECT');
      return async (id: string) => {
        // Asked of this one order: the database holds other suites' too.
        const one = sql.replace(
          'FROM shop_orders o',
          `FROM (SELECT * FROM shop_orders WHERE id = '${id}'::uuid) o`,
        );
        expect(one).not.toBe(sql);
        const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>(
          Prisma.sql`${Prisma.raw(one)}`,
        );
        return Number(count);
      };
    };
    const all = ['40.31', '40.32', '40.33', '40.4', '40.5'];

    const whole = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    await giveBack(whole, [{ GOOD: 1, LOST: 1 }], { giveFeeBack: true });
    const part = await w.orderAt('COD', 'DELIVERED', { lines: [{ qty: 2 }] });
    await giveBack(part, [{ DAMAGED: 1 }], { giveFeeBack: true });
    const lost = await w.orderAt('INSTAPAY', 'SHIPPED');
    await giveBack(lost, [{ LOST: 1 }], { giveFeeBack: true });
    for (const id of [whole, part, lost]) {
      for (const n of all) expect([n, await check(n)(id)]).toEqual([n, 0]);
    }

    // Broken on purpose, one at a time, and mended again.
    await prisma.saleOrder.update({
      where: { id: (await w.saleOf(lost)).id },
      data: { status: 'PAID' },
    });
    expect(await check('40.31')(lost)).toBe(1);
    await prisma.saleOrder.update({
      where: { id: (await w.saleOf(lost)).id },
      data: { status: 'RETURNED' },
    });

    const taken = await prisma.financialTransaction.findFirstOrThrow({
      where: { relatedType: 'SHOP_ORDER', relatedId: part, reversalOfId: null },
    });
    const { id: _id, createdAt: _at, day: _day, ...copy } = taken;
    const twice = await prisma.financialTransaction.create({
      data: { ...copy, direction: 'OUTFLOW', reversalOfId: taken.id },
    });
    expect(await check('40.32')(part)).toBe(1);
    await prisma.financialTransaction.delete({ where: { id: twice.id } });

    const [refund] = (await w.saleOf(part)).returns;
    await prisma.saleReturn.update({
      where: { id: refund.id },
      data: { refundEgp: 201 },
    });
    expect(await check('40.33')(part)).toBe(1);
    await prisma.saleReturn.update({
      where: { id: refund.id },
      data: { refundEgp: refund.refundEgp },
    });
  });

  // ── Profit (§5: what was damaged or lost, its cost stays spent) ──────

  /** One question, every page that answers it. Units cost 40. */
  const profitEverywhere = async () => {
    const db = prisma as never;
    const analytics = new AnalyticsService(db);
    const { data: kpis } = await analytics.getDashboardKPIs();
    const { data: pl } = await analytics.getProfitAndLoss();
    const { data: cycles } = await analytics.getCycleProfitability();
    const cycle = cycles.find((c) => c.cycleId === w.ids.cycle)!;
    const settled = await new SettlementsService(db, null as never).project(
      w.ids.cycle,
    );
    return {
      dashboard: Number(kpis.netProfit),
      collected: Number(kpis.profitOnCollectedEgp),
      profitAndLoss: Number(pl.netProfitEgp),
      cycle: Number(cycle.totalCost),
      settlement: Number(settled!.pnl.cogs),
    };
  };

  it.each([
    ['all at once', [{ GOOD: 1, DAMAGED: 1, LOST: 1 }]],
    ['in two goes', [{ GOOD: 1, DAMAGED: 1 }, { LOST: 1 }]],
  ] as [string, Units[]][])(
    'an order that all came back, %s: the damaged and the lost one stay a cost on every page',
    async (_when, goes) => {
      await prisma.cycleParticipant.upsert({
        where: {
          cycleId_partnerUserId: {
            cycleId: w.ids.cycle,
            partnerUserId: w.ids.partner,
          },
        },
        update: {},
        create: {
          cycleId: w.ids.cycle,
          partnerUserId: w.ids.partner,
          participantType: 'CORE_PARTNER',
          contributionAmount: 1000,
        },
      });
      const before = await profitEverywhere();
      // No delivery fee: only the goods move the profit.
      const id = await w.orderAt('COD', 'DELIVERED', {
        fee: 0,
        lines: [{ qty: 3 }],
      });
      for (const units of goes) await giveBack(id, [units]);
      expect((await w.saleOf(id)).status).toBe('RETURNED');
      const after = await profitEverywhere();
      const moved = Object.fromEntries(
        Object.entries(after).map(([k, v]) => [
          k,
          Math.round((v - before[k as keyof typeof before]) * 100) / 100,
        ]),
      );
      expect(moved).toEqual({
        dashboard: -80,
        collected: -80,
        profitAndLoss: -80,
        cycle: 80,
        settlement: 80,
      });
    },
  );
});
