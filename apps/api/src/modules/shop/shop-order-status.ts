import { badRequest, conflict } from '../../common/api-error';
import {
  SHOP_DETAILS_OPEN,
  SHOP_LATE_PROOF_DAYS,
  type ShopOrderStatus,
  type ShopPaymentMethod,
} from '../../shared-contract/shop';

/**
 * Where a rider's order may go next (BUSINESS_LOGIC §24, 2026-12-17).
 *
 *   InstaPay: AWAITING_PAYMENT → PAYMENT_SUBMITTED → PAID → SHIPPED → DELIVERED
 *             PAYMENT_SUBMITTED → AWAITING_PAYMENT (the office did not find the money)
 *   COD:      AWAITING_CONFIRMATION → CONFIRMED → SHIPPED → DELIVERED | RETURNED
 *   Either:   CANCELLED by the office before it ships
 *             DELIVERED → RETURNED, or DELIVERED again while part of it is still out (2026-12-27, `return`);
 *             InstaPay SHIPPED → RETURNED the same way: refused at the door or lost, and its money is with us
 *   InstaPay: EXPIRED when the hold runs out with no proof sent. A cash order
 *             is not expired by the clock (GUESS 2026-12-17): its hold lapses,
 *             its units go back, and it waits for a yes, a week at most
 *             (GUESS 2026-12-27, SHOP_CONFIRM_DAYS), then it is CANCELLED.
 *             EXPIRED → PAYMENT_SUBMITTED when the buyer's picture arrives late
 *             (2026-12-24, `takesProof`); not found, it is EXPIRED again.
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
  | 'return'
  | 'cancel';

interface Move {
  /** The statuses the action starts from, per payment method. */
  from: Record<ShopPaymentMethod, readonly ShopOrderStatus[]>;
  to: ShopOrderStatus;
  /** Where a payment that came late goes instead: its time to pay is already over. */
  toWhenLate?: ShopOrderStatus;
}

export const SHOP_MOVES: Record<ShopAction, Move> = {
  'payment-received': {
    from: { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
    to: 'PAID',
  },
  'payment-not-found': {
    from: { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
    to: 'AWAITING_PAYMENT',
    // GUESS 2026-12-24: a late one had no time left to give back.
    toWhenLate: 'EXPIRED',
  },
  confirm: {
    from: { INSTAPAY: [], COD: ['AWAITING_CONFIRMATION'] },
    to: 'CONFIRMED',
  },
  // Nothing ships before it is ready: InstaPay once the money is in, COD once
  // the buyer confirmed.
  ship: { from: { INSTAPAY: ['PAID'], COD: ['CONFIRMED'] }, to: 'SHIPPED' },
  deliver: {
    from: { INSTAPAY: ['SHIPPED'], COD: ['SHIPPED'] },
    to: 'DELIVERED',
  },
  // Refused at the door: only a cash order is handed over unpaid.
  returned: { from: { INSTAPAY: [], COD: ['SHIPPED'] }, to: 'RETURNED' },
  // Owner 2026-12-27: "it should be delivered normally then refund is an extra
  // step return that can happen to any finished order". An InstaPay parcel the
  // courier brings back or loses is returned from SHIPPED, or its buyer would
  // be told "delivered". While part of a delivered order is still out it stays
  // DELIVERED (`ShopOfficeService.return`).
  return: {
    from: { INSTAPAY: ['SHIPPED', 'DELIVERED'], COD: ['DELIVERED'] },
    to: 'RETURNED',
  },
  // GUESS 2026-12-17: an order is cancelled only before it ships. Once the
  // goods are with the courier it ends delivered, refused (COD) or returned.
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
 * for the office, and confirming takes the stock again (`holdLapsed`). After
 * SHOP_CONFIRM_DAYS it is cancelled, not expired (`cancelUnanswered`).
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
 * For InstaPay that is expiry (`isLapsed`); for a cash order awaiting the buyer's yes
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
 * True when the transfer's picture arrived after the time to pay ran out: the
 * history has the order EXPIRED and a picture after it. Read from the history,
 * oldest first, so the fact has no column of its own to disagree with.
 */
export function paidLate(
  events: readonly { status: ShopOrderStatus }[],
): boolean {
  const expired = events.findIndex((e) => e.status === 'EXPIRED');
  return (
    expired >= 0 &&
    events.slice(expired).some((e) => e.status === 'PAYMENT_SUBMITTED')
  );
}

/** Part of it came back: a step of its own in the history, on an order that stays delivered. */
export const isPartReturn = (e: {
  status: ShopOrderStatus;
  saleReturnId: string | null;
}) => e.status === 'DELIVERED' && e.saleReturnId !== null;

/**
 * The step moved the order. Part of it coming back, and its buyer's details
 * being corrected, are written in the history too, under the status it kept.
 */
export const isMove = (e: {
  status: ShopOrderStatus;
  saleReturnId: string | null;
  changedFrom: unknown;
}) => e.changedFrom === null && !isPartReturn(e);

const DAY = 24 * 60 * 60 * 1000;

/** Until when an expired InstaPay order still takes the picture of its transfer; null once it does not. */
export function lateProofUntil(
  order: {
    status: ShopOrderStatus;
    paymentMethod: ShopPaymentMethod;
    holdExpiresAt: Date | null;
  },
  now = new Date(),
): Date | null {
  if (
    order.status !== 'EXPIRED' ||
    order.paymentMethod !== 'INSTAPAY' ||
    !order.holdExpiresAt
  )
    return null;
  const until = order.holdExpiresAt.getTime() + SHOP_LATE_PROOF_DAYS * DAY;
  return until > now.getTime() ? new Date(until) : null;
}

/**
 * Whether the order takes the picture of a transfer now: in time, late, or a
 * coded refusal. Late is up to SHOP_LATE_PROOF_DAYS after the time to pay ran
 * out (2026-12-24: the money may have been sent, so the picture is never
 * thrown away). Past that the buyer writes to us; a cancelled order takes none.
 */
export function takesProof(
  order: {
    number: string;
    status: ShopOrderStatus;
    paymentMethod: ShopPaymentMethod;
    holdExpiresAt: Date | null;
  },
  now = new Date(),
): 'IN_TIME' | 'LATE' {
  if (order.status === 'AWAITING_PAYMENT' && !isLapsed(order, now))
    return 'IN_TIME';
  const status = isLapsed(order, now) ? 'EXPIRED' : order.status;
  if (status !== 'EXPIRED' || order.paymentMethod !== 'INSTAPAY') {
    throw badRequest(
      'ORDER_NOT_AWAITING_PAYMENT',
      `Order ${order.number} is ${order.status}, so a payment proof cannot be sent for it.`,
      { order: order.number, status: order.status },
    );
  }
  if (!lateProofUntil({ ...order, status }, now)) {
    throw badRequest(
      'SHOP_ORDER_EXPIRED',
      `Order ${order.number} expired more than ${SHOP_LATE_PROOF_DAYS} days ago, so a picture is no longer taken for it here.`,
      { order: order.number },
    );
  }
  return 'LATE';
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
    /** `paidLate` of its history. */
    paidLate?: boolean;
  },
  action: ShopAction,
  version: number,
  now = new Date(),
): ShopOrderStatus {
  stillGoing(order, version, now);
  const move = SHOP_MOVES[action];
  if (!move.from[order.paymentMethod].includes(order.status)) {
    throw wrongStatus(order, action);
  }
  return (order.paidLate && move.toWhenLate) || move.to;
}

/** Refuses unless the buyer's details can still be corrected: from placing until the parcel leaves. */
export function detailsOpen(
  order: OpenOrder,
  version: number,
  now = new Date(),
): void {
  stillGoing(order, version, now);
  if (!SHOP_DETAILS_OPEN.includes(order.status)) {
    throw wrongStatus(order, 'details');
  }
}

/** The pin marks the address it was dropped for: another city or street, and it goes. */
export const pinAfter = (
  was: { city: string; addressLine: string },
  to: { city: string; line: string },
) =>
  to.city === was.city && to.line === was.addressLine
    ? {}
    : { deliveryLatitude: null, deliveryLongitude: null };

interface OpenOrder {
  number: string;
  status: ShopOrderStatus;
  holdExpiresAt: Date | null;
  version: number;
}

const wrongStatus = (order: OpenOrder, action: string) =>
  badRequest(
    'SHOP_ORDER_WRONG_STATUS',
    `Order ${order.number} is ${order.status}, so "${action}" cannot be done on it.`,
    { order: order.number, status: order.status, action },
  );

/** The order on the screen is the one stored, and its time did not run out. */
function stillGoing(order: OpenOrder, version: number, now: Date): void {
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
}
