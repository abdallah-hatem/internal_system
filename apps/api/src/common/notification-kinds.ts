/**
 * What a notification is about, for the inbox's filters (owner 2026-12-22,
 * Notifications design B). One definition: the API filters and counts by it and
 * names it on each row, so the page never sorts events a second way.
 *
 * An event in none of these still shows under All. `notification-kinds.spec`
 * fails when the API raises one that is missing here.
 */
export const KIND_EVENTS = {
  /** Sales and payments, what is owed to lenders and partners included. */
  money: [
    'SALE_CREATED',
    'SALE_CONFIRMED',
    'SALE_RETURNED',
    'ORDER_CANCELLED',
    'PAYMENT_RECEIVED',
    'PAYMENT_REVERSED',
    'BALANCE_GIVEN_BACK',
    'PAYMENT_OVERDUE',
    'PAYMENT_PLAN_OVERDUE',
    'PAYMENT_PLAN_CREATED',
    'LENDER_OVERDUE',
    'BILL_DUE',
    'SETTLEMENT_CREATED',
    'SETTLEMENT_APPROVED',
    'SETTLEMENT_PAID',
  ],
  /** What comes in from the shop, the shops' own requests and the website. */
  shop: [
    'SHOP_ORDER_PLACED',
    'SHOP_PAYMENT_PROOF_SENT',
    'SHOP_PAYMENT_PROOF_LATE',
    'SHOP_ORDER_CONFIRMED_BY_BUYER',
    'SHOP_ORDER_CANCELLED_BY_BUYER',
    'SHOP_ORDER_CONFIRM_SOLD_OUT',
    'SHOP_PAYMENT_WAITING',
    'SHOP_CONFIRM_WAITING',
    'SHOP_SHIP_WAITING',
    'SHOP_DELIVERY_WAITING',
    'ORDER_REQUEST_SUBMITTED',
    'HOLD_EXPIRING',
    'IMPORT_REQUEST_SUBMITTED',
    'SHOP_SIGNED_UP',
    'WEBSITE_INQUIRY_RECEIVED',
  ],
  stock: [
    'LOW_STOCK',
    'LOW_STOCK_DETECTED',
    'STOCK_RECEIVED',
    'SAMPLES_REMINDER',
  ],
  cycle: [
    'CYCLE_CREATED',
    'CYCLE_STATUS_CHANGED',
    'ADDED_TO_CYCLE',
    'PURCHASE_ORDER_CREATED',
    'SHIPMENT_CREATED',
    'SHIPMENT_STATUS_CHANGED',
    'SHIPPING_LEG_ARRIVED',
    'GOODS_MISSING_REMINDER',
  ],
} as const satisfies Record<string, readonly string[]>;

export type NotificationKind = keyof typeof KIND_EVENTS;
export const NOTIFICATION_KINDS = Object.keys(
  KIND_EVENTS,
) as NotificationKind[];

export function kindOf(eventType: string): NotificationKind | null {
  return (
    NOTIFICATION_KINDS.find((kind) =>
      (KIND_EVENTS[kind] as readonly string[]).includes(eventType),
    ) ?? null
  );
}
