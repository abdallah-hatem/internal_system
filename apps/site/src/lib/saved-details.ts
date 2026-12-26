import { createShopOrderSchema, type CreateShopOrder } from '@sf/shared';
import type { CheckoutInput } from './checkout';
import { forgetOrderPhones } from './recent-orders';
import { deviceStorage, readJson } from './storage';

/**
 * A guest's delivery details, kept on this device once an order is placed, so the next one is not typed again (§24, owner
 * 2026-12-27: "why dont we save the address and info as well"). Only what the shop accepted, only here, and never for a
 * signed-in shopper: theirs come with the account. Gone after 180 days, when they sign out, or when they say so.
 */
const KEY = 'sf-details';
const KEEP_DAYS = 180;
const DAY = 24 * 60 * 60e3;

type Buyer = CreateShopOrder['buyer'];
type Address = CreateShopOrder['address'];
export interface SavedDetails {
  input: Pick<CheckoutInput, 'name' | 'phone' | 'governorate' | 'city' | 'line' | 'notes' | 'email'>;
  /** Where they put the pin: offered again, sent only once they confirm it. */
  pin: NonNullable<Address['pin']> | null;
}

const shape = createShopOrderSchema.shape;

export function rememberDetails(buyer: Buyer, address: Address, now = Date.now()): void {
  deviceStorage.setItem(KEY, JSON.stringify({ at: new Date(now).toISOString(), buyer, address }));
}

/** Null for nothing, for rubbish, and for what is too old: that is taken off the device. */
export function savedDetails(now = Date.now()): SavedDetails | null {
  const kept = readJson(deviceStorage, KEY) as { at?: unknown; buyer?: unknown; address?: unknown } | null;
  if (kept === null) return null;
  const age = now - Date.parse(String(kept.at));
  const buyer = shape.buyer.safeParse(kept.buyer);
  const address = shape.address.safeParse(kept.address);
  // A date ahead of the clock would never grow old.
  if (!(age > -DAY && age < KEEP_DAYS * DAY) || !buyer.success || !address.success) {
    deviceStorage.removeItem(KEY);
    return null;
  }
  const { name, phone, email } = buyer.data;
  const { governorate, city, line, notes, pin } = address.data;
  return { input: { name, phone, governorate, city, line, notes: notes ?? '', email: email ?? '' }, pin: pin ?? null };
}

export function forgetDetails(): void {
  deviceStorage.removeItem(KEY);
  forgetOrderPhones();
}
