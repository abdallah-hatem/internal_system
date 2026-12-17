import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient, RefundMethod } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { ReturnsService } from '../returns/returns.service';
import { SalesService } from '../sales/sales.service';
import type { ShopEmailService } from './shop-email.service';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';

/**
 * "Today's online sales" on the office's Online orders page
 * (`GET /shop/orders/summary`, BUSINESS_LOGIC §24, 2026-12-17).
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
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-today-summary.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const DAY = 86_400_000;

suite("today's online sales (Postgres)", () => {
  let prisma: PrismaClient;
  let office: ShopOfficeService;
  let returns: ReturnsService;
  let partner: string;
  let productId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: () => Promise.resolve() } as unknown as AuditService;
    const payments = new PaymentsService(db, audit);
    const sales = new SalesService(db, audit, payments, {
      createForMultipleUsers: () => Promise.resolve({ count: 0 }),
    });
    returns = new ReturnsService(db, audit);
    const orders = new ShopOrdersService(
      db,
      new ShopSettingsService(db, audit),
      {} as NotificationsService,
      { send: () => Promise.resolve(false) } as unknown as ShopEmailService,
    );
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
    // Stock exists only through a cycle selling its goods.
    const cycle = await prisma.importCycle.create({
      data: {
        code: `SHT-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'SELLING',
      },
    });
    await prisma.cycleParticipant.create({
      data: {
        cycleId: cycle.id,
        participantType: 'CORE_PARTNER',
        partnerUserId: partner,
        contributionAmount: 10_000,
      },
    });
    productId = (
      await prisma.product.create({
        data: { name: `Tank bag ${tag}`, sku: `SHT-${tag}` },
      })
    ).id;
    await prisma.inventoryBatch.create({
      data: {
        cycleId: cycle.id,
        productId,
        receivedQty: 100,
        remainingQty: 100,
        saleableQty: 100,
        landedUnitCostEgp: 40,
        verificationStatus: 'VERIFIED',
        createdAt: new Date(Date.now() - 10 * DAY),
      },
    });
  });
  afterAll(() => prisma.$disconnect());

  /**
   * An order as checkout leaves it: priced lines, the fee, the units held on
   * the batch, the first history row. A proof sent moves InstaPay on to
   * PAYMENT_SUBMITTED, as the buyer's upload does.
   */
  async function placed(
    method: 'COD' | 'INSTAPAY',
    qty: number,
    unitPrice: number,
    fee = 75,
  ) {
    const subtotal = qty * unitPrice;
    const holdExpiresAt = new Date(Date.now() + DAY);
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
        lines: {
          create: { productId, qty, unitPrice, lineTotal: subtotal },
        },
        events: { create: { status } },
      },
    });
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId },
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
    if (method === 'INSTAPAY') {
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
    await withReason(refused, 'returned');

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
