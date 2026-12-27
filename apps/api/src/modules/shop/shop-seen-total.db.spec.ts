import { randomUUID } from 'crypto';
import type { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { DeliveryFee } from '../../shared-contract/shop';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';
import type { ShopEmailService } from './shop-email.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';
import { newPhone } from './shop-world.for-spec';

/**
 * The buyer pays the total they saw, or is asked again (BUSINESS_LOGIC §24,
 * 2026-12-24). A price or a delivery fee that moved during checkout used to be
 * charged without a word: an order shown at 565 was placed at 765.
 *
 *   INTEGRATION_DATABASE_URL=… npx jest shop-seen-total.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const DAY = 86_400_000;

suite('the total the buyer saw (Postgres)', () => {
  let prisma: PrismaClient;
  let orders: ShopOrdersService;
  let cycleId: string;
  let settingsBefore: {
    shopDeliveryFees: Prisma.JsonValue;
    shopFreeDeliveryFromEgp: Prisma.Decimal | null;
    shopCodMaxTotalEgp: Prisma.Decimal | null;
  };
  const products: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: () => Promise.resolve() } as unknown as AuditService;
    orders = new ShopOrdersService(
      db,
      new ShopSettingsService(db, audit),
      {} as NotificationsService,
      {
        send: () => Promise.resolve(true),
      } as unknown as ShopEmailService,
    );
    await seedShopSettings(prisma);
    settingsBefore = await prisma.siteSettings.findFirstOrThrow({
      select: {
        shopDeliveryFees: true,
        shopFreeDeliveryFromEgp: true,
        shopCodMaxTotalEgp: true,
      },
    });
    cycleId = (
      await prisma.importCycle.create({
        data: {
          code: `SEEN-${randomUUID().slice(0, 8)}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'SELLING',
        },
      })
    ).id;
  });
  beforeEach(() => cms({ fee: '65.00', freeFrom: null, codMax: null }));
  afterAll(async () => {
    await prisma.siteSettings.updateMany({
      data: {
        ...settingsBefore,
        shopDeliveryFees:
          settingsBefore.shopDeliveryFees as Prisma.InputJsonValue,
      },
    });
    // Off the shop again: the site's e2e counts the seeded catalogue.
    await prisma.product.updateMany({
      where: { id: { in: products } },
      data: { publishedOnWebsite: false },
    });
    await prisma.importCycle.update({
      where: { id: cycleId },
      data: { status: 'CLOSED' },
    });
    await prisma.$disconnect();
  });

  /** What a partner saves in the CMS: Cairo's fee, free delivery, the cash cap. */
  async function cms(s: {
    fee?: string;
    freeFrom?: number | null;
    codMax?: number | null;
  }) {
    const row = await prisma.siteSettings.findFirstOrThrow();
    const fees = (row.shopDeliveryFees as unknown as DeliveryFee[]).map((f) =>
      f.governorate === 'CAI' && s.fee ? { ...f, feeEgp: s.fee } : f,
    );
    await prisma.siteSettings.updateMany({
      data: {
        shopDeliveryFees: fees,
        ...(s.freeFrom !== undefined && {
          shopFreeDeliveryFromEgp: s.freeFrom,
        }),
        ...(s.codMax !== undefined && { shopCodMaxTotalEgp: s.codMax }),
      },
    });
  }

  /** A product on the shop: published, priced at retail, `qty` on the shelf. */
  async function onSale(price: number, qty = 10) {
    const tag = randomUUID().slice(0, 8);
    const { id } = await prisma.product.create({
      data: {
        name: `Tail box ${tag}`,
        sku: `SEEN-${tag}`,
        publishedOnWebsite: true,
        prices: {
          create: {
            channel: 'B2C',
            currency: 'EGP',
            amount: price,
            effectiveFrom: new Date(Date.now() - DAY),
          },
        },
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        cycleId,
        productId: id,
        receivedQty: qty,
        remainingQty: qty,
        saleableQty: qty,
        landedUnitCostEgp: 40,
        verificationStatus: 'VERIFIED',
      },
    });
    products.push(id);
    return id;
  }
  const reprice = (productId: string, amount: number | string) =>
    prisma.productPrice.updateMany({ where: { productId }, data: { amount } });

  const checkout = (
    productId: string,
    seenTotalEgp?: unknown,
    over: Record<string, unknown> = {},
  ) => ({
    idempotencyKey: randomUUID(),
    locale: 'en',
    // Its own buyer each time: one phone may have three orders waiting (2026-12-27).
    buyer: { name: 'Rider', phone: newPhone() },
    address: { governorate: 'CAI', city: 'Nasr City', line: '12 Long St' },
    paymentMethod: 'INSTAPAY',
    lines: [{ productId, qty: 1 }],
    ...(seenTotalEgp !== undefined && { seenTotalEgp }),
    ...over,
  });
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const { code, params } = (e as HttpException).getResponse() as {
        code: string;
        params?: Record<string, string>;
      };
      return { code, params };
    }
    throw new Error('it was not refused');
  };
  /** What this product has left behind: orders written, holds on its stock. */
  const written = async (productId: string) => ({
    orders: await prisma.shopOrder.count({
      where: { lines: { some: { productId } } },
    }),
    holds: await prisma.inventoryReservation.count({
      where: { batch: { productId } },
    }),
  });

  it('the total they saw is the total charged', async () => {
    const p = await onSale(500);
    const { order, created } = await orders.place(checkout(p, '565.00'), '');
    expect(created).toBe(true);
    expect(order.totalEgp).toBe('565.00');
  });

  it.each([
    ['up', 700, '765.00', '700.00'],
    ['down', 300, '365.00', '300.00'],
  ])(
    'a price that went %s is refused with the new figures, and nothing is written',
    async (_way, now, total, goods) => {
      const p = await onSale(500);
      await reprice(p, now);
      const body = checkout(p, '565.00');
      expect(await refusal(orders.place(body, ''))).toEqual({
        code: 'PRICE_CHANGED',
        params: {
          subtotalEgp: goods,
          deliveryFeeEgp: '65.00',
          totalEgp: total,
        },
      });
      expect(await written(p)).toEqual({ orders: 0, holds: 0 });

      // Asking again with the same key, for the new total, places it once.
      const agreed = { ...body, seenTotalEgp: total };
      const first = await orders.place(agreed, '');
      expect([first.created, first.order.totalEgp]).toEqual([true, total]);
      expect((await orders.place(agreed, '')).created).toBe(false);
      expect(await written(p)).toEqual({ orders: 1, holds: 1 });
    },
  );

  it('a delivery fee that changed is refused the same way, and so is delivery that stopped being free', async () => {
    const p = await onSale(500);
    await cms({ fee: '145.00' });
    expect(await refusal(orders.place(checkout(p, '565.00'), ''))).toEqual({
      code: 'PRICE_CHANGED',
      params: {
        subtotalEgp: '500.00',
        deliveryFeeEgp: '145.00',
        totalEgp: '645.00',
      },
    });
    // They saw free delivery; the office switched it off.
    expect(
      (await refusal(orders.place(checkout(p, '500.00'), ''))).params,
    ).toMatchObject({ deliveryFeeEgp: '145.00' });
    // And the other way: free now, 145 on their page.
    await cms({ freeFrom: 500 });
    expect(
      (await refusal(orders.place(checkout(p, '645.00'), ''))).params,
    ).toMatchObject({ deliveryFeeEgp: '0.00', totalEgp: '500.00' });
    expect(await written(p)).toEqual({ orders: 0, holds: 0 });
  });

  it('an order already placed comes back whatever the prices are now', async () => {
    const p = await onSale(500);
    const body = checkout(p, '565.00');
    const { order } = await orders.place(body, '');
    await reprice(p, 900);
    await cms({ fee: '200.00' });
    // A lost answer retried, with the total of then, of now, and with none.
    for (const seenTotalEgp of ['565.00', '1100.00', undefined]) {
      const again = await orders.place({ ...body, seenTotalEgp }, '');
      expect(again.created).toBe(false);
      expect(again.order.number).toBe(order.number);
      expect(again.order.totalEgp).toBe('565.00');
    }
    expect(await written(p)).toEqual({ orders: 1, holds: 1 });
  });

  it('a page from before the field still orders, at the price of the moment', async () => {
    const p = await onSale(500);
    await reprice(p, 700);
    expect((await orders.place(checkout(p), '')).order.totalEgp).toBe('765.00');
  });

  it('compares money as decimals: 565 is 565.00, and one piastre off is not', async () => {
    const p = await onSale(0.1);
    await cms({ fee: '0.20' });
    // 0.1 + 0.2 is not 0.3 in floats.
    for (const same of ['0.3', '0.30', '00.30']) {
      expect((await orders.place(checkout(p, same), '')).created).toBe(true);
    }
    for (const off of ['0.29', '0.31', '0', '99999999999999999999.99']) {
      expect((await refusal(orders.place(checkout(p, off), ''))).code).toBe(
        'PRICE_CHANGED',
      );
    }
  });

  it('a total that is not money is not a total', async () => {
    const p = await onSale(500);
    for (const bad of ['-565.00', '565.001', '5e2', 'free', '', 565, null]) {
      expect(await refusal(orders.place(checkout(p, bad), ''))).toMatchObject({
        code: 'VALIDATION_FAILED',
        params: { fields: 'seenTotalEgp' },
      });
    }
    expect(await written(p)).toEqual({ orders: 0, holds: 0 });
  });

  it('the price is told before the stock and the cash limit, so neither hides it', async () => {
    const p = await onSale(500, 1);
    await reprice(p, 700);
    const two = { lines: [{ productId: p, qty: 2 }] };
    expect(
      (await refusal(orders.place(checkout(p, '1065.00', two), ''))).code,
    ).toBe('PRICE_CHANGED');
    expect(
      (await refusal(orders.place(checkout(p, '1465.00', two), ''))).code,
    ).toBe('NOT_ENOUGH_STOCK');

    await cms({ codMax: 600 });
    const cash = { paymentMethod: 'COD' };
    expect(
      (await refusal(orders.place(checkout(p, '565.00', cash), ''))).code,
    ).toBe('PRICE_CHANGED');
    expect(
      (await refusal(orders.place(checkout(p, '765.00', cash), ''))).code,
    ).toBe('COD_LIMIT');
    expect(await written(p)).toEqual({ orders: 0, holds: 0 });
  });

  it('the same checkout sent twice at once for the last one is one order, told to both', async () => {
    for (let round = 0; round < 5; round++) {
      const p = await onSale(500, 1);
      const body = checkout(p, '565.00');
      const both = await Promise.all([
        orders.place(body, ''),
        orders.place(body, ''),
      ]);
      expect(both.map((x) => x.created).sort()).toEqual([false, true]);
      expect(new Set(both.map((x) => x.order.number)).size).toBe(1);
      expect(await written(p)).toEqual({ orders: 1, holds: 1 });
    }
  });

  it('is found by its seven digits, with or without the SF, and never without the phone', async () => {
    const p = await onSale(500);
    const body = checkout(p, '565.00');
    const { phone } = body.buyer;
    const { number } = (await orders.place(body, '')).order;
    const digits = number.slice(3);
    for (const typed of [digits, `SF${digits}`, `sf ${digits}`, ` ${number} `])
      expect((await orders.readPublic(typed, phone, '')).number).toBe(number);
    for (const typed of [digits.slice(1), `${digits}0`, `XX-${digits}`, ''])
      expect((await refusal(orders.readPublic(typed, phone, ''))).code).toBe(
        'NOT_FOUND',
      );
    expect(
      (await refusal(orders.readPublic(digits, '01112345678', ''))).code,
    ).toBe('NOT_FOUND');
  });
});
