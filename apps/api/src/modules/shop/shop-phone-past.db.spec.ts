import { randomUUID } from 'crypto';
import {
  SHOP_MAX_WAITING,
  SHOP_NO_CASH_REFUSALS,
} from '../../shared-contract/shop';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';
import {
  codeOf,
  DAY,
  dbSuite,
  newPhone,
  shopWorld,
} from './shop-world.for-spec';

/**
 * What a phone did before, and what checkout refuses it for (BUSINESS_LOGIC
 * §24, 2026-12-27): too many orders waiting, and cash after two refusals at the
 * door.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-phone-past.db
 */
dbSuite('What a phone did before (Postgres)', () => {
  const w = shopWorld();
  const { prisma, orders, office } = w;
  let onSale: string;

  beforeAll(async () => {
    await w.open();
    await seedShopSettings(prisma);
    onSale = await w.product(500);
    await prisma.product.update({
      where: { id: onSale },
      data: {
        publishedOnWebsite: true,
        prices: {
          create: {
            channel: 'B2C',
            currency: 'EGP',
            amount: 100,
            effectiveFrom: new Date(Date.now() - DAY),
          },
        },
      },
    });
  });
  afterAll(async () => {
    // The site's e2e counts the seeded catalogue.
    await prisma.product.update({
      where: { id: onSale },
      data: { publishedOnWebsite: false },
    });
    await w.close();
  });

  const checkout = (phone: string, over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    locale: 'en',
    buyer: { name: 'Rider', phone },
    address: { governorate: 'CAI', city: 'Nasr City', line: '12 Test St' },
    paymentMethod: 'COD',
    lines: [{ productId: onSale, qty: 1 }],
    ...over,
  });
  const buy = (phone: string, over: Record<string, unknown> = {}) =>
    orders.place(checkout(phone, over), '');
  const instapay = { paymentMethod: 'INSTAPAY' };
  const past = async (id: string) => (await w.seen(id)).phonePast!;
  const none = {
    delivered: 0,
    refused: 0,
    excused: 0,
    returned: 0,
    cancelled: 0,
    expired: 0,
    open: 0,
    noCash: false,
  };

  type Refusal = {
    fee?: 'PAID' | 'NOT_OWED' | 'NOT_PAID';
    condition?: 'GOOD' | 'DAMAGED' | 'LOST';
    delivery?: number;
    daysAgo?: number;
  };
  /** A cash order of this phone its buyer turned away at the door. */
  async function refused(phone: string, how: Refusal = {}) {
    const id = await w.orderAt('COD', 'SHIPPED', { phone, fee: how.delivery });
    const { items } = await w.saleOf(id);
    await office.returned(
      id,
      {
        version: await w.version(id),
        reason: 'Would not take it',
        fee: 'fee' in how ? how.fee : 'NOT_PAID',
        lines: items.map((i) => ({
          saleItemId: i.id,
          qty: Number(i.quantity),
          condition: how.condition ?? 'GOOD',
        })),
      },
      w.ids.partner,
      '',
    );
    if (how.daysAgo) {
      await prisma.shopOrderEvent.updateMany({
        where: { shopOrderId: id, status: 'RETURNED' },
        data: { at: new Date(Date.now() - how.daysAgo * DAY) },
      });
    }
    return id;
  }
  const end = (id: string, status: 'CANCELLED' | 'EXPIRED') =>
    prisma.shopOrder.update({ where: { id }, data: { status } });

  // ── What the office is shown ────────────────────────────────────────

  it('counts every other order of the phone once, as what it came to, and leaves this one out', async () => {
    const phone = newPhone();
    const id = await w.placed('COD', { phone });
    expect(await past(id)).toEqual(none);

    await w.orderAt('COD', 'DELIVERED', { phone });
    await w.orderAt('COD', 'DELIVERED', { phone });
    await refused(phone);
    await refused(phone, { fee: 'NOT_OWED' });
    const back = await w.orderAt('COD', 'DELIVERED', { phone });
    const quote = {
      lines: (await w.saleOf(back)).items.map((i) => ({
        saleItemId: i.id,
        qty: 1,
        condition: 'GOOD',
      })),
      giveFeeBack: false,
    };
    await office.return(
      back,
      {
        ...quote,
        version: await w.version(back),
        reason: 'Did not fit',
        refunded: true,
        refundEgp: (await office.returnQuote(back, quote)).totalEgp,
      },
      w.ids.partner,
      '',
    );
    await end(await w.placed('COD', { phone }), 'CANCELLED');
    await end(await w.placed('INSTAPAY', { phone }), 'EXPIRED');
    await w.orderAt('INSTAPAY', 'SHIPPED', { phone });
    // Somebody else's.
    await refused(newPhone());

    expect(await past(id)).toEqual({
      delivered: 2,
      refused: 1,
      excused: 1,
      returned: 1,
      cancelled: 1,
      expired: 1,
      open: 1,
      noCash: false,
    });
    // Seen from the one brought back: it is not its own past, and this one is.
    expect(await past(back)).toMatchObject({ returned: 0, open: 2 });
  });

  it('the list says the same for every row, two of one phone beside another', async () => {
    const phone = newPhone();
    const first = await refused(phone);
    const second = await w.placed('COD', { phone });
    const { data } = await office.list({ search: phone }, '');
    const of = (id: string) => data.find((o) => o.id === id)!.phonePast;
    expect(of(first)).toEqual({ ...none, open: 1 });
    expect(of(second)).toEqual({ ...none, refused: 1 });
    expect(of(second)).toEqual(await past(second));
  });

  it('a button answers with it too, so the page does not lose it', async () => {
    const phone = newPhone();
    await refused(phone);
    const id = await w.placed('COD', { phone });
    expect((await w.press(id, 'confirm')).order.phonePast).toEqual({
      ...none,
      refused: 1,
    });
  });

  it('is never told to the buyer', async () => {
    const phone = newPhone();
    await refused(phone);
    const { order } = await buy(phone);
    expect(JSON.stringify(order)).not.toMatch(/phonePast|noCash|"refused"/);
    const id = (
      await prisma.shopOrder.findUniqueOrThrow({
        where: { number: order.number },
      })
    ).id;
    expect(JSON.stringify(await w.buyerSees(id))).not.toMatch(
      /phonePast|noCash|"refused"/,
    );
  });

  it.each<[string, Refusal, 'refused' | 'excused']>([
    ['would not pay the fee', { fee: 'NOT_PAID' }, 'refused'],
    ['paid the fee and refused', { fee: 'PAID' }, 'refused'],
    ['came back damaged', { fee: 'PAID', condition: 'DAMAGED' }, 'refused'],
    ['faulty, or our mistake', { fee: 'NOT_OWED' }, 'excused'],
    ['lost by the courier', { fee: undefined, condition: 'LOST' }, 'excused'],
    ['free delivery', { fee: undefined, delivery: 0 }, 'refused'],
    ['free, and faulty', { fee: 'NOT_OWED', delivery: 0 }, 'excused'],
  ])(
    '%s: held against the buyer only when it was theirs',
    async (_, how, kind) => {
      const phone = newPhone();
      await refused(phone, how);
      const id = await w.placed('COD', { phone });
      expect(await past(id)).toEqual({ ...none, [kind]: 1 });
    },
  );

  it('part of it lost by the courier is not held against the buyer', async () => {
    const phone = newPhone();
    const id = await w.orderAt('COD', 'SHIPPED', {
      phone,
      lines: [{ qty: 1 }, { qty: 1 }],
    });
    const { items } = await w.saleOf(id);
    await office.returned(
      id,
      {
        version: await w.version(id),
        reason: 'One box was missing',
        fee: 'NOT_PAID',
        lines: items.map((i, n) => ({
          saleItemId: i.id,
          qty: 1,
          condition: n ? 'LOST' : 'GOOD',
        })),
      },
      w.ids.partner,
      '',
    );
    const next = await w.placed('COD', { phone });
    expect(await past(next)).toEqual({ ...none, excused: 1 });
  });

  it('a refusal from before the office was asked why is not held against anybody', async () => {
    const phone = newPhone();
    const id = await refused(phone);
    await prisma.shopOrderEvent.updateMany({
      where: { shopOrderId: id, status: 'RETURNED' },
      data: { note: 'Would not take it' },
    });
    expect(await past(await w.placed('COD', { phone }))).toEqual({
      ...none,
      excused: 1,
    });
  });

  // ── Too many waiting ────────────────────────────────────────────────

  it('three may wait at a time, to pay or to confirm; the fourth is refused and nothing of it is written', async () => {
    const phone = newPhone();
    await buy(phone);
    await buy(phone, instapay);
    await buy(phone);
    const before = await prisma.shopOrder.count({
      where: { buyerPhone: phone },
    });
    const held = () =>
      prisma.inventoryReservation.count({
        where: { batch: { productId: onSale }, status: 'ACTIVE' },
      });
    const holds = await held();
    for (const over of [{}, instapay]) {
      await expect(buy(phone, over)).rejects.toMatchObject({
        response: {
          code: 'SHOP_TOO_MANY_WAITING',
          params: { max: SHOP_MAX_WAITING },
        },
      });
    }
    expect(await prisma.shopOrder.count({ where: { buyerPhone: phone } })).toBe(
      before,
    );
    expect(await held()).toBe(holds);
    // Another buyer is not in the way.
    expect((await buy(newPhone())).created).toBe(true);
  });

  it.each(['CONFIRMED', 'CANCELLED', 'EXPIRED', 'PAYMENT_SUBMITTED'] as const)(
    'one that is %s waits for the buyer no more, and another may be placed',
    async (status) => {
      const phone = newPhone();
      const [first] = [
        await w.placed('COD', { phone }),
        await w.placed('COD', { phone }),
        await w.placed('COD', { phone }),
      ];
      expect(await codeOf(buy(phone))).toBe('SHOP_TOO_MANY_WAITING');
      await prisma.shopOrder.update({ where: { id: first }, data: { status } });
      expect((await buy(phone)).created).toBe(true);
    },
  );

  it('an unpaid order whose time ran out makes room by itself', async () => {
    const phone = newPhone();
    await w.placed('INSTAPAY', { phone, minutesAgo: 21 });
    await w.placed('INSTAPAY', { phone, minutesAgo: 21 });
    await w.placed('INSTAPAY', { phone, minutesAgo: 21 });
    expect((await buy(phone)).created).toBe(true);
  });

  it('however the number is typed, it is the same phone', async () => {
    const phone = newPhone();
    await buy(phone);
    await buy(`+20 ${phone.slice(1)}`);
    await buy(`0020${phone.slice(1)}`);
    expect(await codeOf(buy(`+2${phone}`))).toBe('SHOP_TOO_MANY_WAITING');
  });

  it('eight at the same moment, over and over: never more than three', async () => {
    for (let round = 0; round < 5; round++) {
      const phone = newPhone();
      const codes = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          codeOf(buy(phone, i % 2 ? instapay : {})),
        ),
      );
      expect(codes.filter((c) => c === undefined)).toHaveLength(3);
      expect(codes.filter((c) => c === 'SHOP_TOO_MANY_WAITING')).toHaveLength(
        5,
      );
      expect(
        await prisma.shopOrder.count({ where: { buyerPhone: phone } }),
      ).toBe(3);
    }
  });

  it('the third one asked for again, once or twice at the same moment, is still their order', async () => {
    const phone = newPhone();
    await buy(phone);
    await buy(phone);
    const third = checkout(phone);
    const both = await Promise.all([
      orders.place(third, ''),
      orders.place(third, ''),
    ]);
    expect(both.map((x) => x.created).sort()).toEqual([false, true]);
    const again = await orders.place(third, '');
    expect(again.created).toBe(false);
    expect(again.order.number).toBe(both[0].order.number);
    expect(await codeOf(buy(phone))).toBe('SHOP_TOO_MANY_WAITING');
  });

  // ── Cash after refusals ─────────────────────────────────────────────

  it('two refusals and cash is not offered, told without the reason; InstaPay still is', async () => {
    const phone = newPhone();
    await refused(phone);
    // One is a warning to the office, and nothing to the buyer.
    const { order } = await buy(phone);
    await end(
      (
        await prisma.shopOrder.findUniqueOrThrow({
          where: { number: order.number },
        })
      ).id,
      'CANCELLED',
    );
    const second = await refused(phone);

    const no = await buy(phone).then(
      () => null,
      (e: { response: Record<string, unknown> }) => e.response,
    );
    expect(no).toMatchObject({ code: 'COD_NOT_FOR_THIS_ORDER' });
    expect(JSON.stringify(no)).not.toMatch(/refus|return|before|\d/i);
    expect((await buy(phone, instapay)).created).toBe(true);
    // The office sees why, on that very order too.
    expect((await past(second)).noCash).toBe(true);
  });

  it('only real refusals count, and only of the last twelve months', async () => {
    const phone = newPhone();
    await refused(phone);
    await refused(phone, { fee: 'NOT_OWED' });
    await refused(phone, { fee: undefined, condition: 'LOST' });
    await refused(phone, { daysAgo: 367 });
    await w.orderAt('COD', 'DELIVERED', { phone });
    await end(await w.placed('COD', { phone }), 'CANCELLED');
    expect((await buy(phone)).created).toBe(true);
    // The old one is still shown to the office, though it counts for nothing here.
    const id = await w.placed('COD', { phone });
    expect(await past(id)).toMatchObject({ refused: 2, noCash: false });

    await refused(phone, { daysAgo: 360 });
    expect(await codeOf(buy(phone))).toBe('COD_NOT_FOR_THIS_ORDER');
    expect(SHOP_NO_CASH_REFUSALS).toBe(2);
  });

  it('a cash order placed before the second refusal comes back when asked for again', async () => {
    const phone = newPhone();
    await refused(phone);
    const body = checkout(phone);
    const { order } = await orders.place(body, '');
    await refused(phone);
    const again = await orders.place(body, '');
    expect([again.created, again.order.number]).toEqual([false, order.number]);
    expect(await codeOf(buy(phone))).toBe('COD_NOT_FOR_THIS_ORDER');
  });

  it('a corrected phone takes its orders with it', async () => {
    const [wrong, right] = [newPhone(), newPhone()];
    await refused(right);
    const id = await w.placed('COD', { phone: wrong });
    expect(await past(id)).toEqual(none);
    const o = await w.row(id);
    const { order } = await w.details.edit(
      id,
      {
        version: o.version,
        name: o.buyerName,
        phone: right,
        city: o.city,
        line: o.addressLine,
      },
      w.ids.partner,
      '',
    );
    expect(order.phonePast).toEqual({ ...none, refused: 1 });
  });
});
