import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { Prisma, PrismaClient, RefundMethod } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { ReturnsService } from '../returns/returns.service';
import { SalesService } from '../sales/sales.service';
import type { ShopEmailService } from './shop-email.service';
import { ShopOfficeService } from './shop-office.service';
import { ShopCatalogueService } from './shop-catalogue.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';
import { newPhone } from './shop-world.for-spec';
import { businessToday } from '../../common/dates';
import { SHOP_HOLD_MINUTES } from '../../shared-contract/shop';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';

/**
 * Shop orders against a real Postgres (BUSINESS_LOGIC §24, 2026-12-17):
 * "Today's online sales" on the office's Online orders page
 * (`GET /shop/orders/summary`), and the 20-minute hold (owner 2026-12-17).
 *
 * Every order here is taken through the office's own buttons — confirmed,
 * paid, shipped, refused at the door, cancelled, returned — so the sale, the
 * money and the history are the ones the business would have. Only one thing
 * is moved by hand: one order's "became a sale" moment, back to yesterday.
 *
 * The figure is the whole database's, so each assertion is a difference
 * against a reading taken before this suite's orders existed.
 *
 *   eval "$(scripts/agent-env.sh <name>)"
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-orders.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const DAY = 86_400_000;
const MINUTE = 60_000;

suite('shop orders (Postgres)', () => {
  let prisma: PrismaClient;
  let office: ShopOfficeService;
  let orders: ShopOrdersService;
  let cycleId: string;
  let returns: ReturnsService;
  let payments: PaymentsService;
  let sales: SalesService;
  let partner: string;
  let productId: string;
  const send = jest.fn().mockResolvedValue(true);
  /** What the partners were told, and the pictures kept, without a push or a disk. */
  const told = jest.fn((_to: string[], _news: { eventType: string }) =>
    Promise.resolve({ count: 1 }),
  );
  const news = () => told.mock.calls.map(([, n]) => n.eventType);
  const files = new Map<string, Buffer>();

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: () => Promise.resolve() } as unknown as AuditService;
    payments = new PaymentsService(db, audit);
    sales = new SalesService(db, audit, payments, {
      createForMultipleUsers: () => Promise.resolve({ count: 0 }),
    });
    returns = new ReturnsService(db, audit);
    orders = new ShopOrdersService(
      db,
      new ShopSettingsService(db, audit),
      { createForMultipleUsers: told } as unknown as NotificationsService,
      { send } as unknown as ShopEmailService,
    );
    (orders as unknown as { storage: unknown }).storage = {
      put: (key: string, bytes: Buffer) => {
        files.set(key, bytes);
        return Promise.resolve();
      },
    };
    office = new ShopOfficeService(db, orders, sales, payments, returns, audit);

    const tag = randomUUID().slice(0, 8);
    partner = (
      await prisma.user.create({
        data: {
          email: `shop-today-${tag}@example.com`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
        },
      })
    ).id;
    // Stock exists only through a cycle selling its goods. No participant:
    // capital declared without its ledger row is a state check-data refuses.
    cycleId = (
      await prisma.importCycle.create({
        data: {
          code: `SHT-${tag}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'SELLING',
        },
      })
    ).id;
    productId = await productWithStock(100);
  });
  afterAll(async () => {
    // Not left selling for later suites, as quietRunningCosts closes theirs.
    await prisma.importCycle.update({
      where: { id: cycleId },
      data: { status: 'CLOSED' },
    });
    await prisma.$disconnect();
  });

  /** A product with `qty` verified units on the suite's cycle. */
  async function productWithStock(qty: number) {
    const tag = randomUUID().slice(0, 8);
    const id = (
      await prisma.product.create({
        data: { name: `Tank bag ${tag}`, sku: `SHT-${tag}` },
      })
    ).id;
    await prisma.inventoryBatch.create({
      data: {
        cycleId,
        productId: id,
        receivedQty: qty,
        remainingQty: qty,
        saleableQty: qty,
        landedUnitCostEgp: 40,
        verificationStatus: 'VERIFIED',
        createdAt: new Date(Date.now() - 10 * DAY),
      },
    });
    return id;
  }

  /**
   * An order as checkout leaves it: priced lines, the fee, the units held on
   * the batch for SHOP_HOLD_MINUTES, the first history row — placed
   * `minutesAgo` minutes ago. Unless `proof: false`, a proof sent moves
   * InstaPay on to PAYMENT_SUBMITTED, as the buyer's upload does.
   */
  async function placed(
    method: 'COD' | 'INSTAPAY',
    qty: number,
    unitPrice: number,
    opts: {
      fee?: number;
      product?: string;
      minutesAgo?: number;
      proof?: boolean;
    } = {},
  ) {
    const fee = opts.fee ?? 75;
    const product = opts.product ?? productId;
    const subtotal = qty * unitPrice;
    const placedAt = Date.now() - (opts.minutesAgo ?? 0) * MINUTE;
    const holdExpiresAt = new Date(placedAt + SHOP_HOLD_MINUTES * MINUTE);
    const status =
      method === 'COD' ? 'AWAITING_CONFIRMATION' : 'AWAITING_PAYMENT';
    const order = await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        idempotencyKey: randomUUID(),
        locale: 'ar',
        status,
        paymentMethod: method,
        buyerName: 'Rider',
        buyerPhone: `010${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: '12 Abbas El Akkad',
        subtotal,
        deliveryFee: fee,
        total: subtotal + fee,
        holdExpiresAt,
        createdAt: new Date(placedAt),
        lines: {
          create: { productId: product, qty, unitPrice, lineTotal: subtotal },
        },
        events: { create: { status, at: new Date(placedAt) } },
      },
    });
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId: product },
    });
    await prisma.inventoryReservation.create({
      data: {
        batchId: batch.id,
        shopOrderId: order.id,
        qty,
        expiresAt: holdExpiresAt,
        status: 'ACTIVE',
      },
    });
    if (method === 'INSTAPAY' && opts.proof !== false) {
      await prisma.inventoryReservation.updateMany({
        where: { shopOrderId: order.id },
        data: { expiresAt: null },
      });
      await prisma.shopOrder.update({
        where: { id: order.id },
        data: {
          status: 'PAYMENT_SUBMITTED',
          holdExpiresAt: null,
          version: { increment: 1 },
          events: { create: { status: 'PAYMENT_SUBMITTED' } },
        },
      });
    }
    return order.id;
  }

  const version = async (id: string) =>
    (await prisma.shopOrder.findUniqueOrThrow({ where: { id } })).version;
  const act = async (
    id: string,
    action: 'confirm' | 'paymentReceived' | 'ship' | 'deliver',
  ) => office[action](id, { version: await version(id) }, partner, '');
  const withReason = async (
    id: string,
    action: 'returned' | 'cancel',
    extra: Record<string, unknown> = {},
  ) =>
    office[action](
      id,
      { version: await version(id), reason: 'Buyer changed mind', ...extra },
      partner,
      '',
    );

  const order = (id: string) =>
    prisma.shopOrder.findUniqueOrThrow({
      where: { id },
      include: { reservations: true },
    });
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (
        (e as HttpException).getResponse() as { code?: string } | undefined
      )?.code;
    }
    return undefined;
  };
  /** The batch's units: what is on it, and what the shelf can still sell. */
  const shelf = async (product: string) => {
    const b = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId: product },
    });
    return Number(b.saleableQty);
  };
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(16),
  ]);
  /** The picture of the transfer, sent from the order page. */
  const picture = async (
    id: string,
    over: { phone?: string; bytes?: Buffer } = {},
  ) => {
    const { number, buyerPhone } = await order(id);
    const bytes = over.bytes ?? PNG;
    return orders.addProof(
      number,
      { phone: over.phone ?? buyerPhone, reference: 'REF1' },
      { buffer: bytes, size: bytes.length },
      '',
    );
  };
  const notFound = async (id: string) =>
    office.paymentNotFound(
      id,
      { version: await version(id), reason: 'Nothing arrived' },
      partner,
      '',
    );
  const active = async (id: string) =>
    (await order(id)).reservations.filter((r) => r.status === 'ACTIVE');

  describe("today's online sales", () => {
    it('counts the goods of orders that became a sale today, and nothing else', async () => {
      const now = new Date();
      const yesterday = new Date(now.getTime() - DAY);
      const before = await office.todaySummary(now);
      const beforeYesterday = await office.todaySummary(yesterday);

      // Counted: a cash order confirmed today (300 of goods, 75 fee) …
      const cod = await placed('COD', 3, 100);
      await act(cod, 'confirm');
      // … and an InstaPay order paid today and delivered since (200, 75 fee).
      const paid = await placed('INSTAPAY', 2, 100);
      await act(paid, 'paymentReceived');
      await act(paid, 'ship');
      await act(paid, 'deliver');

      // Not counted: confirmed yesterday.
      const old = await placed('COD', 1, 1000);
      await act(old, 'confirm');
      await prisma.$executeRaw`
      UPDATE shop_order_events SET at = at - interval '1 day'
       WHERE shop_order_id = ${old}::uuid`;

      // Not counted: confirmed today, then cancelled.
      const cancelled = await placed('COD', 1, 7000);
      await act(cancelled, 'confirm');
      await withReason(cancelled, 'cancel');

      // Not counted: paid today, then cancelled and refunded.
      const refunded = await placed('INSTAPAY', 1, 5000);
      await act(refunded, 'paymentReceived');
      await withReason(refunded, 'cancel', { refunded: true });

      // Not counted: confirmed today, refused at the door.
      const refused = await placed('COD', 1, 3000);
      await act(refused, 'confirm');
      await act(refused, 'ship');
      await withReason(refused, 'returned', { fee: 'NOT_PAID' });

      // Not counted: paid, delivered, and every unit brought back since.
      const broughtBack = await placed('INSTAPAY', 1, 9000);
      await act(broughtBack, 'paymentReceived');
      await act(broughtBack, 'ship');
      await act(broughtBack, 'deliver');
      const sale = await prisma.shopOrder.findUniqueOrThrow({
        where: { id: broughtBack },
        include: { saleOrder: { include: { items: true } } },
      });
      await returns.create(
        {
          saleOrderId: sale.saleOrderId!,
          reason: 'Wrong size',
          refundMethod: RefundMethod.CASH,
          items: sale.saleOrder!.items.map((i) => ({
            saleItemId: i.id,
            qty: Number(i.quantity),
          })),
        },
        partner,
      );

      // Not counted: placed today, never a sale.
      await placed('COD', 1, 4000);

      const after = await office.todaySummary(now);
      expect(after.todaySalesCount - before.todaySalesCount).toBe(2);
      // The goods: 300 + 200. The fees (150) are other income, not sales.
      expect(
        Number(after.todaySalesEgp) - Number(before.todaySalesEgp),
      ).toBeCloseTo(500, 2);
      expect(after.todaySalesEgp).toMatch(/^\d+\.\d{2}$/);

      // Yesterday's sale is yesterday's.
      const afterYesterday = await office.todaySummary(yesterday);
      expect(
        afterYesterday.todaySalesCount - beforeYesterday.todaySalesCount,
      ).toBe(1);
      expect(
        Number(afterYesterday.todaySalesEgp) -
          Number(beforeYesterday.todaySalesEgp),
      ).toBeCloseTo(1000, 2);
    });

    it('reads the day in Cairo: 23:30 UTC on the 16th is the 17th', async () => {
      const the17th = new Date('2026-03-17T10:00:00Z');
      const the16th = new Date('2026-03-16T10:00:00Z');
      const [b17, b16] = [
        await office.todaySummary(the17th),
        await office.todaySummary(the16th),
      ];
      const id = await placed('COD', 1, 250);
      await act(id, 'confirm');
      // 2026-03-16 23:30 UTC is 01:30 on the 17th in Cairo (UTC+2).
      await prisma.$executeRaw`
      UPDATE shop_order_events SET at = '2026-03-16T23:30:00Z'
       WHERE shop_order_id = ${id}::uuid AND status = 'CONFIRMED'`;
      const [a17, a16] = [
        await office.todaySummary(the17th),
        await office.todaySummary(the16th),
      ];
      expect(a17.todaySalesCount - b17.todaySalesCount).toBe(1);
      expect(Number(a17.todaySalesEgp) - Number(b17.todaySalesEgp)).toBeCloseTo(
        250,
        2,
      );
      expect(a16).toEqual(b16);
    });

    it('a day with no shop sale reads zero, written as money', async () => {
      const empty = await office.todaySummary(new Date('2001-01-01T12:00:00Z'));
      expect(empty).toEqual({ todaySalesEgp: '0.00', todaySalesCount: 0 });
    });
  });

  describe('the 20-minute hold (owner 2026-12-17)', () => {
    it('only signed orders belong to the matching shopper, even with one phone and retries', async () => {
      await seedShopSettings(prisma);
      const product = await productWithStock(4);
      await prisma.product.update({
        where: { id: product },
        data: {
          publishedOnWebsite: true,
          prices: {
            create: {
              channel: 'B2C',
              currency: 'EGP',
              amount: 500,
              effectiveFrom: new Date(Date.now() - DAY),
            },
          },
        },
      });
      const input = {
        idempotencyKey: randomUUID(),
        locale: 'ar',
        buyer: { name: 'Rider', phone: newPhone() },
        address: {
          governorate: 'CAI',
          city: 'Nasr City',
          line: '12 Abbas El Akkad',
        },
        paymentMethod: 'COD',
        lines: [{ productId: product, qty: 1 }],
      };
      const who = randomUUID();
      const shopper = {
        id: who,
        signIn: 'APPLE' as const,
        email: 'x@relay.invalid',
      };
      const noted = () => prisma.shopShopper.findUnique({ where: { id: who } });
      send.mockClear();
      const guest = await orders.place(input, '');
      expect(send).not.toHaveBeenCalled();
      expect((await orders.place(input, '', shopper)).created).toBe(false);
      expect((await orders.history(who)).orders).toEqual([]);
      const signed = { ...input, idempotencyKey: randomUUID() };
      await expect(orders.place(signed, '', shopper)).rejects.toMatchObject({
        response: { code: 'VALIDATION_FAILED' },
      });
      const email = 'rider@example.invalid';
      const pin = { lat: 30.043432, lng: 31.235123 };
      const addressed = {
        ...signed,
        buyer: { ...input.buyer, email },
        address: { ...input.address, pin },
      };
      // A refused order notes nothing by itself; a placed one does, whatever the page before it managed to say.
      expect(await noted()).toBeNull();
      const placed = await orders.place(addressed, '', shopper);
      expect(await noted()).toMatchObject({
        signIn: 'APPLE',
        email: 'x@relay.invalid',
        name: null,
      });
      expect((await orders.place(addressed, '', shopper)).created).toBe(false);
      expect(send).toHaveBeenCalledTimes(1);
      const saved = await prisma.shopOrder.findUniqueOrThrow({
        where: { number: placed.order.number },
      });
      expect(
        orders.presentOffice(await orders.load(saved.id), '').deliveryPin,
      ).toEqual(pin);
      expect(placed.order).not.toHaveProperty('deliveryPin');
      // The office is told how each was placed; the buyer's own answer never says.
      expect((await office.detail(saved.id, '')).buyerKind).toBe('APPLE');
      const { data: both } = await office.list(
        { search: input.buyer.phone },
        '',
      );
      expect(both.map((o) => o.buyerKind).sort()).toEqual(['APPLE', 'GUEST']);
      expect(placed.order).not.toHaveProperty('buyerKind');
      for (const action of ['confirm', 'ship', 'deliver'] as const) {
        await act(saved.id, action);
      }
      expect(send).toHaveBeenCalledTimes(4);
      for (const [to, subject, text] of send.mock.calls) {
        expect(to).toBe(email);
        expect(subject).toContain(saved.number);
        expect(text).toContain(saved.number);
      }
      expect(placed.order.number).not.toBe(guest.order.number);
      const history = await orders.history(who);
      expect(history.orders.map((o) => o.number)).toEqual([
        placed.order.number,
      ]);
      expect(history.delivery?.line).toBe(input.address.line);
      expect(history.delivery?.pin).toEqual(pin);
      expect(history.kept).toBe(false);
      expect(await orders.history(randomUUID())).toEqual({
        orders: [],
        delivery: null,
        kept: false,
      });
      await prisma.product.update({
        where: { id: product },
        data: { publishedOnWebsite: false },
      });
    });

    it('sells at the retail price, else at landed + 20%, and never says which (owner 2026-12-23)', async () => {
      await seedShopSettings(prisma);
      const catalogue = new ShopCatalogueService(
        prisma as unknown as PrismaService,
      );
      const product = await productWithStock(3);
      const never = await prisma.product.create({
        data: { name: `Never received ${randomUUID()}`, sku: randomUUID() },
      });
      const publish = (id: string, on: boolean) =>
        prisma.product.update({
          where: { id },
          data: { publishedOnWebsite: on },
        });
      const retail = (amount: number) =>
        prisma.productPrice.create({
          data: {
            productId: product,
            channel: 'B2C',
            currency: 'EGP',
            amount,
            effectiveFrom: new Date(Date.now() - DAY),
          },
        });
      const buy = async (id: string, qty = 2) =>
        (
          await orders.place(
            {
              idempotencyKey: randomUUID(),
              locale: 'en',
              buyer: { name: 'Rider', phone: newPhone() },
              address: { governorate: 'CAI', city: 'Nasr City', line: '12 St' },
              paymentMethod: 'COD',
              lines: [{ productId: id, qty }],
            },
            '',
          )
        ).order;
      await prisma.inventoryBatch.updateMany({
        where: { productId: product },
        data: { landedUnitCostEgp: 801.67 },
      });
      await publish(product, true);
      await publish(never.id, true);
      try {
        // Nothing set: 801.67 × 1.2 = 962.004, in whole pounds.
        const { slug } = await prisma.product.findUniqueOrThrow({
          where: { id: product },
        });
        const shown = await catalogue.bySlug(slug!, '');
        expect(shown.priceEgp).toBe('962.00');
        expect(JSON.stringify(shown)).not.toMatch(/default|landed|markup/i);
        const all = await catalogue.list({ pageSize: 48 }, '');
        expect(all.data.map((p) => p.id)).toContain(product);
        // Charged what is shown.
        expect((await buy(product, 1)).subtotalEgp).toBe('962.00');

        // Never received: no landed cost to go by, so not for sale.
        expect(all.data.map((p) => p.id)).not.toContain(never.id);
        await expect(buy(never.id, 1)).rejects.toMatchObject({
          response: { code: 'PRODUCT_UNAVAILABLE' },
        });

        // A price the office sets wins, below the default too.
        const set = await retail(700);
        expect((await catalogue.bySlug(slug!, '')).priceEgp).toBe('700.00');
        expect((await buy(product, 1)).subtotalEgp).toBe('700.00');

        // Set at nothing: off the shop, not back to the default.
        await prisma.productPrice.update({
          where: { id: set.id },
          data: { amount: 0 },
        });
        await expect(catalogue.bySlug(slug!, '')).rejects.toBeTruthy();
        await expect(buy(product, 1)).rejects.toMatchObject({
          response: { code: 'PRODUCT_UNAVAILABLE' },
        });
      } finally {
        await publish(product, false);
        await publish(never.id, false);
      }
    });

    it('checkout holds the units for 20 minutes, on the order and on the hold', async () => {
      // The shop's settings as every seed level leaves them (InstaPay set up,
      // the governorates delivered to); idempotent, never overwrites.
      await seedShopSettings(prisma);
      // A product the shop lists: published, with a B2C price and stock.
      const product = await productWithStock(3);
      await prisma.product.update({
        where: { id: product },
        data: {
          publishedOnWebsite: true,
          prices: {
            create: {
              channel: 'B2C',
              currency: 'EGP',
              amount: 500,
              effectiveFrom: new Date(Date.now() - DAY),
            },
          },
        },
      });
      for (const paymentMethod of ['INSTAPAY', 'COD'] as const) {
        const before = Date.now();
        const { order: o } = await orders.place(
          {
            idempotencyKey: randomUUID(),
            locale: 'ar',
            buyer: { name: 'Rider', phone: newPhone() },
            address: {
              governorate: 'CAI',
              city: 'Nasr City',
              line: '12 Abbas El Akkad',
            },
            paymentMethod,
            lines: [{ productId: product, qty: 1 }],
          },
          '',
        );
        const row = await prisma.shopOrder.findUniqueOrThrow({
          where: { number: o.number },
          include: { reservations: true },
        });
        const ms = row.holdExpiresAt!.getTime() - before;
        expect(ms).toBeGreaterThan(19 * MINUTE);
        expect(ms).toBeLessThanOrEqual(20 * MINUTE + 1000);
        expect(row.reservations.map((r) => r.expiresAt)).toEqual([
          row.holdExpiresAt,
        ]);
        // The buyer is shown a deadline to pay, and none for a cash order.
        expect(o.holdExpiresAt !== null).toBe(paymentMethod === 'INSTAPAY');
      }
      // Off the shop again: the site's e2e counts the seeded catalogue.
      await prisma.product.update({
        where: { id: product },
        data: { publishedOnWebsite: false },
      });
    });

    it('an InstaPay order with no proof after 20 minutes expires and lets its units go — by the job', async () => {
      const alive = await placed('INSTAPAY', 1, 100, {
        proof: false,
        minutesAgo: 19,
      });
      const late = await placed('INSTAPAY', 1, 100, {
        proof: false,
        minutesAgo: 21,
      });
      await orders.expireLapsed();
      const expired = await order(late);
      expect(expired.status).toBe('EXPIRED');
      expect(expired.reservations.map((r) => r.status)).toEqual(['RELEASED']);
      const still = await order(alive);
      expect(still.status).toBe('AWAITING_PAYMENT');
      expect(still.reservations.map((r) => r.status)).toEqual(['ACTIVE']);
    });

    it('… and lazily, when the office opens it', async () => {
      const other = await placed('INSTAPAY', 1, 100, {
        proof: false,
        minutesAgo: 25,
      });
      const seen = await office.detail(other, '');
      expect(seen.status).toBe('EXPIRED');
    });

    it('payment not found gives another 20 minutes, not a day', async () => {
      const id = await placed('INSTAPAY', 1, 100);
      const before = Date.now();
      await office.paymentNotFound(
        id,
        { version: await version(id), reason: 'Nothing arrived' },
        partner,
        '',
      );
      const o = await order(id);
      expect(o.status).toBe('AWAITING_PAYMENT');
      const ms = o.holdExpiresAt!.getTime() - before;
      expect(ms).toBeGreaterThan(19 * MINUTE);
      expect(ms).toBeLessThanOrEqual(20 * MINUTE + 1000);
    });

    it('a cash order past its 20 minutes is not expired: its units go back and it waits for the call', async () => {
      const product = await productWithStock(5);
      const id = await placed('COD', 2, 100, { product, minutesAgo: 21 });
      await orders.expireLapsed();
      const o = await order(id);
      expect(o.status).toBe('AWAITING_CONFIRMATION');
      expect(o.reservations.map((r) => r.status)).toEqual(['RELEASED']);
      // The buyer is shown no deadline for a cash order.
      expect(
        orders.presentPublic(await orders.load(id), '').holdExpiresAt,
      ).toBe(null);
      // The office still sees when the hold ended.
      expect(
        orders.presentOffice(await orders.load(id), '').holdExpiresAt,
      ).not.toBeNull();
    });

    it('confirming a cash order after its hold lapsed takes the stock again when it is still there', async () => {
      const product = await productWithStock(5);
      const id = await placed('COD', 2, 100, { product, minutesAgo: 30 });
      // Before the job ran, and after: both confirm.
      const done = await act(id, 'confirm');
      expect(done.order.status).toBe('CONFIRMED');
      expect(await shelf(product)).toBe(3);

      const second = await placed('COD', 1, 100, { product, minutesAgo: 30 });
      await orders.expireLapsed();
      await act(second, 'confirm');
      expect((await order(second)).status).toBe('CONFIRMED');
      expect(await shelf(product)).toBe(2);
    });

    it('confirming a cash order after its hold lapsed is refused NOT_ENOUGH_STOCK when the stock was sold meanwhile', async () => {
      const product = await productWithStock(2);
      const late = await placed('COD', 2, 100, { product, minutesAgo: 25 });
      await orders.expireLapsed();
      // Someone else ordered the two units after the hold lapsed, and was confirmed.
      const other = await placed('COD', 2, 100, { product });
      await act(other, 'confirm');
      expect(await shelf(product)).toBe(0);

      const v = await version(late);
      expect(await codeOf(act(late, 'confirm'))).toBe('NOT_ENOUGH_STOCK');
      const o = await order(late);
      expect(o.status).toBe('AWAITING_CONFIRMATION');
      expect(o.saleOrderId).toBeNull();
      expect(o.version).toBe(v);
      // It can still be cancelled, and holds nothing either way.
      await withReason(late, 'cancel');
      expect((await order(late)).status).toBe('CANCELLED');
    });

    it('a lapsed cash order whose units another rider now holds is refused too — the live hold is theirs', async () => {
      const product = await productWithStock(1);
      const late = await placed('COD', 1, 100, { product, minutesAgo: 25 });
      // Not swept: the lapsed hold is still ACTIVE on the row, and counts for nothing.
      await placed('COD', 1, 100, { product });
      expect(await codeOf(act(late, 'confirm'))).toBe('NOT_ENOUGH_STOCK');
      expect(await shelf(product)).toBe(1);
    });

    it('a cash order inside its 20 minutes confirms on its own hold, even with nothing else free', async () => {
      const product = await productWithStock(1);
      const id = await placed('COD', 1, 100, { product, minutesAgo: 5 });
      await act(id, 'confirm');
      expect((await order(id)).status).toBe('CONFIRMED');
      expect(await shelf(product)).toBe(0);
    });
  });

  /**
   * The picture of a transfer sent after the time to pay ran out (§24,
   * 2026-12-24). It was refused and thrown away: the money was sent, nobody
   * was told, and the buyer was asked to order again.
   */
  describe('a transfer picture after the time ran out', () => {
    const WEEK = 7 * 24 * 60;
    const lateOrder = (opts: { product?: string; minutesAgo?: number } = {}) =>
      placed('INSTAPAY', 1, 100, { proof: false, minutesAgo: 21, ...opts });
    const statuses = async (id: string) =>
      (await orders.load(id)).events.map((e) => e.status);
    beforeEach(() => {
      told.mockClear();
      files.clear();
    });

    it.each(['before', 'after'] as const)(
      'is kept, said to be late, and its units taken again with no clock — sent %s the clock marked it',
      async (sweep) => {
        const product = await productWithStock(1);
        const id = await lateOrder({ product });
        if (sweep === 'after') await orders.expireLapsed();
        const seen = await picture(id);
        expect(seen).toMatchObject({
          status: 'PAYMENT_SUBMITTED',
          paidLate: true,
          proofsSent: 1,
          lateProofUntil: null,
        });
        expect(files.size).toBe(1);
        expect(await statuses(id)).toEqual([
          'AWAITING_PAYMENT',
          'EXPIRED',
          'PAYMENT_SUBMITTED',
        ]);
        expect((await active(id)).map((r) => r.expiresAt)).toEqual([null]);
        // The partners' bell says it is late.
        expect(news()).toEqual(['SHOP_PAYMENT_PROOF_LATE']);

        const row = await office.detail(id, '');
        expect(row).toMatchObject({ paidLate: true, unitsHeld: true });
        await act(id, 'paymentReceived');
        expect((await order(id)).status).toBe('PAID');
        expect(await shelf(product)).toBe(0);
      },
    );

    it('one in time is not late: said as before, and not found gives the 20 minutes again', async () => {
      const id = await placed('INSTAPAY', 1, 100, {
        proof: false,
        minutesAgo: 19,
      });
      expect(await picture(id)).toMatchObject({
        status: 'PAYMENT_SUBMITTED',
        paidLate: false,
      });
      expect(news()).toEqual(['SHOP_PAYMENT_PROOF_SENT']);
      await notFound(id);
      expect((await order(id)).status).toBe('AWAITING_PAYMENT');
    });

    it('its units sold meanwhile: the picture is kept, "Payment received" is refused in its own words, and nothing is recorded', async () => {
      const product = await productWithStock(1);
      const id = await lateOrder({ product });
      await orders.expireLapsed();
      await act(await placed('COD', 1, 100, { product }), 'confirm');

      expect(await picture(id)).toMatchObject({
        status: 'PAYMENT_SUBMITTED',
        paidLate: true,
        proofsSent: 1,
      });
      expect(await active(id)).toEqual([]);
      expect((await office.detail(id, '')).unitsHeld).toBe(false);

      const sales = await prisma.saleOrder.count();
      const v = await version(id);
      expect(await codeOf(act(id, 'paymentReceived'))).toBe(
        'SHOP_PAID_LATE_NO_STOCK',
      );
      const o = await order(id);
      expect([o.status, o.version, o.saleOrderId]).toEqual([
        'PAYMENT_SUBMITTED',
        v,
        null,
      ]);
      expect(await prisma.saleOrder.count()).toBe(sales);

      // The stock came back before a partner looked: the money is taken.
      await prisma.inventoryBatch.updateMany({
        where: { productId: product },
        data: { receivedQty: 2, remainingQty: 1, saleableQty: 1 },
      });
      await act(id, 'paymentReceived');
      expect((await order(id)).status).toBe('PAID');
      expect(await shelf(product)).toBe(0);
    });

    it('sets aside all of the order or none of it', async () => {
      const [one, two] = [await productWithStock(5), await productWithStock(1)];
      const id = await lateOrder({ product: one });
      await prisma.shopOrder.update({
        where: { id },
        data: {
          subtotal: 150,
          total: 225,
          lines: {
            create: { productId: two, qty: 1, unitPrice: 50, lineTotal: 50 },
          },
        },
      });
      await orders.expireLapsed();
      await act(await placed('COD', 1, 100, { product: two }), 'confirm');
      await picture(id);
      expect(await active(id)).toEqual([]);
    });

    it('not found: expired again, its units on sale, the reason given, and the right picture still taken for a week from now', async () => {
      const product = await productWithStock(1);
      const id = await lateOrder({ product, minutesAgo: 20 + WEEK - 5 });
      await picture(id);
      expect(await active(id)).toHaveLength(1);
      const { order: seen } = await notFound(id);
      expect(seen).toMatchObject({
        status: 'EXPIRED',
        reason: 'Nothing arrived',
        unitsHeld: false,
      });
      const left = Date.parse(seen.lateProofUntil!) - Date.now();
      expect(left).toBeGreaterThan(7 * DAY - MINUTE);
      expect(left).toBeLessThanOrEqual(7 * DAY);
      expect(await active(id)).toEqual([]);
      // Another picture: checked again, still late.
      expect(await picture(id)).toMatchObject({
        status: 'PAYMENT_SUBMITTED',
        paidLate: true,
        proofsSent: 2,
      });
      await act(id, 'paymentReceived');
      expect((await order(id)).status).toBe('PAID');
    });

    it('is taken for 7 days and not a minute more', async () => {
      const last = await lateOrder({ minutesAgo: 20 + WEEK - 1 });
      expect((await picture(last)).status).toBe('PAYMENT_SUBMITTED');

      const over = await lateOrder({ minutesAgo: 20 + WEEK + 1 });
      await orders.expireLapsed();
      const { number, buyerPhone } = await order(over);
      expect(
        (await orders.readPublic(number, buyerPhone, '')).lateProofUntil,
      ).toBeNull();
      files.clear();
      told.mockClear();
      expect(await codeOf(picture(over))).toBe('SHOP_ORDER_EXPIRED');
      expect(files.size).toBe(0);
      expect(told).not.toHaveBeenCalled();
      expect((await order(over)).status).toBe('EXPIRED');
    });

    it('meets the same checks as one in time: phone, type, size, something in it', async () => {
      const id = await lateOrder();
      await orders.expireLapsed();
      expect(await codeOf(picture(id, { phone: '01099999999' }))).toBe(
        'NOT_FOUND',
      );
      expect(await codeOf(picture(id, { bytes: Buffer.from('MZ not') }))).toBe(
        'PROOF_TYPE',
      );
      expect(await codeOf(picture(id, { bytes: Buffer.alloc(0) }))).toBe(
        'PROOF_EMPTY',
      );
      expect(
        await codeOf(
          picture(id, {
            bytes: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]),
          }),
        ),
      ).toBe('PROOF_TOO_LARGE');
      expect(files.size).toBe(0);
      expect((await order(id)).status).toBe('EXPIRED');
    });

    it('a cancelled order takes none, nor does an old cash order that expired', async () => {
      const id = await placed('INSTAPAY', 1, 100, { proof: false });
      await withReason(id, 'cancel');
      expect(await codeOf(picture(id))).toBe('ORDER_NOT_AWAITING_PAYMENT');
      const cash = await placed('COD', 1, 100);
      await prisma.shopOrder.update({
        where: { id: cash },
        data: { status: 'EXPIRED' },
      });
      expect(await codeOf(picture(cash))).toBe('ORDER_NOT_AWAITING_PAYMENT');
      expect(files.size).toBe(0);
    });

    it('the clock and the picture at the same moment: always kept, held once', async () => {
      for (let i = 0; i < 6; i++) {
        const product = await productWithStock(1);
        const id = await lateOrder({ product });
        const both = [() => orders.expireLapsed(), () => picture(id)];
        if (i % 2) both.reverse();
        await Promise.all(both.map((f) => f()));
        expect(await statuses(id)).toEqual([
          'AWAITING_PAYMENT',
          'EXPIRED',
          'PAYMENT_SUBMITTED',
        ]);
        expect(await active(id)).toHaveLength(1);
      }
    });

    it('two pictures at once: one is taken, the other refused, the units held once', async () => {
      const product = await productWithStock(5);
      const id = await lateOrder({ product });
      const codes = await Promise.all([
        codeOf(picture(id)),
        codeOf(picture(id)),
      ]);
      expect(codes.filter((c) => c === undefined)).toHaveLength(1);
      expect(codes).toContain('ORDER_NOT_AWAITING_PAYMENT');
      expect((await active(id)).map((r) => Number(r.qty))).toEqual([1]);
      expect(
        await prisma.shopPaymentProof.count({ where: { shopOrderId: id } }),
      ).toBe(1);
    });

    it('two late orders racing for the last unit: both pictures kept, one holds it', async () => {
      const product = await productWithStock(1);
      const ids = [await lateOrder({ product }), await lateOrder({ product })];
      await orders.expireLapsed();
      await Promise.all(ids.map((id) => picture(id)));
      const held = await Promise.all(ids.map(active));
      expect(held.map((h) => h.length).sort()).toEqual([0, 1]);
      for (const id of ids)
        expect((await order(id)).status).toBe('PAYMENT_SUBMITTED');
    });

    it('a picture while a partner cancels: one of them wins, never both', async () => {
      for (let i = 0; i < 4; i++) {
        const id = await placed('INSTAPAY', 1, 100, { proof: false });
        const v = await version(id);
        const cancel = () =>
          office.cancel(id, { version: v, reason: 'Sold out' }, partner, '');
        const [cancelled, sent] = await Promise.all([
          codeOf(cancel()),
          codeOf(picture(id)),
        ]);
        const { status } = await order(id);
        if (cancelled === undefined) {
          expect([status, sent]).toEqual([
            'CANCELLED',
            'ORDER_NOT_AWAITING_PAYMENT',
          ]);
          expect(await active(id)).toEqual([]);
        } else {
          expect([status, cancelled, sent]).toEqual([
            'PAYMENT_SUBMITTED',
            'STALE_VERSION',
            undefined,
          ]);
        }
      }
    });
  });

  /**
   * A cash order whose buyer keeps only part of it (2026-12-24). The office
   * records the return on the sale; "Delivered" and "Refused at the door" were
   * then both refused for ever, because the sale owed less than the goods.
   */
  describe('a cash order that came back in part, or whole, by hand', () => {
    const FEE = 75;
    /** 3 units at 100 plus the fee, out with the courier. */
    async function shipped(product?: string) {
      const id = await placed('COD', 3, 100, { product, fee: FEE });
      await act(id, 'confirm');
      await act(id, 'ship');
      return id;
    }
    const saleOf = async (id: string) =>
      prisma.saleOrder.findUniqueOrThrow({
        where: { id: (await order(id)).saleOrderId! },
        include: {
          items: { include: { returnItems: true } },
          paymentAllocations: { include: { payment: true } },
        },
      });
    /** What a partner records on the Sales page. */
    const bringBack = async (id: string, qty: number) => {
      const sale = await saleOf(id);
      return returns.create(
        {
          saleOrderId: sale.id,
          reason: 'Buyer kept the rest',
          items: [{ saleItemId: sale.items[0].id, qty }],
        },
        partner,
      );
    };
    const payByHand = async (id: string, amount: number) => {
      const sale = await saleOf(id);
      const made = await payments.create(
        {
          customerId: sale.customerId,
          amount,
          currency: 'EGP',
          // Today in Cairo: between midnight and 2 the UTC day is yesterday,
          // before the sale (seen 2026-12-27).
          receivedOn: businessToday(),
          method: 'CASH',
          orderId: sale.id,
        },
        partner,
      );
      return (made as { data: { id: string } }).data.id;
    };
    const shown = async (id: string) => {
      const o = await office.detail(id, '');
      return [o.cashDueEgp, o.cashRefusal];
    };
    const deliver = async (id: string, cashEgp?: string) =>
      office.deliver(
        id,
        { version: await version(id), ...(cashEgp && { cashEgp }) },
        partner,
        '',
      );
    const paidOn = async (id: string) =>
      (await saleOf(id)).paymentAllocations
        .filter((a) => a.payment.status === 'RECORDED')
        .map((a) => Number(a.amount));
    const fees = async (id: string) =>
      (
        await prisma.financialTransaction.findMany({
          where: { relatedType: 'SHOP_ORDER', relatedId: id },
          orderBy: { createdAt: 'asc' },
        })
      ).map((r) => `${r.direction} ${Number(r.amount)}`);
    /** The fee was not owed, so what came back has to be said (2026-12-27): every unit still out, good. */
    const notOwed = async (id: string) => ({
      fee: 'NOT_OWED',
      lines: (await office.detail(id, '')).returnable!.lines.map((l) => ({
        saleItemId: l.saleItemId,
        qty: l.out,
        condition: 'GOOD',
      })),
    });
    const returnedQty = async (id: string) =>
      (await saleOf(id)).items[0].returnItems.reduce(
        (n, r) => n + Number(r.qty),
        0,
      );

    it('untouched: the cash to take is the order total, shown only while it is due', async () => {
      const id = await placed('COD', 3, 100, { fee: FEE });
      expect(await shown(id)).toEqual([null, null]);
      await act(id, 'confirm');
      expect(await shown(id)).toEqual(['375.00', null]);
      await act(id, 'ship');
      expect(await shown(id)).toEqual(['375.00', null]);
      // An office page from before this change sends no amount: the total stands.
      await deliver(id);
      expect(await paidOn(id)).toEqual([300]);
      expect(await fees(id)).toEqual(['INFLOW 75']);
      expect(await shown(id)).toEqual([null, null]);
      // Paid long before the door: there is no cash to speak of.
      const instapay = await placed('INSTAPAY', 1, 100);
      await act(instapay, 'paymentReceived');
      await act(instapay, 'ship');
      expect(await shown(instapay)).toEqual([null, null]);
    });

    it('one of three came back: Delivered takes what is owed and the fee, once', async () => {
      const product = await productWithStock(5);
      const id = await shipped(product);
      await bringBack(id, 1);
      expect(await shown(id)).toEqual(['275.00', null]);

      // The partner still looks at the old amount, or none at all: told, nothing recorded.
      for (const seen of [undefined, '375.00', '274.99', '0']) {
        expect(await codeOf(deliver(id, seen))).toBe('SHOP_CASH_CHANGED');
      }
      expect(await paidOn(id)).toEqual([]);
      expect(await fees(id)).toEqual([]);
      expect((await order(id)).status).toBe('SHIPPED');

      await deliver(id, '275.00');
      expect((await order(id)).status).toBe('DELIVERED');
      expect(await paidOn(id)).toEqual([200]);
      expect(await fees(id)).toEqual(['INFLOW 75']);
      const sale = await saleOf(id);
      expect([sale.status, Number(sale.outstanding)]).toEqual(['PAID', 0]);
      expect(await shelf(product)).toBe(3);
      // The second time.
      expect(await codeOf(deliver(id, '275.00'))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
      expect(await paidOn(id)).toEqual([200]);
    });

    it('delivery was free: nothing but the goods still owed', async () => {
      const id = await placed('COD', 3, 100, { fee: 0 });
      await act(id, 'confirm');
      await act(id, 'ship');
      await bringBack(id, 2);
      await deliver(id, '100.00');
      expect(await paidOn(id)).toEqual([100]);
      expect(await fees(id)).toEqual([]);
    });

    it('money recorded by hand is still refused, even with part returned; reversed, it goes on', async () => {
      const id = await shipped();
      await bringBack(id, 1);
      const payment = await payByHand(id, 50);
      expect(await shown(id)).toEqual([null, 'SHOP_SALE_ALREADY_PAID']);
      for (const seen of ['225.00', '275.00', undefined]) {
        expect(await codeOf(deliver(id, seen))).toBe('SHOP_SALE_ALREADY_PAID');
      }
      expect(await paidOn(id)).toEqual([50]);
      expect(await fees(id)).toEqual([]);

      await payments.reverse(payment, 'Recorded by mistake', partner);
      expect(await shown(id)).toEqual(['275.00', null]);
      await deliver(id, '275.00');
      expect(await paidOn(id)).toEqual([200]);
    });

    it('paid in full by hand is told apart from returned whole: both owe nothing', async () => {
      const paid = await shipped();
      await payByHand(paid, 300);
      expect(await codeOf(deliver(paid, '75.00'))).toBe(
        'SHOP_SALE_ALREADY_PAID',
      );
      const back = await shipped();
      await bringBack(back, 3);
      expect(await shown(back)).toEqual([null, 'SHOP_SALE_RETURNED']);
      expect(await codeOf(deliver(back, '75.00'))).toBe('SHOP_SALE_RETURNED');
      expect(await fees(back)).toEqual([]);
    });

    it('everything came back by hand: "Refused at the door" closes it and returns nothing twice', async () => {
      const product = await productWithStock(5);
      const id = await shipped(product);
      await bringBack(id, 3);
      expect(await shelf(product)).toBe(5);
      await withReason(id, 'returned', { fee: 'NOT_OWED' });
      expect((await order(id)).status).toBe('RETURNED');
      expect(await shelf(product)).toBe(5);
      expect(await returnedQty(id)).toBe(3);
      expect(await paidOn(id)).toEqual([]);
      expect(await fees(id)).toEqual([]);
      expect(await codeOf(withReason(id, 'returned'))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
    });

    it('part came back by hand: "Refused at the door" returns only the rest', async () => {
      const product = await productWithStock(5);
      const id = await shipped(product);
      await bringBack(id, 1);
      await withReason(id, 'returned', await notOwed(id));
      expect(await returnedQty(id)).toBe(3);
      expect(await shelf(product)).toBe(5);
      const sale = await saleOf(id);
      expect([sale.status, Number(sale.outstanding)]).toEqual(['RETURNED', 0]);
      expect((await order(id)).status).toBe('RETURNED');
    });

    it.each([0, 1, 3])(
      'confirmed, %s of 3 returned by hand, then cancelled: every unit on the shelf once',
      async (back) => {
        const product = await productWithStock(5);
        const id = await placed('COD', 3, 100, { product });
        await act(id, 'confirm');
        if (back) await bringBack(id, back);
        await withReason(id, 'cancel');
        expect((await order(id)).status).toBe('CANCELLED');
        expect(await shelf(product)).toBe(5);
        const sale = await saleOf(id);
        expect(Number(sale.outstanding)).toBe(0);
        expect(sale.status).toBe(back ? 'RETURNED' : 'CANCELLED');
      },
    );

    it('a paid order returned by hand can still be cancelled: the rest refunded, the fee undone once', async () => {
      for (const back of [1, 3]) {
        const product = await productWithStock(5);
        const id = await placed('INSTAPAY', 3, 100, { product, fee: FEE });
        await act(id, 'paymentReceived');
        await bringBack(id, back);
        await withReason(id, 'cancel', { refunded: true });
        expect((await order(id)).status).toBe('CANCELLED');
        expect(await shelf(product)).toBe(5);
        expect(await returnedQty(id)).toBe(3);
        const refunds = await prisma.saleReturn.findMany({
          where: { saleOrderId: (await saleOf(id)).id },
        });
        expect(refunds.reduce((n, r) => n + Number(r.refundEgp), 0)).toBe(300);
        expect(await fees(id)).toEqual(['INFLOW 75', 'OUTFLOW 75']);
      }
    });

    it('a cash order sale cancelled by hand on the Sales page: the order can still be closed', async () => {
      const id = await placed('COD', 3, 100);
      await act(id, 'confirm');
      await sales.cancelOrder((await saleOf(id)).id, partner);
      expect(await shown(id)).toEqual([null, 'SHOP_SALE_RETURNED']);
      await withReason(id, 'cancel');
      expect((await order(id)).status).toBe('CANCELLED');
    });

    /** Owner 2026-12-26: "when refused on door the client should pay the delivery". */
    describe('refused at the door: the delivery fee', () => {
      const told = async (id: string) =>
        orders.presentOffice(await orders.load(id), '');

      it('no answer is refused, and nothing has moved: the same press goes through with one', async () => {
        const product = await productWithStock(5);
        const id = await shipped(product);
        const before = await version(id);
        expect(await codeOf(withReason(id, 'returned'))).toBe(
          'SHOP_FEE_ANSWER_REQUIRED',
        );
        for (const fee of ['paid', '', null, true, 75]) {
          expect(await codeOf(withReason(id, 'returned', { fee }))).toBe(
            'VALIDATION_FAILED',
          );
        }
        expect(await version(id)).toBe(before);
        expect((await order(id)).status).toBe('SHIPPED');
        expect(await shelf(product)).toBe(2);
        expect(await fees(id)).toEqual([]);
        await withReason(id, 'returned', { fee: 'PAID' });
        expect((await order(id)).status).toBe('RETURNED');
      });

      it('the courier took it: the fee is income once, the goods owe nothing and are back', async () => {
        const product = await productWithStock(5);
        const id = await shipped(product);
        await withReason(id, 'returned', { fee: 'PAID' });
        expect(await fees(id)).toEqual(['INFLOW 75']);
        expect(await paidOn(id)).toEqual([]);
        expect(await shelf(product)).toBe(5);
        const sale = await saleOf(id);
        expect([sale.status, Number(sale.outstanding)]).toEqual([
          'RETURNED',
          0,
        ]);
        const seen = await told(id);
        expect(seen.refusedFeePaid).toBe(true);
        expect(seen.reason).toBe('Buyer changed mind');
        expect(seen.history.at(-1)).toMatchObject({
          status: 'RETURNED',
          note: 'Buyer changed mind',
          money: 'FEE_PAID',
        });
        // The second time.
        expect(await codeOf(withReason(id, 'returned', { fee: 'PAID' }))).toBe(
          'SHOP_ORDER_WRONG_STATUS',
        );
        expect(await fees(id)).toEqual(['INFLOW 75']);
      });

      it.each(['NOT_OWED', 'NOT_PAID'] as const)(
        '%s: no money at all, and which of the two it was is kept',
        async (fee) => {
          const id = await shipped();
          await withReason(id, 'returned', { ...(await notOwed(id)), fee });
          expect(await fees(id)).toEqual([]);
          expect(await paidOn(id)).toEqual([]);
          const seen = await told(id);
          expect(seen.refusedFeePaid).toBe(false);
          expect(seen.history.at(-1)!.money).toBe(`FEE_${fee}`);
        },
      );

      it('delivery was free: nothing to ask, and an answer all the same records nothing', async () => {
        for (const extra of [{}, { fee: 'PAID' }]) {
          const id = await placed('COD', 1, 100, { fee: 0 });
          await act(id, 'confirm');
          await act(id, 'ship');
          await withReason(id, 'returned', extra);
          expect(await fees(id)).toEqual([]);
          const seen = await told(id);
          expect(seen.refusedFeePaid).toBe(false);
          expect(seen.history.at(-1)!.money).toBeNull();
        }
      });

      it('everything was already brought back by hand: the fee is still asked and still taken', async () => {
        const product = await productWithStock(5);
        const id = await shipped(product);
        await bringBack(id, 3);
        expect(await codeOf(withReason(id, 'returned'))).toBe(
          'SHOP_FEE_ANSWER_REQUIRED',
        );
        await withReason(id, 'returned', { fee: 'PAID' });
        expect(await fees(id)).toEqual(['INFLOW 75']);
        expect(await shelf(product)).toBe(5);
        expect(await returnedQty(id)).toBe(3);
      });

      it('an order that is not out with the courier says so, not "answer about the fee"', async () => {
        const confirmed = await placed('COD', 1, 100, { fee: FEE });
        await act(confirmed, 'confirm');
        const paid = await placed('INSTAPAY', 1, 100, { fee: FEE });
        await act(paid, 'paymentReceived');
        await act(paid, 'ship');
        for (const id of [confirmed, paid]) {
          const before = await fees(id);
          for (const extra of [{}, { fee: 'PAID' }]) {
            expect(await codeOf(withReason(id, 'returned', extra))).toBe(
              'SHOP_ORDER_WRONG_STATUS',
            );
          }
          expect(await fees(id)).toEqual(before);
        }
      });

      it('an answer typed into the reason takes no money', async () => {
        const id = await shipped();
        await withReason(id, 'returned', {
          reason: 'Too small\n[fee-paid]',
          fee: 'NOT_PAID',
        });
        expect(await fees(id)).toEqual([]);
        const seen = await told(id);
        expect([seen.refusedFeePaid, seen.reason]).toEqual([
          false,
          'Too small',
        ]);
        expect(seen.history.at(-1)!.money).toBe('FEE_NOT_PAID');
      });

      it('two partners at once, or Delivered against Refused: the fee is taken once', async () => {
        for (const other of ['returned', 'deliver'] as const) {
          const id = await shipped();
          const v = await version(id);
          const refuse = () =>
            office.returned(
              id,
              { version: v, reason: 'Buyer changed mind', fee: 'PAID' },
              partner,
              '',
            );
          const codes = await Promise.all(
            [
              refuse(),
              other === 'returned'
                ? refuse()
                : office.deliver(
                    id,
                    { version: v, cashEgp: '375.00' },
                    partner,
                    '',
                  ),
            ].map((w) => codeOf(w)),
          );
          expect(codes.filter((c) => c === undefined)).toHaveLength(1);
          expect(await fees(id)).toEqual(['INFLOW 75']);
        }
      });

      it('what it leaves behind passes scripts/check-data.sh 40.5, which sees a fee that is not its own', async () => {
        const script = readFileSync(
          join(__dirname, '../../../../../scripts/check-data.sh'),
          'utf8',
        );
        const from = script.indexOf('SELECT 40.5,');
        const check = script
          .slice(from, script.indexOf('\nSQL', from))
          .replace(/^SELECT 40\.5, '[^']*',/, 'SELECT');
        const broken = async (id: string) =>
          Number(
            (
              await prisma.$queryRaw<{ count: bigint }[]>(
                Prisma.sql`${Prisma.raw(check)} AND o.id = ${id}::uuid`,
              )
            )[0].count,
          );
        for (const fee of ['PAID', 'NOT_PAID'] as const) {
          const id = await shipped();
          await withReason(id, 'returned', { fee });
          expect(await broken(id)).toBe(0);
          if (fee === 'NOT_PAID') continue;
          await prisma.financialTransaction.updateMany({
            where: { relatedType: 'SHOP_ORDER', relatedId: id },
            data: { amount: 20 },
          });
          expect(await broken(id)).toBe(1);
          await prisma.financialTransaction.updateMany({
            where: { relatedType: 'SHOP_ORDER', relatedId: id },
            data: { amount: FEE },
          });
        }
      });
    });

    it('what it leaves behind passes scripts/check-data.sh 40.4', async () => {
      const id = await shipped();
      await bringBack(id, 1);
      await deliver(id, '275.00');
      const script = readFileSync(
        join(__dirname, '../../../../../scripts/check-data.sh'),
        'utf8',
      );
      const from = script.indexOf('SELECT 40.4,');
      const check = script.slice(
        from,
        script.indexOf('\n  -- Refused at the door', from),
      );
      const broken = async () =>
        prisma.$queryRaw<{ count: bigint }[]>(
          Prisma.sql`${Prisma.raw(check.replace(/^SELECT 40\.4, '[^']*',/, 'SELECT'))} AND o.id = ${id}::uuid`,
        );
      expect(Number((await broken())[0].count)).toBe(0);
      // It still sees a delivery whose cash was never recorded.
      await prisma.payment.updateMany({
        where: { reference: (await order(id)).number },
        data: { status: 'REVERSED' },
      });
      expect(Number((await broken())[0].count)).toBe(1);
      await prisma.payment.updateMany({
        where: { reference: (await order(id)).number },
        data: { status: 'RECORDED' },
      });
    });

    const settle = (work: Promise<unknown>[]) =>
      Promise.all(work.map((w) => codeOf(w)));

    it('two partners press Delivered at once: one is refused, the cash is taken once', async () => {
      const id = await shipped();
      await bringBack(id, 1);
      const v = await version(id);
      const press = () =>
        office.deliver(id, { version: v, cashEgp: '275.00' }, partner, '');
      const codes = await settle([press(), press()]);
      expect(codes.filter((c) => c === undefined)).toHaveLength(1);
      expect(await paidOn(id)).toEqual([200]);
      expect(await fees(id)).toEqual(['INFLOW 75']);
    });

    it('Delivered and a return at the same moment: what was paid and what came back never exceed what was sold', async () => {
      for (let i = 0; i < 6; i++) {
        const id = await shipped();
        await settle([deliver(id), bringBack(id, 1)]);
        const sale = await saleOf(id);
        const paid = (await paidOn(id)).reduce((a, b) => a + b, 0);
        const credited = (
          await prisma.saleReturn.findMany({
            where: { saleOrderId: sale.id, refundMethod: 'CREDIT_NOTE' },
          })
        ).reduce((n, r) => n + Number(r.refundEgp), 0);
        expect(paid + credited + Number(sale.outstanding)).toBe(300);
        expect(Number(sale.outstanding)).toBeGreaterThanOrEqual(0);
        if ((await order(id)).status === 'DELIVERED') expect(paid).toBe(300);
      }
    });

    it('Delivered and a payment recorded by hand at the same moment: the goods are paid once', async () => {
      for (let i = 0; i < 6; i++) {
        const id = await shipped();
        await settle([deliver(id), payByHand(id, 300)]);
        expect(await paidOn(id)).toEqual([300]);
        expect(Number((await saleOf(id)).outstanding)).toBe(0);
      }
    });

    it('two returns of the same unit at once: it comes back once', async () => {
      for (let i = 0; i < 4; i++) {
        const product = await productWithStock(5);
        const id = await shipped(product);
        await bringBack(id, 2);
        const codes = await settle([bringBack(id, 1), bringBack(id, 1)]);
        expect(codes.filter((c) => c === undefined)).toHaveLength(1);
        expect(codes).toContain('ONLY_CONFIRMED_RETURNABLE');
        expect(await returnedQty(id)).toBe(3);
        expect(await shelf(product)).toBe(5);
      }
    });

    it('a return while the order is refused at the door: no unit comes back twice', async () => {
      for (let i = 0; i < 4; i++) {
        const product = await productWithStock(5);
        const id = await shipped(product);
        await settle([
          withReason(id, 'returned', await notOwed(id)),
          bringBack(id, 1),
        ]);
        // Whichever came first, pressing again finishes it.
        if ((await order(id)).status !== 'RETURNED') {
          await withReason(id, 'returned', await notOwed(id));
        }
        expect(await returnedQty(id)).toBe(3);
        expect(await shelf(product)).toBe(5);
      }
    });
  });

  /** Cancelling says what happened to the buyer's money (2026-12-24). */
  describe('cancelling an order whose money may have arrived', () => {
    const cancel = async (id: string, over: Record<string, unknown> = {}) =>
      office.cancel(
        id,
        { version: await version(id), reason: 'Sold out', ...over },
        partner,
        '',
      );
    /** A picture really sent, so there is one to answer for. */
    const checking = async (product?: string) => {
      const id = await placed('INSTAPAY', 2, 100, { product, proof: false });
      await picture(id);
      return id;
    };
    const ledger = () => prisma.financialTransaction.count();
    const buyerSees = async (id: string) => {
      const o = await order(id);
      return orders.readPublic(o.number, o.buyerPhone, '');
    };

    it('a picture was sent: asks whether the money arrived, before anything changes', async () => {
      const id = await checking();
      for (const over of [{}, { refunded: true }]) {
        expect(await codeOf(cancel(id, over))).toBe(
          'SHOP_MONEY_ANSWER_REQUIRED',
        );
      }
      expect(await codeOf(cancel(id, { moneyArrived: 'yes' }))).toBe(
        'VALIDATION_FAILED',
      );
      expect((await order(id)).status).toBe('PAYMENT_SUBMITTED');
      expect(await active(id)).toHaveLength(1);
    });

    it('it arrived: only once it was sent back; the buyer is told, the history keeps it, the books do not', async () => {
      const product = await productWithStock(2);
      const id = await checking(product);
      const before = await ledger();
      for (const over of [{}, { refunded: false }]) {
        expect(await codeOf(cancel(id, { moneyArrived: true, ...over }))).toBe(
          'REFUND_REQUIRED',
        );
      }
      const done = await cancel(id, { moneyArrived: true, refunded: true });
      expect(done.order).toMatchObject({
        status: 'CANCELLED',
        reason: 'Sold out',
        cancelMoney: 'SENT_BACK',
        saleOrderId: null,
      });
      expect(done.order.history.at(-1)).toMatchObject({
        status: 'CANCELLED',
        note: 'Sold out',
        money: 'SENT_BACK',
      });
      expect(done.whatsappText).toContain('أعدنا إليك المبلغ');
      expect(done.whatsappText).not.toContain('[money');
      const seen = await buyerSees(id);
      expect([seen.cancelMoney, seen.reason]).toEqual([
        'SENT_BACK',
        'Sold out',
      ]);
      expect(JSON.stringify(seen)).not.toContain('[money');
      expect(await ledger()).toBe(before);
      expect(await active(id)).toEqual([]);
      // The second time.
      expect(
        await codeOf(cancel(id, { moneyArrived: true, refunded: true })),
      ).toBe('SHOP_ORDER_WRONG_STATUS');
    });

    it('it did not arrive: the buyer is still told what to do if they sent it', async () => {
      const id = await checking();
      const done = await cancel(id, { moneyArrived: false });
      expect(done.order.cancelMoney).toBe('IF_SENT');
      expect(done.order.history.at(-1)?.money).toBe('NOT_ARRIVED');
      expect(done.whatsappText).toContain('إذا كنت قد حوّلت المبلغ');
      expect(done.whatsappText).toContain(done.order.number);
    });

    it('no picture: nothing is asked, and the buyer is told all the same', async () => {
      const id = await placed('INSTAPAY', 1, 100, { proof: false });
      const done = await cancel(id);
      expect(done.order.cancelMoney).toBe('IF_SENT');
      expect(done.order.history.at(-1)?.money).toBeNull();
    });

    it('a picture not found before, then cancelled while waiting: still asked', async () => {
      const id = await checking();
      await notFound(id);
      expect((await order(id)).status).toBe('AWAITING_PAYMENT');
      expect(await codeOf(cancel(id))).toBe('SHOP_MONEY_ANSWER_REQUIRED');
      expect((await cancel(id, { moneyArrived: false })).order.status).toBe(
        'CANCELLED',
      );
    });

    it('late, its stock sold: cancelled with the money sent back', async () => {
      const product = await productWithStock(2);
      const id = await placed('INSTAPAY', 2, 100, {
        product,
        proof: false,
        minutesAgo: 30,
      });
      await placed('INSTAPAY', 2, 100, { product });
      await picture(id);
      expect(await codeOf(act(id, 'paymentReceived'))).toBe(
        'SHOP_PAID_LATE_NO_STOCK',
      );
      const done = await cancel(id, { moneyArrived: true, refunded: true });
      expect(done.order.cancelMoney).toBe('SENT_BACK');
    });

    it('paid: refunded in the books, and the buyer is told how much', async () => {
      const id = await placed('INSTAPAY', 2, 100, { fee: 75 });
      await act(id, 'paymentReceived');
      // Answering the other question does not stand in for the refund.
      expect(await codeOf(cancel(id, { moneyArrived: false }))).toBe(
        'REFUND_REQUIRED',
      );
      const done = await cancel(id, { refunded: true });
      expect(done.order.cancelMoney).toBe('REFUNDED');
      expect(done.whatsappText).toContain('275.00 جنيه');
      expect(done.order.history.at(-1)?.money).toBeNull();
    });

    it('cash on delivery: no question, and not a word about a transfer', async () => {
      for (const confirmed of [false, true]) {
        const id = await placed('COD', 1, 100);
        if (confirmed) await act(id, 'confirm');
        const done = await cancel(id, { moneyArrived: true });
        expect(done.order.cancelMoney).toBeNull();
        expect(done.order.history.at(-1)?.money).toBeNull();
        expect(done.whatsappText).not.toMatch(/إنستاباي|حوّل/);
      }
    });

    it('two partners at once, with different answers: one answer stands', async () => {
      for (let i = 0; i < 4; i++) {
        const id = await checking();
        const v = await version(id);
        const press = (over: Record<string, unknown>) =>
          office.cancel(
            id,
            { version: v, reason: 'x y', ...over },
            partner,
            '',
          );
        const codes = await Promise.all([
          codeOf(press({ moneyArrived: true, refunded: true })),
          codeOf(press({ moneyArrived: false })),
        ]);
        expect(codes.filter((c) => c === undefined)).toHaveLength(1);
        expect(codes).toContain('STALE_VERSION');
        const told = await office.detail(id, '');
        expect(
          told.history.filter((h) => h.status === 'CANCELLED'),
        ).toHaveLength(1);
        expect(told.cancelMoney).toBe(codes[0] ? 'IF_SENT' : 'SENT_BACK');
      }
    });
  });
});
