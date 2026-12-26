import { createShopOrderSchema } from '@sf/shared';
import { clearDraft } from './checkout-draft';
import { forgetRecentOrders, recentOrders } from './recent-orders';
import { forgetDetails } from './saved-details';
import { readJson, tabStorage } from './storage';

/**
 * Small browser-only memories.
 * - The idempotency key of the checkout in progress: made once, kept across
 *   retries, double taps and a reload, dropped once the order exists.
 * - The phone an order was placed or tracked with, for this tab's session
 *   only, so the order page opens without asking again. Never put in a URL.
 *   An order a guest placed on this device keeps its own (`recent-orders`).
 * - The key of a WhatsApp confirm link opened in this tab: changing the language drops it from the address.
 */
const KEY = 'sf-checkout-key';
const PHONES = 'sf-order-phones';
const CONFIRM = 'sf-confirm-keys';

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // RFC 4122 v4 from getRandomValues, for older browsers.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x: number) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function checkoutKey(): string {
  const existing = tabStorage.getItem(KEY);
  // Anything else stored there would be refused by the API at every try.
  if (existing && createShopOrderSchema.shape.idempotencyKey.safeParse(existing).success) return existing;
  const key = uuid();
  tabStorage.setItem(KEY, key);
  return key;
}

export function clearCheckoutKey(): void {
  tabStorage.removeItem(KEY);
}

/** Signing out: the next person on this device is not shown this one's orders, nor what they were typing. */
export function clearShopSession() {
  tabStorage.removeItem(PHONES);
  tabStorage.removeItem(CONFIRM);
  clearCheckoutKey();
  clearDraft();
  forgetRecentOrders();
  forgetDetails();
}

function byNumber(key: string): Record<string, unknown> {
  const stored = readJson(tabStorage, key);
  return stored && typeof stored === 'object' ? { ...stored } : {};
}
const phones = () => byNumber(PHONES);

export function rememberConfirmKey(number: string, key: string): void {
  tabStorage.setItem(CONFIRM, JSON.stringify({ ...byNumber(CONFIRM), [number]: key }));
}

export function confirmKey(number: string): string | null {
  const key = byNumber(CONFIRM)[number];
  return typeof key === 'string' ? key : null;
}

export function rememberOrderPhone(number: string, phone: string): void {
  tabStorage.setItem(PHONES, JSON.stringify({ ...phones(), [number]: phone }));
}

export function orderPhone(number: string): string | null {
  const phone = phones()[number];
  if (typeof phone === 'string') return phone;
  return recentOrders().find((o) => o.number === number)?.phone ?? null;
}

export function forgetOrderPhone(number: string): void {
  const all = phones();
  delete all[number];
  tabStorage.setItem(PHONES, JSON.stringify(all));
}
