import { randomUUID } from 'crypto';
import type { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the suites that use this talk to a real, throwaway Postgres; that is their point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { businessToday } from '../../common/dates';
import { SHOP_HOLD_MINUTES } from '../../shared-contract/shop';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { ReturnsService } from '../returns/returns.service';
import { SalesService } from '../sales/sales.service';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopDetailsService } from './shop-details.service';
import type { ShopEmailService } from './shop-email.service';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';

/**
 * The shop on a real Postgres, for the suites about what happens to an order
 * after it is placed (BUSINESS_LOGIC §24, 2026-12-27). Orders are made as
 * checkout leaves them and moved with the office's own buttons, so the sale,
 * the money and the history are the ones the business would have.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-return.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for suites that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
export const dbSuite = url ? describe : describe.skip;

export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const MINUTE = 60_000;

export const newPhone = () =>
  `010${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

export interface Placed {
  /** One line per entry: units, price, and the product when it is one made before. */
  lines?: { qty: number; price?: number; product?: string; stock?: number }[];
  fee?: number;
  phone?: string;
  name?: string;
  minutesAgo?: number;
  locale?: 'ar' | 'en';
  email?: string;
}

export function shopWorld() {
  // A skipped suite still builds this, and never connects.
  const prisma = new PrismaClient({
    datasources: { db: { url: url ?? 'postgresql://nobody@localhost/none' } },
  });
  const db = prisma as unknown as PrismaService;
  const env: Record<string, string | undefined> = {
    SHOP_TICKET_SECRET: 's'.repeat(40),
    STORE_ORIGIN: 'https://shop.test',
  };
  const logged = jest.fn((_row: Record<string, unknown>) => Promise.resolve());
  const audit = { log: logged } as unknown as AuditService;
  /** What the partners were told by the shop, and the emails buyers were sent. */
  const told = jest.fn((_to: string[], _news: Record<string, unknown>) =>
    Promise.resolve({ count: 1 }),
  );
  const send = jest.fn(
    (_to: string, _subject: string, _text: string, _receipt?: unknown) =>
      Promise.resolve(true),
  );
  const settings = new ShopSettingsService(db, audit);
  const payments = new PaymentsService(db, audit);
  const sales = new SalesService(db, audit, payments, {
    createForMultipleUsers: () => Promise.resolve({ count: 0 }),
  });
  const returns = new ReturnsService(db, audit);
  const orders = new ShopOrdersService(
    db,
    settings,
    { createForMultipleUsers: told } as unknown as NotificationsService,
    { send } as unknown as ShopEmailService,
  );
  const office = new ShopOfficeService(
    db,
    orders,
    sales,
    payments,
    returns,
    audit,
  );
  const confirm = new ShopConfirmService(
    db,
    { get: (k: string) => env[k] } as unknown as ConfigService,
    settings,
    orders,
    office,
    audit,
  );
  const details = new ShopDetailsService(db, confirm, audit);
  const ids = { cycle: '', partner: '' };

  async function open() {
    const tag = randomUUID().slice(0, 8);
    ids.partner = (
      await prisma.user.create({
        data: {
          email: `shop-after-${tag}@example.com`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
        },
      })
    ).id;
    // Stock exists only through a cycle selling its goods.
    ids.cycle = (
      await prisma.importCycle.create({
        data: {
          code: `AFT-${tag}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'SELLING',
        },
      })
    ).id;
  }
  async function close() {
    // Not left selling, nor this partner left to be told of later suites' orders.
    await prisma.importCycle.update({
      where: { id: ids.cycle },
      data: { status: 'CLOSED' },
    });
    await prisma.user.update({
      where: { id: ids.partner },
      data: { status: 'INACTIVE' },
    });
    await prisma.$disconnect();
  }

  /** A product with `qty` verified units on the suite's cycle, costing 40 each. */
  async function product(qty: number) {
    const tag = randomUUID().slice(0, 8);
    const { id } = await prisma.product.create({
      data: {
        name: `Headset ${tag}`,
        nameAr: `سماعة ${tag}`,
        sku: `AFT-${tag}`,
      },
    });
    await batch(id, qty);
    return id;
  }
  const batch = (productId: string, qty: number) =>
    prisma.inventoryBatch.create({
      data: {
        cycleId: ids.cycle,
        productId,
        receivedQty: qty,
        remainingQty: qty,
        saleableQty: qty,
        landedUnitCostEgp: 40,
        verificationStatus: 'VERIFIED',
        createdAt: new Date(Date.now() - 10 * DAY),
      },
    });

  /** An order as checkout leaves it: priced, its units held, its first step written. */
  async function placed(method: 'COD' | 'INSTAPAY', opts: Placed = {}) {
    const lines = await Promise.all(
      (opts.lines ?? [{ qty: 1 }]).map(async (l) => ({
        qty: l.qty,
        price: l.price ?? 100,
        product: l.product ?? (await product(l.stock ?? 10)),
      })),
    );
    const fee = opts.fee ?? 75;
    const subtotal = lines.reduce((n, l) => n + l.qty * l.price, 0);
    const at = new Date(Date.now() - (opts.minutesAgo ?? 0) * MINUTE);
    const holdExpiresAt = new Date(at.getTime() + SHOP_HOLD_MINUTES * MINUTE);
    const status =
      method === 'COD' ? 'AWAITING_CONFIRMATION' : 'AWAITING_PAYMENT';
    const { id } = await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        idempotencyKey: randomUUID(),
        locale: opts.locale ?? 'en',
        status,
        paymentMethod: method,
        buyerName: opts.name ?? 'Rider',
        buyerPhone: opts.phone ?? newPhone(),
        buyerEmail: opts.email,
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: '12 Abbas El Akkad',
        deliveryLatitude: 30.05,
        deliveryLongitude: 31.33,
        subtotal,
        deliveryFee: fee,
        total: subtotal + fee,
        holdExpiresAt,
        createdAt: at,
        lines: {
          create: lines.map((l) => ({
            productId: l.product,
            qty: l.qty,
            unitPrice: l.price,
            lineTotal: l.qty * l.price,
          })),
        },
        events: { create: { status, at } },
      },
    });
    for (const l of lines) {
      const b = await prisma.inventoryBatch.findFirstOrThrow({
        where: { productId: l.product },
      });
      await prisma.inventoryReservation.create({
        data: {
          batchId: b.id,
          shopOrderId: id,
          qty: l.qty,
          expiresAt: holdExpiresAt,
          status: 'ACTIVE',
        },
      });
    }
    return id;
  }

  const row = (id: string) =>
    prisma.shopOrder.findUniqueOrThrow({
      where: { id },
      include: { events: { orderBy: { at: 'asc' } }, reservations: true },
    });
  const version = async (id: string) => (await row(id)).version;

  const press = async (
    id: string,
    action: 'confirm' | 'paymentReceived' | 'ship' | 'deliver',
  ) => office[action](id, { version: await version(id) }, ids.partner, '');

  /** The buyer's picture of the transfer, as the upload leaves the order. */
  async function proofSent(id: string) {
    await prisma.inventoryReservation.updateMany({
      where: { shopOrderId: id },
      data: { expiresAt: null },
    });
    await prisma.shopOrder.update({
      where: { id },
      data: {
        status: 'PAYMENT_SUBMITTED',
        holdExpiresAt: null,
        version: { increment: 1 },
        events: { create: { status: 'PAYMENT_SUBMITTED' } },
      },
    });
  }

  /** Taken along its own road to where it is asked to be, with the office's buttons. */
  async function orderAt(
    method: 'COD' | 'INSTAPAY',
    at: 'READY' | 'SHIPPED' | 'DELIVERED',
    opts: Placed = {},
  ) {
    const id = await placed(method, opts);
    if (method === 'COD') await press(id, 'confirm');
    else {
      await proofSent(id);
      await press(id, 'paymentReceived');
    }
    if (at !== 'READY') await press(id, 'ship');
    if (at === 'DELIVERED') await press(id, 'deliver');
    return id;
  }

  const seen = (id: string) => office.detail(id, '');
  const buyerSees = async (id: string) => {
    const o = await row(id);
    return orders.readPublic(o.number, o.buyerPhone, '');
  };
  const saleOf = async (id: string) =>
    prisma.saleOrder.findUniqueOrThrow({
      where: { id: (await row(id)).saleOrderId! },
      include: {
        items: {
          include: { returnItems: true },
          orderBy: { createdAt: 'asc' },
        },
        returns: true,
        paymentAllocations: true,
      },
    });
  /** What a partner records on the Sales page. */
  const returnByHand = async (id: string, qty: number, restock = true) => {
    const sale = await saleOf(id);
    return returns.create(
      {
        saleOrderId: sale.id,
        reason: 'Recorded on the Sales page',
        items: [{ saleItemId: sale.items[0].id, qty, restock }],
      },
      ids.partner,
    );
  };
  /** The order's delivery fee in the books, oldest first. */
  const fees = async (id: string) =>
    (
      await prisma.financialTransaction.findMany({
        where: { relatedType: 'SHOP_ORDER', relatedId: id },
        orderBy: { createdAt: 'asc' },
      })
    ).map((r) => `${r.direction} ${Number(r.amount)}`);
  /** Units of a product the shelf can sell. */
  const shelf = async (productId: string) =>
    (await prisma.inventoryBatch.findMany({ where: { productId } })).reduce(
      (n, b) => n + Number(b.saleableQty),
      0,
    );

  return {
    prisma,
    env,
    ids,
    logged,
    told,
    send,
    settings,
    payments,
    sales,
    returns,
    orders,
    office,
    confirm,
    details,
    open,
    close,
    product,
    batch,
    placed,
    proofSent,
    orderAt,
    press,
    row,
    version,
    seen,
    buyerSees,
    saleOf,
    returnByHand,
    fees,
    shelf,
    today: businessToday,
  };
}

/** The refusal's code, or undefined when it went through. */
export async function codeOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const body = (e as Partial<HttpException>).getResponse?.() as
      { code?: string } | undefined;
    if (!body?.code) throw e;
    return body.code;
  }
  return undefined;
}
