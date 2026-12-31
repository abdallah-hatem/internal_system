import { createHash, randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient, type ShopOrderStatus } from '@prisma/client';
import {
  orderValueNow,
  VALUE_NOW_ITEM_INCLUDE,
} from '../../common/order-value-now';
import type { PrismaService } from '../../prisma/prisma.service';
import { buyerKinds, ShopCustomersService } from './shop-customers.service';
import type { ShopOrdersService } from './shop-orders.service';

/** Store customers (BUSINESS_LOGIC §24, 2026-12-31). `INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-customers.db` */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for suites that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const signInId = () => createHash('sha256').update(randomUUID()).digest('hex');
const newPhone = () => `010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
const code = (e: unknown) =>
  (e as { getResponse?: () => { code?: string } }).getResponse?.().code;

(url ? describe : describe.skip)('store customers', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: url ?? 'postgresql://nobody@localhost/none' } },
  });
  const expireLapsed = jest.fn(() => Promise.resolve());
  const customers = new ShopCustomersService(
    prisma as unknown as PrismaService,
    { expireLapsed } as unknown as ShopOrdersService,
  );
  /** In the name of everyone a test makes, so a search finds only them. */
  let tag = '';
  let productId = '';
  let batchId = '';
  let buyer = '';
  let minute = 0;

  beforeAll(async () => {
    const name = `Store customers ${randomUUID().slice(0, 8)}`;
    const category = await prisma.category.create({ data: { name } });
    productId = (
      await prisma.product.create({
        data: { sku: name, name, categoryId: category.id },
      })
    ).id;
    const cycle = await prisma.importCycle.create({
      data: { code: name, originType: 'UAE_DIRECT', currency: 'EGP' },
    });
    batchId = (
      await prisma.inventoryBatch.create({
        data: {
          productId,
          cycleId: cycle.id,
          receivedQty: 100,
          remainingQty: 100,
          saleableQty: 100,
          landedUnitCostEgp: 40,
        },
      })
    ).id;
    buyer = (
      await prisma.customer.create({ data: { type: 'B2C', displayName: name } })
    ).id;
  });
  beforeEach(() => {
    tag = `T${randomUUID().slice(0, 8)}`;
    minute = 0;
    expireLapsed.mockClear();
  });
  afterAll(() => prisma.$disconnect());

  const signIn = (
    who: string,
    how: 'GOOGLE' | 'APPLE',
    more: { email?: string; name?: string } = {},
  ) =>
    prisma.shopShopper.create({
      data: { id: who, signIn: how, name: `${tag} sign-in`, ...more },
    });

  /** An order, each a minute after the one before. */
  async function order(o: {
    phone: string;
    by?: string;
    status?: ShopOrderStatus;
    name?: string;
    email?: string;
    /** What its sale is for: none when absent. */
    sale?: number;
    back?: number;
    cut?: number;
    method?: 'COD' | 'INSTAPAY';
    saleStatus?: 'CONFIRMED' | 'PAID' | 'RETURNED' | 'CANCELLED';
  }) {
    const worth = o.sale ?? 500;
    const sale =
      o.sale === undefined
        ? null
        : await prisma.saleOrder.create({
            data: {
              orderNo: `SC-${randomUUID().slice(0, 12)}`,
              customerId: buyer,
              channel: 'B2C',
              status: o.saleStatus ?? 'CONFIRMED',
              currency: 'EGP',
              subtotal: worth,
              total: worth,
              outstanding: worth,
              items: {
                create: {
                  productId,
                  quantity: 2,
                  unitPrice: worth / 2,
                  lineTotal: worth,
                },
              },
            },
            include: { items: true },
          });
    if (sale && o.back)
      await prisma.saleReturn.create({
        data: {
          saleOrderId: sale.id,
          reference: `SC-${randomUUID().slice(0, 12)}`,
          returnedOn: new Date(),
          reason: 'test',
          refundEgp: o.back,
          cogsReversedEgp: 0,
          items: {
            create: {
              saleItemId: sale.items[0].id,
              inventoryBatchId: batchId,
              qty: 1,
              unitPrice: o.back,
              refundEgp: o.back,
              unitCostEgp: 40,
              cogsReversedEgp: 0,
            },
          },
        },
      });
    if (sale && o.cut)
      await prisma.salePriceAdjustment.create({
        data: {
          saleOrderId: sale.id,
          saleItemId: sale.items[0].id,
          adjustedOn: new Date(),
          previousUnitPrice: worth / 2,
          newUnitPrice: worth / 2 - o.cut / 2,
          qty: 2,
          amountEgp: o.cut,
        },
      });
    return prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1e6 + Math.random() * 8.9e6)}`,
        idempotencyKey: randomUUID(),
        locale: 'en',
        status: o.status ?? 'AWAITING_CONFIRMATION',
        paymentMethod: o.method ?? 'COD',
        buyerName: o.name ?? `${tag} buyer`,
        buyerPhone: o.phone,
        buyerEmail: o.email,
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: 'Street 1',
        subtotal: worth,
        deliveryFee: 100,
        total: worth + 100,
        customerId: sale ? buyer : null,
        saleOrderId: sale?.id,
        createdAt: new Date(Date.now() - 3_600_000 + 60_000 * minute++),
        ...(o.by && { owner: { create: { shopper: o.by } } }),
      },
    });
  }
  const list = (query: Record<string, unknown> = {}) =>
    customers.list({ search: tag, ...query });

  it('Google, Apple and a guest are three people, each said as they came', async () => {
    const [google, apple] = [signInId(), signInId()];
    await signIn(google, 'GOOGLE', { email: 'g@b.test' });
    await signIn(apple, 'APPLE', { email: 'x@privaterelay.appleid.com' });
    await order({ phone: newPhone(), by: google });
    const guest = await order({ phone: newPhone() });
    const { data, meta } = await list();
    expect(meta.counts).toEqual({ all: 3, google: 1, apple: 1, guest: 1 });
    expect(Object.fromEntries(data.map((c) => [c.kind, c]))).toMatchObject({
      GOOGLE: { id: google, orders: 1, signInEmail: 'g@b.test' },
      // Signed in and never ordered: still someone who came.
      APPLE: { id: apple, orders: 0, phone: null, lastOrderAt: null },
      GUEST: { id: guest.id, orders: 1, signInEmail: null },
    });
  });

  it('each order is marked by how its own buyer came, never by whose phone it is', async () => {
    const [google, apple, phone] = [signInId(), signInId(), newPhone()];
    await signIn(google, 'GOOGLE');
    await signIn(apple, 'APPLE');
    const g = await order({ phone, by: google });
    const a = await order({ phone: newPhone(), by: apple });
    const guest = await order({ phone });
    expect(await buyerKinds(prisma, [g.id, a.id, guest.id])).toEqual(
      new Map([
        [g.id, 'GOOGLE'],
        [a.id, 'APPLE'],
      ]),
    );
  });

  it('two guest orders with one phone are one person, named as on the last', async () => {
    const phone = newPhone();
    await order({ phone, name: `${tag} Old` });
    const last = await order({ phone, name: `${tag} New` });
    const { data } = await list();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: last.id,
      name: `${tag} New`,
      orders: 2,
      alsoGuest: false,
    });
  });

  it('a guest order joins the account that used its phone, before or after', async () => {
    const [who, phone] = [signInId(), newPhone()];
    await signIn(who, 'GOOGLE');
    const before = await order({ phone });
    await order({ phone, by: who });
    await order({ phone });
    const { data } = await list();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: who,
      kind: 'GOOGLE',
      alsoGuest: true,
      orders: 3,
    });
    // Its first order leads to them too, with which orders were placed as a guest.
    const detail = await customers.detail(before.id);
    expect(detail.id).toBe(who);
    expect(detail.history.map((o) => o.asGuest)).toEqual([true, false, true]);
  });

  it('two accounts with one phone stay two, and the guest order goes to the later one', async () => {
    const [a, b, phone] = [signInId(), signInId(), newPhone()];
    await signIn(a, 'GOOGLE');
    await signIn(b, 'APPLE');
    await order({ phone, by: a });
    await order({ phone, by: b });
    await order({ phone });
    const { data } = await list({ ordered: 'yes' });
    expect(Object.fromEntries(data.map((c) => [c.id, c.orders]))).toEqual({
      [a]: 1,
      [b]: 2,
    });
  });

  it('an account from before the sign-in was kept is signed in, never called a guest', async () => {
    const who = signInId();
    const o = await order({ phone: newPhone(), by: who });
    const { data, meta } = await list();
    expect(data[0]).toMatchObject({ id: who, kind: 'ACCOUNT' });
    expect(meta.counts).toEqual({ all: 1, google: 0, apple: 0, guest: 0 });
    expect(await buyerKinds(prisma, [o.id])).toEqual(
      new Map([[o.id, 'ACCOUNT']]),
    );
  });

  it('spent counts only what was paid for, less what came back and price cuts', async () => {
    const phone = newPhone();
    await order({
      phone,
      sale: 1000,
      status: 'DELIVERED',
      back: 400,
      cut: 100,
    });
    await order({ phone, sale: 300, status: 'PAID', method: 'INSTAPAY' });
    // Cash on its way is a sale, and nobody has paid it yet.
    await order({ phone, sale: 900, status: 'CONFIRMED' });
    await order({ phone, sale: 900, status: 'SHIPPED' });
    for (const status of [
      'AWAITING_CONFIRMATION',
      'PAYMENT_SUBMITTED',
      'EXPIRED',
      'CANCELLED',
    ] as const)
      await order({ phone, status });
    await order({
      phone,
      sale: 700,
      status: 'RETURNED',
      saleStatus: 'RETURNED',
    });
    // Cancelled or brought back on the Sales page, with the shop order never closed.
    await order({ phone, sale: 700, status: 'PAID', saleStatus: 'CANCELLED' });
    await order({
      phone,
      sale: 700,
      status: 'DELIVERED',
      saleStatus: 'RETURNED',
    });
    const [person] = (await list()).data;
    expect(person).toMatchObject({ orders: 11, spentEgp: '800.00' });
    const worth = await prisma.saleOrder.findMany({
      where: {
        shopOrder: {
          buyerPhone: phone,
          status: { in: ['PAID', 'DELIVERED'] },
        },
        status: { notIn: ['CANCELLED', 'RETURNED'] },
      },
      include: { items: { include: VALUE_NOW_ITEM_INCLUDE } },
    });
    expect(worth.map(orderValueNow).sort()).toEqual(['300.00', '500.00']);
  });

  it('finds by any of their orders: an old name, a number, a phone however it is typed', async () => {
    const phone = newPhone();
    const first = await order({
      phone,
      name: `${tag} 50%_off Mariam`,
      email: `${tag}@b.test`,
    });
    await order({ phone, name: 'Someone Else' });
    await order({ phone: newPhone(), name: `${tag} Omar 5000 off` });
    for (const search of [
      `${tag} 50%_off m`,
      `${tag}@B.test`,
      first.number,
      phone,
      phone.slice(3),
      `+20 ${phone.slice(1, 4)}-${phone.slice(4)}`,
      `0020${phone.slice(1)}`,
      `${tag} 50%_`,
    ]) {
      const { data } = await customers.list({ search });
      expect([search, data.map((c) => c.phone)]).toEqual([search, [phone]]);
    }
    expect(
      (await customers.list({ search: `${tag}' OR 1=1 --` })).data,
    ).toEqual([]);
  });

  it('pages never repeat or lose anyone, and each sort holds across them', async () => {
    for (let i = 0; i < 7; i++)
      await order({
        phone: newPhone(),
        sale: 100 * (1 + (i % 3)),
        status: 'DELIVERED',
      });
    for (const sort of ['recent', 'spent', 'orders', 'name']) {
      const pages = await Promise.all(
        [1, 2, 3, 4].map((page) => list({ sort, page, pageSize: 3 })),
      );
      const all = pages.flatMap((p) => p.data);
      expect([sort, new Set(all.map((c) => c.id)).size, all.length]).toEqual([
        sort,
        7,
        7,
      ]);
      expect(pages[0].meta).toMatchObject({ total: 7, totalPages: 3 });
      if (sort === 'spent')
        expect(all.map((c) => Number(c.spentEgp))).toEqual([
          300, 300, 200, 200, 100, 100, 100,
        ]);
    }
  });

  it('a kind narrows the rows, while the cards go on counting every kind', async () => {
    await signIn(signInId(), 'GOOGLE');
    await order({ phone: newPhone() });
    const { data, meta } = await list({ kind: 'GUEST' });
    expect(data.map((c) => c.kind)).toEqual(['GUEST']);
    expect(meta).toMatchObject({
      total: 1,
      counts: { all: 2, google: 1, guest: 1 },
    });
    expect((await list({ ordered: 'no' })).meta.counts).toMatchObject({
      all: 1,
      guest: 0,
    });
  });

  it('refuses a filter, a sort or a page it does not have, and an id of nobody', async () => {
    const refused = async (work: Promise<unknown>) =>
      code(await work.catch((e: unknown) => e));
    expect(await refused(list({ kind: 'FACEBOOK' }))).toBe(
      'LIST_FILTER_INVALID',
    );
    expect(await refused(list({ ordered: 'maybe' }))).toBe(
      'LIST_FILTER_INVALID',
    );
    expect(await refused(list({ sort: 'phone' }))).toBe('LIST_SORT_UNKNOWN');
    expect(await refused(list({ page: 'x' }))).toBe('LIST_PAGE_INVALID');
    expect(await refused(list({ page: 0 }))).toBe('LIST_PAGE_INVALID');
    expect(await refused(list({ search: 'x'.repeat(101) }))).toBe(
      'LIST_SEARCH_TOO_LONG',
    );
    // A phone is no id: it would sit in an address.
    const phone = newPhone();
    await order({ phone });
    for (const id of [phone, 'x', randomUUID(), signInId(), "' OR 1=1 --"])
      expect([id, await refused(customers.detail(id))]).toEqual([
        id,
        'NOT_FOUND',
      ]);
  });

  it('opens someone who signed in and never ordered, with nothing made up', async () => {
    const who = signInId();
    await signIn(who, 'APPLE', { name: undefined });
    expect(await customers.detail(who)).toMatchObject({
      kind: 'APPLE',
      orders: 0,
      spentEgp: '0.00',
      phone: null,
      address: null,
      customerId: null,
      history: [],
    });
    expect(expireLapsed).toHaveBeenCalled();
  });

  it('opens a buyer with their last address, their customer page and their orders, newest first', async () => {
    const phone = newPhone();
    const old = await order({ phone, sale: 500, status: 'DELIVERED' });
    await order({
      phone,
      sale: 500,
      status: 'RETURNED',
      saleStatus: 'RETURNED',
    });
    const last = await order({ phone });
    const detail = await customers.detail(old.id);
    expect(detail).toMatchObject({
      id: last.id,
      customerId: buyer,
      address: {
        governorate: 'CAI',
        city: 'Nasr City',
        line: 'Street 1',
        notes: null,
      },
    });
    expect(detail.history.map((o) => [o.id, o.totalEgp])).toEqual([
      [last.id, '600.00'],
      [expect.any(String), '600.00'],
      [old.id, '600.00'],
    ]);
    // Cash that never arrived was refused at the door: said here as on the order.
    expect(detail.history.map((o) => o.returnedAs)).toEqual([
      null,
      'REFUSED',
      null,
    ]);
  });
});
