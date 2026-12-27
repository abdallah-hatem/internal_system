import { shopPriceChangedSchema, type GovernorateCode, type ShopConfig, type ShopPaymentMethod } from '@sf/shared';
import { ApiError } from './api';
import { toPiastres } from './money';

export type MethodState =
  | { method: ShopPaymentMethod; available: true }
  | { method: ShopPaymentMethod; available: false; reason: 'COD_LIMIT' | 'COD_NOT_FOR_THIS_ORDER' };

/**
 * Which payment methods checkout offers (plan §5).
 * - InstaPay only when the office has set an InstaPay address (config.instapay).
 * - Cash on delivery only when it is switched on, and then refused above the
 *   cap; shown, but disabled, so the buyer knows why.
 * - `noCash`: the API refused cash for this very order (COD_NOT_FOR_THIS_ORDER);
 *   it stays in sight, and InstaPay is picked.
 * A method the office has not set up is not shown at all.
 */
export function paymentMethods(config: Pick<ShopConfig, 'instapay' | 'codEnabled' | 'codMaxTotalEgp'>, totalPiastres: number, noCash = false): MethodState[] {
  const out: MethodState[] = [];
  if (config.instapay) out.push({ method: 'INSTAPAY', available: true });
  if (config.codEnabled) {
    const over = config.codMaxTotalEgp !== null && totalPiastres > toPiastres(config.codMaxTotalEgp);
    const reason = noCash ? 'COD_NOT_FOR_THIS_ORDER' : over ? 'COD_LIMIT' : null;
    out.push(reason ? { method: 'COD', available: false, reason } : { method: 'COD', available: true });
  }
  return out;
}

/** Why nobody can order right now, whatever they type: checkout leaves the form out and says this instead. */
export function noOrders(config: Pick<ShopConfig, 'ordersOpen' | 'instapay' | 'codEnabled' | 'codMaxTotalEgp' | 'deliveryFees'>): 'closed' | 'noMethods' | 'noFees' | null {
  if (!config.ordersOpen) return 'closed';
  if (paymentMethods(config, 0).length === 0) return 'noMethods';
  return config.deliveryFees.length === 0 ? 'noFees' : null;
}

/** The method to show selected: the buyer's pick while it is still allowed, else the first allowed one. */
export function settleMethod(states: MethodState[], picked: ShopPaymentMethod | null): ShopPaymentMethod | null {
  if (picked && states.some((s) => s.method === picked && s.available)) return picked;
  return states.find((s) => s.available)?.method ?? null;
}

/** Delivery fee for a governorate, or free once the goods reach the threshold. Null: not delivered there / not chosen. */
export function deliveryFee(
  config: Pick<ShopConfig, 'deliveryFees' | 'freeDeliveryFromEgp'>,
  governorate: GovernorateCode | string | null,
  subtotalPiastres: number,
): { piastres: number; free: boolean } | null {
  if (!governorate) return null;
  const row = config.deliveryFees.find((f) => f.governorate === governorate);
  if (!row) return null;
  if (config.freeDeliveryFromEgp !== null && subtotalPiastres >= toPiastres(config.freeDeliveryFromEgp)) {
    return { piastres: 0, free: true };
  }
  return { piastres: toPiastres(row.feeEgp), free: false };
}

/** How much more to spend for free delivery, or null when there is no threshold or it is reached. */
export function freeDeliveryGap(config: Pick<ShopConfig, 'freeDeliveryFromEgp'>, subtotalPiastres: number): number | null {
  if (config.freeDeliveryFromEgp === null) return null;
  const gap = toPiastres(config.freeDeliveryFromEgp) - subtotalPiastres;
  return gap > 0 ? gap : null;
}

/** What an order comes to, in piastres. */
export interface Figures {
  goods: number;
  delivery: number;
  total: number;
}

/** The order's figures as the API has them now, when that is why it refused (PRICE_CHANGED). */
export function changedFigures(err: unknown): Figures | null {
  if (!(err instanceof ApiError) || err.code !== 'PRICE_CHANGED') return null;
  const now = shopPriceChangedSchema.safeParse(err.params);
  if (!now.success) return null;
  return { goods: toPiastres(now.data.subtotalEgp), delivery: toPiastres(now.data.deliveryFeeEgp), total: toPiastres(now.data.totalEgp) };
}
