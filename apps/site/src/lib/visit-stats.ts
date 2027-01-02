import type { ShopStatButton, ShopStatField, ShopStatPage, ShopStatRefusal, ShopVisitBatch } from '@sf/shared/shop-stats';
import { useCart, type CartLine } from './cart';
import { useNotice } from './notice';
import { deviceStorage, readJson } from './storage';
import { shownTheme } from './theme';
import { uuid } from './uuid';
import { VISIT_KEY } from './visit-id';

/**
 * The store's own statistics (BUSINESS_LOGIC §25, owner 2026-12-27): which pages are opened, which buttons are pressed,
 * how far a visit gets. By two random numbers, one for the device and one for the visit; never a name, a phone, an
 * address, an order's number or a word typed at checkout. No cookie and nobody else's service.
 *
 * It is never in the way. It only listens, sends a few seconds later or as the page goes, waits for no answer, shows no
 * error, and after three refusals leaves that visit alone.
 */
const OFF = 'sf-count';
const MINUTE = 60_000;
/** SHOP_VISIT_IDLE_MINUTES, SHOP_VISIT_MAX_EVENTS and (with room to spare) SHOP_VISIT_MAX_BYTES: only their types are read, so the contract is not downloaded for them. */
const IDLE = 30 * MINUTE;
const MOST = 30;
const ROOM = 12_000;
/** A page nobody has touched for this long is not being read. */
const READING = 5 * MINUTE;
const SEND_AFTER = 5000;
/** Words that stood this long in the search box were meant: it searches at every pause in typing. */
const MEANT = 2000;
const GIVE_UP = 3;

type Sent = ShopVisitBatch['events'][number];
type Bare<E> = E extends unknown ? Omit<E, 'id' | 'ago' | 'page'> & { page?: ShopStatPage } : never;
type NewEvent = Bare<Sent>;
interface Visit {
  who: string;
  id: string;
  /** The last touch. */
  at: number;
  fails: number;
  from?: ShopVisitBatch['from'];
}
interface Waiting {
  visit: Visit;
  at: number;
  event: NewEvent & { id: string };
}

let url = '';
let waiting: Waiting[] = [];
let timer = 0;
let touched = 0;
/** The page in front of them. `since`: from when it is being looked at, 0 while it is not. */
let here: { page: ShopStatPage; slug?: string; visit: Visit; since: number; opened: number } | null = null;
/** The address asked for last, for a page the browser prepared before anyone looked at it. */
let asked = '';
/** What a page said before counting began: its own effects may run first. */
const early: NewEvent[] = [];
/** The visit that already said its delivery details are filled in. */
let filled = '';
let sort = '';
let ordered = false;
/** Only the first visit of a page load came from somewhere. */
let arrived = false;
let search = { words: '', last: null as string | null, tries: 0, timer: 0 };

const now = () => Date.now();
const over = (v: Visit) => Math.abs(now() - v.at) > IDLE;
const off = () => deviceStorage.getItem(OFF) === 'off';

function stored(): Visit | null {
  const v = readJson(deviceStorage, VISIT_KEY) as Partial<Visit> | null;
  return v && typeof v.who === 'string' && typeof v.id === 'string' && typeof v.at === 'number' ? { fails: 0, ...v } as Visit : null;
}
const keep = (v: Visit) => deviceStorage.setItem(VISIT_KEY, JSON.stringify(v));

/** What the address and the page before say of where they came from. Our own pages are nowhere. */
function cameFrom(): Visit['from'] {
  if (arrived) return undefined;
  const q = new URLSearchParams(window.location.search);
  let host: string | undefined;
  try {
    host = document.referrer ? new URL(document.referrer).host : undefined;
  } catch {
    // Not an address.
  }
  const utm = (k: string) => q.get(`utm_${k}`)?.slice(0, 200) || undefined;
  return { host: host === window.location.host ? undefined : host, source: utm('source'), medium: utm('medium'), campaign: utm('campaign') };
}

/** The visit going on in this browser, in whichever tab; a new one when the last touch was too long ago. */
function visitNow(): Visit {
  const v = stored();
  if (v && !over(v)) {
    arrived = true;
    // Written now and then, not at every pixel scrolled.
    if (now() - v.at > 15_000) keep({ ...v, at: now() });
    return v;
  }
  const next: Visit = { who: v?.who ?? uuid(), id: uuid(), at: now(), fails: 0, from: cameFrom() };
  arrived = true;
  keep(next);
  return next;
}

function add(visit: Visit, event: NewEvent, at = now()) {
  if (visit.fails >= GIVE_UP) return;
  waiting.push({ visit, at, event: { id: uuid(), ...event } as Waiting['event'] });
  if (waiting.length >= 20) flush();
  else timer ||= window.setTimeout(() => (window.requestIdleCallback ?? window.setTimeout)(flush), SEND_AFTER);
}

const linesOf = (lines: CartLine[]) => lines.map((l) => ({ product: l.productId, qty: l.qty }));

/** The page in front of them begins to count, in the visit going on. */
function arrive(page: ShopStatPage, slug?: string) {
  const visit = visitNow();
  const at = (touched = now());
  here = { page, slug, visit, since: document.visibilityState === 'hidden' ? 0 : at, opened: at };
  add(visit, { name: 'page', page, slug });
  const { lines } = useCart.getState();
  if (page === '/checkout' && lines.length > 0) add(visit, { name: 'checkout', page, lines: linesOf(lines) });
}

/** Something was done. After half an hour of nothing it begins a new visit, on this page. */
function touch(): Visit | null {
  if (!here || off()) return null;
  const visit = visitNow();
  const another = visit.id !== here.visit.id;
  if (another || now() - touched > READING) looked();
  if (another) arrive(here.page, here.slug);
  touched = now();
  if (document.visibilityState !== 'hidden') here.since ||= touched;
  return here.visit;
}

function note(event: NewEvent) {
  if (!url) {
    if (early.length < 10) early.push(event);
    return;
  }
  const visit = touch();
  if (!visit) return;
  if (event.name === 'details') {
    if (filled === visit.id) return;
    filled = visit.id;
  }
  add(visit, { page: here!.page, ...event } as NewEvent);
}

/** The time this page was looked at, in the visit it was opened in. */
function looked() {
  if (!here?.since) return;
  const until = Math.min(now(), touched + READING);
  const ms = until - here.since;
  here.since = 0;
  if (ms >= 1000) add(here.visit, { name: 'look', page: here.page, slug: here.slug, ms }, until);
}

// ─── Sending ───────────────────────────────────────────────────────────────

function flush() {
  window.clearTimeout(timer);
  timer = 0;
  if (off()) waiting = [];
  while (waiting.length > 0) {
    const { visit } = waiting[0]!;
    const batch: Waiting[] = [];
    let size = 0;
    while (waiting[0]?.visit.id === visit.id && batch.length < MOST && size < ROOM) {
      size += JSON.stringify(waiting[0].event).length;
      batch.push(waiting.shift()!);
    }
    send(visit, batch);
  }
}

function send(visit: Visit, batch: Waiting[]) {
  const body = JSON.stringify({
    visitor: visit.who,
    visit: visit.id,
    language: document.documentElement.lang === 'en' ? 'en' : 'ar',
    theme: shownTheme(),
    touch: navigator.maxTouchPoints > 1,
    from: visit.from,
    // How long ago, so a phone set to the wrong hour is no matter.
    events: batch.map((w) => ({ ...w.event, ago: Math.max(0, now() - w.at) }) as Sent),
  } satisfies ShopVisitBatch);
  try {
    if (!('keepalive' in Request.prototype)) {
      navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
      return;
    }
    fetch(url, { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body }).then(
      (res) => fails(visit, res.ok ? 0 : visit.fails + 1),
      () => {
        fails(visit, visit.fails + 1);
        // No connection: once more with what comes next. The same event twice is one.
        if (visit.fails < GIVE_UP && waiting.length < 60) waiting.unshift(...batch);
      },
    );
  } catch {
    fails(visit, GIVE_UP);
  }
}

/** Three times in a row, and this visit is left alone. */
function fails(visit: Visit, times: number) {
  if (visit.fails === times) return;
  visit.fails = times;
  const v = stored();
  if (v?.id === visit.id) keep({ ...v, fails: times });
  if (times >= GIVE_UP) waiting = waiting.filter((w) => w.visit.id !== visit.id);
}

// ─── What the store tells ──────────────────────────────────────────────────

const PAGES: ShopStatPage[] = ['/products', '/cart', '/checkout', '/order', '/confirm', '/track', '/account', '/about', '/delivery-returns', '/privacy', '/terms'];

/** The page an address is, and nothing of who or what: `/en/order/SF-1234567` is `/order`. Null for the office's preview. */
export function pageOf(pathname: string): { page: ShopStatPage; slug?: string } | null {
  const [, , name = '', slug] = pathname.split('/');
  if (name === 'product-preview') return null;
  if (!name) return { page: '/' };
  if (name === 'c' || name === 'p') return { page: `/${name}`, slug };
  if (name === 'guides') return slug ? { page: '/guide', slug } : { page: '/guides' };
  return { page: PAGES.find((p) => p === `/${name}`) ?? '/not-found' };
}

export function openedPage(pathname: string, sortedBy: string) {
  asked = pathname;
  sort = sortedBy;
  if (!url || off()) return;
  const at = pageOf(pathname);
  // The other language of the same page, and React drawing it twice, are not another page.
  if (here && at && here.page === at.page && here.slug === at.slug) return;
  looked();
  here = null;
  if (!at) return;
  arrive(at.page, at.slug);
  early.splice(0).forEach(note);
}

export function sorted(by: string) {
  if (by === sort) return;
  sort = by;
  note({ name: 'sort', sort: by as 'newest' });
}

/** The words in the search box, at every pause. They count once they are left alone, or something else is done. */
export function searched(words: string) {
  window.clearTimeout(search.timer);
  // Already in the address as the page loads: come back to, or followed here, not searched for now.
  search.last ??= words;
  search = { words: words === search.last ? '' : words, last: search.last, tries: 0, timer: 0 };
  if (search.words) search.timer = window.setTimeout(settle, MEANT);
}

function settle() {
  const { words } = search;
  if (!words) return;
  window.clearTimeout(search.timer);
  const found = Array.from(document.querySelectorAll<HTMLElement>('[data-found]')).find((el) => el.dataset.foundFor === words);
  if (found) {
    search = { words: '', last: words, tries: 0, timer: 0 };
    note({ name: 'search', words, results: Number(found.dataset.found) || 0 });
  } else if (++search.tries < 5) search.timer = window.setTimeout(settle, MEANT);
}

/** Everything the delivery needs is filled in. That it is, never what it says; once a visit. */
export const detailsFilled = () => note({ name: 'details' });
/** The names of the fields that were missing or wrong as they pressed on. */
export const leftWrong = (fields: string[]) => note({ name: 'wrong', fields: fields as ShopStatField[] });
export const wasRefused = (code: string) => note({ name: 'refused', code: code as ShopStatRefusal });
export const sentTransfer = () => note({ name: 'transfer' });
/** The cart that empties next was bought, not taken out. */
export function orderPlaced() {
  ordered = true;
}

function cartChanged(lines: CartLine[], before: CartLine[]) {
  if (ordered && lines.length === 0) {
    ordered = false;
    return;
  }
  const rest = linesOf(lines);
  for (const l of lines) {
    const was = before.find((b) => b.productId === l.productId)?.qty ?? 0;
    if (l.qty !== was) note({ name: was ? 'quantity' : 'add', product: l.productId, qty: l.qty, lines: rest });
  }
  for (const b of before) {
    if (!lines.some((l) => l.productId === b.productId)) note({ name: 'remove', product: b.productId, qty: b.qty, lines: rest });
  }
}

const OUTSIDE: [RegExp, ShopStatButton][] = [
  [/(^|\.)(wa\.me|whatsapp\.com)$/, 'whatsapp'],
  [/(^|\.)facebook\.com$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)youtube\.com$/, 'youtube'],
  [/(^|\.)ipn\.eg$|instapay/, 'open_instapay'],
];
const INSIDE: Partial<Record<ShopStatPage, ShopStatButton>> = {
  '/': 'home', '/products': 'all_products', '/c': 'open_category', '/p': 'open_product', '/cart': 'open_cart',
  '/checkout': 'go_to_checkout', '/track': 'track_order', '/account': 'account', '/delivery-returns': 'delivery_returns',
};

/** A button by its short name: its own `data-stat`, or what its link leads to. Never the words on it. */
export function buttonOf(el: HTMLElement): ShopStatButton | undefined {
  if (el.dataset.stat) return el.dataset.stat as ShopStatButton;
  // Pressed before the page changes: it goes to the other one.
  if ('themeSwitch' in el.dataset) return shownTheme() === 'light' ? 'dark' : 'light';
  if (!(el instanceof HTMLAnchorElement)) return undefined;
  if (el.hreflang) return el.hreflang === 'en' ? 'english' : 'arabic';
  if (el.protocol === 'tel:') return 'phone';
  if (el.protocol === 'mailto:') return 'email';
  if (el.host !== window.location.host) return OUTSIDE.find(([host]) => host.test(el.hostname))?.[1];
  // Another page of the same list, or a place on this one.
  const to = el.pathname === window.location.pathname ? null : pageOf(el.pathname);
  return to ? INSIDE[to.page] : undefined;
}

function pressed(e: Event) {
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-stat],[data-theme-switch],a[href]') : null;
  const button = el && buttonOf(el);
  if (!button) return;
  settle();
  note({ name: 'button', button });
}

/** `?count=off` in the address stops counting this device, `?count=on` starts it again. Said in a small message. */
function readSwitch() {
  const here = new URL(window.location.href);
  const to = here.searchParams.get('count');
  if (to !== 'off' && to !== 'on') return;
  if (to === 'off') {
    deviceStorage.setItem(OFF, 'off');
    deviceStorage.removeItem(VISIT_KEY);
  } else deviceStorage.removeItem(OFF);
  useNotice.getState().show(`visits.${to}`);
  here.searchParams.delete('count');
  window.history.replaceState(window.history.state, '', here);
}

/** Begins to listen; answers how to stop. A browser driven by a program is not a visitor. */
export function startCounting(api: string): (() => void) | undefined {
  if (navigator.webdriver) return;
  const stop = new AbortController();
  const { signal } = stop;
  const begin = () => {
    url = `${api}/public/shop/visits`;
    readSwitch();
    if (asked) openedPage(asked, sort);
  };
  // Prepared by the browser before it was asked for: it is opened when it is shown.
  if ((document as { prerendering?: boolean }).prerendering) document.addEventListener('prerenderingchange', begin, { once: true, signal });
  else begin();

  const onTouch = (e: Event) => {
    if (now() - touched > 1000) touch();
    // Something other than the search was reached for: the words in it were meant.
    if (e.type === 'pointerdown' && !(e.target as Element).closest?.('[role="search"]')) settle();
  };
  const gone = () => {
    settle();
    looked();
    flush();
  };
  const quiet = { capture: true, passive: true, signal };
  document.addEventListener('click', pressed, { capture: true, signal });
  for (const what of ['pointerdown', 'keydown', 'scroll']) document.addEventListener(what, onTouch, quiet);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? gone() : touch()), { signal });
  window.addEventListener('pagehide', gone, { signal });
  window.addEventListener(
    'pageshow',
    (e) => {
      // Out of the browser's memory, as it was left: it is opened again.
      if (e.persisted && here && !off() && now() - here.opened > 1000) arrive(here.page, here.slug);
    },
    { signal },
  );
  const unwatch = useCart.subscribe((s, before) => {
    if (s.lines !== before.lines) cartChanged(s.lines, before.lines);
  });
  return () => {
    stop.abort();
    unwatch();
  };
}
