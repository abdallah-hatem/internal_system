import type {
  OfficeShopActionResult,
  OfficeShopDetailsResult,
  OfficeShopOrder,
  ShopDetails,
  ShopOrderStatus,
  ShopPaymentMethod,
  ShopRefusedFee,
  ShopReturnLine,
  ShopReturnQuote,
} from '@/shared-contract/shop';
import { EGYPT_GOVERNORATES, SHOP_CONFIRM_REPLY_HOURS, SHOP_DETAILS_OPEN, SHOP_HOLD_MINUTES, SHOP_LATE_PROOF_DAYS } from '@/shared-contract/shop';
import { api } from './api';

/**
 * The office's side of a rider's order (BUSINESS_LOGIC §24, plan §10): what
 * each button may do, which button a status offers, and what the money does.
 * The API decides all of it again — `SHOP_MOVES` in
 * apps/api/src/modules/shop/shop-order-status.ts — this only keeps the screen
 * from offering a button the API is certain to refuse.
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

/** The order of the buttons on the screen: the step forward first, the way out last. */
export const SHOP_ACTIONS: readonly ShopAction[] = [
  'payment-received',
  'payment-not-found',
  'confirm',
  'ship',
  'deliver',
  'returned',
  'return',
  'cancel',
];

/** The statuses an action starts from, per payment method — the API's table, read here. */
const FROM: Record<ShopAction, Record<ShopPaymentMethod, readonly ShopOrderStatus[]>> = {
  'payment-received': { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
  'payment-not-found': { INSTAPAY: ['PAYMENT_SUBMITTED'], COD: [] },
  confirm: { INSTAPAY: [], COD: ['AWAITING_CONFIRMATION'] },
  ship: { INSTAPAY: ['PAID'], COD: ['CONFIRMED'] },
  deliver: { INSTAPAY: ['SHIPPED'], COD: ['SHIPPED'] },
  returned: { INSTAPAY: [], COD: ['SHIPPED'] },
  // Any finished order (owner 2026-12-27), and one paid by InstaPay the courier brings back or lost.
  return: { INSTAPAY: ['SHIPPED', 'DELIVERED'], COD: ['DELIVERED'] },
  cancel: {
    INSTAPAY: ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID'],
    COD: ['AWAITING_CONFIRMATION', 'CONFIRMED'],
  },
};

/** The actions that need a reason the buyer is told. */
export const NEEDS_REASON: ReadonlySet<ShopAction> = new Set(['payment-not-found', 'returned', 'return', 'cancel']);

/** The ways out: drawn as one, and never the step forward. */
export const ENDING: ReadonlySet<ShopAction> = new Set(['payment-not-found', 'returned', 'return', 'cancel']);

/** The statuses the office has to act on: the list shows them first, the sidebar counts them. */
export const NEEDS_ACTION: readonly ShopOrderStatus[] = ['PAYMENT_SUBMITTED', 'AWAITING_CONFIRMATION'];

/** The statuses whose units are held on a clock. */
const ON_A_CLOCK: readonly ShopOrderStatus[] = ['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION'];

export function allowedActions(
  order: Pick<OfficeShopOrder, 'status' | 'paymentMethod'> & Partial<Pick<OfficeShopOrder, 'cashRefusal'>>,
): ShopAction[] {
  return SHOP_ACTIONS.filter(
    (a) => FROM[a][order.paymentMethod].includes(order.status) && !(a === 'deliver' && order.cashRefusal),
  );
}

/** The buyer's name, phone and address can be corrected until the parcel leaves (owner 2026-12-27). */
export const detailsOpen = (order: Pick<OfficeShopOrder, 'status'>) => SHOP_DETAILS_OPEN.includes(order.status);

export function governorateName(code: string, locale: string): string {
  const g = EGYPT_GOVERNORATES.find((x) => x.code === code);
  if (!g) return code;
  return locale === 'ar' ? g.ar : g.en;
}

/** Paid after its time ran out, and still going on: an order that ended is not "paid". */
export const isPaidLate = (order: Pick<OfficeShopOrder, 'status' | 'paidLate'>) =>
  order.paidLate && order.status !== 'EXPIRED' && order.status !== 'CANCELLED';

/** Delivered, and part of it came back since: with the Return button or by hand on the Sales page. */
export const partReturned = (order: Pick<OfficeShopOrder, 'status'> & Partial<Pick<OfficeShopOrder, 'cameBack'>>) =>
  order.status === 'DELIVERED' && !!order.cameBack;

export const needsAction = (status: ShopOrderStatus) => NEEDS_ACTION.includes(status);

/** Cancelling a paid order is a refund: the partner sent the money back, and says so. */
export const cancelIsRefund = (order: Pick<OfficeShopOrder, 'status'>) => order.status === 'PAID';

/** Cancelling with a picture sent and no sale yet: the money may have arrived, so the partner says (§24, 2026-12-24). */
export const cancelAsksForMoney = (order: Pick<OfficeShopOrder, 'paymentMethod' | 'saleOrderId'> & { proofsSent?: number }) =>
  order.paymentMethod === 'INSTAPAY' && !order.saleOrderId && (order.proofsSent ?? 0) > 0;

/**
 * What an action does with money, as a key under `onlineOrders.effect` and its
 * values. The confirm dialog says it before anything is pressed (owner: "Records
 * 2,225.00 EGP received by InstaPay and creates the sale").
 */
export function moneyEffect(
  action: ShopAction,
  order: Pick<OfficeShopOrder, 'status' | 'paymentMethod' | 'saleOrderId'> &
    Partial<Pick<OfficeShopOrder, 'holdExpiresAt' | 'paidLate' | 'unitsHeld' | 'cashRefusal' | 'proofsSent' | 'returnable'>>,
  now: number = Date.now(),
): string {
  const cod = order.paymentMethod === 'COD';
  // Every unit already came back by hand on the Sales page (§24, 2026-12-24).
  const over = order.cashRefusal === 'SHOP_SALE_RETURNED';
  switch (action) {
    case 'payment-received':
      // A late payment's units may have been sold (§24, 2026-12-24): then the stock is taken now.
      return order.paidLate && !order.unitsHeld ? 'paymentReceivedLate' : 'paymentReceived';
    case 'payment-not-found':
      return order.paidLate ? 'paymentNotFoundLate' : 'paymentNotFound';
    case 'confirm':
      // Past its hold a cash order's stock is taken again, and may be gone (§24, GUESS 2026-12-17).
      return holdState({ holdExpiresAt: null, ...order }, now).kind === 'released' ? 'confirmLapsed' : 'confirm';
    case 'ship':
      return cod ? 'shipCod' : 'shipPaid';
    case 'deliver':
      return cod ? 'deliverCod' : 'deliverPaid';
    case 'returned':
      return over ? 'returnedClosed' : 'returned';
    case 'return':
      return order.returnable?.lines.length === 0 ? 'returnedClosed' : 'return';
    case 'cancel':
      if (cancelIsRefund(order)) return 'cancelRefund';
      if (over) return 'cancelSaleClosed';
      if (cancelAsksForMoney(order)) return 'cancelChecking';
      return order.saleOrderId ? 'cancelSale' : 'cancelHold';
  }
}

/** Minutes left on an order's hold, or null when it holds nothing on a clock. 0 once it has run out. */
export function holdMinutesLeft(
  order: Pick<OfficeShopOrder, 'status' | 'holdExpiresAt'>,
  now: number = Date.now(),
): number | null {
  if (!ON_A_CLOCK.includes(order.status) || !order.holdExpiresAt) return null;
  const left = new Date(order.holdExpiresAt).getTime() - now;
  return Math.max(0, Math.floor(left / 60_000));
}

/**
 * What the office is told about an order's hold (§24, owner 2026-12-17: 20 minutes):
 * - `none`: nothing on a clock (a proof is being checked, or it is a sale);
 * - `left`: minutes still held;
 * - `expired`: an InstaPay order past its deadline — it expires;
 * - `released`: a cash order past its hold — still waiting for its buyer, but nothing is held
 *   for it any more, so confirming re-checks the stock (GUESS 2026-12-17).
 */
export type HoldState =
  | { kind: 'none' }
  | { kind: 'left'; minutes: number }
  | { kind: 'expired' }
  | { kind: 'released' };

export function holdState(
  order: Pick<OfficeShopOrder, 'status' | 'holdExpiresAt' | 'paymentMethod'>,
  now: number = Date.now(),
): HoldState {
  const left = holdMinutesLeft(order, now);
  if (left === null) return { kind: 'none' };
  if (new Date(order.holdExpiresAt!).getTime() > now) return { kind: 'left', minutes: left };
  return order.paymentMethod === 'COD' ? { kind: 'released' } : { kind: 'expired' };
}

/**
 * The WhatsApp message that asks a cash order's buyer to confirm (§24, owner 2026-12-25): null before it is sent and once
 * the order is answered; `NO_REPLY` when SHOP_CONFIRM_REPLY_HOURS passed without an answer.
 */
export function askedState(
  order: Pick<OfficeShopOrder, 'status' | 'confirmAskedAt'>,
  now: number = Date.now(),
): 'SENT' | 'NO_REPLY' | null {
  if (order.status !== 'AWAITING_CONFIRMATION' || !order.confirmAskedAt) return null;
  return now - new Date(order.confirmAskedAt).getTime() >= SHOP_CONFIRM_REPLY_HOURS * 3_600_000 ? 'NO_REPLY' : 'SENT';
}

export const HOLD_MINUTES = SHOP_HOLD_MINUTES;
export const LATE_PROOF_DAYS = SHOP_LATE_PROOF_DAYS;

// ─── The API ───────────────────────────────────────────────────────────

export const SHOP_ORDERS_KEY = 'shop-orders';
export const shopOrderKey = (id: string) => [SHOP_ORDERS_KEY, 'detail', id] as const;
/** The sidebar badge and the summary's counts. */
export const shopCountsKey = [SHOP_ORDERS_KEY, 'counts'] as const;

export async function fetchShopOrder(id: string): Promise<OfficeShopOrder> {
  const res = await api.get(`/shop/orders/${id}`);
  return res.data.data as OfficeShopOrder;
}

/** The partner sent the buyer the message that asks them to confirm: when, and by whom, is kept. */
export async function markConfirmAsked(id: string): Promise<OfficeShopOrder> {
  const res = await api.post(`/shop/orders/${id}/confirm-asked`, {});
  return res.data.data as OfficeShopOrder;
}

export interface ShopActionBody {
  version: number;
  reason?: string;
  /** Cancel after payment: the partner sent the money back (`REFUND_REQUIRED` without it). */
  refunded?: boolean;
  /** Cancel with a picture sent and no sale yet: whether the money arrived (`SHOP_MONEY_ANSWER_REQUIRED` without it). */
  moneyArrived?: boolean;
  /** Refused at the door: whether the buyer paid the delivery fee (`SHOP_FEE_ANSWER_REQUIRED` without it, unless it was 0). */
  fee?: ShopRefusedFee;
  /** Delivered, cash on delivery: the amount the partner was shown (`SHOP_CASH_CHANGED` when it is another by then). */
  cashEgp?: string;
  /** Refused at the door, and Return: every unit that came back and its condition. */
  lines?: ShopReturnLine[];
  /** Return: the delivery fee is given back too. */
  giveFeeBack?: boolean;
  /** Return: the amount the partner was shown and sent back (`SHOP_REFUND_CHANGED` when it is another by then). */
  refundEgp?: string;
}

/** The money to send back for these units. Worked out by the API only: this page never does. */
export async function quoteShopReturn(id: string, lines: ShopReturnLine[], giveFeeBack: boolean): Promise<ShopReturnQuote> {
  const res = await api.post(`/shop/orders/${id}/return-quote`, { lines, giveFeeBack });
  return res.data.data as ShopReturnQuote;
}

export async function runShopAction(id: string, action: ShopAction, body: ShopActionBody): Promise<OfficeShopActionResult> {
  const res = await api.post(`/shop/orders/${id}/${action}`, body);
  return res.data.data as OfficeShopActionResult;
}

export async function editShopDetails(id: string, body: ShopDetails & { version: number }): Promise<OfficeShopDetailsResult> {
  const res = await api.post(`/shop/orders/${id}/details`, body);
  return res.data.data as OfficeShopDetailsResult;
}

/** How many orders a status filter holds: the list's own count, one row fetched. */
export async function countShopOrders(status?: string): Promise<{ total: number; needsAction: number }> {
  const res = await api.get('/shop/orders', { params: { pageSize: 1, ...(status ? { status } : {}) } });
  const meta = (res.data.meta ?? {}) as { total?: number; needsAction?: number };
  return { total: meta.total ?? 0, needsAction: meta.needsAction ?? 0 };
}
