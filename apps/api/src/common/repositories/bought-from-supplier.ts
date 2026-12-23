import { Prisma } from '@prisma/client';
import { businessDay } from '../dates';

/**
 * "Bought so far" on the Suppliers page: what was ordered from each supplier,
 * in the currency it was ordered in (BUSINESS_LOGIC §15, 2026-12-24).
 *
 * GUESS, not agreed with the owner:
 * - An order counts once it is placed: not a draft, not cancelled, and not on
 *   a cycle that was cancelled. The same reading the cycle's timeline uses.
 * - Its goods as ordered, after the line's discount. A supplier's refund (§6)
 *   is not taken off: it is money that came back, not goods never bought.
 * - Currencies are never added together. One that is all of zero is left out.
 */
export interface Bought {
  /** One line per currency, the currency most ordered in first. */
  totals: { currency: string; amount: string }[];
  /** How many placed orders those are. */
  orders: number;
  /** The day of the latest of them, `YYYY-MM-DD`. */
  lastOrderedOn: string | null;
}

export interface PlacedOrder {
  supplierId: string;
  currency: string;
  orderedOn: Date;
  items: readonly { lineTotal: Prisma.Decimal.Value }[];
}

export const NOTHING_BOUGHT: Bought = {
  totals: [],
  orders: 0,
  lastOrderedOn: null,
};

/** An order that was really placed. A draft or a cancelled one bought nothing. */
export const PLACED_ORDER = {
  status: { notIn: ['DRAFT', 'CANCELLED'] },
  cycle: { status: { not: 'CANCELLED' } },
} satisfies Prisma.PurchaseOrderWhereInput;

/** Adds the orders up per supplier. Pure: the caller chose which orders count. */
export function sumBought(orders: readonly PlacedOrder[]): Map<string, Bought> {
  const by = new Map<
    string,
    {
      totals: Map<string, { amount: Prisma.Decimal; orders: number }>;
      orders: number;
      last: string;
    }
  >();
  for (const o of orders) {
    const day = businessDay(o.orderedOn);
    const s = by.get(o.supplierId) ?? {
      totals: new Map<string, { amount: Prisma.Decimal; orders: number }>(),
      orders: 0,
      last: day,
    };
    const t = s.totals.get(o.currency) ?? {
      amount: new Prisma.Decimal(0),
      orders: 0,
    };
    s.totals.set(o.currency, {
      amount: o.items.reduce((sum, i) => sum.add(i.lineTotal), t.amount),
      orders: t.orders + 1,
    });
    s.orders += 1;
    if (day > s.last) s.last = day;
    by.set(o.supplierId, s);
  }
  return new Map(
    [...by].map(([supplierId, s]) => [
      supplierId,
      {
        totals: [...s.totals]
          .filter(([, t]) => !t.amount.isZero())
          .sort(([a, x], [b, y]) => y.orders - x.orders || a.localeCompare(b))
          .map(([currency, t]) => ({ currency, amount: t.amount.toFixed(2) })),
        orders: s.orders,
        lastOrderedOn: s.last,
      },
    ]),
  );
}

/**
 * The placed orders of these suppliers, added up: one query for the whole
 * page of them. `cycles` narrows it to the cycles an investor may read (R1).
 */
export async function boughtFrom(
  db: Pick<Prisma.TransactionClient, 'purchaseOrder'>,
  supplierIds: readonly string[],
  cycles?: { cycleId: { in: string[] } },
): Promise<Map<string, Bought>> {
  if (supplierIds.length === 0) return new Map();
  const orders = await db.purchaseOrder.findMany({
    where: { supplierId: { in: [...supplierIds] }, ...PLACED_ORDER, ...cycles },
    select: {
      supplierId: true,
      currency: true,
      orderedOn: true,
      items: { select: { lineTotal: true } },
    },
  });
  return sumBought(orders);
}
