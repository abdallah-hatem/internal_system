import { ApiError } from './api';

/**
 * Refusal codes the shop knows how to say (messages: `errors.<CODE>`): every
 * code the public shop API can send (apps/api/src/modules/shop, plan §10,
 * CLAUDE.md §9) plus NETWORK for "never reached it". Never branch on the
 * English message, nor on the HTTP status.
 */
export const KNOWN_ERROR_CODES = [
  'SHOP_SESSION_EXPIRED',
  'SHOP_CLOSED',
  'MAINTENANCE',
  'PRICE_CHANGED',
  'COD_LIMIT',
  'COD_DISABLED',
  'COD_NOT_FOR_THIS_ORDER',
  'SHOP_TOO_MANY_WAITING',
  'INSTAPAY_UNAVAILABLE',
  'NOT_ENOUGH_STOCK',
  'STOCK_TAKEN_MEANWHILE',
  'PRODUCT_UNAVAILABLE',
  'SHOP_QTY_LIMIT',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'PHONE_INVALID',
  'GOVERNORATE_NOT_DELIVERED',
  'SPAM',
  'IDEMPOTENCY_KEY_REUSED',
  'TOO_MANY_REQUESTS',
  'ORDER_NOT_AWAITING_PAYMENT',
  'SHOP_ORDER_EXPIRED',
  'PROOF_TYPE',
  'PROOF_TOO_LARGE',
  'PROOF_EMPTY',
  'SHOP_CONFIRM_SOLD_OUT',
  'SHOP_CONFIRM_FAILED',
  'NETWORK',
] as const;
export type KnownErrorCode = (typeof KNOWN_ERROR_CODES)[number];

export interface ShownError {
  /** Message key under `errors`, or null to show the generic one. */
  key: KnownErrorCode | 'GENERIC';
  params: Record<string, string | number>;
  /** The API's English, kept for a code this site has never heard of. */
  fallback: string | null;
}

export function describeError(err: unknown): ShownError {
  if (err instanceof ApiError) {
    const params: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(err.params)) if (typeof v === 'string' || typeof v === 'number') params[k] = v;
    if ((KNOWN_ERROR_CODES as readonly string[]).includes(err.code)) {
      return { key: err.code as KnownErrorCode, params, fallback: err.message };
    }
    return { key: 'GENERIC', params, fallback: err.message };
  }
  return { key: 'GENERIC', params: {}, fallback: null };
}
