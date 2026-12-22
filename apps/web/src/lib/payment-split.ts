/**
 * COPY of `apps/api/src/common/payment-split.ts` — the rule the server
 * allocates a payment by.
 *
 * Record payment shows where the money goes as the amount is typed, and it
 * must be the split the saved payment makes. Next cannot import across apps,
 * so this is a copy, and `payment-split.test.ts` runs both files over the same
 * payments and fails the moment they disagree. Change the API's file first,
 * then this.
 */

export interface SplitOrder {
  outstanding: number;
  /** The day it was sold, `YYYY-MM-DD` in the business's timezone. */
  soldOn: string;
}

export interface PaymentSplit<T extends SplitOrder> {
  /** What goes on each order, in the order it is paid. */
  parts: { order: T; cents: number }[];
  /**
   * The order that stopped it: money is left, and it could only go on a sale
   * made after the money came in. The payment is refused whole (§7a).
   */
  blockedBy: T | null;
  /** Left once every order is paid: more than was owed. */
  leftCents: number;
}

/**
 * @param open every order still owing, oldest sold first.
 * @param receivedOn the day the money came in, `YYYY-MM-DD`.
 */
export function splitOldestFirst<T extends SplitOrder>(
  open: T[],
  amount: number,
  receivedOn: string,
): PaymentSplit<T> {
  const parts: { order: T; cents: number }[] = [];
  let left = Math.round(amount * 100);
  for (const order of open) {
    if (left <= 0) break;
    if (order.soldOn > receivedOn) {
      return { parts, blockedBy: order, leftCents: left };
    }
    const cents = Math.min(left, Math.round(order.outstanding * 100));
    if (cents <= 0) continue;
    parts.push({ order, cents });
    left -= cents;
  }
  return { parts, blockedBy: null, leftCents: Math.max(0, left) };
}
