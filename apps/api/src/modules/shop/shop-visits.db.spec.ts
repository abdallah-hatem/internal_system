import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import {
  SHOP_VISIT_EVENT_CAP,
  type ShopVisitBatch,
} from '../../shared-contract/shop-stats';
import { ShopVisitsService } from './shop-visits.service';

/**
 * Counting visits (BUSINESS_LOGIC §25) against a real Postgres: what is kept, what never is, whatever a page sends.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-visits.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PHONE_UA =
  'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const LAPTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

suite('counting visits to the store (Postgres)', () => {
  let prisma: PrismaClient;
  let visits: ShopVisitsService;
  const made: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const rack = { id: '', slug: '' };
  const gloves = { id: '', slug: '' };
  let category = '';

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    visits = new ShopVisitsService(prisma as unknown as PrismaService);
    category = (
      await prisma.category.create({ data: { name: `Luggage ${tag}` } })
    ).slug!;
    const product = async (name: string, price: string) => {
      const p = await prisma.product.create({
        data: {
          name: `${name} ${tag}`,
          sku: `VIS-${randomUUID().slice(0, 8)}`,
          publishedOnWebsite: true,
          prices: {
            create: {
              channel: 'B2C',
              currency: 'EGP',
              amount: price,
              effectiveFrom: new Date('2026-01-01'),
            },
          },
        },
      });
      return { id: p.id, slug: p.slug! };
    };
    Object.assign(rack, await product('Rack', '1250.50'));
    Object.assign(gloves, await product('Gloves', '300'));
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    // Its own rows only.
    await prisma.shopVisit.deleteMany({ where: { id: { in: made } } });
    await prisma.$disconnect();
  });

  type Sent = ShopVisitBatch['events'][number];
  type Loose = Record<string, unknown>;
  const visitId = () => {
    const id = randomUUID();
    made.push(id);
    return id;
  };
  /** An event as the store sends it: `ago` in minutes here, to be read. */
  const ev = (name: string, minutesAgo: number, rest: Loose = {}): Sent =>
    ({ id: randomUUID(), ago: minutesAgo * MINUTE, name, ...rest }) as Sent;
  const send = (
    visit: string,
    events: unknown[],
    over: Loose = {},
    ua: string | undefined = PHONE_UA,
    place?: { country: string | null; city: string | null },
  ) =>
    visits.receive(
      {
        visitor: randomUUID(),
        visit,
        language: 'ar',
        theme: 'dark',
        events,
        ...over,
      },
      ua,
      place,
    );
  const read = (id: string) =>
    prisma.shopVisit.findUniqueOrThrow({
      where: { id },
      include: { events: { orderBy: [{ at: 'asc' }, { seq: 'asc' }] } },
    });
  const minutesBetween = (a: Date, b: Date) =>
    Math.round((b.getTime() - a.getTime()) / MINUTE);
  const one = (qty = 1) => [{ product: rack.id, qty }];

  it('keeps where it was as it was first said, and an order that comes first does not hide it', async () => {
    const cairo = { country: 'EG', city: 'Cairo' };
    const id = visitId();
    await send(id, [ev('page', 3, { page: '/' })], {}, PHONE_UA);
    expect(await read(id)).toMatchObject({ country: null, city: null });
    await send(id, [ev('page', 2, { page: '/cart' })], {}, PHONE_UA, cairo);
    // Moved from home to the street half way: still one visit, in one place, never half of each.
    await send(id, [ev('page', 1, { page: '/' })], {}, PHONE_UA, {
      country: 'SA',
      city: null,
    });
    await send(id, [ev('page', 0, { page: '/' })]);
    expect(await read(id)).toMatchObject(cairo);

    const bought = visitId();
    await visits.ordered(
      bought,
      { paymentMethod: 'COD', totalEgp: '100.00', lines: [] },
      { language: 'en', userAgent: PHONE_UA },
    );
    await send(bought, [ev('page', 1, { page: '/' })], {}, PHONE_UA, cairo);
    expect(await read(bought)).toMatchObject({ ...cairo, orders: 1 });
  });

  it('keeps a visit: how it came, how far it got, and what was in the cart at our own prices', async () => {
    const id = visitId();
    const visitor = randomUUID();
    const { counted } = await send(
      id,
      [
        ev('page', 10, { page: '/' }),
        ev('look', 9, { page: '/', ms: 42_000 }),
        ev('page', 9, { page: '/p', slug: rack.slug }),
        ev('add', 8, { product: rack.id, qty: 2, lines: one(2) }),
        ev('page', 7, { page: '/checkout' }),
        ev('checkout', 7, { lines: one(2) }),
        ev('wrong', 6, { fields: ['phone', 'city'] }),
      ],
      {
        visitor,
        language: 'en',
        theme: 'light',
        from: {
          host: 'https://l.facebook.com/l.php?u=x',
          campaign: 'Winter Sale',
        },
      },
    );
    expect(counted).toBe(7);
    const v = await read(id);
    expect(v).toMatchObject({
      visitorId: visitor,
      language: 'en',
      theme: 'light',
      device: 'phone',
      browser: 'Chrome',
      referrer: 'facebook.com',
      utmSource: null,
      utmCampaign: 'winter sale',
      firstPage: '/',
      step: 3,
      orders: 0,
      lastStop: 'fields:phone,city',
      cart: [{ productId: rack.id, qty: 2, priceEgp: '1250.50' }],
    });
    expect(v.cartValue.toFixed(2)).toBe('2501.00');
    expect(minutesBetween(v.startedAt, v.lastAt)).toBe(4);
    expect(v.events[1].ms).toBe(42_000);
    expect(v.events[2].productId).toBe(rack.id);
  });

  it('the same call twice, and two at once, is one', async () => {
    const id = visitId();
    const events = [ev('page', 2, { page: '/cart' }), ev('details', 1)];
    const answers = await Promise.all([
      send(id, events),
      send(id, events),
      send(id, events),
    ]);
    expect(answers.map((a) => a.counted).sort()).toEqual([0, 0, 2]);
    expect((await send(id, events)).counted).toBe(0);
    expect((await read(id)).events).toHaveLength(2);
    // The same event twice in one call.
    const twice = ev('button', 0, { button: 'whatsapp' });
    expect((await send(id, [twice, twice])).counted).toBe(1);
  });

  it('two tabs at once are one visit, and it says the same whatever order they come in', async () => {
    const [a, b] = [visitId(), visitId()];
    const calls = (at: number) => [
      [ev('page', at, { page: '/products' })],
      [ev('add', at - 1, { product: rack.id, qty: 1, lines: one() })],
      [
        ev('add', at - 2, {
          product: gloves.id,
          qty: 3,
          lines: [...one(), { product: gloves.id, qty: 3 }],
        }),
      ],
      [ev('page', at - 3, { page: '/cart' })],
    ];
    const visitor = randomUUID();
    await Promise.all(calls(10).map((c) => send(a, c, { visitor })));
    for (const c of calls(10).reverse()) await send(b, c, { visitor });
    for (const id of [a, b]) {
      const v = await read(id);
      expect(v).toMatchObject({ firstPage: '/products', step: 2 });
      expect(v.cartValue.toFixed(2)).toBe('2150.50');
      expect(v.events.map((e) => e.name)).toEqual([
        'page',
        'add',
        'add',
        'page',
      ]);
      expect(minutesBetween(v.startedAt, v.lastAt)).toBe(3);
    }
  });

  it('a clock hours wrong changes nothing: only how long ago is asked', async () => {
    const id = visitId();
    await send(id, [
      ev('page', 5, { page: '/' }),
      // Said to be still to come: it has just happened.
      ev('page', -600, { page: '/cart' }),
    ]);
    const v = await read(id);
    expect(v.lastAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(minutesBetween(v.startedAt, v.lastAt)).toBe(5);
  });

  it('an event up to a day late counts at its own time; an older one does not', async () => {
    const id = visitId();
    const { counted } = await send(id, [
      ev('page', 23.9 * 60, { page: '/' }),
      ev('page', 24.1 * 60, { page: '/terms' }),
      ev('page', 1e9, { page: '/privacy' }),
    ]);
    expect(counted).toBe(1);
    const v = await read(id);
    expect(v.firstPage).toBe('/');
    expect((Date.now() - v.startedAt.getTime()) / HOUR).toBeCloseTo(23.9, 1);
    // Nothing in it that counts: no visit at all.
    const none = visitId();
    await send(none, [ev('page', 25 * 60, { page: '/' })]);
    expect(await prisma.shopVisit.count({ where: { id: none } })).toBe(0);
  });

  it('a page left open overnight was not read all night', async () => {
    const id = visitId();
    await send(id, [
      ev('page', 9, { page: '/' }),
      ev('look', 0, { page: '/', ms: 9 * HOUR }),
    ]);
    expect((await read(id)).events[1].ms).toBe(30 * MINUTE);
  });

  describe('what is never kept', () => {
    const SECRET = [
      '01012345678',
      '٠١٠١٢٣٤٥٦٧٨',
      'rider@example.com',
      'Ahmed Rider',
      '12 Abbas El Akkad',
      'SF-1234567',
      'Kx9mPq2LrT5wYz8A',
      '30.0444',
    ];

    it('personal details in every field a call has', async () => {
      const id = visitId();
      const secret = SECRET.join(' ');
      const every = SECRET.flatMap((s) => [
        ev('page', 1, { page: `/order/${s}` }),
        ev('page', 1, { page: '/order', slug: s, phone: s, note: s }),
        ev('page', 1, { page: '/p', slug: s }),
        ev('page', 1, { page: '/c', slug: s.toLowerCase() }),
        ev('look', 1, { page: '/order', slug: s, ms: 5, address: s }),
        ev('button', 1, { button: s }),
        ev('button', 1, { button: 'whatsapp', page: s, text: s }),
        ev('sort', 1, { sort: s }),
        ev('wrong', 1, { fields: [s] }),
        ev('wrong', 1, { fields: ['phone'], value: s, values: { phone: s } }),
        ev('refused', 1, { code: s, message: s, params: { phone: s } }),
        ev('add', 1, { product: s, qty: 1, lines: [] }),
        ev('checkout', 1, { lines: [{ product: rack.id, qty: 1, name: s }] }),
        ev('details', 1, { name: s, address: s }),
        ev('transfer', 1, { number: s }),
        ev('order', 1, { number: s, value: '1' }),
        { ...ev('details', 1), id: s },
      ]);
      for (let i = 0; i < every.length; i += 30) {
        await send(id, every.slice(i, i + 30), {
          name: secret,
          from: { host: secret, source: secret, medium: secret },
        });
      }
      const kept = JSON.stringify(await read(id)).toLowerCase();
      for (const s of SECRET) expect(kept).not.toContain(s.toLowerCase());
      expect(kept).not.toMatch(/ahmed|abbas/);
      const names = (await read(id)).events.map((e) => e.name);
      // An order is only ever said by the API; an unknown page, button, sort or field is no event.
      expect(names).not.toContain('order');
      expect(names).not.toContain('sort');
      expect(names.filter((n) => n === 'wrong')).toHaveLength(SECRET.length);
      expect(
        (await read(id)).events
          .filter((e) => e.name === 'refused')
          .every((e) => e.target === 'OTHER'),
      ).toBe(true);
    });

    it('a phone or an address typed in the search box', async () => {
      const id = visitId();
      const search = (words: string) => ev('search', 1, { words, results: 0 });
      const { counted } = await send(id, [
        search('01012345678'),
        search('rider@example.com'),
        search('Helmet 0101 234 5678'),
        search('  خوذة '),
      ]);
      expect(counted).toBe(2);
      expect((await read(id)).events.map((e) => e.words).sort()).toEqual([
        'helmet',
        'خوذة',
      ]);
    });

    it("the browser's full name and the address it came from", async () => {
      const columns = await prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
         WHERE table_name IN ('shop_visits', 'shop_visit_events')`;
      const names = columns.map((c) => c.column_name).join(' ');
      expect(names).not.toMatch(
        /\bip\b|user_agent|phone|address|email|order_id|order_number|number/,
      );
      const id = visitId();
      await send(id, [ev('page', 1, { page: '/' })]);
      expect(JSON.stringify(await read(id))).not.toContain('SM-A546E');
    });
  });

  it('one event that is not on the lists is dropped alone', async () => {
    const id = visitId();
    const { counted } = await send(id, [
      ev('page', 1, { page: '/' }),
      ev('page', 1, { page: '/admin' }),
      ev('hack', 1),
      null,
      'x',
      [],
      { name: 'page', page: '/' },
      { ...ev('page', 1, { page: '/' }), ago: 'yesterday' },
      { ...ev('page', 1, { page: '/' }), ago: null },
      ev('search', 1, { words: 'x', results: -1 }),
      ev('look', 1, { page: '/', ms: -5 }),
      ev('add', 1, { product: rack.id, qty: 1_000_000, lines: one() }),
      ev('add', 1, { product: randomUUID(), qty: 1, lines: [] }),
    ]);
    expect(counted).toBe(1);
    expect((await read(id)).step).toBe(0);
  });

  it('refuses a call that is not one: too many, too big, no visit', async () => {
    const id = visitId();
    const page = () => ev('page', 1, { page: '/' });
    const refused = { response: { code: 'VALIDATION_FAILED' } };
    await expect(
      send(id, Array.from({ length: 31 }, page)),
    ).rejects.toMatchObject(refused);
    await expect(send(id, [])).rejects.toMatchObject(refused);
    await expect(
      send(id, [{ ...page(), more: 'ا'.repeat(9000) }]),
    ).rejects.toMatchObject(refused);
    await expect(send('SF-1234567', [page()])).rejects.toMatchObject(refused);
    await expect(
      send(id, [page()], { visitor: '01012345678' }),
    ).rejects.toMatchObject(refused);
    for (const body of [undefined, null, 'x', [], 7, {}]) {
      await expect(visits.receive(body, PHONE_UA)).rejects.toMatchObject(
        refused,
      );
    }
    expect(await prisma.shopVisit.count({ where: { id } })).toBe(0);
  });

  it('a robot is answered and not counted', async () => {
    const id = visitId();
    const answer = await send(
      id,
      [ev('page', 1, { page: '/' })],
      {},
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    );
    expect(answer).toEqual({ counted: 0 });
    expect(await prisma.shopVisit.count({ where: { id } })).toBe(0);
  });

  it('one visit cannot fill the database', async () => {
    const id = visitId();
    await send(id, [ev('page', 1, { page: '/' })]);
    await prisma.shopVisitEvent.createMany({
      data: Array.from({ length: SHOP_VISIT_EVENT_CAP - 2 }, () => ({
        id: randomUUID(),
        visitId: id,
        at: new Date(),
        name: 'button',
        target: 'home',
      })),
    });
    const { counted } = await send(id, [
      ev('details', 0),
      ev('details', 0),
      ev('details', 0),
    ]);
    expect(counted).toBe(1);
    // An order placed in it is still said.
    await visits.ordered(id, order(), { language: 'ar', userAgent: PHONE_UA });
    expect((await read(id)).orders).toBe(1);
  });

  it("events that are another visit's make no visit", async () => {
    const [a, b] = [visitId(), visitId()];
    const page = ev('page', 1, { page: '/' });
    await send(a, [page]);
    expect((await send(b, [page])).counted).toBe(0);
    expect(await prisma.shopVisit.count({ where: { id: b } })).toBe(0);
  });

  it('where they came from is what they said first; the language is the last', async () => {
    const id = visitId();
    await send(id, [ev('page', 5, { page: '/' })], {
      from: { host: 'www.google.com' },
    });
    await send(id, [ev('page', 1, { page: '/cart' })], {
      language: 'en',
      from: { source: 'fb', campaign: 'later' },
    });
    expect(await read(id)).toMatchObject({
      referrer: 'google.com',
      utmSource: null,
      utmCampaign: null,
      language: 'en',
    });
  });

  it("an app's own browser says where it came from when nothing else does", async () => {
    const insta = `${PHONE_UA} Instagram 350.0.0.0 Android`;
    const [a, b] = [visitId(), visitId()];
    await send(a, [ev('page', 1, { page: '/' })], {}, insta);
    await send(
      b,
      [ev('page', 1, { page: '/' })],
      { from: { source: 'newsletter' } },
      insta,
    );
    expect(await read(a)).toMatchObject({
      browser: 'Instagram',
      referrer: 'instagram.com',
    });
    expect(await read(b)).toMatchObject({
      referrer: null,
      utmSource: 'newsletter',
    });
  });

  it('the cart is the one they had last: what was taken out is not left behind', async () => {
    const id = visitId();
    await send(id, [
      ev('add', 5, { product: rack.id, qty: 1, lines: one() }),
      ev('remove', 4, { product: rack.id, qty: 1, lines: [] }),
    ]);
    const v = await read(id);
    expect(v).toMatchObject({ step: 2, cart: [] });
    expect(v.cartValue.toFixed(2)).toBe('0.00');
  });

  it('a product that is not for sale, or not ours, is worth nothing in a cart', async () => {
    const id = visitId();
    const hidden = await prisma.product.create({
      data: { name: `Hidden ${tag}`, sku: `VIS-${randomUUID().slice(0, 8)}` },
    });
    await send(id, [
      ev('checkout', 1, {
        lines: [
          ...one(1),
          { product: hidden.id, qty: 2 },
          { product: randomUUID(), qty: 5 },
        ],
      }),
    ]);
    const v = await read(id);
    expect(v.cart).toEqual([
      { productId: rack.id, qty: 1, priceEgp: '1250.50' },
      { productId: hidden.id, qty: 2, priceEgp: null },
    ]);
    expect(v.cartValue.toFixed(2)).toBe('1250.50');
  });

  it('knows a product and a category by the shop, not by the page', async () => {
    const id = visitId();
    await send(id, [
      ev('page', 3, { page: '/c', slug: category }),
      ev('page', 2, { page: '/c', slug: 'ahmed-hassan' }),
      ev('page', 1, { page: '/p', slug: 'ahmed-hassan' }),
      // A slug belongs to its own kind of page.
      ev('page', 0, { page: '/order', slug: rack.slug }),
    ]);
    const v = await read(id);
    expect(v.events.map((e) => [e.page, e.category, e.productId])).toEqual([
      ['/c', category, null],
      ['/c', null, null],
      ['/p', null, null],
      ['/order', null, null],
    ]);
    // A product page that shows no product is not a product seen.
    expect(v.step).toBe(0);
  });

  it('knows a guide by the list of them: any other is a page that is not there', async () => {
    const id = visitId();
    await send(id, [
      ev('page', 4, { page: '/guides' }),
      ev('page', 3, { page: '/guide', slug: 'choose-helmet-headset' }),
      ev('look', 2, { page: '/guide', slug: 'choose-helmet-headset', ms: 9 }),
      ev('page', 2, { page: '/guide', slug: 'ahmed-hassan' }),
      ev('page', 1, { page: '/guide' }),
      ev('page', 0, { page: '/order', slug: 'choose-helmet-headset' }),
    ]);
    const v = await read(id);
    expect(v.events.map((e) => [e.page, e.target])).toEqual([
      ['/guides', null],
      ['/guide', 'choose-helmet-headset'],
      ['/guide', 'choose-helmet-headset'],
      ['/not-found', null],
      ['/not-found', null],
      ['/order', null],
    ]);
  });

  // ─── Orders ──────────────────────────────────────────────────────────────

  const order = (total = '2576.00') => ({
    paymentMethod: 'COD' as const,
    totalEgp: total,
    number: 'SF-7654321',
    lines: [{ productId: rack.id, qty: 2, unitPriceEgp: '1250.50' }],
  });
  const buyer = { language: 'ar', userAgent: PHONE_UA };

  it('an order the API placed closes the visit; nothing in it leads to the order', async () => {
    const id = visitId();
    await send(id, [ev('page', 5, { page: '/checkout' })]);
    await visits.ordered(id, order(), buyer);
    const v = await read(id);
    expect(v).toMatchObject({ step: 5, orders: 1, paymentMethod: 'COD' });
    expect(v.orderTotal?.toFixed(2)).toBe('2576.00');
    expect(v.events.at(-1)).toMatchObject({
      name: 'order',
      target: 'COD',
      count: 2,
    });
    expect(JSON.stringify(v)).not.toContain('7654321');
  });

  it('two orders in one visit are two, and their totals are added', async () => {
    const id = visitId();
    await visits.ordered(id, order('100.10'), buyer);
    await visits.ordered(id, order('200.20'), buyer);
    const v = await read(id);
    expect(v.orders).toBe(2);
    expect(v.orderTotal?.toFixed(2)).toBe('300.30');
  });

  it('an order landing while the visit is being written waits its turn, and both count', async () => {
    const id = visitId();
    await send(id, [ev('page', 5, { page: '/' })]);
    let second = Promise.resolve();
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM shop_visits WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
      await tx.shopVisitEvent.create({
        data: {
          id: randomUUID(),
          visitId: id,
          at: new Date(),
          name: 'order',
          target: 'COD',
          value: 10,
        },
      });
      second = visits.ordered(id, order('20.00'), buyer);
      await new Promise((done) => setTimeout(done, 400));
    });
    await second;
    const v = await read(id);
    expect(v.orders).toBe(2);
    expect(v.orderTotal?.toFixed(2)).toBe('30.00');
  });

  it('an order counts before its visit is heard of, and the visit then says who it was', async () => {
    const id = visitId();
    await visits.ordered(id, order(), buyer);
    expect((await read(id)).step).toBe(5);
    const visitor = randomUUID();
    await send(
      id,
      [
        ev('page', 12, { page: '/' }),
        ev('checkout', 3, { lines: one(2) }),
        ev('details', 2),
      ],
      { visitor, language: 'en', from: { host: 'google.com' } },
      LAPTOP_UA,
    );
    expect(await read(id)).toMatchObject({
      visitorId: visitor,
      language: 'en',
      device: 'computer',
      referrer: 'google.com',
      firstPage: '/',
      step: 5,
      orders: 1,
    });
    // And nobody else can take it over.
    await send(id, [ev('details', 1)], { visitor: randomUUID() });
    expect((await read(id)).visitorId).toBe(visitor);
  });

  it('an order placed long after the visit went quiet still counts in it', async () => {
    const id = visitId();
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now - 5 * HOUR);
    await send(id, [ev('checkout', 0, { lines: one() })]);
    jest.restoreAllMocks();
    await visits.ordered(id, order(), buyer);
    const v = await read(id);
    expect(v).toMatchObject({ step: 5, orders: 1 });
    expect(minutesBetween(v.startedAt, v.lastAt)).toBe(300);
  });

  it('never fails an order: no visit, a wrong one, a robot, a database that is away', async () => {
    const before = await prisma.shopVisit.count();
    await visits.ordered(undefined, order(), buyer);
    await visits.ordered('SF-1234567', order(), buyer);
    await visits.ordered(['x'], order(), buyer);
    await visits.ordered(randomUUID(), order(), {
      language: 'ar',
      userAgent: 'curl/8.7.1',
    });
    expect(await prisma.shopVisit.count()).toBe(before);
    const away = new ShopVisitsService({
      $transaction: () => Promise.reject(new Error('gone')),
    } as unknown as PrismaService);
    await expect(
      away.ordered(randomUUID(), order(), buyer),
    ).resolves.toBeUndefined();
  });

  // ─── How long it is kept ─────────────────────────────────────────────────

  it('forgets events after 180 days and visits after 13 months, and says what it took', async () => {
    // A clock long ago: nothing of any other suite is old by it.
    const now = new Date('2010-06-15T05:00:00Z');
    const seed = async (startedAt: Date) => {
      const id = visitId();
      await prisma.shopVisit.create({
        data: {
          id,
          visitorId: randomUUID(),
          startedAt,
          lastAt: startedAt,
          language: 'ar',
          theme: 'dark',
          device: 'phone',
          browser: 'Chrome',
          step: 3,
          events: { create: { id: randomUUID(), at: startedAt, name: 'page' } },
        },
      });
      return id;
    };
    const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * HOUR);
    const kept = await seed(daysAgo(179));
    const quiet = await seed(daysAgo(181));
    const nearly = await seed(new Date('2009-05-16T05:00:00Z'));
    const gone = await seed(new Date('2009-05-14T05:00:00Z'));
    expect(await visits.forgetOld(now)).toEqual({ events: 3, visits: 1 });
    const left = await prisma.shopVisit.findMany({
      where: { id: { in: [kept, quiet, gone, nearly] } },
      include: { events: true },
    });
    expect(
      Object.fromEntries(left.map((v) => [v.id, v.events.length])),
    ).toEqual({ [kept]: 1, [quiet]: 0, [nearly]: 0 });
    // The visit still says how far it got, and a second night takes nothing more.
    expect(left.every((v) => v.step === 3)).toBe(true);
    expect(await visits.forgetOld(now)).toEqual({ events: 0, visits: 0 });
  });
});
