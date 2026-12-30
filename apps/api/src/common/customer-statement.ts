import type { OrderStatus, Prisma } from '@prisma/client';

import { assertDayRange, businessDay } from './dates';
import { SAMPLES_STATUSES } from './samples';

/**
 * A customer's statement (BUSINESS_LOGIC §7b, 2026-10-11): every sale,
 * payment, return and reversal that moved what the shop owes, in date order,
 * with a running balance.
 *
 * The rule it must keep: **the closing balance is the balance the app shows**
 * — `owedBy` (customer-balance.ts), the sum of `outstanding` over the shop's
 * CONFIRMED and PARTIALLY_PAID orders. A statement that disagreed with the
 * balance tile would be two answers to "what does this shop owe".
 *
 * So the statement is not a second set of rules about what a payment or a
 * return does. It replays, order by order and in the order things happened,
 * exactly the changes the services make to `outstanding` and `status`:
 *
 * - a sale is confirmed: owes its total;
 * - money is allocated (`PaymentsService.allocateWithin`): owes that much less;
 * - a return on credit note (`ReturnsService`): owes the refund less, never
 *   below zero; a cash return changes nothing owed; the return that brings
 *   every line back makes the order RETURNED, which owes nothing (§5);
 * - a payment is reversed (`PaymentsService.reverse`): each order it was on
 *   owes that allocation again, and is owed again even if it was returned.
 *
 * Each event's effect on the balance is what it did to that order's share of
 * it — so the rows add up to the stored figures by construction, and
 * `34-business-invariants` checks that they do.
 *
 * **His money with us** (§7c, 2026-12-30) runs beside what he owes, never mixed
 * into it: a payment more than he owed leaves the rest `withUs`; an order paid
 * from it is a BALANCE_USED row on the day it was used, which is when he owed
 * less; money given back is a GIVEN_BACK row, which changes nothing owed. The
 * last row's `withUs` is `creditOf` (customer-credit.ts), as the last `balance`
 * is `owedBy`.
 *
 * A draft never owed anything and a cancelled order is one that never
 * happened (§4): neither appears. The walk-in record has no account (§4) and
 * no statement.
 */

export type StatementKind =
  | 'SALE'
  | 'PAYMENT'
  | 'BALANCE_USED'
  | 'GIVEN_BACK'
  | 'RETURN'
  | 'REVERSAL'
  | 'ADJUSTMENT';

export interface StatementRow {
  kind: StatementKind;
  /** The calendar day it happened, in Cairo — YYYY-MM-DD. */
  date: string;
  /** Order number, return reference, or a payment's own reference. */
  reference: string | null;
  /** The orders it touched, by number. */
  orders: string[];
  /**
   * The branches of the orders it touched, by name (§7, 2026-10-25): one for a
   * sale, several for a payment spread across branches, none on no branch.
   */
  branches: string[];
  /** The document's own figure: the sale total, the payment, the refund. */
  amount: string;
  /** What it did to the balance: positive owes more, negative owes less. */
  effect: string;
  /** The running balance after this row. */
  balance: string;
  /** Payment method, or a return's refund method. */
  method: string | null;
  /**
   * What it did to the profit (owner 2026-10-23): a sale its total less the
   * landed cost of the units it drew; a return the profit on the units given
   * back, negative; a price cut the cut, negative. Null for money moving — a
   * payment or a reversal is cash, not profit.
   */
  profit: string | null;
  /** A payment's money kept as his balance, so it changed nothing owed. */
  unapplied?: string;
  /** His money with us after this row (§7c); absent on a branch's statement. */
  withUs?: string;
  /** What a payment was for, in the partner's words. */
  note?: string;
  /** Ids for the client to link to. */
  orderId?: string;
  paymentId?: string;
}

export interface Statement {
  customer: { id: string; displayName: string; phone: string | null };
  from: string | null;
  to: string | null;
  openingBalance: string;
  rows: StatementRow[];
  /** What was added and taken off within the range. */
  debits: string;
  credits: string;
  closingBalance: string;
  /** His money with us at the end (§7c); null on a branch's statement. */
  closingWithUs: string | null;
  /** The shop's profit within the range: its rows' profit, summed. */
  profit: string;
}

/** Everything about one shop the replay needs. */
export interface StatementSource {
  orders: {
    id: string;
    orderNo: string;
    status: string;
    total: Prisma.Decimal | number | string;
    orderedAt: Date;
    /** The branch it was sold to; null or absent on the owner (§7). */
    branchId?: string | null;
    branch?: { name: string } | null;
    items: {
      id: string;
      quantity: Prisma.Decimal | number | string;
      /** The landed cost of the units each line drew (its allocations' COGS). */
      allocations?: { cogsEgp: Prisma.Decimal | number | string }[];
    }[];
  }[];
  payments: {
    id: string;
    amount: Prisma.Decimal | number | string;
    receivedOn: Date;
    method: string | null;
    reference: string | null;
    note?: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    allocations: {
      saleOrderId: string;
      amount: Prisma.Decimal | number | string;
      createdAt: Date;
      /** The day it was paid from his balance (§7c); null when paid as it came. */
      appliedOn?: Date | null;
    }[];
  }[];
  /**
   * Money of his handed back (§7c). Left out on a branch's statement: his
   * balance is the customer's, no branch's.
   */
  givenBack?: {
    id: string;
    amount: Prisma.Decimal | number | string;
    givenOn: Date;
    method: string | null;
    note?: string | null;
    createdAt: Date;
  }[];
  returns: {
    id: string;
    saleOrderId: string;
    reference: string;
    returnedOn: Date;
    refundMethod: string;
    refundEgp: Prisma.Decimal | number | string;
    /** The cost put back with the units (zero for damaged goods, which stay spent). */
    cogsReversedEgp?: Prisma.Decimal | number | string;
    createdAt: Date;
    items: { saleItemId: string; qty: Prisma.Decimal | number | string }[];
  }[];
  /** Prices lowered after the sale (§4, 2026-10-22): owed less, on that day. */
  adjustments?: {
    id: string;
    saleOrderId: string;
    adjustedOn: Date;
    amountEgp: Prisma.Decimal | number | string;
    createdAt: Date;
  }[];
}

/**
 * Statuses that never owed anything and are left out. Samples left at a shop
 * are not a sale until the shop buys (§4, samples at shops, 2026-10-18): open,
 * returned or written off, they never reach the statement. Bought, the order
 * is CONFIRMED and appears on the day the shop decided.
 */
const NEVER_OWED: string[] = ['DRAFT', 'CANCELLED', ...SAMPLES_STATUSES];

const cents = (v: Prisma.Decimal | number | string) =>
  Math.round(Number(v) * 100);
const money = (c: number) => (c / 100).toFixed(2);
/** Thousandths, for quantities: "2.5 of 2.5 returned" compares exactly. */
const milli = (v: Prisma.Decimal | number | string) =>
  Math.round(Number(v) * 1000);

/** One order paid from his balance on one day: one row, whatever it came from. */
const useKey = (orderId: string, on: Date) =>
  `used:${orderId}:${on.toISOString().slice(0, 10)}`;

interface Event {
  kind: StatementKind;
  date: string;
  /** When it was recorded — orders same-day events, and the replay. */
  at: number;
  /** Kind first on a tie, so a sale is owed before it is paid. */
  rank: number;
  key: string;
  reference: string | null;
  orders: string[];
  branches: string[];
  amount: number;
  effect: number;
  method: string | null;
  /** Cents of profit, or null for cash moving. */
  profit: number | null;
  unapplied?: number;
  /** What it did to his money with us. */
  withUs?: number;
  note?: string | null;
  orderId?: string;
  paymentId?: string;
}

const RANK: Record<StatementKind, number> = {
  SALE: 0,
  PAYMENT: 1,
  BALANCE_USED: 2,
  RETURN: 3,
  GIVEN_BACK: 4,
  REVERSAL: 5,
  ADJUSTMENT: 6,
};

/** What happens to one order's outstanding, and when. */
type Change =
  /** `row`: the payment it came in with, or the use of his balance. */
  | { type: 'ALLOCATE'; at: number; cents: number; row: string }
  | { type: 'RETURN'; at: number; returnId: string }
  | { type: 'REVERSE'; at: number; cents: number; paymentId: string }
  | { type: 'ADJUST'; at: number; cents: number; adjustmentId: string };

/**
 * The statement, from what is stored. Pure: the rows are handed in.
 *
 * `from`/`to` are calendar days, both included. Everything dated before
 * `from` is the opening balance; nothing after `to` is counted.
 */
export function buildStatement(
  customer: Statement['customer'],
  source: StatementSource,
  range: { from?: string; to?: string } = {},
): Statement {
  assertDayRange(range.from, range.to);

  const orders = source.orders.filter((o) => !NEVER_OWED.includes(o.status));
  const byOrder = new Map(orders.map((o) => [o.id, o]));
  const returns = source.returns.filter((r) => byOrder.has(r.saleOrderId));
  const adjustments = (source.adjustments ?? []).filter((a) =>
    byOrder.has(a.saleOrderId),
  );

  // ── Each order's own history, replayed in the order it happened ─────────
  const allocationEffect = new Map<string, number>(); // payment, or use → effect
  const reversalEffect = new Map<string, number>(); // payment → effect
  const returnEffect = new Map<string, number>(); // return → effect
  const adjustmentEffect = new Map<string, number>(); // adjustment → effect

  for (const order of orders) {
    const changes: Change[] = [];
    for (const p of source.payments) {
      for (const a of p.allocations) {
        if (a.saleOrderId !== order.id) continue;
        changes.push({
          type: 'ALLOCATE',
          at: a.createdAt.getTime(),
          cents: cents(a.amount),
          row: a.appliedOn ? useKey(order.id, a.appliedOn) : p.id,
        });
        if (p.status === 'REVERSED') {
          changes.push({
            type: 'REVERSE',
            at: Math.max(p.updatedAt.getTime(), a.createdAt.getTime()),
            cents: cents(a.amount),
            paymentId: p.id,
          });
        }
      }
    }
    for (const r of returns) {
      if (r.saleOrderId === order.id)
        changes.push({
          type: 'RETURN',
          at: r.createdAt.getTime(),
          returnId: r.id,
        });
    }
    for (const a of adjustments) {
      if (a.saleOrderId === order.id)
        changes.push({
          type: 'ADJUST',
          at: a.createdAt.getTime(),
          cents: cents(a.amountEgp),
          adjustmentId: a.id,
        });
    }
    changes.sort((x, y) => x.at - y.at);

    let outstanding = cents(order.total);
    let returned = false;
    const owing = () => (returned ? 0 : outstanding);
    const returnedQty = new Map<string, number>();
    for (const change of changes) {
      const before = owing();
      if (change.type === 'ALLOCATE') {
        outstanding -= change.cents;
      } else if (change.type === 'REVERSE') {
        outstanding += change.cents;
        returned = false;
      } else if (change.type === 'ADJUST') {
        outstanding -= change.cents;
      } else {
        const r = returns.find((x) => x.id === change.returnId)!;
        if (r.refundMethod === 'CREDIT_NOTE') {
          outstanding = Math.max(outstanding - cents(r.refundEgp), 0);
        }
        for (const it of r.items) {
          returnedQty.set(
            it.saleItemId,
            (returnedQty.get(it.saleItemId) ?? 0) + milli(it.qty),
          );
        }
        if (
          order.items.every(
            (it) => (returnedQty.get(it.id) ?? 0) >= milli(it.quantity),
          )
        ) {
          returned = true;
        }
      }
      const delta = owing() - before;
      const bucket =
        change.type === 'ALLOCATE'
          ? allocationEffect
          : change.type === 'REVERSE'
            ? reversalEffect
            : change.type === 'ADJUST'
              ? adjustmentEffect
              : returnEffect;
      const id =
        change.type === 'RETURN'
          ? change.returnId
          : change.type === 'ADJUST'
            ? change.adjustmentId
            : change.type === 'ALLOCATE'
              ? change.row
              : change.paymentId;
      bucket.set(id, (bucket.get(id) ?? 0) + delta);
    }
  }

  // ── The rows a person reads ──────────────────────────────────────────────
  /** The branches of these orders, by name, once each (§7, 2026-10-25). */
  const branchNames = (ids: string[]) => [
    ...new Set(
      ids
        .map((id) => byOrder.get(id)?.branch?.name)
        .filter((n): n is string => !!n),
    ),
  ];
  const events: Event[] = [];
  for (const o of orders) {
    events.push({
      kind: 'SALE',
      date: businessDay(o.orderedAt),
      at: o.orderedAt.getTime(),
      rank: RANK.SALE,
      key: o.id,
      reference: o.orderNo,
      orders: [o.orderNo],
      branches: branchNames([o.id]),
      amount: cents(o.total),
      effect: cents(o.total),
      method: null,
      // The sale's total less what its units cost (the cycle's own COGS).
      profit:
        cents(o.total) -
        o.items.reduce(
          (sum, it) =>
            sum +
            (it.allocations ?? []).reduce((c, a) => c + cents(a.cogsEgp), 0),
          0,
        ),
      orderId: o.id,
    });
  }
  const orderNos = (ids: string[]) =>
    [...new Set(ids)]
      .map((id) => byOrder.get(id)?.orderNo)
      .filter((n): n is string => !!n);
  /** Each use of his balance: an order, a day, and how much. */
  const uses = new Map<
    string,
    { orderId: string; date: string; at: number; cents: number }
  >();
  for (const p of source.payments) {
    const all = p.allocations.filter((a) => byOrder.has(a.saleOrderId));
    const mine = all.filter((a) => !a.appliedOn);
    const applied = mine.reduce((s, a) => s + cents(a.amount), 0);
    const used = all.filter((a) => a.appliedOn);
    for (const a of used) {
      const key = useKey(a.saleOrderId, a.appliedOn!);
      const use = uses.get(key);
      uses.set(key, {
        orderId: a.saleOrderId,
        date: a.appliedOn!.toISOString().slice(0, 10),
        at: Math.max(use?.at ?? 0, a.createdAt.getTime()),
        cents: (use?.cents ?? 0) + cents(a.amount),
      });
    }
    const kept = cents(p.amount) - applied;
    const usedCents = used.reduce((s, a) => s + cents(a.amount), 0);
    // On a branch's statement, a payment that only reached it through the
    // balance shows as the balance used and not as a payment of nothing.
    if (applied > 0 || kept > 0)
      events.push({
        kind: 'PAYMENT',
        date: businessDay(p.receivedOn.toISOString().slice(0, 10)),
        at: p.createdAt.getTime(),
        rank: RANK.PAYMENT,
        key: p.id,
        reference: p.reference,
        orders: orderNos(mine.map((a) => a.saleOrderId)),
        branches: branchNames(mine.map((a) => a.saleOrderId)),
        amount: cents(p.amount),
        effect: allocationEffect.get(p.id) ?? 0,
        method: p.method,
        profit: null,
        unapplied: kept,
        withUs: kept,
        note: p.note,
        paymentId: p.id,
      });
    if (p.status === 'REVERSED') {
      events.push({
        kind: 'REVERSAL',
        date: businessDay(p.updatedAt),
        at: p.updatedAt.getTime(),
        rank: RANK.REVERSAL,
        key: `${p.id}:reversed`,
        reference: p.reference,
        orders: orderNos(all.map((a) => a.saleOrderId)),
        branches: branchNames(all.map((a) => a.saleOrderId)),
        // The whole payment is undone, what he had left of it included; on a
        // branch's statement, what that branch's orders had of it.
        amount: applied + Math.max(kept, usedCents),
        // What was used was taken off as it was used.
        withUs: usedCents - kept,
        effect: reversalEffect.get(p.id) ?? 0,
        method: p.method,
        profit: null,
        paymentId: p.id,
      });
    }
  }
  for (const [key, use] of uses) {
    events.push({
      kind: 'BALANCE_USED',
      date: use.date,
      at: use.at,
      rank: RANK.BALANCE_USED,
      key,
      reference: byOrder.get(use.orderId)!.orderNo,
      orders: orderNos([use.orderId]),
      branches: branchNames([use.orderId]),
      amount: use.cents,
      effect: allocationEffect.get(key) ?? 0,
      method: null,
      profit: null,
      withUs: -use.cents,
      orderId: use.orderId,
    });
  }
  for (const g of source.givenBack ?? []) {
    events.push({
      kind: 'GIVEN_BACK',
      date: g.givenOn.toISOString().slice(0, 10),
      at: g.createdAt.getTime(),
      rank: RANK.GIVEN_BACK,
      key: g.id,
      reference: null,
      orders: [],
      branches: [],
      amount: cents(g.amount),
      effect: 0,
      method: g.method,
      profit: null,
      withUs: -cents(g.amount),
      note: g.note,
    });
  }
  for (const r of returns) {
    events.push({
      kind: 'RETURN',
      date: businessDay(r.returnedOn.toISOString().slice(0, 10)),
      at: r.createdAt.getTime(),
      rank: RANK.RETURN,
      key: r.id,
      reference: r.reference,
      orders: orderNos([r.saleOrderId]),
      branches: branchNames([r.saleOrderId]),
      amount: cents(r.refundEgp),
      effect: returnEffect.get(r.id) ?? 0,
      method: r.refundMethod,
      // The profit on the units given back: their price less the cost that
      // came back with them (a damaged unit's cost stays spent).
      profit: -(cents(r.refundEgp) - cents(r.cogsReversedEgp ?? 0)),
      orderId: r.saleOrderId,
    });
  }

  for (const a of adjustments) {
    const orderNo = byOrder.get(a.saleOrderId)!.orderNo;
    events.push({
      kind: 'ADJUSTMENT',
      date: a.adjustedOn.toISOString().slice(0, 10),
      at: a.createdAt.getTime(),
      rank: RANK.ADJUSTMENT,
      key: a.id,
      reference: orderNo,
      orders: [orderNo],
      branches: branchNames([a.saleOrderId]),
      amount: cents(a.amountEgp),
      effect: adjustmentEffect.get(a.id) ?? 0,
      method: null,
      // A lower price is profit given up, all of it (§4).
      profit: -cents(a.amountEgp),
      orderId: a.saleOrderId,
    });
  }

  events.sort(
    (a, b) =>
      (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
      a.at - b.at ||
      a.rank - b.rank ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );

  const from = range.from ?? null;
  const to = range.to ?? null;
  let opening = 0;
  let running = 0;
  let withUs = 0;
  // His balance is the customer's: a branch's statement does not state it.
  const whole = source.givenBack !== undefined;
  let debits = 0;
  let credits = 0;
  let profit = 0;
  const rows: StatementRow[] = [];
  for (const e of events) {
    if (to && e.date > to) continue;
    withUs += e.withUs ?? 0;
    if (from && e.date < from) {
      opening += e.effect;
      running += e.effect;
      continue;
    }
    running += e.effect;
    if (e.effect > 0) debits += e.effect;
    else credits -= e.effect;
    profit += e.profit ?? 0;
    rows.push({
      kind: e.kind,
      date: e.date,
      reference: e.reference,
      orders: e.orders,
      branches: e.branches,
      amount: money(e.amount),
      effect: money(e.effect),
      balance: money(running),
      method: e.method,
      profit: e.profit === null ? null : money(e.profit),
      ...(e.unapplied ? { unapplied: money(e.unapplied) } : {}),
      ...(whole && (withUs !== 0 || e.withUs) ? { withUs: money(withUs) } : {}),
      ...(e.note ? { note: e.note } : {}),
      ...(e.orderId ? { orderId: e.orderId } : {}),
      ...(e.paymentId ? { paymentId: e.paymentId } : {}),
    });
  }

  return {
    customer,
    from,
    to,
    openingBalance: money(opening),
    rows,
    debits: money(debits),
    credits: money(credits),
    closingBalance: money(running),
    closingWithUs: whole ? money(withUs) : null,
    profit: money(profit),
  };
}

/**
 * One branch's share of a customer's history (§7, 2026-10-25): its own orders,
 * and of each payment only the part that went on them. `branchId` null is the
 * orders on no branch. Built from the owner's history rather than read
 * separately, so a branch's statement is the owner's rows split one way, and
 * the branches' closing balances add up to the owner's.
 *
 * A payment that put nothing on these orders is not theirs and is left out; a
 * payment spread over two branches shows on each as what it paid there. Money
 * on no order (possible only before 2026-10-11) belongs to no branch.
 */
export function narrowToBranch(
  source: StatementSource,
  branchId: string | null,
): StatementSource {
  const orders = source.orders.filter((o) => (o.branchId ?? null) === branchId);
  const ids = new Set(orders.map((o) => o.id));
  const payments = source.payments
    .map((p) => {
      const allocations = p.allocations.filter((a) => ids.has(a.saleOrderId));
      // What came straight to these orders; what they took from his balance is
      // its own row, on the day it was used.
      const applied = allocations.reduce(
        (c, a) => c + (a.appliedOn ? 0 : cents(a.amount)),
        0,
      );
      return { ...p, allocations, amount: money(applied) };
    })
    .filter((p) => p.allocations.length > 0);
  return {
    orders,
    payments,
    returns: source.returns.filter((r) => ids.has(r.saleOrderId)),
    adjustments: (source.adjustments ?? []).filter((a) =>
      ids.has(a.saleOrderId),
    ),
  };
}

type Db = Pick<
  Prisma.TransactionClient,
  | 'customer'
  | 'saleOrder'
  | 'payment'
  | 'saleReturn'
  | 'salePriceAdjustment'
  | 'balanceGiveBack'
>;

/** Reads one shop's history for `buildStatement`. */
export async function loadStatementSource(
  db: Db,
  customerId: string,
): Promise<StatementSource> {
  const [orders, payments, returns, adjustments, givenBack] = await Promise.all(
    [
      db.saleOrder.findMany({
        where: {
          customerId,
          status: { notIn: NEVER_OWED as OrderStatus[] },
        },
        select: {
          id: true,
          orderNo: true,
          status: true,
          total: true,
          orderedAt: true,
          branchId: true,
          branch: { select: { name: true } },
          items: {
            select: {
              id: true,
              quantity: true,
              allocations: { select: { cogsEgp: true } },
            },
          },
        },
      }),
      db.payment.findMany({
        where: { customerId },
        select: {
          id: true,
          amount: true,
          receivedOn: true,
          method: true,
          reference: true,
          note: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          allocations: {
            select: {
              saleOrderId: true,
              amount: true,
              createdAt: true,
              appliedOn: true,
            },
          },
        },
      }),
      db.saleReturn.findMany({
        where: { saleOrder: { customerId } },
        select: {
          id: true,
          saleOrderId: true,
          reference: true,
          returnedOn: true,
          refundMethod: true,
          refundEgp: true,
          cogsReversedEgp: true,
          createdAt: true,
          items: { select: { saleItemId: true, qty: true } },
        },
      }),
      db.salePriceAdjustment.findMany({
        where: { saleOrder: { customerId } },
        select: {
          id: true,
          saleOrderId: true,
          adjustedOn: true,
          amountEgp: true,
          createdAt: true,
        },
      }),
      db.balanceGiveBack.findMany({
        // One undone never happened: he had the money all along.
        where: { customerId, status: 'RECORDED' },
        select: {
          id: true,
          amount: true,
          givenOn: true,
          method: true,
          note: true,
          createdAt: true,
        },
      }),
    ],
  );
  return { orders, payments, returns, adjustments, givenBack };
}
