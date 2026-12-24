import { SHOP_ORDER_NUMBER_RE } from '@sf/shared';
import { deviceStorage, readJson } from './storage';

/**
 * The last few orders placed or opened on this device, so a guest who closed the
 * page to pay, or came back by a link on another phone, can find theirs again
 * (§24, 2026-12-24). The number and the date only:
 * never the phone, the name or the address. The number opens nothing without
 * the phone it was placed with.
 */
const KEY = 'sf-recent-orders';
const KEEP = 3;
const DAY = 24 * 60 * 60e3;
const KEEP_DAYS = 30;

export interface RecentOrder {
  number: string;
  /** When it was placed. */
  at: string;
}

const save = (orders: RecentOrder[]) => deviceStorage.setItem(KEY, JSON.stringify(orders));

/** Newest first. Anything malformed, repeated or older than 30 days is dropped, from the device too. */
export function recentOrders(now = Date.now()): RecentOrder[] {
  const stored = readJson(deviceStorage, KEY);
  if (stored === null) return [];
  const kept: RecentOrder[] = [];
  for (const item of Array.isArray(stored) ? stored : []) {
    const { number, at } = (item ?? {}) as Record<string, unknown>;
    if (typeof number !== 'string' || typeof at !== 'string' || !SHOP_ORDER_NUMBER_RE.test(number)) continue;
    // A date ahead of the clock would never grow old.
    const age = now - Date.parse(at);
    if (!(age > -DAY && age < KEEP_DAYS * DAY) || kept.length === KEEP || kept.some((o) => o.number === number)) continue;
    kept.push({ number, at });
  }
  if (JSON.stringify(kept) !== JSON.stringify(stored)) save(kept);
  return kept;
}

/** `placed` is the order's own day: opening an old one does not make it the last order. */
export function rememberOrder(number: string, placed = Date.now(), now = placed): void {
  if (!SHOP_ORDER_NUMBER_RE.test(number) || !(now - placed < KEEP_DAYS * DAY)) return;
  const others = recentOrders(now).filter((o) => o.number !== number);
  const all = [{ number, at: new Date(placed).toISOString() }, ...others];
  save(all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, KEEP));
}

export function forgetRecentOrders(): void {
  deviceStorage.removeItem(KEY);
}
