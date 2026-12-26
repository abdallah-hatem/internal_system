import { HttpException, Injectable, Logger } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type and RefundMethod an enum value; neither is data access
import { Prisma, RefundMethod } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { badRequest, notFound } from '../../common/api-error';
import {
  BUSINESS_TIMEZONE,
  businessToday,
  instantRange,
} from '../../common/dates';
import { isUuid } from '../../common/uuid';
import { lockBatchesOf } from '../../common/batch-stock';
import { AuditService } from '../audit/audit.service';
import { SalesService } from '../sales/sales.service';
import { PaymentsService } from '../payments/payments.service';
import { ReturnsService } from '../returns/returns.service';
import {
  shopCancelSchema,
  shopDeliverSchema,
  shopOrderStatusSchema,
  shopPaymentMethodSchema,
  shopReasonSchema,
  shopReturnedSchema,
  shopReturnQuoteSchema,
  shopReturnSchema,
  shopVersionSchema,
  SHOP_HOLD_MINUTES,
  type OfficeShopActionResult,
  type ShopConfirmAnswer,
  type ShopRefusedFee,
  type ShopReturnLine,
  type ShopReturnQuote,
  type ShopTodaySummary,
  type ShopOrderStatus,
} from '../../shared-contract/shop';
import {
  NEEDS_ACTION,
  nextStatus,
  pinAfter,
  type ShopAction,
} from './shop-order-status';
import {
  moneyNote,
  type CancelAnswer,
  type MoneyAnswer,
} from './shop-cancel-money';
import { stillOutOf } from './shop-came-back';
import {
  cashDue,
  cashRefused,
  SALE_CASH_SELECT,
  saleIsOver,
} from './shop-cash';
import { feeRows, feeWithUs, recordFee, undoFee } from './shop-fee';
import { customerFor } from './shop-customer';
import { lockShopOrder, type Row } from './shop-order-row';
import { notConfirmedReason } from './shop-messages';
import { phonePasts } from './shop-phone-past';
import { ShopOrdersService, type LoadedOrder } from './shop-orders.service';
import { parseOrRefuse } from './zod-refusal';

type Tx = Prisma.TransactionClient;
type Sale = Awaited<ReturnType<SalesService['createConfirmedWithin']>>;
type MadeReturn = Awaited<ReturnType<ReturnsService['createWithin']>>;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

/** The money came late and its units were sold meanwhile: what the partner does about it, not a bare "not enough". */
function lateWithoutStock(order: string, err: unknown): unknown {
  const body =
    err instanceof HttpException
      ? (err.getResponse() as { code?: string; params?: { product?: string } })
      : undefined;
  if (body?.code !== 'NOT_ENOUGH_STOCK') return err;
  const product = body.params?.product ?? '';
  return badRequest(
    'SHOP_PAID_LATE_NO_STOCK',
    `The payment for ${order} came late and ${product} was sold meanwhile. Cancel the order and send the money back by InstaPay.`,
    { order, product },
  );
}

/** Refused at the door: what the partner answered about the fee, as the history keeps it. */
const FEE_ANSWER: Record<ShopRefusedFee, MoneyAnswer> = {
  PAID: 'FEE_PAID',
  NOT_OWED: 'FEE_NOT_OWED',
  NOT_PAID: 'FEE_NOT_PAID',
};

/**
 * The office's side of a shop order (BUSINESS_LOGIC §24): the Online orders
 * list and its buttons. Every action is CORE_PARTNER only (the controller),
 * takes the version the screen showed, moves along `SHOP_MOVES` only, is
 * audited, and answers with the message to send the buyer.
 *
 * A sale is made through `SalesService` and nowhere else, so it is a sale like
 * any other — on the dashboard, in the customer's statement, in the cycle's
 * profit. Money is recorded through `PaymentsService`; a refund or a refused
 * delivery is the existing sale return.
 */
@Injectable()
export class ShopOfficeService {
  private readonly log = new Logger(ShopOfficeService.name);

  constructor(
    private prisma: PrismaService,
    private orders: ShopOrdersService,
    private sales: SalesService,
    private payments: PaymentsService,
    private returns: ReturnsService,
    private audit: AuditService,
  ) {}

  // ── The list ────────────────────────────────────────────────────────

  async list(query: Record<string, unknown>, imageBase: string) {
    await this.orders.expireLapsed();
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const pageSize = Math.min(
      100,
      Math.max(1, Math.floor(Number(query.pageSize) || 20)),
    );
    const where: Prisma.ShopOrderWhereInput = {};
    let selected: ShopOrderStatus[] | undefined;
    if (query.status !== undefined && query.status !== '') {
      const statuses = (
        typeof query.status === 'string' ? query.status : ''
      ).split(',');
      const parsed = statuses.map((s) => shopOrderStatusSchema.safeParse(s));
      if (parsed.some((p) => !p.success)) {
        throw badRequest('VALIDATION_FAILED', 'Unknown status.', {
          fields: 'status',
        });
      }
      selected = statuses as ShopOrderStatus[];
    }
    if (query.payment !== undefined && query.payment !== '') {
      const payment = shopPaymentMethodSchema.safeParse(query.payment);
      if (!payment.success) {
        throw badRequest('VALIDATION_FAILED', 'Unknown payment method.', {
          fields: 'payment',
        });
      }
      where.paymentMethod = payment.data;
    }
    const period = query.period;
    if (period !== undefined && period !== '') {
      if (period !== 'today' && period !== 'yesterday' && period !== 'week') {
        throw badRequest('VALIDATION_FAILED', 'Unknown order period.', {
          fields: 'period',
        });
      }
      const today = businessToday();
      // Shift calendar dates first, then convert both boundaries to Cairo time.
      const daysAgo = (days: number) =>
        new Date(Date.parse(today + 'T00:00:00Z') - days * 86_400_000)
          .toISOString()
          .slice(0, 10);
      const end = period === 'yesterday' ? daysAgo(1) : today;
      where.createdAt = instantRange(period === 'week' ? daysAgo(6) : end, end);
    }
    const term = typeof query.search === 'string' ? query.search.trim() : '';
    if (term) {
      where.OR = [
        { number: { contains: term, mode: 'insensitive' } },
        { buyerPhone: { contains: term.replace(/\D/g, '') || term } },
        { buyerName: { contains: term, mode: 'insensitive' } },
      ];
    }
    // The cards switch status, so only the shared search, payment and date
    // filters scope their counts. The current page also respects status.
    const groups = await this.prisma.shopOrder.groupBy({
      by: ['status'],
      where: { ...where },
      _count: { _all: true },
    });
    const count = (statuses?: readonly ShopOrderStatus[]) =>
      groups.reduce(
        (sum, group) =>
          sum +
          (!statuses || statuses.includes(group.status)
            ? group._count._all
            : 0),
        0,
      );
    const counts = {
      all: count(),
      toCheck: count(['PAYMENT_SUBMITTED']),
      toConfirm: count(['AWAITING_CONFIRMATION']),
      toShip: count(['PAID', 'CONFIRMED']),
      shipped: count(['SHIPPED']),
    };
    const total = count(selected);
    const urgentCount = count(
      NEEDS_ACTION.filter((s) => !selected || selected.includes(s)),
    );
    if (selected) where.status = { in: selected };
    // Needing action first (a proof to check, a cash order to call), then
    // newest. Two queries rather than a CASE the ORM cannot write.
    const urgentWhere = { AND: [where, { status: { in: [...NEEDS_ACTION] } }] };
    const skip = (page - 1) * pageSize;
    const ids: string[] = [];
    if (skip < urgentCount) {
      const urgent = await this.prisma.shopOrder.findMany({
        where: urgentWhere,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take: pageSize,
        select: { id: true },
      });
      ids.push(...urgent.map((o) => o.id));
    }
    if (ids.length < pageSize) {
      const rest = await this.prisma.shopOrder.findMany({
        where: { AND: [where, { status: { notIn: [...NEEDS_ACTION] } }] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: Math.max(0, skip - urgentCount),
        take: pageSize - ids.length,
        select: { id: true },
      });
      ids.push(...rest.map((o) => o.id));
    }
    const rows = await Promise.all(ids.map((id) => this.orders.load(id)));
    return {
      data: await this.shown(rows, imageBase),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        needsAction: urgentCount,
        counts,
      },
    };
  }

  /**
   * Today's online sales (§24): the shop orders that became a sale today — the
   * money found (PAID) or the cash order confirmed by phone (CONFIRMED), on the
   * Cairo calendar day — and are still a sale: not cancelled, not refused at
   * the door, and their sale not cancelled or wholly returned since.
   *
   * GUESS 2026-12-17: the figure is the goods (`subtotal`), not the total. The
   * card says "sales", and the sale is the goods; the delivery fee is other
   * income booked beside it (§24), so counting it here would call it revenue.
   */
  async todaySummary(now = new Date()): Promise<ShopTodaySummary> {
    const today = businessToday(now);
    const [row] = await this.prisma.$queryRaw<{ egp: string; n: number }[]>`
      SELECT COALESCE(SUM(o.subtotal), 0)::numeric(18, 2)::text AS egp,
             COUNT(*)::int AS n
        FROM shop_orders o
        JOIN sale_orders s ON s.id = o.sale_order_id
       WHERE o.status IN ('PAID', 'CONFIRMED', 'SHIPPED', 'DELIVERED')
         AND s.status NOT IN ('CANCELLED', 'RETURNED')
         AND EXISTS (
           SELECT 1 FROM shop_order_events e
            WHERE e.shop_order_id = o.id
              AND e.status IN ('PAID', 'CONFIRMED')
              AND e.changed_from IS NULL
              AND (e.at AT TIME ZONE ${BUSINESS_TIMEZONE})::date = ${today}::date
         )`;
    return { todaySalesEgp: row.egp, todaySalesCount: row.n };
  }

  async detail(id: string, imageBase: string) {
    if (!isUuid(id)) throw notFound('shopOrder');
    await this.orders.expireLapsed();
    const [order] = await this.shown([await this.orders.load(id)], imageBase);
    return order;
  }

  /** Orders as the office reads them: with what else their phones ordered. */
  private async shown(orders: LoadedOrder[], imageBase: string) {
    const pasts = await phonePasts(this.prisma, orders);
    return orders.map((o) =>
      this.orders.presentOffice(o, imageBase, pasts.get(o.id)),
    );
  }

  // ── The buttons ─────────────────────────────────────────────────────

  /**
   * InstaPay money found: the sale, paid in full by InstaPay, on the held
   * stock. A late payment (2026-12-24) may hold none: then the sale takes it
   * from the shelf, and is refused in words that say what to do when it is gone.
   */
  async paymentReceived(
    id: string,
    body: unknown,
    actorId: string,
    imageBase: string,
  ) {
    const { version } = parseOrRefuse(shopVersionSchema, body);
    const made: { sale?: Sale } = {};
    const result = await this.move(
      id,
      'payment-received',
      version,
      actorId,
      imageBase,
      async (tx, o) => {
        const sale = (made.sale = await this.makeSale(
          tx,
          o,
          actorId,
          'INSTAPAY',
        ).catch((err: unknown) => {
          throw o.paidLate ? lateWithoutStock(o.number, err) : err;
        }));
        await recordFee(tx, o, actorId);
        return {
          saleOrderId: sale.order.id,
          customerId: sale.order.customerId,
          holdExpiresAt: null,
          reason: null,
        };
      },
    );
    if (made.sale) await this.sales.announceCreated(made.sale, actorId);
    return result;
  }

  /**
   * The money was not there: back to awaiting payment, the hold renewed for
   * another SHOP_HOLD_MINUTES. A late payment has no time to give back (GUESS
   * 2026-12-24): it is EXPIRED again, its units go back on sale, and the days
   * in which the right picture is still taken start again now.
   */
  async paymentNotFound(
    id: string,
    body: unknown,
    actorId: string,
    imageBase: string,
  ) {
    const { version, reason } = parseOrRefuse(shopReasonSchema, body);
    return this.move(
      id,
      'payment-not-found',
      version,
      actorId,
      imageBase,
      async (tx, o) => {
        if (o.paidLate) {
          const now = new Date();
          await tx.inventoryReservation.updateMany({
            where: { shopOrderId: o.id, status: 'ACTIVE' },
            data: { status: 'RELEASED', releasedAt: now },
          });
          return { holdExpiresAt: now, reason };
        }
        const holdExpiresAt = new Date(
          Date.now() + SHOP_HOLD_MINUTES * 60 * 1000,
        );
        await tx.inventoryReservation.updateMany({
          where: { shopOrderId: o.id, status: 'ACTIVE' },
          data: { expiresAt: holdExpiresAt },
        });
        return { holdExpiresAt, reason };
      },
      reason,
    );
  }

  /**
   * A cash order confirmed by the office, by phone: the sale, unpaid. On the held stock while
   * the hold lasts; past it (GUESS 2026-12-17) the stock is taken again now,
   * and NOT_ENOUGH_STOCK if it was sold meanwhile — the office tells the buyer.
   */
  async confirm(id: string, body: unknown, actorId: string, imageBase: string) {
    const { version } = parseOrRefuse(shopVersionSchema, body);
    const made: { sale?: Sale } = {};
    const result = await this.move(
      id,
      'confirm',
      version,
      actorId,
      imageBase,
      async (tx, o) => {
        const sale = (made.sale = await this.makeSale(tx, o, actorId));
        return {
          saleOrderId: sale.order.id,
          customerId: sale.order.customerId,
          holdExpiresAt: null,
          reason: null,
        };
      },
    );
    if (made.sale) await this.sales.announceCreated(made.sale, actorId);
    return result;
  }

  /**
   * The same, pressed by the buyer in the link they were sent (§24, owner 2026-12-25). `o` is the order as it was read:
   * its version makes a second tap, or a partner at the same moment, STALE_VERSION. The sale is recorded for the partner
   * who sent the message; the order's history says the buyer confirmed it.
   *
   * An address they corrected goes in with it: the map's pin was for the old one, and the old one stays in the history.
   */
  async confirmByBuyer(o: LoadedOrder, address?: ShopConfirmAnswer['address']) {
    const recordedBy = o.confirmAskedById ?? (await this.anyPartner());
    const made: { sale?: Sale } = {};
    const moved =
      address && (address.city !== o.city || address.line !== o.addressLine);
    await this.move(o.id, 'confirm', o.version, null, '', async (tx, row) => {
      const sale = (made.sale = await this.makeSale(tx, row, recordedBy));
      const said = row.addressNotes;
      return {
        saleOrderId: sale.order.id,
        customerId: sale.order.customerId,
        holdExpiresAt: null,
        reason: null,
        ...(address && {
          city: address.city,
          addressLine: address.line,
          addressNotes: address.notes || null,
        }),
        ...(address && pinAfter(row, address)),
        // What it replaced, a note for the courier included.
        ...((moved || (address && said && said !== address.notes)) && {
          note: [`${row.city}, ${row.addressLine}`, said]
            .filter(Boolean)
            .join(' · '),
        }),
      };
    });
    if (made.sale) {
      await this.sales.announceCreated(made.sale, recordedBy, false);
    }
  }

  /** The buyer cancelled in that link: only the hold goes, since nothing was sold yet. */
  async cancelByBuyer(o: Pick<LoadedOrder, 'id' | 'version'>) {
    await this.cancelUnsold(o, { reason: null });
  }

  /**
   * Nobody confirmed it for SHOP_CONFIRM_DAYS (§24, GUESS 2026-12-27). `version`
   * is the one it had while it was seen waiting: a cash order may be cancelled
   * after it is confirmed too, so without it one confirmed a moment ago would
   * be cancelled under its own live sale.
   */
  async cancelByClock(o: Pick<LoadedOrder, 'id' | 'version' | 'locale'>) {
    const reason = notConfirmedReason(o.locale);
    await this.cancelUnsold(o, { reason, note: reason, byClock: true });
  }

  /** Nobody of the office pressed it, and nothing was sold yet: only the hold goes. */
  private async cancelUnsold(
    o: Pick<LoadedOrder, 'id' | 'version'>,
    said: { reason: string | null; note?: string; byClock?: boolean },
  ) {
    await this.move(o.id, 'cancel', o.version, null, '', async (tx) => {
      await tx.inventoryReservation.updateMany({
        where: { shopOrderId: o.id, status: 'ACTIVE' },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
      return { holdExpiresAt: null, ...said };
    });
  }

  /** Who a buyer's own confirmation is recorded for when the message was never marked sent (the phone lost its signal). */
  private async anyPartner() {
    const partner = await this.prisma.user.findFirstOrThrow({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return partner.id;
  }

  async ship(id: string, body: unknown, actorId: string, imageBase: string) {
    const { version } = parseOrRefuse(shopVersionSchema, body);
    return this.move(id, 'ship', version, actorId, imageBase, () =>
      Promise.resolve({}),
    );
  }

  /**
   * Delivered. For cash on delivery the cash is recorded, once: what the sale
   * still owes for its goods, and the delivery fee (`shop-cash.ts`). The buyer
   * may keep only part of the order (2026-12-24), so that can be less than the
   * total — but never an amount the partner was not shown.
   */
  async deliver(id: string, body: unknown, actorId: string, imageBase: string) {
    const { version, cashEgp } = parseOrRefuse(shopDeliverSchema, body);
    const done: {
      paid?: Awaited<ReturnType<PaymentsService['recordWithin']>>;
    } = {};
    const result = await this.move(
      id,
      'deliver',
      version,
      actorId,
      imageBase,
      async (tx, o) => {
        if (o.paymentMethod !== 'COD') return {};
        // The sale is locked: a return or a payment recorded by hand at this
        // moment lands before what it owes is read, or waits.
        await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${o.saleOrderId!}::uuid FOR UPDATE`;
        const sale = await tx.saleOrder.findUniqueOrThrow({
          where: { id: o.saleOrderId! },
          select: { id: true, customerId: true, ...SALE_CASH_SELECT },
        });
        const due = cashDue(o, sale);
        if ('refusal' in due) throw cashRefused(due.refusal, o.number);
        if (!due.total.equals(cashEgp ?? o.total)) {
          throw badRequest(
            'SHOP_CASH_CHANGED',
            `The cash to take for ${o.number} is now ${due.total.toFixed(2)}: its sale changed. Check the amount and press again.`,
            { order: o.number, total: due.total.toFixed(2) },
          );
        }
        if (due.goods.gt(0)) {
          done.paid = await this.payments.recordWithin(
            tx,
            {
              customerId: sale.customerId,
              amount: Number(due.goods),
              currency: 'EGP',
              receivedOn: new Date(businessToday()),
              method: 'CASH',
              reference: o.number,
              orderId: sale.id,
            },
            actorId,
          );
        }
        await recordFee(tx, o, actorId);
        return {};
      },
    );
    if (done.paid) {
      await this.payments.logRecorded(done.paid, actorId);
      await this.payments.announcePayment(done.paid.payment.id, actorId);
    }
    return result;
  }

  /**
   * Refused at the door (cash on delivery): the sale is returned through the
   * existing return — the units go back to the batches they left, the sale
   * owes nothing. Only what is still out comes back: units a partner already
   * returned on the sale are not returned twice, and with none left this only
   * closes the order (2026-12-24).
   *
   * The buyer owes the delivery fee, unless the item was faulty or the mistake
   * was ours (owner 2026-12-26). The partner says what happened at the door, and
   * the fee is recorded only when the courier took it: a debt nobody will come
   * back to pay is not money.
   *
   * What came back may be damaged, or lost by the courier (2026-12-27): neither
   * goes back on the shelf. When the fee was not owed something was wrong, so
   * the condition has to be said; otherwise it is good unless they say not. A
   * parcel lost whole never reached the door, so there is no fee to speak of.
   */
  async returned(
    id: string,
    body: unknown,
    actorId: string,
    imageBase: string,
  ) {
    const parsed = parseOrRefuse(shopReturnedSchema, body);
    const reason = moneyNote(parsed.reason, null);
    const made: { back?: MadeReturn } = {};
    const result = await this.move(
      id,
      'returned',
      parsed.version,
      actorId,
      imageBase,
      async (tx, o) => {
        await this.returns.lock(tx, o.saleOrderId!);
        const { items } = await this.stillOut(tx, o.saleOrderId!);
        const lost =
          !!parsed.lines?.length &&
          parsed.lines.every((l) => l.condition === 'LOST');
        const fee = o.deliveryFee.toFixed(2);
        if (lost && parsed.fee === 'PAID') {
          throw badRequest(
            'SHOP_LOST_FEE_PAID',
            `The courier lost ${o.number}, so its buyer paid no delivery fee.`,
            { order: o.number },
          );
        }
        const feeAsked = o.deliveryFee.gt(0) && !lost;
        if (feeAsked && !parsed.fee) {
          throw badRequest(
            'SHOP_FEE_ANSWER_REQUIRED',
            `Say whether the buyer of ${o.number} paid the ${fee} delivery fee.`,
            { order: o.number, fee },
          );
        }
        if (parsed.fee === 'NOT_OWED' && !parsed.lines && items.length > 0) {
          throw badRequest(
            'SHOP_CONDITION_REQUIRED',
            `The buyer of ${o.number} did not owe the fee, so something was wrong. Say what condition the goods came back in.`,
            { order: o.number },
          );
        }
        const lines = parsed.lines
          ? this.wholeOrder(o, items, parsed.lines)
          : items.map((i) => ({ ...i, qty: Number(i.qty) }));
        if (lines.length > 0) {
          made.back = await this.returns.createWithin(
            tx,
            this.returnOf(o, reason, RefundMethod.CREDIT_NOTE, lines),
            actorId,
          );
        }
        // With no fee to pay, only "faulty, or our mistake" is worth keeping: it
        // is not held against the phone (2026-12-27).
        const answer =
          parsed.fee && (feeAsked || (parsed.fee === 'NOT_OWED' && !lost))
            ? FEE_ANSWER[parsed.fee]
            : null;
        if (answer === 'FEE_PAID') {
          await recordFee(tx, o, actorId, ', refused at the door');
        }
        return {
          reason,
          note: moneyNote(reason, answer),
          saleReturnId: made.back?.created?.id,
        };
      },
    );
    if (made.back) await this.returns.announce(made.back, actorId);
    return result;
  }

  /**
   * Return (2026-12-27): goods of a delivered order come back, whole or in
   * part, or an InstaPay parcel the courier brings back or lost. The return and
   * its refund are the existing sale return, refunded in money; the delivery
   * fee's income is undone with it when it is given back. Everything is written
   * in one transaction with the order, so a refusal anywhere leaves it as it was.
   *
   * The partner sends the money first and says so. What they sent is what they
   * were shown, so an amount that changed since is refused, never recorded.
   */
  async return(id: string, body: unknown, actorId: string, imageBase: string) {
    const parsed = parseOrRefuse(shopReturnSchema, body);
    const reason = moneyNote(parsed.reason, null);
    const made: { back?: MadeReturn } = {};
    const result = await this.move(
      id,
      'return',
      parsed.version,
      actorId,
      imageBase,
      async (tx, o) => {
        await this.returns.lock(tx, o.saleOrderId!);
        const { dto, fee } = await this.planReturn(tx, o, parsed, reason);
        if (dto) {
          made.back = await this.returns.createWithin(tx, dto, actorId);
        }
        const total = fee.add(made.back?.refundEgp ?? 0);
        const params = { order: o.number, total: total.toFixed(2) };
        if (!total.eq(parsed.refundEgp)) {
          throw badRequest(
            'SHOP_REFUND_CHANGED',
            `The money to send back for ${o.number} is now ${params.total}. Check the amount and press again.`,
            params,
          );
        }
        if (total.gt(0) && parsed.refunded !== true) {
          throw badRequest(
            'SHOP_RETURN_SEND_MONEY',
            `Send ${params.total} back to the buyer of ${o.number} first, then say it was sent.`,
            params,
          );
        }
        if (parsed.giveFeeBack) await undoFee(tx, o, actorId, 'returned');
        const { closed } = await this.stillOut(tx, o.saleOrderId!);
        return {
          // Part of it is still with the buyer: a delivered order it stays.
          to: closed ? 'RETURNED' : 'DELIVERED',
          ...(closed && { reason }),
          note: moneyNote(reason, parsed.giveFeeBack ? 'FEE_GIVEN_BACK' : null),
          saleReturnId: made.back?.created?.id,
        };
      },
    );
    if (made.back) await this.returns.announce(made.back, actorId);
    return result;
  }

  /** What `return` would send back for these units, for the page to show. Nothing is written. */
  async returnQuote(id: string, body: unknown): Promise<ShopReturnQuote> {
    const asked = parseOrRefuse(shopReturnQuoteSchema, body);
    const o = await this.find(id);
    nextStatus(o, 'return', o.version);
    const { dto, fee } = await this.planReturn(this.prisma, o, asked, 'quote');
    const goods = dto ? await this.returns.quote(dto) : D(0);
    return {
      goodsEgp: goods.toFixed(2),
      feeEgp: fee.toFixed(2),
      totalEgp: goods.add(fee).toFixed(2),
    };
  }

  /** The return these units make, and the fee that goes back with it; or why not. */
  private async planReturn(
    db: Tx,
    o: Pick<Row, 'id' | 'number' | 'status' | 'saleOrderId'>,
    asked: { lines: ShopReturnLine[]; giveFeeBack: boolean },
    reason: string,
  ) {
    const { items, owes } = await this.stillOut(db, o.saleOrderId!);
    if (owes.gt(0)) {
      // Its payment was reversed on the Payments page: money that never came
      // cannot be sent back, and which it was is not ours to guess.
      throw badRequest(
        'SHOP_SALE_STILL_OWES',
        `The sale for ${o.number} still owes ${owes.toFixed(2)}, so there may be no money to send back. Record this return on the Sales page.`,
        { order: o.number, owes: owes.toFixed(2) },
      );
    }
    if (items.length > 0 && asked.lines.length === 0) {
      throw badRequest(
        'SHOP_RETURN_NOTHING',
        `Say what came back of ${o.number}, and in what condition.`,
        { order: o.number },
      );
    }
    if (o.status === 'SHIPPED') this.wholeOrder(o, items, asked.lines);
    let fee = D(0);
    if (asked.giveFeeBack) {
      const taken = feeWithUs(await feeRows(db, o.id));
      if (!taken) {
        throw badRequest(
          'SHOP_FEE_NOT_WITH_US',
          `The delivery fee of ${o.number} was never paid, or was already given back.`,
          { order: o.number },
        );
      }
      fee = taken.amount;
    }
    return {
      fee,
      dto:
        asked.lines.length > 0
          ? this.returnOf(o, reason, RefundMethod.CASH, asked.lines)
          : null,
    };
  }

  /** Still with the courier, so all of it comes back: these lines are every unit still out, or it is refused. */
  private wholeOrder(
    o: Pick<Row, 'number'>,
    items: readonly { saleItemId: string; qty: Prisma.Decimal }[],
    lines: ShopReturnLine[],
  ) {
    const said = new Map<string, number>();
    for (const l of lines) {
      said.set(l.saleItemId, (said.get(l.saleItemId) ?? 0) + l.qty);
    }
    const whole =
      said.size === items.length &&
      items.every((i) => i.qty.eq(said.get(i.saleItemId) ?? -1));
    if (!whole) {
      throw badRequest(
        'SHOP_RETURN_WHOLE',
        `All of ${o.number} comes back from the courier: say the condition of every unit still out. If the buyer kept part of it, press Delivered first.`,
        { order: o.number },
      );
    }
    return lines;
  }

  private returnOf(
    o: Pick<Row, 'number' | 'saleOrderId'>,
    reason: string,
    refundMethod: RefundMethod,
    lines: readonly {
      saleItemId: string;
      qty: number;
      condition?: ShopReturnLine['condition'];
    }[],
  ) {
    return {
      saleOrderId: o.saleOrderId!,
      reason: `${o.number}: ${reason}`,
      refundMethod,
      items: lines.map(({ saleItemId, qty, condition = 'GOOD' }) => ({
        saleItemId,
        qty,
        restock: condition === 'GOOD',
        lost: condition === 'LOST',
      })),
    };
  }

  /**
   * Cancel, with a reason, before it ships. The units are released. After the
   * money was received (PAID) it is a refund: the partner says he sent it back
   * (`refunded: true`) and it is recorded — the goods as the existing return,
   * refunded in cash, and the delivery fee's income undone.
   *
   * With a picture sent and no sale yet, the money may have arrived all the
   * same (2026-12-24): the partner says whether it did, and then that it was
   * sent back. No money was recorded received, so none is recorded refunded;
   * the answer stays in the history and the buyer is told.
   */
  async cancel(id: string, body: unknown, actorId: string, imageBase: string) {
    const parsed = parseOrRefuse(shopCancelSchema, body);
    const { version, refunded, moneyArrived } = parsed;
    const reason = moneyNote(parsed.reason, null);
    const refundRequired = (o: { number: string; total: Prisma.Decimal }) =>
      badRequest(
        'REFUND_REQUIRED',
        `The money for ${o.number} is with us. Send it back by InstaPay first, then cancel and say it was sent back.`,
        { order: o.number, total: o.total.toFixed(2) },
      );
    const peek = await this.find(id);
    if (peek.status === 'PAID' && refunded !== true) throw refundRequired(peek);
    if (!peek.saleOrderId) {
      // Nothing was sold yet: only the hold goes.
      return this.move(
        id,
        'cancel',
        version,
        actorId,
        imageBase,
        async (tx, o) => {
          let answer: CancelAnswer | null = null;
          if (o.paymentMethod === 'INSTAPAY') {
            if (moneyArrived === undefined && o._count.proofs > 0) {
              throw badRequest(
                'SHOP_MONEY_ANSWER_REQUIRED',
                `The buyer of ${o.number} sent a picture of a transfer. Say whether the money arrived before cancelling.`,
                { order: o.number },
              );
            }
            if (moneyArrived && refunded !== true) throw refundRequired(o);
            if (moneyArrived !== undefined)
              answer = moneyArrived ? 'SENT_BACK' : 'NOT_ARRIVED';
          }
          await tx.inventoryReservation.updateMany({
            where: { shopOrderId: o.id, status: 'ACTIVE' },
            data: { status: 'RELEASED', releasedAt: new Date() },
          });
          return {
            holdExpiresAt: null,
            reason,
            note: moneyNote(reason, answer),
          };
        },
      );
    }
    return this.claimThen(
      id,
      'cancel',
      version,
      actorId,
      imageBase,
      reason,
      async (o) => {
        if (o.status !== 'PAID') {
          // A confirmed cash order: nothing was paid, so the sale is cancelled
          // and its units go back — or, once part of it was returned, the rest
          // is returned too. Cancelling would put that part back twice.
          const { closed, returned } = await this.stillOut(
            this.prisma,
            o.saleOrderId!,
          );
          if (closed) return;
          if (returned) {
            await this.returnRest(o, reason, RefundMethod.CREDIT_NOTE, actorId);
          } else {
            await this.sales.cancelOrder(o.saleOrderId!, actorId);
          }
          return;
        }
        await this.returnRest(o, reason, RefundMethod.CASH, actorId);
        await this.prisma.$transaction((tx) =>
          undoFee(tx, o, actorId, 'cancelled'),
        );
      },
    );
  }

  // ── How a move is made ──────────────────────────────────────────────

  /**
   * One transaction: the order row locked, the version and the status table
   * checked, the work done, the status moved and written into the history.
   * Then, after the commit, the audit row and the buyer's message.
   */
  private async move(
    id: string,
    action: ShopAction,
    version: number,
    /** Null: the buyer, in the link they were sent, or the clock. */
    actorId: string | null,
    imageBase: string,
    work: (
      tx: Tx,
      o: Row,
    ) => Promise<{
      saleOrderId?: string;
      customerId?: string;
      holdExpiresAt?: Date | null;
      reason?: string | null;
      city?: string;
      addressLine?: string;
      addressNotes?: string | null;
      deliveryLatitude?: null;
      deliveryLongitude?: null;
      /** What the history keeps, when it is more than the reason the buyer is told. */
      note?: string;
      /** The return this step recorded. */
      saleReturnId?: string;
      /** The clock did it: with no partner on it, it would read as the buyer's. */
      byClock?: boolean;
      /** Where it goes instead, when the work decides it: part of it came back. */
      to?: ShopOrderStatus;
    }>,
    reason?: string,
  ): Promise<OfficeShopActionResult> {
    if (!isUuid(id)) throw notFound('shopOrder');
    const before = await this.prisma.$transaction(async (tx) => {
      const o = await lockShopOrder(tx, id);
      const next = nextStatus(o, action, version);
      const {
        note,
        saleReturnId,
        byClock = false,
        to = next,
        ...changes
      } = await work(tx, o);
      await tx.shopOrder.update({
        where: { id },
        data: {
          ...changes,
          status: to,
          version: { increment: 1 },
          events: {
            create: {
              status: to,
              byUserId: actorId,
              note: note ?? reason ?? null,
              saleReturnId,
              byClock,
            },
          },
        },
      });
      return { status: o.status, to, byClock };
    });
    return this.after(id, action, before, actorId, imageBase);
  }

  /**
   * For the moves that go through a service with its own transaction (the
   * return, cancelling a sale): the move is claimed first — row locked,
   * version and status checked, status written — so a double click or two
   * partners at once get STALE_VERSION and the sale is touched once. If the
   * service then refuses, the claim is undone and the refusal passed on.
   */
  private async claimThen(
    id: string,
    action: ShopAction,
    version: number,
    actorId: string,
    imageBase: string,
    reason: string,
    work: (o: Row) => Promise<void>,
    /** What the history keeps, when it is more than the reason the buyer is told. */
    note = reason,
  ): Promise<OfficeShopActionResult> {
    if (!isUuid(id)) throw notFound('shopOrder');
    const claimed = await this.prisma.$transaction(async (tx) => {
      const o = await lockShopOrder(tx, id);
      const to = nextStatus(o, action, version);
      const event = await tx.shopOrderEvent.create({
        data: { shopOrderId: id, status: to, byUserId: actorId, note },
      });
      await tx.shopOrder.update({
        where: { id },
        data: { status: to, reason, version: { increment: 1 } },
      });
      return { o, to, eventId: event.id };
    });
    try {
      await work(claimed.o);
    } catch (err) {
      await this.prisma.$transaction(async (tx) => {
        await tx.shopOrderEvent.delete({ where: { id: claimed.eventId } });
        await tx.shopOrder.update({
          where: { id },
          data: {
            status: claimed.o.status,
            reason: claimed.o.reason,
            version: { increment: 1 },
          },
        });
      });
      throw err;
    }
    return this.after(
      id,
      action,
      { status: claimed.o.status, to: claimed.to },
      actorId,
      imageBase,
    );
  }

  private async after(
    id: string,
    action: ShopAction,
    move: { status: ShopOrderStatus; to: ShopOrderStatus; byClock?: boolean },
    actorId: string | null,
    imageBase: string,
  ): Promise<OfficeShopActionResult> {
    const order = await this.orders.load(id);
    await this.audit.log({
      actorUserId: actorId ?? undefined,
      action: `SHOP_${action.toUpperCase().replace(/-/g, '_')}`,
      entityType: 'ShopOrder',
      entityId: id,
      beforeJson: { status: move.status },
      afterJson: {
        status: move.to,
        number: order.number,
        saleOrderId: order.saleOrderId,
        ...(actorId ? {} : { by: move.byClock ? 'CLOCK' : 'BUYER' }),
      },
    });
    const told = await this.orders.tellBuyer(order);
    const [shown] = await this.shown([order], imageBase);
    return { order: shown, ...told };
  }

  private async find(id: string) {
    if (!isUuid(id)) throw notFound('shopOrder');
    const o = await this.prisma.shopOrder.findUnique({ where: { id } });
    if (!o) throw notFound('shopOrder');
    return o;
  }

  // ── The sale, the money and the units ───────────────────────────────

  /**
   * The order becomes a sale for a B2C customer — the one with this phone, or
   * a new one — on the units the order holds. The holds are consumed inside
   * this transaction, with the batches locked, so between the hold and the
   * sale nobody can take them.
   */
  private async makeSale(
    tx: Tx,
    o: Row,
    actorId: string,
    paidWith?: 'INSTAPAY',
  ) {
    await lockBatchesOf(
      tx,
      o.lines.map((l) => l.productId),
    );
    const now = new Date();
    // A hold past its time kept nothing (a cash order's lapses and the order
    // waits for the buyer's yes): it goes back, and the sale below must find the
    // stock on the shelf like any sale — NOT_ENOUGH_STOCK if it is gone.
    await tx.inventoryReservation.updateMany({
      where: { shopOrderId: o.id, status: 'ACTIVE', expiresAt: { lte: now } },
      data: { status: 'RELEASED', releasedAt: now },
    });
    await tx.inventoryReservation.updateMany({
      where: { shopOrderId: o.id, status: 'ACTIVE' },
      data: { status: 'CONSUMED', releasedAt: now },
    });
    const customer = await customerFor(tx, o);
    return this.sales.createConfirmedWithin(
      tx,
      {
        customerId: customer.id,
        channel: 'B2C',
        currency: 'EGP',
        items: o.lines.map((l) => ({
          productId: l.productId,
          quantity: l.qty,
          unitPrice: Number(l.unitPrice),
        })),
      },
      actorId,
      paidWith,
    );
  }

  /** What of a sale has not come back yet, what it still owes, and whether it is over: returned whole, or cancelled, by hand. */
  private async stillOut(db: Tx, saleOrderId: string) {
    const sale = await db.saleOrder.findUniqueOrThrow({
      where: { id: saleOrderId },
      select: {
        status: true,
        outstanding: true,
        items: {
          select: {
            id: true,
            quantity: true,
            returnItems: { select: { qty: true } },
          },
        },
      },
    });
    const closed = saleIsOver(sale.status);
    return {
      closed,
      owes: closed ? D(0) : sale.outstanding,
      returned: sale.items.some((i) => i.returnItems.length > 0),
      items: closed
        ? []
        : stillOutOf(sale.items).map(({ item, out }) => ({
            saleItemId: item.id,
            qty: out,
          })),
    };
  }

  /** Every unit of the sale that is still out comes back, through the existing return. */
  private async returnRest(
    o: Row,
    reason: string,
    refundMethod: RefundMethod,
    actorId: string,
  ) {
    const { items } = await this.stillOut(this.prisma, o.saleOrderId!);
    if (items.length === 0) return;
    await this.returns.create(
      this.returnOf(
        o,
        reason,
        refundMethod,
        items.map((i) => ({ ...i, qty: Number(i.qty) })),
      ),
      actorId,
    );
  }
}

export type { LoadedOrder };
