import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { type Prisma, PrismaClient } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import { SHOP_VISIT_STEPS } from '../../shared-contract/shop-stats';
import { ShopStatsService } from './shop-stats.service';

/**
 * What the office reads of the store's visits (BUSINESS_LOGIC §25), against a real Postgres. Each test has days of its
 * own, long ago, so nothing else in the database is in its figures.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-stats.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const MINUTE = 60_000;
type Event = Partial<Prisma.ShopVisitEventCreateManyVisitInput> & {
  name: string;
  /** Minutes after the visit began. */
  after?: number;
};

suite("the store's statistics (Postgres)", () => {
  let prisma: PrismaClient;
  let stats: ShopStatsService;
  const visits: string[] = [];
  const orders: string[] = [];
  const tag = randomUUID().slice(0, 8);
  let rack = '';
  let gloves = '';

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    stats = new ShopStatsService(prisma as unknown as PrismaService);
    const product = (name: string, nameAr?: string) =>
      prisma.product.create({
        data: {
          name: `${name} ${tag}`,
          nameAr,
          sku: `STA-${randomUUID().slice(0, 8)}`,
        },
      });
    rack = (await product('Rack', 'حامل')).id;
    gloves = (await product('Gloves')).id;
  });
  afterAll(async () => {
    // Its own rows only.
    await prisma.shopVisit.deleteMany({ where: { id: { in: visits } } });
    await prisma.shopOrder.deleteMany({ where: { id: { in: orders } } });
    await prisma.$disconnect();
  });

  /** A visit as counting leaves it. `at` is Cairo's own clock in winter, two hours ahead. */
  async function visit(
    at: string,
    over: Partial<Prisma.ShopVisitUncheckedCreateInput> = {},
    events: Event[] = [{ name: 'page', page: '/' }],
  ) {
    const startedAt = new Date(`${at}:00+02:00`);
    const last = Math.max(0, ...events.map((e) => e.after ?? 0));
    const id = randomUUID();
    visits.push(id);
    await prisma.shopVisit.create({
      data: {
        id,
        visitorId: randomUUID(),
        startedAt,
        lastAt: new Date(startedAt.getTime() + last * MINUTE),
        language: 'ar',
        theme: 'dark',
        device: 'phone',
        browser: 'Chrome',
        ...over,
        events: {
          createMany: {
            data: events.map(({ after = 0, ...e }, seq) => ({
              id: randomUUID(),
              at: new Date(startedAt.getTime() + after * MINUTE),
              seq,
              ...e,
            })),
          },
        },
      },
    });
    return id;
  }
  const line = (
    productId: string,
    qty = 1,
    priceEgp: string | null = '100.00',
  ) => ({ productId, qty, priceEgp }) as Prisma.InputJsonObject;
  const placed = async (at: string) => {
    const { id } = await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        idempotencyKey: randomUUID(),
        locale: 'ar',
        status: 'AWAITING_CONFIRMATION',
        paymentMethod: 'COD',
        buyerName: 'Rider',
        buyerPhone: '01000000000',
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: '12 Example St',
        subtotal: 100,
        deliveryFee: 75,
        total: 175,
        createdAt: new Date(`${at}:00+02:00`),
      },
    });
    orders.push(id);
  };
  const LATER = new Date('2019-01-01T00:00:00Z');
  const day = (from: string, to = from, now = LATER) =>
    stats.stats({ from, to }, now);

  it('a period with nothing in it: noughts, no share, no line, all 24 hours', async () => {
    const s = await day('2012-02-01', '2012-02-07');
    expect(s.now).toEqual({
      visitors: 0,
      visits: 0,
      orders: 0,
      visitsOrdered: 0,
      ordersPer100Visits: null,
      salesEgp: '0.00',
      salesCount: 0,
    });
    expect(s.steps.map((x) => [x.step, x.reached, x.left])).toEqual(
      SHOP_VISIT_STEPS.map((step) => [step, 0, 0]),
    );
    expect(s.left).toEqual({ visits: 0, cartsEgp: '0.00' });
    expect(s.hours).toHaveLength(24);
    expect(s.hours.every((h) => h.visits === 0)).toBe(true);
    for (const list of [
      s.pages,
      s.products,
      s.buttons,
      s.sources,
      s.campaigns,
      s.devices,
      s.browsers,
      s.languages,
      s.themes,
      s.searches,
      s.fields,
      s.refusals,
    ]) {
      expect(list).toEqual([]);
    }
    expect(
      (await stats.left({ from: '2012-02-01', to: '2012-02-07' }, LATER)).meta,
    ).toMatchObject({ total: 0, totalPages: 0 });
  });

  it('a visit belongs to the Cairo day it began on, whole, even past midnight', async () => {
    // 23:50 in Cairo is 21:50 in London; it goes on to 00:20.
    await visit('2013-01-10T23:50', { step: 1 }, [
      { name: 'page', page: '/' },
      { name: 'button', target: 'whatsapp', after: 20 },
      { name: 'page', page: '/p', productId: rack, after: 30 },
    ]);
    // 00:30 in Cairo is still the day before in London.
    await visit('2013-01-11T00:30');
    const tenth = await day('2013-01-10');
    const eleventh = await day('2013-01-11');
    expect(tenth.now.visits).toBe(1);
    expect(tenth.buttons).toEqual([
      { button: 'whatsapp', presses: 1, visitors: 1 },
    ]);
    expect(tenth.products).toHaveLength(1);
    expect(tenth.hours[23].visits).toBe(1);
    expect(eleventh.now.visits).toBe(1);
    expect(eleventh.buttons).toEqual([]);
    expect(eleventh.hours[0].visits).toBe(1);
    expect((await day('2013-01-10', '2013-01-11')).now.visits).toBe(2);
  });

  it('visitors, visits and orders: an order from a device that is not counted is still an order', async () => {
    const visitorId = randomUUID();
    await visit('2013-02-10T10:00', { visitorId });
    await visit('2013-02-10T18:00', {
      visitorId,
      step: 5,
      orders: 2,
      orderTotal: 500,
    });
    await visit('2013-02-10T19:00');
    await placed('2013-02-10T18:20');
    await placed('2013-02-10T18:25');
    await placed('2013-02-10T23:59');
    await placed('2013-02-11T00:01');
    const { now } = await day('2013-02-10');
    expect(now).toMatchObject({
      visitors: 2,
      visits: 3,
      orders: 3,
      visitsOrdered: 1,
      ordersPer100Visits: 33.3,
    });
  });

  it('from visit to order: each step holds those after it, and those gone are not those still here', async () => {
    const d = '2013-03-10';
    const now = new Date(`${d}T20:00:00+02:00`);
    for (const step of [0, 0, 0, 1, 2, 3, 3, 4]) {
      await visit(`${d}T12:00`, { step });
    }
    await visit(`${d}T12:00`, { step: 5, orders: 1 });
    // In the checkout right now: 10 minutes since their last touch.
    await visit(`${d}T19:50`, { step: 3 });
    const s = await day(d, d, now);
    expect(s.steps.map((x) => [x.step, x.reached, x.left])).toEqual([
      ['opened', 10, 3],
      ['product', 7, 1],
      ['cart', 6, 1],
      ['checkout', 5, 2],
      ['details', 2, 1],
      ['ordered', 1, 0],
    ]);
    expect(s.here).toBe(1);
    // Every visit is somewhere: gone, still here, or ordered.
    expect(
      s.steps.reduce((n, x) => n + x.left, 0) + s.here + s.steps[5].reached,
    ).toBe(s.now.visits);
    expect(s.left.visits).toBe(4);
    const { meta } = await stats.left({ from: d, to: d }, now);
    expect(meta.counts).toEqual({ all: 4, cart: 1, checkout: 2, details: 1 });
  });

  it('left without ordering: who, with what, where they stopped, and whether they came back', async () => {
    const d = '2013-04-10';
    const visitorId = randomUUID();
    const deleted = randomUUID();
    const back = await visit(`${d}T09:00`, {
      visitorId,
      step: 3,
      cart: [line(rack, 2, '1250.50'), line(deleted, 1, null)],
      cartValue: '2501.00',
      lastStop: 'fields:phone,city',
      utmSource: 'facebook.com',
      utmCampaign: 'winter',
      firstPage: '/p',
    });
    await visit('2013-04-12T09:00', { visitorId, step: 5, orders: 1 });
    const never = await visit(`${d}T11:00`, {
      step: 2,
      device: 'computer',
      lastStop: 'refusal:PRICE_CHANGED',
      referrer: 'google.com',
    });
    const earlier = randomUUID();
    await visit('2013-04-01T09:00', { visitorId: earlier, orders: 1, step: 5 });
    const regular = await visit(`${d}T12:00`, { visitorId: earlier, step: 4 });
    await visit(`${d}T13:00`, { step: 1 });
    await visit(`${d}T14:00`, { step: 5, orders: 1 });

    const { data, meta } = await stats.left({ from: d, to: d }, LATER);
    expect(data.map((v) => v.id)).toEqual([regular, never, back]);
    expect(meta).toEqual({
      page: 1,
      pageSize: 10,
      total: 3,
      totalPages: 1,
      counts: { all: 3, cart: 1, checkout: 1, details: 1 },
    });
    expect(data[2]).toMatchObject({
      source: 'facebook.com',
      campaign: 'winter',
      step: 'checkout',
      cartEgp: '2501.00',
      lastStop: { fields: ['phone', 'city'] },
      firstPage: '/p',
      orderedLater: true,
      cart: [
        { product: { name: `Rack ${tag}`, nameAr: 'حامل' }, qty: 2 },
        { product: { id: deleted, name: null, nameAr: null }, qty: 1 },
      ],
    });
    expect(data[1]).toMatchObject({
      source: 'google.com',
      device: 'computer',
      lastStop: { refusal: 'PRICE_CHANGED' },
      orderedLater: false,
    });
    // An order before it is not coming back after it.
    expect(data[0].orderedLater).toBe(false);
    // Nothing says who the visitor is, not even their random number.
    expect(JSON.stringify(data)).not.toContain(visitorId);

    const only = await stats.left(
      { from: d, to: d, stopped: 'checkout' },
      LATER,
    );
    expect(only.data.map((v) => v.id)).toEqual([back]);
    expect(only.meta).toMatchObject({ total: 1, counts: { all: 3 } });
    const second = await stats.left(
      { from: d, to: d, page: '2', pageSize: '2' },
      LATER,
    );
    expect(second.data.map((v) => v.id)).toEqual([back]);
    expect(second.meta).toMatchObject({ page: 2, totalPages: 2, total: 3 });
    expect(
      (await stats.left({ from: d, to: d, page: '9' }, LATER)).data,
    ).toEqual([]);
  });

  it('pages: opened, by how many, how long, and where the visit ended', async () => {
    const d = '2013-05-10';
    const category = (
      await prisma.category.create({ data: { name: `Bags ${tag}` } })
    ).slug!;
    const visitorId = randomUUID();
    await visit(`${d}T09:00`, { visitorId }, [
      { name: 'page', page: '/' },
      { name: 'look', page: '/', ms: 10_000, after: 1 },
      { name: 'page', page: '/c', category, after: 1 },
      { name: 'page', page: '/', after: 2 },
      { name: 'look', page: '/', ms: 20_000, after: 3 },
    ]);
    await visit(`${d}T10:00`, { visitorId }, [
      { name: 'page', page: '/' },
      { name: 'page', page: '/c', category: 'gone-since', after: 1 },
      { name: 'look', page: '/c', category: 'gone-since', ms: 9_000, after: 2 },
    ]);
    const { pages } = await day(d);
    expect(pages).toEqual([
      {
        page: '/',
        category: null,
        guide: null,
        opened: 3,
        visits: 2,
        visitors: 1,
        // One visit's time is known: 30 seconds. The other's is not nought.
        averageMs: 30_000,
        left: 1,
      },
      {
        page: '/c',
        category: { slug: category, name: `Bags ${tag}`, nameAr: null },
        guide: null,
        opened: 1,
        visits: 1,
        visitors: 1,
        averageMs: null,
        left: 0,
      },
      {
        page: '/c',
        category: { slug: 'gone-since', name: null, nameAr: null },
        guide: null,
        opened: 1,
        visits: 1,
        visitors: 1,
        averageMs: 9_000,
        left: 1,
      },
    ]);
  });

  it('each guide is a line of its own, and a button on it is not another guide', async () => {
    const d = '2013-06-11';
    const on = (name: string, target: string, over = {}): Event => ({
      name,
      page: '/guide',
      target,
      ...over,
    });
    await visit(`${d}T09:00`, {}, [
      { name: 'page', page: '/guides' },
      on('page', 'choose-helmet-headset', { after: 1 }),
      on('button', 'add_to_cart', { after: 1 }),
      on('look', 'choose-helmet-headset', { ms: 40_000, after: 2 }),
      on('page', 'choose-motorcycle-leg-bag', { after: 2 }),
    ]);
    const { pages } = await day(d);
    expect(
      pages.map((p) => [p.page, p.guide, p.opened, p.averageMs, p.left]),
    ).toEqual([
      ['/guide', 'choose-helmet-headset', 1, 40_000, 0],
      ['/guide', 'choose-motorcycle-leg-bag', 1, null, 1],
      ['/guides', null, 1, null, 0],
    ]);
  });

  it('products: added and ordered are always part of seen, by visits', async () => {
    const d = '2013-06-10';
    const deleted = randomUUID();
    const see = (productId: string): Event => ({
      name: 'page',
      page: '/p',
      productId,
    });
    await visit(`${d}T09:00`, {}, [see(rack), see(rack), see(gloves)]);
    await visit(`${d}T10:00`, {}, [
      see(rack),
      { name: 'add', productId: rack },
      { name: 'add', productId: rack },
      { name: 'order', lines: [line(rack, 3), line(gloves)] },
    ]);
    // From a list, without opening it.
    await visit(`${d}T11:00`, {}, [
      { name: 'add', productId: deleted },
      { name: 'remove', productId: deleted },
    ]);
    const { products } = await day(d);
    expect(products).toEqual([
      expect.objectContaining({ seen: 2, added: 1, ordered: 1 }),
      expect.objectContaining({ seen: 2, added: 0, ordered: 1 }),
      {
        product: { id: deleted, name: null, nameAr: null },
        seen: 1,
        added: 1,
        ordered: 0,
      },
    ]);
    expect(products[0].product.name).toBe(`Rack ${tag}`);
    for (const p of products) {
      expect(p.added).toBeLessThanOrEqual(p.seen);
      expect(p.ordered).toBeLessThanOrEqual(p.seen);
    }
  });

  it('says where visits were: countries whole, cities of Egypt only, and what is not known last', async () => {
    const at = (country: string | null, city: string | null, over = {}) =>
      visit('2019-03-05T12:00', { country, city, ...over });
    await at('EG', 'Cairo', { step: 5, orders: 2 });
    await at('EG', 'Cairo', { step: 2 });
    await at('EG', 'Cairo', { step: 1 });
    await at('EG', 'Tanta');
    for (let i = 0; i < 4; i++) await at('EG', null);
    await at('SA', 'Riyadh', { step: 3 });
    for (let i = 0; i < 9; i++) await at(null, null);
    const s = await stats.stats({ from: '2019-03-05' });
    expect(s.countries).toEqual([
      { country: 'EG', visits: 8, carts: 2, ordered: 1 },
      { country: 'SA', visits: 1, carts: 1, ordered: 0 },
      { country: null, visits: 9, carts: 0, ordered: 0 },
    ]);
    expect(s.cities).toEqual([
      { city: 'Cairo', visits: 3, carts: 2, ordered: 1 },
      { city: 'Tanta', visits: 1, carts: 0, ordered: 0 },
      { city: null, visits: 4, carts: 0, ordered: 0 },
    ]);
    const sum = (rows: { visits: number }[]) =>
      rows.reduce((n, r) => n + r.visits, 0);
    expect(sum(s.countries)).toBe(s.now.visits);
    expect(sum(s.cities)).toBe(s.countries[0].visits);
    const left = await stats.left({ from: '2019-03-05' });
    expect(left.data.map((v) => [v.country, v.city]).sort()).toEqual([
      ['EG', 'Cairo'],
      ['SA', 'Riyadh'],
    ]);
  });

  it('where from, devices, languages, searches with nothing found first, and what stopped them', async () => {
    const d = '2013-07-10';
    const search = (words: string, count: number, after = 0): Event => ({
      name: 'search',
      words,
      count,
      after,
    });
    await visit(
      `${d}T09:00`,
      {
        referrer: 'facebook.com',
        device: 'computer',
        language: 'en',
        theme: 'light',
        step: 5,
        orders: 1,
      },
      [
        search('rack', 4),
        search('rack', 6, 5),
        search('mirror', 0),
        { name: 'wrong', target: 'phone,city' },
        { name: 'wrong', target: 'phone' },
      ],
    );
    await visit(
      `${d}T09:30`,
      {
        utmSource: 'facebook.com',
        referrer: 'l.facebook.com',
        utmCampaign: 'sale',
      },
      [
        search('rack', 4, 9),
        { name: 'refused', target: 'COD_LIMIT' },
        { name: 'wrong', target: 'city' },
      ],
    );
    await visit(`${d}T10:00`);
    const s = await day(d);
    expect(s.sources).toEqual([
      { source: 'facebook.com', visits: 2, ordered: 1 },
      { source: null, visits: 1, ordered: 0 },
    ]);
    expect(s.campaigns).toEqual([
      {
        source: 'facebook.com',
        medium: null,
        campaign: 'sale',
        visits: 1,
        ordered: 0,
      },
    ]);
    expect(s.devices).toEqual([
      { device: 'phone', visits: 2, ordered: 0 },
      { device: 'computer', visits: 1, ordered: 1 },
    ]);
    expect(s.languages).toEqual([
      { language: 'ar', visits: 2, ordered: 0 },
      { language: 'en', visits: 1, ordered: 1 },
    ]);
    expect(s.themes.map((t) => t.theme)).toEqual(['dark', 'light']);
    expect(s.hours[9].visits + s.hours[10].visits).toBe(3);
    expect(s.searches).toEqual([
      { words: 'mirror', times: 1, visitors: 1, found: 0 },
      // Found when it was last searched for: 09:39.
      { words: 'rack', times: 3, visitors: 2, found: 4 },
    ]);
    expect(s.fields).toEqual([
      { field: 'city', times: 2, visits: 2 },
      { field: 'phone', times: 2, visits: 1 },
    ]);
    expect(s.refusals).toEqual([{ code: 'COD_LIMIT', times: 1, visits: 1 }]);
  });

  it('is compared with as many days before, and a day not over up to the same hour', async () => {
    await visit('2013-08-07T09:00');
    await visit('2013-08-08T09:00');
    await visit('2013-08-09T09:00');
    await visit('2013-08-09T22:00');
    await visit('2013-08-10T09:00');
    const noon = new Date('2013-08-10T12:00:00+02:00');
    const today = await day('2013-08-10', '2013-08-10', noon);
    // Yesterday until noon, not the evening nobody has reached yet.
    expect([today.now.visits, today.before.visits]).toEqual([1, 1]);
    const over = await day('2013-08-10');
    expect([over.now.visits, over.before.visits]).toEqual([1, 2]);
    const two = await day('2013-08-09', '2013-08-10');
    expect([two.now.visits, two.before.visits]).toEqual([3, 2]);
    // Nothing given is today.
    expect(await stats.stats({}, noon)).toMatchObject({
      from: '2013-08-10',
      to: '2013-08-10',
    });
    // Still to come: nothing, and nothing to compare.
    const ahead = await day('2013-09-01', '2013-09-02', noon);
    expect([ahead.now.visits, ahead.before.visits]).toEqual([0, 0]);
  });

  it('says when counting began, and from when details are still kept', async () => {
    // Older than any other suite's: the first there is.
    await visit('2011-06-10T09:00');
    const s = await day('2011-06-12', '2011-06-13');
    expect(s.countingSince).toBe('2011-06-10');
    expect(s.beforeCounted).toBe(true);
    expect((await day('2011-06-11', '2011-06-12')).beforeCounted).toBe(false);
    const now = new Date('2011-12-31T12:00:00Z');
    expect((await day('2011-12-30', '2011-12-31', now)).detailsFrom).toBeNull();
    expect((await day('2011-06-10', '2011-12-31', now)).detailsFrom).toBe(
      '2011-07-05',
    );
  });

  it('one visit, step by step, in the order it happened', async () => {
    const deleted = randomUUID();
    const id = await visit('2013-10-10T09:00', { step: 3 }, [
      { name: 'checkout', page: '/checkout', count: 2, value: 350, after: 9 },
      { name: 'page', page: '/p', productId: deleted },
      { name: 'button', page: '/p', target: 'add_to_cart', after: 1 },
      { name: 'add', productId: deleted, count: 2, after: 1 },
      { name: 'page', page: '/c', category: 'gone-since', after: 2 },
    ]);
    const story = await stats.visit(id);
    expect(story.events.map((e) => e.name)).toEqual([
      'page',
      'button',
      'add',
      'page',
      'checkout',
    ]);
    expect(story.events[0].product).toEqual({
      id: deleted,
      name: null,
      nameAr: null,
    });
    expect(story.events[3].category).toEqual({ name: null, nameAr: null });
    expect(story.events[4]).toMatchObject({
      at: '2013-10-10T07:09:00.000Z',
      valueEgp: '350.00',
      count: 2,
    });
    expect(story).not.toHaveProperty('visitorId');
  });

  it('refuses what it cannot answer, by code and never with a 500', async () => {
    const code = (c: string) => ({ response: { code: c } });
    const s = (q: Record<string, unknown>) => stats.stats(q, LATER);
    await expect(s({ from: '2013-02-30' })).rejects.toMatchObject(
      code('BAD_DATE'),
    );
    await expect(
      s({ from: ['2013-01-01', '2013-01-02'] }),
    ).rejects.toMatchObject(code('BAD_DATE'));
    await expect(
      s({ from: '2013-02-02', to: '2013-02-01' }),
    ).rejects.toMatchObject(code('DATE_RANGE_REVERSED'));
    await expect(
      stats.left({ stopped: 'ordered' }, LATER),
    ).rejects.toMatchObject(code('LIST_FILTER_INVALID'));
    await expect(stats.left({ page: '0' }, LATER)).rejects.toMatchObject(
      code('LIST_PAGE_INVALID'),
    );
    for (const id of ['abc', randomUUID()]) {
      await expect(stats.visit(id)).rejects.toMatchObject({
        response: { code: 'NOT_FOUND', params: { entity: 'shopVisit' } },
      });
    }
  });
});
