import { mediaUrl } from '../files/r2';
import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/unique-violation';
import { badRequest, conflict, notFound } from '../../common/api-error';
import { shopStock } from '../../common/available-stock';
import { holdUnits, lockBatchesOf } from '../../common/batch-stock';
import { storageForEnvironment, type StorageAdapter } from '../files/storage';
import { NotificationsService } from '../notifications/notifications.service';
import {
  SHOP_HOLD_MINUTES,
  SHOP_MAX_QTY_PER_LINE,
  SHOP_PROOF_MAX_BYTES,
  createShopOrderSchema,
  normaliseEgMobile,
  normaliseShopOrderNumber,
  shopPaymentProofFieldsSchema,
  type OfficeShopOrder,
  type PublicShopOrder,
  type ShopChangedDetails,
  type ShopOrderStatus,
  type ShopPriceChanged,
} from '../../shared-contract/shop';
import { shopPrices } from './shop-catalogue.service';
import { ShopEmailService } from './shop-email.service';
import {
  cancelMoney,
  readMoneyNote,
  refusedFeePaid,
} from './shop-cancel-money';
import {
  cameBack,
  justCameBack,
  returnable,
  returnedAs,
  returnsOf,
  SALE_RETURNS_SELECT,
} from './shop-came-back';
import { cashDue, SALE_CASH_SELECT } from './shop-cash';
import { feeRows, type FeeRow } from './shop-fee';
import type { Shopper } from './shop-identity';
import { buyerMessage, whatsappUrl } from './shop-messages';
import { guardPhone } from './shop-phone-past';
import { keepShopper } from './shop-shoppers.service';
import {
  EXPIRES_ON_A_CLOCK,
  HOLD_ON_A_CLOCK,
  isLapsed,
  isMove,
  isPartReturn,
  lateProofUntil,
  paidLate,
  takesProof,
} from './shop-order-status';
import {
  ShopSettingsService,
  instapayOf,
  toSettings,
} from './shop-settings.service';
import { parseOrRefuse } from './zod-refusal';

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const MINUTE = 60 * 1000;

/** A partner's name where there is one; the login otherwise. */
const nameOf = (u: {
  email: string;
  partner: { displayName: string } | null;
}) => u.partner?.displayName ?? u.email;

/** Everything a shop order is read with. */
export const ORDER_INCLUDE = {
  lines: {
    orderBy: { id: 'asc' as const },
    include: {
      product: {
        select: {
          slug: true,
          name: true,
          nameAr: true,
          fileAssets: {
            where: { variant: 'ORIGINAL' as const },
            orderBy: [
              { isPrimary: 'desc' as const },
              { createdAt: 'asc' as const },
            ],
            take: 1,
            select: {
              objectKey: true,
              derivatives: {
                where: { variant: 'THUMB' as const },
                select: { objectKey: true },
              },
            },
          },
        },
      },
    },
  },
  events: {
    orderBy: { at: 'asc' as const },
    include: {
      by: {
        select: { email: true, partner: { select: { displayName: true } } },
      },
    },
  },
  proofs: { orderBy: { createdAt: 'asc' as const } },
  saleOrder: {
    select: { orderNo: true, ...SALE_CASH_SELECT, ...SALE_RETURNS_SELECT },
  },
  // Whether its units are set aside now (§24: a late payment may have none).
  // Who last asked a cash order's buyer to confirm it, on WhatsApp.
  confirmAskedBy: {
    select: { email: true, partner: { select: { displayName: true } } },
  },
  _count: {
    select: { reservations: { where: { status: 'ACTIVE' as const } } },
  },
} satisfies Prisma.ShopOrderInclude;

export type LoadedOrder = Prisma.ShopOrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}> & {
  /** Its delivery fee in the books: taken, and given back (`shop-fee.ts`). */
  feeRows: FeeRow[];
};

/**
 * What a proof may be, by its first bytes — never by the name or the type the
 * browser claims. HEIC is what an iPhone screenshot often is.
 */
export function sniffProof(bytes: Buffer): string | null {
  const head = bytes.subarray(0, 12);
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return 'image/jpeg';
  if (
    head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  if (head.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1');
    if (['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis'].includes(brand))
      return 'image/heic';
  }
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  return null;
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

/**
 * A rider's order, from checkout to the office (BUSINESS_LOGIC §24,
 * 2026-12-17). The public half: placing it, reading it with number and phone,
 * sending the InstaPay proof, and the clock that expires an unpaid or
 * unconfirmed one. The office's actions are `ShopOfficeService`.
 */
@Injectable()
export class ShopOrdersService {
  private readonly log = new Logger(ShopOrdersService.name);
  private storage: StorageAdapter = storageForEnvironment();

  constructor(
    private prisma: PrismaService,
    private settings: ShopSettingsService,
    private notifications: NotificationsService,
    private email: ShopEmailService,
  ) {}

  // ── Placing ─────────────────────────────────────────────────────────

  /**
   * Place an order: priced by the server, stock held, one transaction.
   *
   * `created` is false when the idempotency key already made an order — a
   * double tap or a retry gets that order back, never a second one, and the
   * unique index on the key settles two requests that arrive together.
   */
  async place(body: unknown, imageBase: string, shopper?: Shopper) {
    // The honeypot: a field no person sees. Anything in it is a bot.
    if (
      body &&
      typeof body === 'object' &&
      'website' in body &&
      (body as { website?: unknown }).website !== undefined &&
      (body as { website?: unknown }).website !== ''
    ) {
      throw badRequest('SPAM', 'This order looks automated and was refused.');
    }
    const input = parseOrRefuse(createShopOrderSchema, body);

    const again = await this.byKey(input.idempotencyKey, input.buyer.phone);
    if (again)
      return { order: this.presentPublic(again, imageBase), created: false };

    if (shopper && !input.buyer.email) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Signed-in orders need an email for order updates.',
        { fields: 'buyer.email' },
      );
    }

    // The clock, read when stock is about to be checked: an order whose hold
    // ran out is marked expired here as well as by the job.
    await this.expireLapsed();

    const row = await this.settings.row();
    const s = toSettings(row);
    if (row.maintenanceMode) {
      throw badRequest(
        'MAINTENANCE',
        'The shop is down for maintenance. Try again a little later.',
      );
    }
    if (!s.ordersOpen) {
      throw badRequest(
        'SHOP_CLOSED',
        'The shop is not taking orders right now.',
      );
    }
    if (input.paymentMethod === 'COD' && !s.codEnabled) {
      throw badRequest(
        'COD_DISABLED',
        'Cash on delivery is not offered right now.',
      );
    }
    if (input.paymentMethod === 'INSTAPAY' && !instapayOf(s)) {
      throw badRequest(
        'INSTAPAY_UNAVAILABLE',
        'InstaPay is not set up yet; choose cash on delivery.',
      );
    }
    const fee = s.deliveryFees.find(
      (f) => f.governorate === input.address.governorate && f.enabled,
    );
    if (!fee) {
      throw badRequest(
        'GOVERNORATE_NOT_DELIVERED',
        `We do not deliver to ${input.address.governorate} yet.`,
        { governorate: input.address.governorate },
      );
    }

    // Summed per product: two lines of 6 are 12 of one product.
    const wanted = new Map<string, Prisma.Decimal>();
    for (const line of input.lines) {
      wanted.set(
        line.productId,
        (wanted.get(line.productId) ?? D(0)).add(line.qty),
      );
    }
    for (const qty of wanted.values()) {
      if (qty.gt(SHOP_MAX_QTY_PER_LINE)) {
        throw badRequest(
          'SHOP_QTY_LIMIT',
          `At most ${SHOP_MAX_QTY_PER_LINE} of one product per order.`,
          { max: SHOP_MAX_QTY_PER_LINE },
        );
      }
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const placed = await this.placeOnce(
          input,
          s,
          D(fee.feeEgp),
          wanted,
          shopper,
        );
        await this.afterPlaced(placed.id);
        const order = await this.load(placed.id);
        return { order: this.presentPublic(order, imageBase), created: true };
      } catch (e) {
        // The same key placed by a request that arrived alongside this one: that
        // order is the answer, whatever this one was refused for meanwhile (it
        // took the last unit, or the price moved in between).
        const winner = await this.byKey(
          input.idempotencyKey,
          input.buyer.phone,
        );
        if (winner)
          return {
            order: this.presentPublic(winner, imageBase),
            created: false,
          };
        // Otherwise only a random number already taken is worth another try.
        if (!isUniqueViolation(e) || attempt >= 3) throw e;
      }
    }
  }

  private async placeOnce(
    input: ReturnType<typeof createShopOrderSchema.parse>,
    s: ReturnType<typeof toSettings>,
    feeEgp: Prisma.Decimal,
    wanted: Map<string, Prisma.Decimal>,
    shopper?: Shopper,
  ) {
    const ids = [...wanted.keys()];
    return this.prisma.$transaction(async (tx) => {
      await guardPhone(tx, input.buyer.phone, input.paymentMethod);
      const products = await tx.product.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          name: true,
        },
      });
      const prices = await shopPrices(tx, { id: { in: ids } });
      for (const id of ids) {
        const p = products.find((x) => x.id === id);
        if (!p || !prices.has(id)) {
          // A product that does not exist reads the same as one not for sale:
          // the buyer can do nothing different about either.
          throw badRequest(
            'PRODUCT_UNAVAILABLE',
            `${p?.name ?? 'A product in the cart'} is not for sale on the shop.`,
            { product: p?.name ?? id },
          );
        }
      }

      // The server's price now: retail, else the default. Whatever the cart said is not read.
      const lines = products.map((p) => {
        const unit = D(prices.get(p.id)!);
        const qty = wanted.get(p.id)!;
        return {
          productId: p.id,
          qty: qty.toNumber(),
          unitPrice: unit,
          lineTotal: unit.mul(qty),
        };
      });
      const subtotal = lines.reduce((sum, l) => sum.add(l.lineTotal), D(0));
      const free =
        s.freeDeliveryFromEgp !== null && subtotal.gte(s.freeDeliveryFromEgp);
      const deliveryFee = free ? D(0) : feeEgp;
      const total = subtotal.add(deliveryFee);
      // The buyer agreed to the total they saw, and to no other (§24,
      // 2026-12-24). Before the stock, so a price is never changed on them
      // behind a refusal about something else.
      if (input.seenTotalEgp !== undefined && !total.eq(input.seenTotalEgp)) {
        throw badRequest(
          'PRICE_CHANGED',
          `The total is now ${total.toFixed(2)} EGP, not the ${input.seenTotalEgp} EGP the buyer saw; nothing was ordered.`,
          {
            subtotalEgp: subtotal.toFixed(2),
            deliveryFeeEgp: deliveryFee.toFixed(2),
            totalEgp: total.toFixed(2),
          } satisfies ShopPriceChanged,
        );
      }

      // Locked before the shelf and its holds are read (§3, 2026-11-29): two
      // checkouts racing for the last unit queue here, and the second reads
      // the first one's hold.
      await lockBatchesOf(tx, ids);
      const available = await shopStock(tx, ids);
      for (const p of products) {
        if (wanted.get(p.id)!.gt(available.get(p.id) ?? D(0))) {
          // Never the count: the public API says only that there is not enough.
          throw badRequest(
            'NOT_ENOUGH_STOCK',
            `There is not enough of ${p.name} for this order.`,
            { product: p.name },
          );
        }
      }

      if (
        input.paymentMethod === 'COD' &&
        s.codMaxTotalEgp !== null &&
        total.gt(s.codMaxTotalEgp)
      ) {
        throw badRequest(
          'COD_LIMIT',
          `Cash on delivery is for orders up to ${s.codMaxTotalEgp} EGP; pay by InstaPay instead.`,
          { max: s.codMaxTotalEgp },
        );
      }

      const status: ShopOrderStatus =
        input.paymentMethod === 'INSTAPAY'
          ? 'AWAITING_PAYMENT'
          : 'AWAITING_CONFIRMATION';
      const holdExpiresAt = new Date(Date.now() + SHOP_HOLD_MINUTES * MINUTE);
      if (shopper) await keepShopper(tx, shopper);
      const order = await tx.shopOrder.create({
        data: {
          number: `SF-${crypto.randomInt(1_000_000, 10_000_000)}`,
          idempotencyKey: input.idempotencyKey,
          ...(shopper && { owner: { create: { shopper: shopper.id } } }),
          locale: input.locale,
          status,
          paymentMethod: input.paymentMethod,
          buyerName: input.buyer.name,
          buyerPhone: input.buyer.phone,
          buyerEmail: input.buyer.email ?? null,
          governorate: input.address.governorate,
          city: input.address.city,
          deliveryLatitude: input.address.pin?.lat,
          deliveryLongitude: input.address.pin?.lng,
          addressLine: input.address.line,
          addressNotes: input.address.notes || null,
          subtotal,
          deliveryFee,
          total,
          holdExpiresAt,
          lines: { create: lines },
          events: { create: { status } },
        },
      });
      await holdUnits(
        tx,
        { shopOrderId: order.id },
        wanted,
        holdExpiresAt,
        () =>
          conflict(
            'STOCK_TAKEN_MEANWHILE',
            'Some of that stock was taken while your order was being placed. Please try again.',
          ),
      );
      return order;
    });
  }

  /** After the commit: the partners are told, and the buyer gets the first message. */
  private async afterPlaced(id: string) {
    const order = await this.load(id);
    await this.tellPartners('SHOP_ORDER_PLACED', order);
    await this.tellBuyer(order);
  }

  private async byKey(key: string, phone: string) {
    const found = await this.read({ idempotencyKey: key });
    if (!found) return null;
    // A key is the checkout page's own secret; it answers only to the phone
    // that placed it, never with someone else's address.
    if (found.buyerPhone !== phone) {
      throw conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'This checkout was already used for another order. Reload the page and try again.',
      );
    }
    return found;
  }

  // ── Reading ─────────────────────────────────────────────────────────

  // Never infer ownership from phone or email. A retry cannot claim a guest order.
  async history(shopper: string) {
    const [orders, kept] = await Promise.all([
      this.prisma.shopOrder.findMany({
        where: { owner: { shopper } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
        select: {
          number: true,
          createdAt: true,
          total: true,
          status: true,
          buyerName: true,
          buyerPhone: true,
          buyerEmail: true,
          governorate: true,
          city: true,
          addressLine: true,
          addressNotes: true,
          deliveryLatitude: true,
          deliveryLongitude: true,
        },
      }),
      this.prisma.shopSavedDetails.findUnique({
        where: { shopperId: shopper },
      }),
    ]);
    // What they saved in their account wins over where the last order went (§24, 2026-12-31).
    const last = orders[0];
    const to =
      kept ??
      (last && { ...last, name: last.buyerName, phone: last.buyerPhone });
    return {
      delivery: to
        ? {
            name: to.name,
            phone: to.phone,
            email: last?.buyerEmail ?? '',
            governorate: to.governorate,
            city: to.city,
            line: to.addressLine,
            notes: to.addressNotes ?? '',
            pin:
              to.deliveryLatitude === null || to.deliveryLongitude === null
                ? null
                : { lat: to.deliveryLatitude, lng: to.deliveryLongitude },
          }
        : null,
      /** Whether they saved those themselves, or they are the last order's. */
      kept: !!kept,
      orders: orders.map((o) => ({
        number: o.number,
        phone: o.buyerPhone,
        status: o.status,
        createdAt: o.createdAt.toISOString(),
        total: o.total.toFixed(2),
      })),
    };
  }

  /** Number AND phone, or not found — the same answer for either one wrong. */
  async readPublic(number: string, phone: unknown, imageBase: string) {
    const order = await this.byNumberAndPhone(number, phone);
    return this.presentPublic(await this.expireIfLapsed(order), imageBase);
  }

  private async byNumberAndPhone(number: string, phone: unknown) {
    const normalised =
      typeof phone === 'string' ? normaliseEgMobile(phone.trim()) : '';
    const order = await this.read({
      number: normaliseShopOrderNumber(String(number ?? '')),
    });
    if (!order || !normalised || order.buyerPhone !== normalised) {
      throw notFound('shopOrder');
    }
    return order;
  }

  async load(id: string): Promise<LoadedOrder> {
    const order = await this.read({ id });
    if (!order) throw notFound('shopOrder');
    return order;
  }

  private async read(
    where: Prisma.ShopOrderWhereUniqueInput,
  ): Promise<LoadedOrder | null> {
    const order = await this.prisma.shopOrder.findUnique({
      where,
      include: ORDER_INCLUDE,
    });
    if (!order) return null;
    // The fee is recorded with the sale or later, so before one there is none.
    const fee = order.saleOrderId ? await feeRows(this.prisma, order.id) : [];
    return { ...order, feeRows: fee };
  }

  // ── The InstaPay proof ──────────────────────────────────────────────

  /**
   * The buyer's transfer screenshot. Kept privately; never replaces an
   * earlier one. The order moves to PAYMENT_SUBMITTED and its hold stops
   * running out while the office checks the money arrived.
   *
   * A picture that arrives after the time to pay ran out is kept the same way
   * (2026-12-24): the money may have been sent. The order is checked as a late
   * payment, the partners are told it is late, and its units are set aside
   * again when all of them are still free.
   */
  async addProof(
    number: string,
    fields: unknown,
    file: { buffer: Buffer; size: number } | undefined,
    imageBase: string,
  ) {
    const f = parseOrRefuse(shopPaymentProofFieldsSchema, fields);
    const order = await this.byNumberAndPhone(number, f.phone);
    if (!file?.buffer?.length)
      throw badRequest('PROOF_EMPTY', 'No file was sent.');
    if (file.buffer.length > SHOP_PROOF_MAX_BYTES) {
      throw badRequest('PROOF_TOO_LARGE', 'The file is larger than 5 MB.', {
        mb: SHOP_PROOF_MAX_BYTES / 1024 / 1024,
      });
    }
    const mime = sniffProof(file.buffer);
    if (!mime) {
      throw badRequest(
        'PROOF_TYPE',
        'Send a photo (JPEG, PNG, WebP, HEIC) or a PDF of the transfer.',
      );
    }
    takesProof(order);

    const objectKey = `shop-proofs/${order.id}/${crypto.randomUUID()}.${EXT[mime]}`;
    await this.storage.put(objectKey, file.buffer);

    const late = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM shop_orders WHERE id = ${order.id}::uuid FOR UPDATE`;
      const o = await tx.shopOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: { lines: true },
      });
      // Read again under the lock: the office or the clock may have moved it, or corrected whose phone opens it.
      if (o.buyerPhone !== order.buyerPhone) throw notFound('shopOrder');
      const now = new Date();
      const isLate = takesProof(o, now) === 'LATE';
      if (isLate) {
        // The clock may not have marked it yet; the history says both.
        if (o.status !== 'EXPIRED') await this.markExpired(tx, o.id, now);
        await this.holdAgainIfFree(tx, o);
      } else {
        // No clock while the office checks (GUESS 2026-12-17, plan §3).
        await tx.inventoryReservation.updateMany({
          where: { shopOrderId: o.id, status: 'ACTIVE' },
          data: { expiresAt: null },
        });
      }
      await tx.shopPaymentProof.create({
        data: {
          shopOrderId: o.id,
          objectKey,
          mimeType: mime,
          sizeBytes: file.buffer.length,
          reference: f.reference || null,
        },
      });
      await tx.shopOrder.update({
        where: { id: o.id },
        data: {
          status: 'PAYMENT_SUBMITTED',
          holdExpiresAt: null,
          version: { increment: 1 },
          events: {
            create: {
              status: 'PAYMENT_SUBMITTED',
              note: f.reference || null,
              // After the EXPIRED it may follow in this same instant.
              at: new Date(now.getTime() + 1),
            },
          },
        },
      });
      return isLate;
    });

    const updated = await this.load(order.id);
    await this.tellPartners(
      late ? 'SHOP_PAYMENT_PROOF_LATE' : 'SHOP_PAYMENT_PROOF_SENT',
      updated,
    );
    await this.tellBuyer(updated);
    return this.presentPublic(updated, imageBase);
  }

  /**
   * A late payment's units, set aside again with no clock, as a picture in
   * time does — all of them or none: half an order kept for a buyer whose
   * money may not be there helps nobody. Without them the picture is still
   * kept, and "Payment received" looks at the shelf (§24).
   */
  private async holdAgainIfFree(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      number: string;
      lines: { productId: string; qty: number }[];
    },
  ) {
    const wanted = new Map<string, Prisma.Decimal>();
    for (const l of order.lines) {
      wanted.set(l.productId, D(l.qty).add(wanted.get(l.productId) ?? 0));
    }
    const ids = [...wanted.keys()];
    await lockBatchesOf(tx, ids);
    const available = await shopStock(tx, ids);
    if (ids.some((id) => wanted.get(id)!.gt(available.get(id) ?? D(0)))) return;
    await holdUnits(tx, { shopOrderId: order.id }, wanted, null, () =>
      conflict(
        'STALE_VERSION',
        `Order ${order.number} was changed by someone else meanwhile. Open it again.`,
        { order: order.number },
      ),
    );
  }

  // ── The clock ───────────────────────────────────────────────────────

  /**
   * The clock (§24, owner 2026-12-17: holds last 20 minutes). An InstaPay order
   * with no proof by its deadline is EXPIRED and its units go back. A cash
   * order past its hold is not expired (GUESS 2026-12-17): its units go back,
   * it stays awaiting the buyer's yes, and confirming takes the stock again. Run by
   * the job, and before anything reads stock or an order.
   */
  async expireLapsed(now = new Date()) {
    const lapsed = await this.prisma.shopOrder.findMany({
      where: {
        status: { in: [...EXPIRES_ON_A_CLOCK] },
        holdExpiresAt: { lte: now },
      },
      select: { id: true },
      take: 200,
    });
    let expired = 0;
    for (const { id } of lapsed) {
      if (await this.expireOne(id, now)) expired++;
    }
    // A hold past its time already counts for nothing (`liveHeldByBatch`);
    // this marks it so, for the cash orders the clock does not end.
    const { count: released } =
      await this.prisma.inventoryReservation.updateMany({
        where: {
          status: 'ACTIVE',
          shopOrder: {
            status: 'AWAITING_CONFIRMATION',
            holdExpiresAt: { lte: now },
          },
        },
        data: { status: 'RELEASED', releasedAt: now },
      });
    return { expired, released };
  }

  private async expireIfLapsed(order: LoadedOrder): Promise<LoadedOrder> {
    if (!isLapsed(order)) return order;
    await this.expireOne(order.id);
    return this.load(order.id);
  }

  private async expireOne(id: string, now = new Date()): Promise<boolean> {
    const done = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM shop_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const order = await tx.shopOrder.findUniqueOrThrow({ where: { id } });
      if (!isLapsed(order, now)) return false;
      await this.markExpired(tx, id, new Date());
      return true;
    });
    if (done) await this.tellBuyer(await this.load(id));
    return done;
  }

  /**
   * The order row is locked by the caller. `holdExpiresAt` stays: the days a
   * late picture is still taken count from it.
   */
  private async markExpired(
    tx: Prisma.TransactionClient,
    id: string,
    now: Date,
  ) {
    await tx.inventoryReservation.updateMany({
      where: { shopOrderId: id, status: 'ACTIVE' },
      data: { status: 'RELEASED', releasedAt: now },
    });
    await tx.shopOrder.update({
      where: { id },
      data: {
        status: 'EXPIRED',
        version: { increment: 1 },
        events: { create: { status: 'EXPIRED', at: now } },
      },
    });
  }

  // ── Telling people ──────────────────────────────────────────────────

  /** The partners' bell (and phones). After the commit; a failure is logged, never thrown. */
  async tellPartners(
    code:
      | 'SHOP_ORDER_PLACED'
      | 'SHOP_PAYMENT_PROOF_SENT'
      | 'SHOP_PAYMENT_PROOF_LATE'
      | 'SHOP_ORDER_CONFIRMED_BY_BUYER'
      | 'SHOP_ORDER_CANCELLED_BY_BUYER'
      | 'SHOP_ORDER_CONFIRM_SOLD_OUT',
    order: LoadedOrder,
    more: Record<string, string> = {},
  ) {
    try {
      const partners = await this.prisma.user.findMany({
        where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
        select: { id: true },
      });
      if (partners.length === 0) return;
      await this.notifications.createForMultipleUsers(
        partners.map((p) => p.id),
        {
          eventType: code,
          code,
          params: {
            number: order.number,
            buyer: order.buyerName,
            total: order.total.toFixed(2),
            ...more,
          },
          payload: { shopOrderId: order.id },
          push: { tag: `shop-order-${order.id}` },
        },
      );
    } catch (err) {
      this.log.warn(
        `${code} for ${order.number} not sent: ${(err as Error).message}`,
      );
    }
  }

  /**
   * The buyer's message for the order's current status: the email, when they
   * gave one and email is set up, and the WhatsApp text the office sends.
   * Never throws.
   */
  async tellBuyer(order: LoadedOrder) {
    const row = await this.settings.row();
    const last = order.events.at(-1);
    const partReturn = !!last && isPartReturn(last);
    const back =
      partReturn || order.status === 'RETURNED'
        ? justCameBack(
            order,
            !!last && readMoneyNote(last).money === 'FEE_GIVEN_BACK',
          )
        : null;
    const message = buyerMessage(
      {
        number: order.number,
        status: order.status,
        paymentMethod: order.paymentMethod,
        locale: order.locale,
        buyerName: order.buyerName,
        buyerPhone: order.buyerPhone,
        total: order.total.toFixed(2),
        reason: order.reason,
        payBy: order.holdExpiresAt,
        paidLate: paidLate(order.events),
        cancelMoney: cancelMoney(order),
        refusedFeeEgp: refusedFeePaid(order)
          ? order.deliveryFee.toFixed(2)
          : null,
        returnedAs: returnedAs(order),
        cameBack: back,
      },
      {
        instapay: instapayOf(toSettings(row)),
        brandEn: row.brandNameEn,
        brandAr: row.brandNameAr,
      },
    );
    const text = message.text;
    const emailSent = order.buyerEmail
      ? await this.email.send(order.buyerEmail, message.subject, message.text, {
          ...this.presentPublic(order, ''),
          locale: order.locale,
          partReturn,
        })
      : false;
    return {
      whatsappText: text,
      whatsappUrl: whatsappUrl(order.buyerPhone, text),
      emailSent,
    };
  }

  // ── What each side sees ─────────────────────────────────────────────

  presentPublic(o: LoadedOrder, imageBase: string): PublicShopOrder {
    const now = new Date();
    return {
      number: o.number,
      status: o.status,
      paymentMethod: o.paymentMethod,
      createdAt: o.createdAt.toISOString(),
      // The buyer sees a deadline only when there is one to meet: paying. A
      // cash order waits for their yes, and is never told anything is held.
      holdExpiresAt:
        EXPIRES_ON_A_CLOCK.includes(o.status) && o.holdExpiresAt
          ? o.holdExpiresAt.toISOString()
          : null,
      readAt: now.toISOString(),
      paidLate: paidLate(o.events),
      lateProofUntil: lateProofUntil(o, now)?.toISOString() ?? null,
      buyerName: o.buyerName,
      governorate: o.governorate as PublicShopOrder['governorate'],
      city: o.city,
      lines: o.lines.map((l) => {
        const asset = l.product.fileAssets[0];
        const key = asset
          ? (asset.derivatives[0]?.objectKey ?? asset.objectKey)
          : null;
        return {
          productId: l.productId,
          slug: l.product.slug ?? '',
          name: l.product.name,
          nameAr: l.product.nameAr,
          image: key
            ? mediaUrl(key, `${imageBase}/portal/images/${key}`)
            : null,
          qty: l.qty,
          unitPriceEgp: l.unitPrice.toFixed(2),
          lineTotalEgp: l.lineTotal.toFixed(2),
        };
      }),
      subtotalEgp: o.subtotal.toFixed(2),
      deliveryFeeEgp: o.deliveryFee.toFixed(2),
      totalEgp: o.total.toFixed(2),
      reason: o.reason,
      cancelMoney: cancelMoney(o),
      refusedFeePaid: refusedFeePaid(o),
      returnedAs: returnedAs(o),
      cameBack: cameBack(o),
      proofsSent: o.proofs.length,
      // Part of it coming back is not a second delivery (`cameBack` says it), and a corrected phone is nobody's step.
      timeline: o.events.filter(isMove).map((e) => ({
        status: e.status,
        at: e.at.toISOString(),
      })),
    };
  }

  presentOffice(
    o: LoadedOrder,
    imageBase: string,
    phonePast?: OfficeShopOrder['phonePast'],
  ): OfficeShopOrder {
    const cash =
      o.paymentMethod === 'COD' &&
      (o.status === 'CONFIRMED' || o.status === 'SHIPPED') &&
      o.saleOrder
        ? cashDue(o, o.saleOrder)
        : null;
    return {
      ...this.presentPublic(o, imageBase),
      holdExpiresAt:
        HOLD_ON_A_CLOCK.includes(o.status) && o.holdExpiresAt
          ? o.holdExpiresAt.toISOString()
          : null,
      id: o.id,
      version: o.version,
      buyerPhone: o.buyerPhone,
      buyerEmail: o.buyerEmail,
      deliveryPin:
        o.deliveryLatitude != null && o.deliveryLongitude != null
          ? { lat: o.deliveryLatitude, lng: o.deliveryLongitude }
          : null,
      addressLine: o.addressLine,
      addressNotes: o.addressNotes,
      customerId: o.customerId,
      saleOrderId: o.saleOrderId,
      saleOrderNo: o.saleOrder?.orderNo ?? null,
      unitsHeld: o._count.reservations > 0,
      cashDueEgp: cash && 'total' in cash ? cash.total.toFixed(2) : null,
      cashRefusal: cash && 'refusal' in cash ? cash.refusal : null,
      returnable: returnable(o),
      returns: returnsOf(o),
      confirmAskedAt: o.confirmAskedAt?.toISOString() ?? null,
      confirmAskedBy: o.confirmAskedBy ? nameOf(o.confirmAskedBy) : null,
      confirmAsk: null,
      phonePast,
      // Behind the office's login, never a public link (§24).
      proofs: o.proofs.map((p) => ({
        id: p.id,
        url: `${imageBase}/shop/orders/${o.id}/proofs/${p.id}`,
        reference: p.reference,
        sentAt: p.createdAt.toISOString(),
      })),
      history: o.events.map((e) => ({
        status: e.status,
        at: e.at.toISOString(),
        by: e.by ? nameOf(e.by) : null,
        byClock: e.byClock,
        ...readMoneyNote(e),
        returnId: e.saleReturnId,
        changedFrom: e.changedFrom as ShopChangedDetails | null,
      })),
    };
  }

  /** A proof's bytes, for the office. */
  async proofFile(orderId: string, proofId: string) {
    const proof = await this.prisma.shopPaymentProof.findFirst({
      where: { id: proofId, shopOrderId: orderId },
    });
    if (!proof) throw notFound('file');
    try {
      return {
        buffer: await this.storage.get(proof.objectKey),
        mimeType: proof.mimeType,
      };
    } catch {
      throw notFound('file');
    }
  }
}
