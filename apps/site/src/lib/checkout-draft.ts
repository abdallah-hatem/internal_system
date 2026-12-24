import { deliveryPinSchema } from '@sf/shared';
import type { CheckoutInput, PinChoice } from './checkout';
import { readJson, tabStorage } from './storage';

/**
 * What the buyer typed at checkout, kept until the order is placed: the Back button, another page of the shop, the other
 * language and a refresh all build the form again. In this tab only, and only the fields they touched, so a signed-in
 * shopper's saved details are still read fresh. `who` is the signed-in session, or 'guest': one person's words are never
 * shown to the next.
 */
const KEY = 'sf-checkout-draft';
const TEXT = ['name', 'phone', 'governorate', 'city', 'line', 'notes', 'email'] as const;

export interface CheckoutDraft {
  input: Partial<Omit<CheckoutInput, 'website'>>;
  /** Absent when it was never touched, null when it was removed. */
  pin?: PinChoice | null;
  /** The saved address the pin was chosen over. Changed on another device since, the pin is asked about again. */
  over?: string;
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Only what the form itself could have written. */
function clean(raw: Record<string, unknown>): CheckoutDraft {
  const fields = isObject(raw.input) ? raw.input : {};
  const input: CheckoutDraft['input'] = {};
  for (const k of TEXT) if (typeof fields[k] === 'string') input[k] = fields[k];
  if (fields.paymentMethod === 'COD' || fields.paymentMethod === 'INSTAPAY') input.paymentMethod = fields.paymentMethod;
  const over = typeof raw.over === 'string' ? { over: raw.over } : {};
  if (raw.pin === null) return { input, pin: null, ...over };
  const point = isObject(raw.pin) ? deliveryPinSchema.safeParse(raw.pin.point) : null;
  return point?.success ? { input, pin: { point: point.data, confirmed: (raw.pin as Record<string, unknown>).confirmed === true }, ...over } : { input };
}

export function readDraft(who: string): CheckoutDraft | null {
  const raw = readJson(tabStorage, KEY);
  if (!isObject(raw) || !isObject(raw.input)) return null;
  if (raw.who === who) return clean(raw);
  clearDraft();
  return null;
}

export function keepInDraft(who: string, more: Partial<CheckoutDraft>): void {
  const was = readDraft(who);
  tabStorage.setItem(KEY, JSON.stringify({ who, ...clean({ ...was, ...more, input: { ...was?.input, ...more.input } }) }));
}

export function clearDraft(): void {
  tabStorage.removeItem(KEY);
}
