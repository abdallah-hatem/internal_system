import { egMobileSchema, SHOP_ORDER_NUMBER_RE } from '@sf/shared';
import { deviceStorage, readJson } from './storage';

/**
 * The last few orders placed or opened on this device, so a guest who closed the
 * page to pay, or came back by a link on another phone, can find theirs again
 * (§24, 2026-12-24). An order a guest placed here also keeps its phone, so it
 * opens without asking (owner 2026-12-27); one only opened here does not.
 */
const KEY = 'sf-recent-orders';
const KEEP = 3;
const DAY = 24 * 60 * 60e3;
const KEEP_DAYS = 30;

export interface RecentOrder {
  number: string;
  /** When it was placed. */
  at: string;
  /** The phone it was placed with, by a guest, on this device. */
  phone?: string;
}

const isPhone = (x: unknown): x is string => typeof x === 'string' && egMobileSchema.safeParse(x).data === x;
const save = (orders: RecentOrder[]) => deviceStorage.setItem(KEY, JSON.stringify(orders));

/** Newest first. Anything malformed, repeated or older than 30 days is dropped, from the device too. */
export function recentOrders(now = Date.now()): RecentOrder[] {
  const stored = readJson(deviceStorage, KEY);
  if (stored === null) return [];
  const kept: RecentOrder[] = [];
  for (const item of Array.isArray(stored) ? stored : []) {
    const { number, at, phone } = (item ?? {}) as Record<string, unknown>;
    if (typeof number !== 'string' || typeof at !== 'string' || !SHOP_ORDER_NUMBER_RE.test(number)) continue;
    // A date ahead of the clock would never grow old.
    const age = now - Date.parse(at);
    if (!(age > -DAY && age < KEEP_DAYS * DAY) || kept.length === KEEP || kept.some((o) => o.number === number)) continue;
    kept.push({ number, at, ...(isPhone(phone) && { phone }) });
  }
  if (JSON.stringify(kept) !== JSON.stringify(stored)) save(kept);
  return kept;
}

/**
 * Opens the list's place (components/shop/recent-orders.tsx) for as many orders as recentOrders() will find, before the page is
 * first painted. It stands right after that place. recent-orders.test.ts holds the two to the same count.
 */
export function savedOrdersScript(most: number): string {
  return `(function(){try{var box=document.currentScript.previousElementSibling,all=JSON.parse(localStorage.getItem('${KEY}')||'[]'),seen=[];if(!Array.isArray(all))return;all.forEach(function(o){if(!o||typeof o.number!=='string'||typeof o.at!=='string'||!${SHOP_ORDER_NUMBER_RE}.test(o.number))return;var age=Date.now()-Date.parse(o.at);if(age>${-DAY}&&age<${KEEP_DAYS * DAY}&&seen.length<${KEEP}&&seen.indexOf(o.number)<0)seen.push(o.number);});var n=Math.min(seen.length,${most});if(!n)return;box.hidden=false;for(var i=0;i<n;i++){box.children[i].querySelector('bdi').textContent=seen[i];box.children[i].hidden=false;}box.children[n-1].style.border='0';}catch(_){}})();`;
}

/** `placed` is the order's own day: opening an old one does not make it the last order. */
export function rememberOrder(number: string, placed = Date.now(), now = placed): void {
  if (!SHOP_ORDER_NUMBER_RE.test(number) || !(now - placed < KEEP_DAYS * DAY)) return;
  const before = recentOrders(now);
  const phone = before.find((o) => o.number === number)?.phone;
  const all = [{ number, at: new Date(placed).toISOString(), ...(phone && { phone }) }, ...before.filter((o) => o.number !== number)];
  save(all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, KEEP));
}

/** A guest placed it here. `known`: only correct the phone already kept, when the order opened with another one. */
export function keepOrderPhone(number: string, phone: string, { known = false } = {}): void {
  if (!isPhone(phone)) return;
  const all = recentOrders();
  const it = all.find((o) => o.number === number);
  if (!it || it.phone === phone || (known && !it.phone)) return;
  save(all.map((o) => (o === it ? { ...o, phone } : o)));
}

/** The orders stay in the list; opening one asks for its phone again. */
export function forgetOrderPhones(): void {
  if (readJson(deviceStorage, KEY) !== null) save(recentOrders().map(({ number, at }) => ({ number, at })));
}

export function forgetRecentOrders(): void {
  deviceStorage.removeItem(KEY);
}
