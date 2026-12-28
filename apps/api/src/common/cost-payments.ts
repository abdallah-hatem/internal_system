// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import {
  SHIPPING_PAYMENT_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
} from './ledger-categories';
import { formatMoney } from './money';

/**
 * What the business paid its suppliers and shipping companies (BUSINESS_LOGIC
 * §9 "Cash by the day it was paid", owner 2026-12-28): "count the money on
 * the day you actually paid the supplier and the shipping company".
 *
 * Every row here is cash on the day it was paid and nothing else: the cost of
 * the goods is their landed cost, booked at receipt, so no profit, settlement
 * or stock value reads these.
 */

type Tx = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);
const cents = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** A payment that was not undone. */
export const STANDING_COST_PAYMENT = { undoneAt: null } as const;

export interface CostToPay {
  id: string;
  /** What it costs, in its own currency. */
  total: Prisma.Decimal.Value;
  currency: string;
  rate: Prisma.Decimal.Value;
  /** The business's standing payments of it, in its own currency. */
  paid: Prisma.Decimal.Value;
}

export interface FriendPayment {
  purchaseOrderId: string | null;
  currency: string;
  amount: Prisma.Decimal.Value;
  amountEgp: Prisma.Decimal.Value;
}

export interface CostPosition {
  total: Prisma.Decimal;
  paid: Prisma.Decimal;
  /** What a friend's payment covers of it, in its own currency. */
  friends: Prisma.Decimal;
  toPay: Prisma.Decimal;
}

/**
 * What is still to pay of each order and leg of one cycle. A friend's payment
 * names an order, but he pays the goods and their shipping in one sum (§18,
 * 2026-10-16), so what is over after the order covers the legs in turn. It
 * never covers what the business already paid, so nothing is counted twice
 * whichever was recorded first. His pounds in another currency are converted
 * at the order's own rate; in the order's currency they are taken as they are.
 */
export function costPositions(
  orders: readonly CostToPay[],
  /** In the order goods travel. Legs in handovers are left out: they have their own payments. */
  legs: readonly CostToPay[],
  friends: readonly FriendPayment[],
): Map<string, CostPosition> {
  const out = new Map<string, CostPosition>();
  let overEgp = ZERO;
  const settle = (c: CostToPay, offered: Prisma.Decimal) => {
    const total = cents(D(c.total));
    const paid = cents(D(c.paid));
    const open = Prisma.Decimal.max(total.sub(paid), ZERO);
    const covered = Prisma.Decimal.min(cents(offered), open);
    out.set(c.id, { total, paid, friends: covered, toPay: open.sub(covered) });
    return Prisma.Decimal.max(offered.sub(covered), ZERO).mul(D(c.rate));
  };
  for (const o of orders) {
    const offered = friends
      .filter((f) => f.purchaseOrderId === o.id)
      .reduce(
        (s, f) =>
          s.add(
            f.currency === o.currency
              ? D(f.amount)
              : D(f.amountEgp).div(D(o.rate)),
          ),
        ZERO,
      );
    overEgp = overEgp.add(settle(o, offered));
  }
  for (const l of legs) overEgp = settle(l, overEgp.div(D(l.rate)));
  return out;
}

/** What was bought: decides the row's type and category. */
export type PaidFor = 'SUPPLIER' | 'SHIPPING';

/** The cash row of a payment, on the day it was paid. */
export function writeCostCash(
  tx: Tx,
  input: {
    paidFor: PaidFor;
    cycleId: string;
    relatedType: 'COST_PAYMENT' | 'HANDOVER_FREIGHT_PAYMENT';
    relatedId: string;
    amount: Prisma.Decimal;
    currency: string;
    rate: Prisma.Decimal;
    amountEgp: Prisma.Decimal;
    paidOn: Date;
    /** "PO-2026-0003", "Dubai → Cairo", "handover freight". */
    what: string;
    actorId: string;
  },
) {
  const supplier = input.paidFor === 'SUPPLIER';
  return tx.financialTransaction.create({
    data: {
      type: supplier ? 'SUPPLIER_PAYMENT' : 'SHIPPING_PAYMENT',
      category: supplier
        ? SUPPLIER_PAYMENT_CATEGORY
        : SHIPPING_PAYMENT_CATEGORY,
      direction: 'OUTFLOW',
      amount: input.amountEgp,
      currency: 'EGP',
      fxRateToEgp: input.rate,
      ...(input.currency !== 'EGP'
        ? { originalAmount: input.amount, originalCurrency: input.currency }
        : {}),
      cycleId: input.cycleId,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
      reason: `Paid ${formatMoney(input.amount)} ${input.currency} of ${input.what}`,
      occurredOn: input.paidOn,
      createdBy: input.actorId,
    },
  });
}

/** Undo a payment's cash row: its mirror, on the same day. Null when it has none standing. */
export async function undoCostCash(
  tx: Tx,
  relatedType: 'COST_PAYMENT' | 'HANDOVER_FREIGHT_PAYMENT',
  relatedId: string,
  reason: string,
  actorId: string,
) {
  const rows = await tx.financialTransaction.findMany({
    where: { relatedType, relatedId },
  });
  const undone = new Set(rows.map((r) => r.reversalOfId));
  const row = rows.find((r) => !r.reversalOfId && !undone.has(r.id));
  if (!row) return null;
  return tx.financialTransaction.create({
    data: {
      type: row.type,
      category: row.category,
      direction: 'INFLOW',
      amount: row.amount,
      currency: row.currency,
      fxRateToEgp: row.fxRateToEgp,
      cycleId: row.cycleId,
      relatedType,
      relatedId,
      reversalOfId: row.id,
      reason: `Undone: ${reason}`,
      occurredOn: row.occurredOn,
      createdBy: actorId,
    },
  });
}

/**
 * What the business paid towards a cycle's goods and legs, in pounds at the
 * rates they cost (not the rates it got): what is left for a friend to have
 * paid (§18) is the cycle's cost less this and less other friends.
 */
export async function businessPaidAtCostEgp(
  db: Pick<Tx, 'costPayment'>,
  cycleId: string,
): Promise<Prisma.Decimal> {
  const rows = await db.costPayment.findMany({
    where: { cycleId, ...STANDING_COST_PAYMENT },
    select: {
      amount: true,
      purchaseOrder: { select: { fxRateToEgp: true } },
      leg: { select: { fxRateToEgp: true } },
    },
  });
  return cents(
    rows.reduce(
      (s, r) =>
        s.add(D(r.amount).mul(D((r.purchaseOrder ?? r.leg)?.fxRateToEgp ?? 1))),
      ZERO,
    ),
  );
}
