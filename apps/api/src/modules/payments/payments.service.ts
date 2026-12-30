import {
  listRows,
  type ListQuery,
  searchOf,
  sortOf,
} from '../../common/list-query';
import { searchIds } from '../../common/repositories/list-search';
import { assertUuid } from '../../common/uuid';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import {
  paymentNews,
  reversalNews,
  tellOtherPartners,
  type PartnerNotifier,
} from '../../common/partner-news';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assertNotFuture,
  businessDay,
  businessToday,
  calendarRange,
} from '../../common/dates';
import { AuditService } from '../audit/audit.service';

import { badRequest, notFound } from '../../common/api-error';
import { assertVerified } from '../../common/verified-customer';
import { OWED_STATUSES, owedBy } from '../../common/customer-balance';
import { owedByOneBranch } from '../../common/customer-branches';
import { isUuid } from '../../common/uuid';
import { isSamplesStatus } from '../../common/samples';
import { splitOldestFirst } from '../../common/payment-split';
import {
  BALANCE_CURRENCY,
  LEFT_SELECT,
  leftOf,
} from '../../common/customer-credit';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';

/** The Payments list's orders; the first is the default. Each ends on `id`. */
const PAYMENT_SORTS = {
  // By the day the money arrived, so a day's payments stand together in the
  // day book (owner 2026-12-22); within a day, the last one entered first.
  newest: [{ receivedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ receivedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
} satisfies Record<string, Prisma.PaymentOrderByWithRelationInput[]>;

/** Pounds before any other currency, which keep their own order. */
const poundsFirst = (a: { currency: string }, b: { currency: string }) =>
  Number(b.currency === 'EGP') - Number(a.currency === 'EGP');

/** A payment's day: `receivedOn` is a date column, UTC midnight of the day. */
const paymentDay = (receivedOn: Date) => receivedOn.toISOString().slice(0, 10);

/**
 * Money cannot pay for a sale that had not happened yet (BUSINESS_LOGIC §7a,
 * 2026-10-16): with sales dated in the past, a payment received on the 3rd
 * against an order made on the 10th would say the shop paid before it bought.
 */
function paymentBeforeOrder(
  order: { orderNo: string; orderedAt: Date },
  receivedOn: Date,
) {
  const orderedOn = businessDay(order.orderedAt);
  const received = paymentDay(receivedOn);
  return badRequest(
    'PAYMENT_BEFORE_ORDER',
    `A payment received on ${received} cannot pay ${order.orderNo}, which was sold on ${orderedOn}.`,
    { order: order.orderNo, orderedOn, receivedOn: received },
  );
}

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** The later of these calendar days. */
const latest = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));

/** Did a unique index refuse this write — the same request, twice at once? */
export const isUniqueClash = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** A payment as the office reads it: what of it is still his, days as days. */
function asRead<
  P extends {
    status: string;
    amount: Prisma.Decimal;
    allocations: Prisma.PaymentAllocationGetPayload<object>[];
    giveBackParts: { amount: Prisma.Decimal }[];
  },
>(payment: P) {
  const { giveBackParts, allocations, ...rest } = payment;
  return {
    ...rest,
    allocations: (allocations as P['allocations'][number][]).map((a) => ({
      ...a,
      appliedOn: a.appliedOn ? paymentDay(a.appliedOn) : null,
    })),
    /** Still his balance, out of this payment (§7c). */
    left: leftOf({ ...rest, allocations, giveBackParts }).toFixed(2),
  };
}

/** One piece of money put on an order, for its audit row. */
export interface Allocated {
  paymentId: string;
  orderId: string;
  orderNo: string;
  amount: string;
  audit: unknown;
}

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    /**
     * A payment recorded or reversed is told to the other partners (owner
     * 2026-10-25). Optional: a preview's own service tells nobody.
     */
    @Optional()
    @Inject(NotificationsService)
    private notifications?: PartnerNotifier,
  ) {}

  /**
   * The Payments list (server-side lists, owner 2026-10-25): searched,
   * filtered, counted and paged here (`common/list-query.ts`).
   *
   *   customerId  one shop's payments
   *   from / to   calendar days, YYYY-MM-DD, both included, on the day received
   *   search      the shop's name, the reference or the amount
   */
  async findAll(
    query: ListQuery & {
      customerId?: string;
      from?: string;
      to?: string;
    },
  ) {
    const { customerId, from, to } = query;
    if (customerId) assertUuid(customerId, 'customerId');
    const search = searchOf(query);
    const { orderBy } = sortOf(query, PAYMENT_SORTS);
    const received = calendarRange(from, to);
    const where: Prisma.PaymentWhereInput = {
      ...(customerId ? { customerId } : {}),
      ...(received ? { receivedOn: received } : {}),
      ...(search
        ? {
            id: {
              in: await searchIds(
                this.prisma,
                `payments t JOIN customers c ON c.id = t.customer_id`,
                [`c.display_name`, `t.reference`, `t.amount::text`],
                search,
              ),
            },
          }
        : {}),
    };
    const { rows, meta } = await listRows(query, {
      rows: (window) =>
        this.prisma.payment.findMany({
          where,
          orderBy,
          include: {
            customer: true,
            allocations: true,
            giveBackParts: LEFT_SELECT.giveBackParts,
          },
          ...window,
        }),
      count: () => this.prisma.payment.count({ where }),
    });
    // A page of the list says what each of its days holds in full; a caller
    // walking cursors (the export, the assistant) has every row itself.
    const days =
      meta.page === undefined ? undefined : await this.dayTotals(where, rows);
    return {
      data: rows.map(asRead),
      meta: { ...meta, ...(days ? { days } : {}) },
    };
  }

  /**
   * The days on a page, each with its count and what stands of it, over every
   * payment the filter matches — not the page's own rows: a day can begin on
   * one page and end on the next, and must read the same on both. A reversed
   * payment is counted, as it is listed, and is in no total. Currencies are
   * kept apart.
   */
  private async dayTotals(
    where: Prisma.PaymentWhereInput,
    rows: { receivedOn: Date }[],
  ) {
    const shown = [...new Set(rows.map((r) => paymentDay(r.receivedOn)))];
    if (shown.length === 0) return [];
    const groups = await this.prisma.payment.groupBy({
      by: ['receivedOn', 'status', 'currency'],
      where: {
        AND: [
          where,
          { receivedOn: { in: shown.map((d) => new Date(`${d}T00:00:00Z`)) } },
        ],
      },
      _count: { _all: true },
      _sum: { amount: true },
      orderBy: { currency: 'asc' },
    });
    return shown.map((day) => {
      const own = groups.filter((g) => paymentDay(g.receivedOn) === day);
      return {
        day,
        count: own.reduce((n, g) => n + g._count._all, 0),
        totals: own
          .filter((g) => g.status === 'RECORDED')
          .map((g) => ({
            currency: g.currency,
            amount: g._sum.amount?.toFixed(2) ?? '0.00',
          }))
          .sort(poundsFirst),
      };
    });
  }

  async findById(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        customer: true,
        allocations: { include: { saleOrder: true } },
        giveBackParts: LEFT_SELECT.giveBackParts,
      },
    });
    if (!payment) throw notFound('payment');
    return { data: asRead(payment) };
  }

  /**
   * Record a payment — on a chosen order, or unallocated.
   *
   * With `orderId` (BUSINESS_LOGIC §7, DECIDED 2026-10-10) the money goes on
   * that order: the payment, its ledger row and the allocation are written in
   * one transaction, through the same `allocateWithin` the Allocate action
   * uses, so a refusal leaves nothing behind — no payment collected against
   * nobody. Without it, the payment is recorded as before and the caller puts
   * it on the oldest orders first.
   */
  async create(
    data: {
      customerId: string;
      amount: number;
      currency: string;
      receivedOn?: string;
      method?: string;
      reference?: string;
      orderId?: string;
      /**
       * Without `orderId`: put the money on the shop's unpaid orders, oldest
       * first, in the same transaction (§7). The one definition of "oldest
       * first" — the Record payment dialog and the assistant both ask for it.
       */
      applyOldestFirst?: boolean;
      /** One branch's orders only (§7, 2026-10-25), oldest first. */
      branchId?: string;
      /**
       * Keep what is more than he owes as his balance (§7c, owner
       * 2026-12-30). Debt first: the chosen order or branch, then every other
       * unpaid order, oldest first; only the rest is kept. Left out, more than
       * he owes is refused, because it is usually a typing mistake (§7a).
       */
      keepExtra?: boolean;
      /** What it is for, in the partner's own words. */
      note?: string;
    },
    actorId: string,
    idempotencyKey?: string,
  ) {
    const keepExtra = data.keepExtra === true;
    // A repeated key answers with the payment it already made, before any
    // check runs: the first one may have cleared the order, and a retry must
    // not be told "nothing is owed" about money it already recorded.
    if (idempotencyKey) {
      const existing = await this.recordedBefore(idempotencyKey);
      if (existing) return existing;
    }

    // The DTO checks this too; repeated because the service is also reached
    // without the pipe, and a zero allocated to an order would be a row that
    // says money moved when none did.
    if (!(Number(data.amount) > 0)) {
      throw badRequest(
        'AMOUNT_NOT_POSITIVE',
        'A payment must be more than zero.',
      );
    }

    assertNotFuture(data.receivedOn, 'PAYMENT_RECEIVED');

    // The customer must exist. Without this the foreign key failed deep in
    // Prisma and surfaced as a 500 "An unexpected error occurred", which tells
    // whoever typed the id nothing at all.
    const customer = await this.prisma.customer.findUnique({
      where: { id: data.customerId },
      select: {
        id: true,
        displayName: true,
        verificationStatus: true,
        isWalkIn: true,
      },
    });
    if (!customer) throw notFound('customer');
    assertVerified(customer);
    if (keepExtra) {
      // Everybody who walks in shares one record: a balance on it is nobody's.
      if (customer.isWalkIn) {
        throw badRequest(
          'WALK_IN_RESERVED',
          'The walk-in record is kept by the system, so it cannot hold a balance.',
        );
      }
      if (data.currency !== BALANCE_CURRENCY) {
        throw badRequest(
          'BALANCE_EGP_ONLY',
          'A balance is kept in pounds, so the money must be in pounds.',
        );
      }
    }

    // A shop cannot pay more than it owes. Taking 500 against a 300 balance
    // leaves 200 attached to nobody: it clears no order, shows as paid, and
    // quietly overstates what has been collected. In practice it is a typo,
    // and the moment to catch a typo is before it is written down.
    //
    // On a chosen order the order's own cap is the tighter one, checked in
    // `allocateWithin`, so its refusal names the order rather than the shop.
    // To one branch (§7, 2026-10-25): capped by what that branch owes, and
    // put on its own orders oldest first. Checked before the shop's cap,
    // which it can only be tighter than.
    const branch = data.branchId
      ? await this.payingBranch(data.customerId, data.branchId, data.orderId)
      : null;
    if (branch) {
      const owed = Number(
        await owedByOneBranch(this.prisma, data.customerId, branch.id),
      );
      if (!keepExtra && data.amount > owed) {
        throw owed <= 0
          ? badRequest(
              'BRANCH_OWES_NOTHING',
              `The branch ${branch.name} does not owe anything, so there is nothing to pay.`,
              { branch: branch.name },
            )
          : badRequest(
              'PAYMENT_EXCEEDS_BRANCH_OWED',
              `The branch ${branch.name} owes ${owed.toFixed(2)}, so ${Number(data.amount).toFixed(2)} cannot be received against it.`,
              {
                branch: branch.name,
                owed: owed.toFixed(2),
                amount: Number(data.amount).toFixed(2),
              },
            );
      }
    }
    if (!data.orderId && !keepExtra) {
      const owed = Number(await owedBy(this.prisma, data.customerId));
      if (data.amount > owed) {
        throw owed <= 0
          ? badRequest(
              'CUSTOMER_OWES_NOTHING',
              `${customer.displayName} does not owe anything, so there is nothing to pay.`,
              { customer: customer.displayName },
            )
          : badRequest(
              'PAYMENT_EXCEEDS_OWED',
              `${customer.displayName} owes ${owed.toFixed(2)}, so ${Number(data.amount).toFixed(2)} cannot be received against it.`,
              {
                customer: customer.displayName,
                owed: owed.toFixed(2),
                amount: Number(data.amount).toFixed(2),
              },
            );
      }
    }

    const write = (tx: Prisma.TransactionClient) =>
      this.recordWithin(
        tx,
        {
          customerId: data.customerId,
          amount: data.amount,
          currency: data.currency,
          // A payment with no stated date is one received today; without this
          // an omitted value became an Invalid Date and Prisma rejected the
          // write as an opaque 500.
          //
          // Today where the business is (§7a), not the UTC day: `new Date()`
          // stored in a date column keeps the UTC date, so a payment taken at
          // 00:30 in Cairo landed on yesterday. The walk-in sale dates its
          // payment the same way.
          receivedOn: new Date(data.receivedOn || businessToday()),
          method: data.method,
          reference: data.reference,
          orderId: data.orderId,
          // Paying one branch is always oldest first on its orders: money
          // said to be for a branch and left on no order would be for nobody.
          applyOldestFirst:
            !data.orderId && (!!branch || data.applyOldestFirst === true),
          branchId: branch?.id,
          keepExtra,
          note: data.note?.trim() || undefined,
          idempotencyKey,
        },
        actorId,
      );
    let outcome: Awaited<ReturnType<typeof write>>;
    try {
      outcome = await this.prisma.$transaction(write);
    } catch (e) {
      // Two of the same request at once: the index let one through, and this
      // one answers with it. With no cap on a down payment, nothing else would
      // stop a double click from recording 100,000 twice.
      const winner =
        idempotencyKey && isUniqueClash(e)
          ? await this.recordedBefore(idempotencyKey)
          : null;
      if (winner) return winner;
      throw e;
    }

    // Audit rows after the commit — see `allocateToOrder` for why.
    await this.logRecorded(outcome, actorId);
    await this.announcePayment(outcome.payment.id, actorId);

    return {
      data: { ...outcome.payment, kept: this.keptOf(outcome).toFixed(2) },
    };
  }

  /** The payment this request already made, if it made one. */
  private async recordedBefore(idempotencyKey: string) {
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey },
      include: { allocations: true, giveBackParts: LEFT_SELECT.giveBackParts },
    });
    if (!existing) return null;
    const { left, ...payment } = asRead(existing);
    return { data: { ...payment, kept: left } };
  }

  /** What of a payment just recorded went on no order. */
  private keptOf(outcome: {
    payment: { amount: Prisma.Decimal.Value };
    allocated: { amount: Prisma.Decimal.Value }[];
  }) {
    return outcome.allocated.reduce(
      (s, a) => s.sub(a.amount),
      D(outcome.payment.amount),
    );
  }

  /**
   * A payment recorded, told to the other partners, read back after the
   * commit. Public for Confirm & paid (§4), whose payment is news of its own.
   */
  async announcePayment(paymentId: string, actorId: string) {
    await tellOtherPartners(
      this.prisma,
      this.notifications,
      actorId,
      async () => {
        const payment = await this.prisma.payment.findUnique({
          where: { id: paymentId },
          select: {
            id: true,
            amount: true,
            method: true,
            customerId: true,
            customer: { select: { displayName: true } },
            allocations: {
              select: {
                amount: true,
                saleOrder: { select: { orderNo: true } },
              },
            },
          },
        });
        return (
          payment &&
          paymentNews({
            id: payment.id,
            amount: payment.amount,
            method: payment.method,
            customerId: payment.customerId,
            shop: payment.customer.displayName,
            orders: payment.allocations.map((a) => a.saleOrder.orderNo),
            kept: this.keptOf({ payment, allocated: payment.allocations }),
          })
        );
      },
    );
  }

  /**
   * Money arriving, inside a transaction the caller owns: the payment, its
   * ledger INFLOW (§9) and, with `orderId`, its allocation through
   * `allocateWithin`. The one definition of what receiving money writes —
   * `create` and the walk-in sale (`SalesService`, §4) both come through here.
   *
   * The caller has already run its own checks (owed, dated, verified); the
   * order's own cap is checked by `allocateWithin`.
   */
  async recordWithin(
    tx: Prisma.TransactionClient,
    data: {
      customerId: string;
      amount: number;
      currency: string;
      receivedOn: Date;
      method?: string;
      reference?: string;
      orderId?: string;
      applyOldestFirst?: boolean;
      branchId?: string;
      keepExtra?: boolean;
      note?: string;
      idempotencyKey?: string;
    },
    actorId: string,
  ) {
    const payment = await tx.payment.create({
      data: {
        customerId: data.customerId,
        amount: data.amount,
        currency: data.currency,
        receivedOn: data.receivedOn,
        method: data.method,
        reference: data.reference,
        note: data.note,
        idempotencyKey: data.idempotencyKey,
        status: 'RECORDED',
        createdBy: actorId,
      },
    });

    // The ledger records money as it is received (§9).
    await tx.financialTransaction.create({
      data: {
        type: 'PAYMENT_RECEIVED',
        category: 'revenue',
        direction: 'INFLOW',
        amount: data.amount,
        currency: data.currency,
        relatedType: 'PAYMENT',
        relatedId: payment.id,
        reason: `Auto: Payment received from customer ${data.customerId}${data.method ? ` via ${data.method}` : ''}`,
        createdBy: actorId,
      },
    });

    const allocated: Allocated[] = [];
    if (data.keepExtra) {
      allocated.push(...(await this.payDebtFirst(tx, payment, data)));
    } else if (data.orderId) {
      allocated.push(
        await this.allocateWithin(
          tx,
          payment,
          data.orderId,
          Number(data.amount),
          { chosenByPayer: true },
        ),
      );
    } else if (data.applyOldestFirst) {
      allocated.push(
        ...(await this.allocateOldestFirst(
          tx,
          payment,
          Number(data.amount),
          data.branchId,
        )),
      );
    }

    return { payment, allocated };
  }

  /**
   * Oldest unpaid orders first — what a shop paying down its balance expects,
   * and the order the instalment logic already applies money in (§7). Each
   * piece goes through `allocateWithin`, so every cap and ownership check
   * still applies; the caller's transaction makes it all or nothing.
   *
   * What is left after every open order is cleared stays on the payment
   * unapplied. The owed check before the transaction makes that unreachable
   * from `create`; it is not invented here as credit (§7a).
   */
  private async allocateOldestFirst(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      customerId: string;
      amount: Prisma.Decimal | number;
      status: string;
      receivedOn: Date;
    },
    amount: number,
    /** Only this branch's orders (§7, 2026-10-25). */
    branchId?: string,
  ) {
    // Oldest means sold first — the sale's own day, which can be earlier than
    // the day it was typed in (§4, 2026-10-16) — then created first.
    const open = await tx.saleOrder.findMany({
      where: {
        customerId: payment.customerId,
        ...(branchId ? { branchId } : {}),
        status: { in: [...OWED_STATUSES] },
        outstanding: { gt: 0 },
      },
      orderBy: [{ orderedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, outstanding: true, orderNo: true, orderedAt: true },
    });
    // Only orders sold on or before the day the money came in (§7a).
    const { parts, blockedBy } = splitOldestFirst(
      open.map((order) => ({
        id: order.id,
        orderNo: order.orderNo,
        orderedAt: order.orderedAt,
        outstanding: Number(order.outstanding),
        soldOn: businessDay(order.orderedAt),
      })),
      amount,
      paymentDay(payment.receivedOn),
    );
    // What is left could only go on a sale made after this payment.
    if (blockedBy) throw paymentBeforeOrder(blockedBy, payment.receivedOn);
    const done: Allocated[] = [];
    for (const { order, cents } of parts) {
      done.push(
        await this.allocateWithin(tx, payment, order.id, cents / 100, {
          chosenByPayer: false,
        }),
      );
    }
    return done;
  }

  /** This customer's unpaid orders, held so what they owe cannot move. */
  private async holdUnpaid(
    tx: Prisma.TransactionClient,
    customerId: string,
    orderId?: string,
  ) {
    const where: Prisma.SaleOrderWhereInput = {
      customerId,
      currency: BALANCE_CURRENCY,
      status: { in: [...OWED_STATUSES] },
      outstanding: { gt: 0 },
      ...(orderId ? { id: orderId } : {}),
    };
    // In id order, so two at once queue rather than deadlock.
    const ids = await tx.saleOrder.findMany({
      where,
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of ids) {
      await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${id}::uuid FOR UPDATE`;
    }
    // Oldest sold first, as every payment does (§7), read again under the lock.
    return tx.saleOrder.findMany({
      where,
      orderBy: [{ orderedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, outstanding: true, orderedAt: true, branchId: true },
    });
  }

  /**
   * Money that may be more than he owes (§7c): what he owes first — the chosen
   * order or branch, then the rest, oldest first — and what is left stays on
   * the payment, which is what his balance is.
   *
   * An order sold after the money came in is paid from the balance, on the day
   * it was sold: he had already paid when he took the goods.
   */
  private async payDebtFirst(
    tx: Prisma.TransactionClient,
    payment: Parameters<PaymentsService['allocateWithin']>[1],
    { orderId, branchId }: { orderId?: string; branchId?: string },
  ): Promise<Allocated[]> {
    const open = await this.holdUnpaid(tx, payment.customerId);
    if (orderId && !open.some((o) => o.id === orderId)) {
      // Not one he owes: `allocateWithin` says why, in its own words.
      await this.allocateWithin(tx, payment, orderId, Number(payment.amount), {
        chosenByPayer: true,
      });
    }
    const first = (o: (typeof open)[number]) =>
      o.id === orderId || (!!branchId && o.branchId === branchId);
    const queue = [...open.filter(first), ...open.filter((o) => !first(o))];
    const received = paymentDay(payment.receivedOn);
    const done: Allocated[] = [];
    let left = D(payment.amount);
    for (const order of queue) {
      if (!left.gt(0)) break;
      const part = Prisma.Decimal.min(left, order.outstanding);
      const soldOn = businessDay(order.orderedAt);
      done.push(
        await this.allocateWithin(tx, payment, order.id, part, {
          chosenByPayer: false,
          appliedOn: soldOn > received ? soldOn : undefined,
        }),
      );
      left = left.sub(part);
    }
    return done;
  }

  /**
   * Pay what he owes from the money already with us (§7c), inside the caller's
   * transaction: one order, or all of them oldest first; the money received
   * first is used first. No cash moves and nothing reaches the ledger — it was
   * recorded the day it came in.
   *
   * The orders are held before the payments, the order every writer takes them
   * in, so a balance cannot be spent twice.
   */
  async useBalanceWithin(
    tx: Prisma.TransactionClient,
    {
      customerId,
      orderId,
      day,
    }: { customerId: string; orderId?: string; day: string },
  ): Promise<{ used: Prisma.Decimal; allocated: Allocated[] }> {
    const orders = await this.holdUnpaid(tx, customerId, orderId);
    await tx.$queryRaw`SELECT id FROM payments WHERE customer_id = ${customerId}::uuid AND status = 'RECORDED' ORDER BY id FOR UPDATE`;
    const payments = await tx.payment.findMany({
      where: { customerId, status: 'RECORDED', currency: BALANCE_CURRENCY },
      orderBy: [{ receivedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: LEFT_SELECT,
    });
    const purse = payments
      .map((payment) => ({ payment, left: leftOf(payment) }))
      .filter((p) => p.left.gt(0));
    const allocated: Allocated[] = [];
    let used = D(0);
    for (const order of orders) {
      let owes = D(order.outstanding);
      for (const from of purse) {
        if (!owes.gt(0)) break;
        if (!from.left.gt(0)) continue;
        const part = Prisma.Decimal.min(owes, from.left);
        allocated.push(
          await this.allocateWithin(tx, from.payment, order.id, part, {
            chosenByPayer: false,
            // Never before the money came in, nor before the sale.
            appliedOn: latest(
              day,
              paymentDay(from.payment.receivedOn),
              businessDay(order.orderedAt),
            ),
          }),
        );
        from.left = from.left.sub(part);
        owes = owes.sub(part);
        used = used.add(part);
      }
    }
    return { used, allocated };
  }

  /** The audit rows for money put on orders, once it has committed. */
  async logAllocated(allocated: Allocated[], actorId: string) {
    for (const a of allocated) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'ALLOCATE',
        entityType: 'Payment',
        entityId: a.paymentId,
        afterJson: a.audit,
      });
    }
  }

  /**
   * The branch a payment is for: this customer's own. An archived branch can
   * still be paid — it keeps its balance until it is settled (§7). Paying one
   * branch and one order at once is two answers to where the money goes.
   */
  private async payingBranch(
    customerId: string,
    branchId: string,
    orderId?: string,
  ) {
    if (orderId) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Send branchId or orderId, not both: the order already says its branch.',
        { fields: 'branchId' },
      );
    }
    const branch = isUuid(branchId)
      ? await this.prisma.customerBranch.findUnique({
          where: { id: branchId },
          select: { id: true, name: true, customerId: true },
        })
      : null;
    if (!branch) throw notFound('customerBranch');
    if (branch.customerId !== customerId) {
      throw badRequest(
        'BRANCH_NOT_THIS_CUSTOMER',
        `The branch ${branch.name} belongs to another customer.`,
        { branch: branch.name },
      );
    }
    return branch;
  }

  /** The audit rows for what `recordWithin` wrote, once it has committed. */
  async logRecorded(
    outcome: {
      payment: { id: string };
      allocated: Allocated[];
    },
    actorId: string,
  ) {
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'Payment',
      entityId: outcome.payment.id,
      afterJson: outcome.payment,
    });
    await this.logAllocated(outcome.allocated, actorId);
  }

  async allocateToOrder(
    paymentId: string,
    saleOrderId: string,
    amount: number,
    actorId: string,
  ) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      // The order, then the payment: two at once off one payment both read the
      // same money left on it, and together put more on orders than came in.
      if (isUuid(saleOrderId)) {
        await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${saleOrderId}::uuid FOR UPDATE`;
      }
      if (isUuid(paymentId)) {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      }
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
      });
      if (!payment) throw notFound('payment');
      return this.allocateWithin(tx, payment, saleOrderId, amount, {
        chosenByPayer: false,
      });
    });

    // The audit row is written after the commit. `this.audit` uses the outer
    // client, and `connection_limit: 1` means a transaction holds the only
    // connection there is — an audit write from inside waits for one that
    // cannot arrive until the transaction ends, and the transaction cannot
    // end until it returns. P2028 at exactly the ceiling, every time.
    await this.audit.log({
      actorUserId: actorId,
      action: 'ALLOCATE',
      entityType: 'Payment',
      entityId: paymentId,
      afterJson: outcome.audit,
    });
    return { data: outcome.data };
  }

  /**
   * Put part of a payment on one order — the one definition of it.
   *
   * The Allocate action and a payment recorded on a chosen order both come
   * through here, inside a transaction the caller owns, so a rule added here
   * cannot be skipped by choosing the other screen.
   *
   * `chosenByPayer` is the record-on-an-order path. It differs only in how two
   * refusals read: someone else's order is "not found" (the order is picked
   * from this shop's own orders, so another shop's id is not one it can see),
   * and too much names the order's figure (`PAYMENT_EXCEEDS_ORDER`).
   */
  private async allocateWithin(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      customerId: string;
      amount: Prisma.Decimal | number;
      status: string;
      receivedOn: Date;
    },
    saleOrderId: string,
    amount: Prisma.Decimal.Value,
    {
      chosenByPayer,
      appliedOn,
    }: {
      chosenByPayer: boolean;
      /** Paid from money already with us, on this day (§7c). */
      appliedOn?: string;
    },
  ) {
    const part = D(amount);
    if (payment.status !== 'RECORDED')
      throw badRequest(
        'PAYMENT_FULLY_ALLOCATED',
        'Payment already fully allocated or reversed',
      );

    // What is on orders and what was given back both came out of it already.
    // Added up exactly: as floats, 0.1 and 0.2 are more than 0.3.
    const onOrders = await tx.paymentAllocation.aggregate({
      where: { paymentId: payment.id },
      _sum: { amount: true },
    });
    const back = await tx.balanceGiveBackPart.aggregate({
      where: { paymentId: payment.id, giveBack: { status: 'RECORDED' } },
      _sum: { amount: true },
    });
    const remaining = D(payment.amount)
      .sub(D(onOrders._sum.amount))
      .sub(D(back._sum.amount));
    if (part.gt(remaining)) {
      throw badRequest(
        'ALLOCATION_EXCEEDS_PAYMENT',
        `Cannot allocate ${part.toString()}. Payment has ${remaining.toString()} remaining`,
        { amount: part.toString(), remaining: remaining.toNumber() },
      );
    }

    // Locked before what it owes is read: two payments at once both read the
    // same balance, and the second wrote over the first (2026-12-24).
    if (isUuid(saleOrderId)) {
      await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${saleOrderId}::uuid FOR UPDATE`;
    }
    const order = await tx.saleOrder.findUnique({
      where: { id: saleOrderId },
    });
    if (!order) throw notFound('saleOrder');

    // The order must belong to whoever paid. Nothing checked this, and the
    // allocate picker offered every order in the system by number, so one
    // shop's money could clear another shop's debt — leaving both balances
    // wrong and no sign of it anywhere.
    if (order.customerId !== payment.customerId) {
      if (chosenByPayer) throw notFound('saleOrder');
      throw badRequest(
        'ORDER_OTHER_CUSTOMER',
        `Order ${order.orderNo} belongs to a different customer than this payment.`,
        { order: order.orderNo },
      );
    }

    // Only a confirmed order owes anything (§4, §7a). A draft is not a sale
    // yet; a cancelled, returned or paid order owes nothing any more.
    // Samples left at a shop are not a sale and owe nothing until the shop
    // decides (§4, samples at shops, 2026-10-18); one returned or written off
    // never will.
    if (isSamplesStatus(order.status)) {
      throw badRequest(
        'SAMPLES_NOT_PAYABLE',
        `Order ${order.orderNo} is samples left at a shop, not a sale, so nothing can be paid on it. Record what the shop decided first.`,
        { order: order.orderNo },
      );
    }
    if (order.status === 'DRAFT') {
      throw badRequest(
        'ORDER_NOT_CONFIRMED',
        `Order ${order.orderNo} is a draft, so it owes nothing yet.`,
        { order: order.orderNo },
      );
    }
    // Not before the sale itself (§7a, 2026-10-16), whichever way the money
    // reaches the order: chosen, oldest first, or the Allocate action.
    // Money already with us pays on the day it is used, not the day it came.
    if (
      (appliedOn ?? paymentDay(payment.receivedOn)) <
      businessDay(order.orderedAt)
    ) {
      throw paymentBeforeOrder(order, payment.receivedOn);
    }

    const outstanding = D(order.outstanding);
    if (
      !(OWED_STATUSES as readonly string[]).includes(order.status) ||
      !outstanding.gt(0)
    ) {
      throw badRequest(
        'ORDER_OWES_NOTHING',
        `Order ${order.orderNo} owes nothing, so nothing can be paid on it.`,
        { order: order.orderNo },
      );
    }

    // The order's outstanding is already net of returns: a credit note lowers
    // it when the return is recorded (§5), so this cap is what it really owes.
    if (part.gt(outstanding)) {
      throw chosenByPayer
        ? badRequest(
            'PAYMENT_EXCEEDS_ORDER',
            `Order ${order.orderNo} owes ${outstanding.toFixed(2)}, so ${part.toFixed(2)} cannot be paid on it.`,
            {
              order: order.orderNo,
              owed: outstanding.toFixed(2),
              asked: part.toFixed(2),
            },
          )
        : badRequest(
            'ALLOCATION_EXCEEDS_OUTSTANDING',
            `Order outstanding is ${outstanding.toFixed(2)}, cannot allocate ${part.toString()}`,
            { outstanding: outstanding.toFixed(2), amount: part.toString() },
          );
    }

    const allocation = await tx.paymentAllocation.create({
      data: {
        paymentId: payment.id,
        saleOrderId,
        amount: part,
        ...(appliedOn ? { appliedOn: dateOf(appliedOn) } : {}),
      },
    });

    const newOutstanding = outstanding.sub(part);
    await tx.saleOrder.update({
      where: { id: saleOrderId },
      data: {
        outstanding: newOutstanding,
        status: newOutstanding.gt(0) ? 'PARTIALLY_PAID' : 'PAID',
        version: { increment: 1 },
      },
    });

    return {
      paymentId: payment.id,
      orderId: saleOrderId,
      orderNo: order.orderNo,
      amount: part.toFixed(2),
      audit: {
        saleOrderId,
        amount: part.toNumber(),
        newOutstanding: newOutstanding.toNumber(),
        ...(appliedOn ? { fromBalance: true, appliedOn } : {}),
      },
      data: allocation,
    };
  }

  async reverse(id: string, reason: string, actorId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
    });
    if (!payment) throw notFound('payment');

    // A payment is reversed once. Without this a second reversal put the
    // money back on its orders again, so a shop owed more than it was charged.
    const alreadyReversed = () =>
      badRequest(
        'PAYMENT_ALREADY_REVERSED',
        'This payment has already been reversed.',
      );
    if (payment.status !== 'RECORDED') throw alreadyReversed();

    await this.prisma.$transaction(async (tx) => {
      // The orders it is on, then the payment — the order every writer takes
      // them in. Read again once held: the balance may have been used on
      // another order since, and that one must owe again too.
      const on = () =>
        tx.paymentAllocation.findMany({
          where: { paymentId: id },
          orderBy: { saleOrderId: 'asc' },
        });
      for (const { saleOrderId } of await on()) {
        await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${saleOrderId}::uuid FOR UPDATE`;
      }
      // Claimed on its status: of two reversals sent at once, only one finds
      // it still RECORDED.
      const claimed = await tx.payment.updateMany({
        where: { id, status: 'RECORDED' },
        data: { status: 'REVERSED', version: { increment: 1 } },
      });
      if (claimed.count === 0) throw alreadyReversed();

      // Part of it was handed back to him: money that never came in cannot
      // have been given back, so one of the two records is wrong.
      const back = await tx.balanceGiveBackPart.aggregate({
        where: { paymentId: id, giveBack: { status: 'RECORDED' } },
        _sum: { amount: true },
      });
      const given = D(back._sum.amount);
      if (given.gt(0)) {
        throw badRequest(
          'PAYMENT_GIVEN_BACK',
          `${given.toFixed(2)} of this payment was given back, so undo that before reversing it.`,
          { amount: given.toFixed(2) },
        );
      }

      // Put each allocation back on its order.
      for (const alloc of await on()) {
        await tx.saleOrder.update({
          where: { id: alloc.saleOrderId },
          data: {
            outstanding: { increment: alloc.amount },
            status: 'PARTIALLY_PAID',
            version: { increment: 1 },
          },
        });
      }
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'REVERSE',
      entityType: 'Payment',
      entityId: id,
      afterJson: { reason },
    });
    await tellOtherPartners(
      this.prisma,
      this.notifications,
      actorId,
      async () => {
        const shop = await this.prisma.customer.findUnique({
          where: { id: payment.customerId },
          select: { displayName: true },
        });
        return reversalNews({
          id,
          amount: payment.amount,
          customerId: payment.customerId,
          shop: shop?.displayName ?? '—',
          reason,
        });
      },
    );

    return { data: { success: true } };
  }
}
