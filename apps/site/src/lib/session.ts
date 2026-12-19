/**
 * Small browser-only memories.
 * - The idempotency key of the checkout in progress: made once, kept across
 *   retries, double taps and a reload, dropped once the order exists.
 * - The phone an order was placed or tracked with, for this tab's session
 *   only, so the order page opens without asking again. Never put in a URL.
 */
const KEY = 'sf-checkout-key';
const PHONES = 'sf-order-phones';

function store(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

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
  const s = store();
  const existing = s?.getItem(KEY);
  if (existing) return existing;
  const key = uuid();
  s?.setItem(KEY, key);
  return key;
}

export function clearCheckoutKey(): void {
  store()?.removeItem(KEY);
}

export function clearShopSession() {
  store()?.removeItem(PHONES);
  clearCheckoutKey();
}

function phones(): Record<string, string> {
  try {
    return JSON.parse(store()?.getItem(PHONES) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function rememberOrderPhone(number: string, phone: string): void {
  store()?.setItem(PHONES, JSON.stringify({ ...phones(), [number]: phone }));
}

export function orderPhone(number: string): string | null {
  return phones()[number] ?? null;
}

export function forgetOrderPhone(number: string): void {
  const all = phones();
  delete all[number];
  store()?.setItem(PHONES, JSON.stringify(all));
}
