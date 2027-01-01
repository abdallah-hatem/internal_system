import { REQUESTS_ENABLED } from './features';
import { requestsPath } from './requests-route';
import { viewPath } from './page-views';
import type { StatusFilter } from '@/components/online-orders/status-filters';
import type { Notification } from './notifications';

/** A reminder of orders nobody acts on, and the list's filter that shows them (§24, 2026-12-27). */
const WAITING_LIST: Record<string, StatusFilter> = {
  SHOP_PAYMENT_WAITING: 'toCheck',
  SHOP_CONFIRM_WAITING: 'toConfirm',
  SHOP_SHIP_WAITING: 'toShip',
  SHOP_DELIVERY_WAITING: 'shipped',
};

/**
 * Where a notification takes you.
 *
 * A notification you cannot act on is a notification that wastes the reading of
 * it. Every event here names the thing it happened to, and the payload already
 * carries the id — it was only ever a matter of using it.
 *
 * Returns null when there is nowhere sensible to go, and the row is then plain
 * text rather than a link that lands on a dashboard and leaves the person
 * hunting for what the message was about.
 */
export function notificationHref(
  notification: Pick<Notification, 'eventType' | 'payloadJson'>,
  /** Whether this build shows the Requests page (lib/features.ts). Where it is
   *  switched off a request's notification is plain text, not a link that
   *  would only bounce to the dashboard. */
  requestsEnabled: boolean = REQUESTS_ENABLED,
): string | null {
  const payload = (notification.payloadJson ?? {}) as Record<string, string | undefined>;

  switch (notification.eventType) {
    case 'ORDER_REQUEST_SUBMITTED':
    case 'HOLD_EXPIRING':
      return requestsEnabled ? requestsPath('orders') : null;

    case 'IMPORT_REQUEST_SUBMITTED':
      return requestsEnabled ? requestsPath('imports') : null;

    case 'SHOP_SIGNED_UP':
      return '/customers';

    case 'CYCLE_CREATED':
    case 'CYCLE_STATUS_CHANGED':
    case 'ADDED_TO_CYCLE':
      return payload.cycleId ? `/cycles/${payload.cycleId}/details` : '/cycles';

    case 'PURCHASE_ORDER_CREATED':
      return payload.cycleId ? `/cycles/${payload.cycleId}/details` : viewPath('purchases');

    case 'SHIPMENT_CREATED':
    case 'SHIPMENT_STATUS_CHANGED':
      return viewPath('shipments');

    case 'BILL_DUE':
      // The window that marks it paid, over the dashboard.
      return payload.billId ? `/dashboard?bill=${encodeURIComponent(payload.billId)}` : '/dashboard?bills=1';

    case 'SHIPPING_LEG_ARRIVED':
    case 'GOODS_MISSING_REMINDER':
      return payload.cycleId ? `/cycles/${payload.cycleId}/details` : viewPath('shipments');

    case 'STOCK_RECEIVED':
    case 'LOW_STOCK':
      return payload.productId ? `/products/${payload.productId}` : '/inventory';

    // What the API raises, after a receipt or a sale (§3): the stock page,
    // which marks every low product. LOW_STOCK above was never raised.
    case 'LOW_STOCK_DETECTED':
      return '/inventory';

    case 'SALE_CREATED':
      return '/sales';

    // A partner's sale, return or cancel (§10): the order itself, opened on Sales.
    case 'SALE_CONFIRMED':
    case 'SALE_RETURNED':
    case 'ORDER_CANCELLED':
      return payload.orderId ? `/sales?order=${payload.orderId}` : '/sales';

    // Samples at a shop for more than 10 days (§4): the order itself, opened on Sales.
    case 'SAMPLES_REMINDER':
      return payload.orderId ? `/sales?order=${payload.orderId}` : '/sales';

    // A rider's order from the shop, or the transfer proof they sent (§24):
    // the order itself, opened on Online orders.
    case 'SHOP_ORDER_PLACED':
    case 'SHOP_PAYMENT_PROOF_SENT':
    case 'SHOP_PAYMENT_PROOF_LATE':
    case 'SHOP_ORDER_CONFIRMED_BY_BUYER':
    case 'SHOP_ORDER_CANCELLED_BY_BUYER':
    case 'SHOP_ORDER_CONFIRM_SOLD_OUT':
      return payload.shopOrderId ? `/online-orders?order=${payload.shopOrderId}` : '/online-orders';

    // One of them waits: the order. Several: the list of just those.
    case 'SHOP_PAYMENT_WAITING':
    case 'SHOP_CONFIRM_WAITING':
    case 'SHOP_SHIP_WAITING':
    case 'SHOP_DELIVERY_WAITING':
      return `/online-orders?${
        payload.shopOrderId ? `order=${payload.shopOrderId}` : `status=${WAITING_LIST[notification.eventType]}`
      }`;

    case 'PAYMENT_RECEIVED':
    case 'PAYMENT_REVERSED':
      return '/payments';

    // Money handed back to a customer, or that undone (§7c): his page lists it.
    case 'BALANCE_GIVEN_BACK':
      return payload.customerId ? `/customers/${payload.customerId}` : '/customers';

    // PAYMENT_OVERDUE is what the API raises (per instalment since 2026-10-11);
    // PAYMENT_PLAN_OVERDUE was never raised, and kept the link from working.
    case 'PAYMENT_OVERDUE':
    case 'PAYMENT_PLAN_OVERDUE':
    case 'PAYMENT_PLAN_CREATED':
      return '/payments?view=contracts';

    case 'LENDER_OVERDUE':
      return '/lenders';

    case 'WEBSITE_INQUIRY_RECEIVED':
      return '/website';

    case 'SETTLEMENT_CREATED':
    case 'SETTLEMENT_APPROVED':
    case 'SETTLEMENT_PAID':
      return viewPath('settlements');

    default:
      return null;
  }
}

/**
 * Where a tap on a push lands (owner, 2026-10-18: office alerts reach the
 * phone).
 *
 * The API cannot word the link itself — whether Requests is switched on is a
 * fact about this build — so a push carries what the bell row carries: the
 * event, and the flat ids of its payload, as `/notifications/open?event=…&…`
 * (`bellLink` in the API's notifications service). This answers it with the
 * bell's own mapping, so the phone and the bell cannot disagree. Nowhere to go
 * means the notifications list, where the alert is waiting.
 */
export function pushLanding(
  searchParams: Record<string, string | string[] | undefined>,
  requestsEnabled: boolean = REQUESTS_ENABLED,
): string {
  const { event, ...rest } = searchParams;
  const eventType = typeof event === 'string' ? event : '';
  const payloadJson: Record<string, string> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (typeof value === 'string') payloadJson[key] = value;
  }
  return (
    (eventType && notificationHref({ eventType, payloadJson }, requestsEnabled)) ||
    '/notifications'
  );
}

/** What the link says: a key under `notificationInbox.go` in the locale files. */
export type NotificationGo =
  | 'onlineOrder' | 'onlineOrders' | 'sale' | 'sales' | 'contracts' | 'payments' | 'inventory' | 'product'
  | 'cycle' | 'cycles' | 'customers' | 'lenders' | 'bill' | 'website' | 'settlements' | 'requests' | 'other';

/** The place a notification's link opens, named from the link itself, so the words and the address cannot disagree. */
export function notificationGo(href: string): NotificationGo {
  const url = new URL(href, 'http://office');
  const [page, id] = url.pathname.split('/').filter(Boolean);
  switch (page) {
    case 'online-orders':
      return url.searchParams.has('order') ? 'onlineOrder' : 'onlineOrders';
    case 'sales':
      return url.searchParams.has('order') ? 'sale' : 'sales';
    case 'payments':
      return url.searchParams.get('view') === 'contracts' ? 'contracts' : 'payments';
    case 'cycles':
      return id ? 'cycle' : 'cycles';
    case 'products':
      return id ? 'product' : 'other';
    case 'partners':
      return url.searchParams.get('view') === 'settlements' ? 'settlements' : 'other';
    case 'dashboard':
      return url.searchParams.has('bill') || url.searchParams.has('bills') ? 'bill' : 'other';
    case 'inventory':
    case 'customers':
    case 'lenders':
    case 'website':
    case 'requests':
      return page;
    default:
      return 'other';
  }
}
