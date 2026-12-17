import { badRequest, conflict } from '../../common/api-error';
import type {
  ShopOrderStatus,
  ShopPaymentMethod,
} from '../../shared-contract/shop';

/**
 * Where a rider's order may go next (BUSINESS_LOGIC §24, 2026-12-17).
 *
 *   InstaPay: AWAITING_PAYMENT → PAYMENT_SUBMITTED → PAID → SHIPPED → DELIVERED
 *             PAYMENT_SUBMITTED → AWAITING_PAYMENT (the office did not find the money)
 *   COD:      AWAITING_CONFIRMATION → CONFIRMED → SHIPPED → DELIVERED | RETURNED
 *   Either:   CANCELLED by the office before it ships
 *   InstaPay: EXPIRED when the hold runs out with no proof sent. A cash order
 *             is not expired by the clock (GUESS 2026-12-17): its hold lapses,
 *             its units go back, and it waits for the call.
 *
 * One table, read by every office action and by the tests, so a status the
 * table does not allow cannot be reached by choosing another button.
 */
export type ShopAction =
  | 'payment-received'
  | 'payment-not-found'
  | 'confirm'
  | 'ship'
  | 'deliver'
  | 'returned'
  | 'cancel';

interface Move {
  /** The statuses the action starts from, per payment method. */
  from: Record<ShopPaymentMethod, readonly ShopOrderStatus[]>;
  to: ShopOrderStatus;
}

export const SHOP_MOVES: Record<ShopAction, Move> = {
  'payment-received': {
    from: { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
    to: 'PAID',
  },
  'payment-not-found': {
    from: { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
    to: 'AWAITING_PAYMENT',
  },
  confirm: {
    from: { INSTAPAY: [], COD: ['AWAITING_CONFIRMATION'] },
    to: 'CONFIRMED',
  },
  // Nothing ships before it is ready: InstaPay once the money is in, COD once
  // the buyer confirmed by phone.
  ship: { from: { INSTAPAY: ['PAID'], COD: ['CONFIRMED'] }, to: 'SHIPPED' },
  deliver: {
    from: { INSTAPAY: ['SHIPPED'], COD: ['SHIPPED'] },
    to: 'DELIVERED',
  },
  // Refused at the door: only a cash order is handed over unpaid.
  returned: { from: { INSTAPAY: [], COD: ['SHIPPED'] }, to: 'RETURNED' },
  // GUESS 2026-12-17: an order is cancelled only before it ships. Once the
  // goods are with the courier it ends delivered or (COD) refused; a return
  // after delivery is the existing sale return.
  cancel: {
    from: {
      INSTAPAY: ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID'],
      COD: ['AWAITING_CONFIRMATION', 'CONFIRMED'],
    },
    to: 'CANCELLED',
  },
};

/** The statuses whose units are held on a clock (SHOP_HOLD_MINUTES from placing). */
export const HOLD_ON_A_CLOCK: readonly ShopOrderStatus[] = [
  'AWAITING_PAYMENT',
  'AWAITING_CONFIRMATION',
];

/**
 * The statuses the clock ends. Owner 2026-12-17: an InstaPay order with no
 * proof in 20 minutes expires. A cash order does not (GUESS 2026-12-17): a
 * 20-minute expiry would cancel every order placed while nobody can call — at
 * night, say — so its hold lapses and the units go back, but the order waits
 * for the office, and confirming takes the stock again (`holdLapsed`).
 */
export const EXPIRES_ON_A_CLOCK: readonly ShopOrderStatus[] = [
  'AWAITING_PAYMENT',
];

/** The statuses the office has to act on — the list shows them first. */
export const NEEDS_ACTION: readonly ShopOrderStatus[] = [
  'PAYMENT_SUBMITTED',
  'AWAITING_CONFIRMATION',
];

/** True when the order's deadline has passed and it is EXPIRED, whether or not anything has marked it yet. */
export function isLapsed(
  order: { status: ShopOrderStatus; holdExpiresAt: Date | null },
  now = new Date(),
): boolean {
  return EXPIRES_ON_A_CLOCK.includes(order.status) && holdLapsed(order, now);
}

/**
 * True when the order's hold has run out: its units are no longer kept for it.
 * For InstaPay that is expiry (`isLapsed`); for a cash order awaiting its call
 * it only means confirming must find the stock again.
 */
export function holdLapsed(
  order: { status: ShopOrderStatus; holdExpiresAt: Date | null },
  now = new Date(),
): boolean {
  return (
    HOLD_ON_A_CLOCK.includes(order.status) &&
    order.holdExpiresAt !== null &&
    order.holdExpiresAt.getTime() <= now.getTime()
  );
}

/**
 * The status an action takes the order to, or a coded refusal.
 *
 * A lapsed hold is EXPIRED whatever the row still says: the deadline is what
 * the buyer was told, so it is what counts, not how promptly the job ran.
 */
export function nextStatus(
  order: {
    number: string;
    status: ShopOrderStatus;
    paymentMethod: ShopPaymentMethod;
    holdExpiresAt: Date | null;
    version: number;
  },
  action: ShopAction,
  version: number,
  now = new Date(),
): ShopOrderStatus {
  if (order.version !== version) {
    throw conflict(
      'STALE_VERSION',
      `Order ${order.number} was changed by someone else meanwhile. Open it again.`,
      { order: order.number },
    );
  }
  if (isLapsed(order, now) || order.status === 'EXPIRED') {
    throw badRequest(
      'SHOP_ORDER_EXPIRED',
      `Order ${order.number} expired: its hold ran out before it was paid or confirmed.`,
      { order: order.number },
    );
  }
  const move = SHOP_MOVES[action];
  if (!move.from[order.paymentMethod].includes(order.status)) {
    throw badRequest(
      'SHOP_ORDER_WRONG_STATUS',
      `Order ${order.number} is ${order.status}, so "${action}" cannot be done on it.`,
      { order: order.number, status: order.status, action },
    );
  }
  return move.to;
}
