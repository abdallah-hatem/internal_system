// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../prisma/prisma.service';
import { ShopCatalogueService } from './shop-catalogue.service';

/**
 * What can be bought comes before what is sold out (§24, owner 2026-12-24), in
 * the shop's own order only.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-catalogue.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;
const DAY = 86_400_000;

suite('the order products are listed in (Postgres)', () => {
  let prisma: PrismaClient;
  let shop: ShopCatalogueService;
  let cycleId: string;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    shop = new ShopCatalogueService(prisma as unknown as PrismaService);
    cycleId = (
      await prisma.importCycle.create({
        data: {
          code: `CAT-${tag}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'SELLING',
        },
      })
    ).id;
    // Made in this order, so "newest" is the reverse of it.
    await product('star sold out', { featured: true, price: 100, qty: 0 });
    await product('plain sold out', { price: 200, qty: 0 });
    await product('plain in stock', { price: 300, qty: 5 });
    await product('last one', { price: 400, qty: 1 });
    // Stock there is, but all of it is held for orders being paid.
    const held = await product('all held', { price: 500, qty: 2 });
    await hold(held, 2);
  });
  afterAll(async () => {
    await prisma.product.updateMany({
      where: { sku: { startsWith: `CAT-${tag}` } },
      data: { publishedOnWebsite: false },
    });
    await prisma.importCycle.update({
      where: { id: cycleId },
      data: { status: 'CLOSED' },
    });
    await prisma.$disconnect();
  });

  let made = 0;
  async function product(
    name: string,
    o: { featured?: boolean; price: number; qty: number },
  ) {
    const n = made++;
    const { id } = await prisma.product.create({
      data: {
        name: `${tag} ${name}`,
        sku: `CAT-${tag}-${n}`,
        slug: `cat-${tag}-${n}`,
        publishedOnWebsite: true,
        websiteFeatured: o.featured ?? false,
        createdAt: new Date(Date.now() - (20 - n) * DAY),
        prices: {
          create: {
            channel: 'B2C',
            currency: 'EGP',
            amount: o.price,
            effectiveFrom: new Date(Date.now() - DAY),
          },
        },
      },
    });
    if (o.qty) {
      await prisma.inventoryBatch.create({
        data: {
          cycleId,
          productId: id,
          receivedQty: o.qty,
          remainingQty: o.qty,
          saleableQty: o.qty,
          landedUnitCostEgp: 40,
          verificationStatus: 'VERIFIED',
          createdAt: new Date(Date.now() - 10 * DAY),
        },
      });
    }
    return id;
  }
  async function hold(productId: string, qty: number) {
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId },
    });
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const order = await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        idempotencyKey: randomUUID(),
        locale: 'ar',
        status: 'AWAITING_PAYMENT',
        paymentMethod: 'INSTAPAY',
        buyerName: 'Rider',
        buyerPhone: '01000000000',
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: '12 Abbas El Akkad',
        subtotal: 1000,
        deliveryFee: 75,
        total: 1075,
        holdExpiresAt: expiresAt,
        lines: {
          create: { productId, qty, unitPrice: 500, lineTotal: 1000 },
        },
      },
    });
    await prisma.inventoryReservation.create({
      data: {
        batchId: batch.id,
        shopOrderId: order.id,
        qty,
        status: 'ACTIVE',
        expiresAt,
      },
    });
  }
  const names = async (query: Record<string, string>) =>
    (await shop.list({ search: tag, ...query }, 'http://x')).data.map((p) =>
      p.name.slice(tag.length + 1),
    );

  it('puts what can be bought first, even before a starred product that is sold out', async () => {
    expect(await names({})).toEqual([
      'plain in stock',
      'last one',
      'star sold out',
      'plain sold out',
      'all held',
    ]);
  });

  it('keeps that order across pages: the second page never brings back something in stock', async () => {
    expect(await names({ pageSize: '2', page: '1' })).toEqual([
      'plain in stock',
      'last one',
    ]);
    expect(await names({ pageSize: '2', page: '2' })).toEqual([
      'star sold out',
      'plain sold out',
    ]);
  });

  it('leaves a sort the buyer chose alone', async () => {
    expect(await names({ sort: 'price_asc' })).toEqual([
      'star sold out',
      'plain sold out',
      'plain in stock',
      'last one',
      'all held',
    ]);
    expect((await names({ sort: 'newest' }))[0]).toBe('all held');
  });

  describe('Best sellers', () => {
    let customerId: string;
    const best = randomUUID().slice(0, 8);
    const listed = async () => {
      const page = await shop.list(
        { search: best, sort: 'best_sellers' },
        'http://x',
      );
      // The count stays with us: a product says no more here than in the plain list.
      const plain = await shop.list({ search: best }, 'http://x');
      expect(Object.keys(page.data[0])).toEqual(Object.keys(plain.data[0]));
      return page.data.map((p) => p.name.slice(tag.length + best.length + 2));
    };
    async function sell(
      productId: string,
      qty: number,
      o: { status?: 'DRAFT' | 'CONFIRMED' | 'CANCELLED'; back?: number } = {},
    ) {
      const order = await prisma.saleOrder.create({
        data: {
          orderNo: `CAT-${randomUUID().slice(0, 12)}`,
          customerId,
          channel: 'B2B',
          status: o.status ?? 'CONFIRMED',
          currency: 'EGP',
          subtotal: qty * 10,
          total: qty * 10,
          outstanding: qty * 10,
          items: {
            create: {
              productId,
              quantity: qty,
              unitPrice: 10,
              lineTotal: qty * 10,
            },
          },
        },
        include: { items: true },
      });
      if (o.back) {
        const batch = await prisma.inventoryBatch.findFirstOrThrow({
          where: { productId },
        });
        await prisma.saleReturn.create({
          data: {
            saleOrderId: order.id,
            reference: `CAT-${randomUUID().slice(0, 12)}`,
            returnedOn: new Date(),
            reason: 'test',
            refundEgp: o.back * 10,
            cogsReversedEgp: 0,
            items: {
              create: {
                saleItemId: order.items[0].id,
                inventoryBatchId: batch.id,
                qty: o.back,
                unitPrice: 10,
                refundEgp: o.back * 10,
                unitCostEgp: 40,
                cogsReversedEgp: 0,
              },
            },
          },
        });
      }
    }

    beforeAll(async () => {
      customerId = (
        await prisma.customer.create({
          data: { type: 'B2B', displayName: `Best ${best}` },
        })
      ).id;
      const at = (n: string) => `${best} ${n}`;
      await product(at('never sold'), { price: 100, qty: 5 });
      const few = await product(at('sold 3'), { price: 100, qty: 5 });
      const back = await product(at('sold 20, 19 back'), {
        price: 100,
        qty: 5,
      });
      const most = await product(at('sold 9'), { price: 100, qty: 5 });
      const gone = await product(at('sold 50, sold out'), {
        price: 100,
        qty: 0,
      });
      const draft = await product(at('draft and cancelled'), {
        price: 100,
        qty: 5,
      });
      await product(at('star, sold out'), {
        featured: true,
        price: 100,
        qty: 0,
      });
      await product(at('star, in stock'), {
        featured: true,
        price: 100,
        qty: 5,
      });
      await sell(few, 3);
      await sell(back, 20, { back: 19 });
      await sell(most, 4);
      await sell(most, 5);
      await sell(gone, 50);
      await sell(draft, 99, { status: 'DRAFT' });
      await sell(draft, 99, { status: 'CANCELLED' });
    });

    it('the starred first, then what sold most and can be bought; drafts, cancelled orders and returns do not count', async () => {
      expect(await listed()).toEqual([
        'star, in stock',
        'star, sold out',
        'sold 9',
        'sold 3',
        'sold 20, 19 back',
        'never sold',
        'draft and cancelled',
        'sold 50, sold out',
      ]);
    });
  });
});
