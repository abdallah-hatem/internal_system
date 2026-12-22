/**
 * Which orders a payment goes on, oldest first — the one rule (BUSINESS_LOGIC
 * §7, §7a).
 *
 * The payments service allocates by this, and Record payment shows it as the
 * amount is typed. Both must say the same thing, or the screen promises one
 * split and the saved payment makes another. The web app keeps a copy at
 * `apps/web/src/lib/payment-split.ts` (Next cannot import across apps), and
 * `payment-split.test.ts` there runs both over the same payments and fails if
 * they ever disagree. Change this one, then that one.
 *
 * Pure and dependency-free on purpose, so the copy is a copy and not a port.
 * In cents, so 0.1 + 0.2 never leaves a 0.0000001 to allocate.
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
