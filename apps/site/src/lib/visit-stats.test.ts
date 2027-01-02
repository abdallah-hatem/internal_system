import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shopVisitBatchSchema, shopVisitEventSchema, SHOP_VISIT_IDLE_MINUTES, SHOP_VISIT_MAX_BYTES, SHOP_VISIT_MAX_EVENTS } from '@sf/shared/shop-stats';

/** The store's own statistics (BUSINESS_LOGIC §25) as a phone would run them: what is sent, what never is, and when it stops. */
const MINUTE = 60_000;
const A = '3b0c2a52-9d5e-4d0b-9f0c-0a4f6a2f7c11';
const B = '7d1e6b1c-4c1a-4b57-8f43-5a9d0a3e2b10';

type Ev = Record<string, unknown> & { name: string; ago: number };
let answer: () => Promise<{ ok: boolean }>;
let calls: { visitor: string; visit: string; from?: Record<string, string>; events: Ev[] }[];
let stop: (() => void) | undefined;
let stats: typeof import('./visit-stats');
let cart: typeof import('./cart');
let hidden = false;

const sent = () => calls.flatMap((c) => c.events);
const names = () => sent().map((e) => e.name);
const of = (name: string) => sent().filter((e) => e.name === name);
const later = (ms = 6000) => vi.advanceTimersByTimeAsync(ms);
const touch = () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
const see = (is: boolean) => {
  hidden = !is;
  document.dispatchEvent(new Event('visibilitychange'));
};
const at = (address: string) => window.history.replaceState(null, '', address);
const show = (html: string) => {
  document.body.innerHTML = html;
  document.body.addEventListener('click', (e) => e.preventDefault());
};
const press = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();

/** A page load: the module starts afresh, the device keeps what it stored. */
async function open(path = '/en', sort = 'featured') {
  stop?.();
  vi.resetModules();
  stats = await import('./visit-stats');
  cart = await import('./cart');
  at(path);
  stop = stats.startCounting('http://api.test/api/v1');
  stats.openedPage(path.split('?')[0]!, sort);
  stats.searched(new URLSearchParams(window.location.search).get('search') ?? '');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
  calls = [];
  hidden = false;
  answer = () => Promise.resolve({ ok: true });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(navigator, 'webdriver', { configurable: true, value: false });
  document.documentElement.lang = 'en';
  document.documentElement.dataset.theme = 'dark';
  at('/en');
  vi.stubGlobal('fetch', vi.fn((_url: string, init: { body: string }) => {
    calls.push(JSON.parse(init.body));
    return answer();
  }));
});
afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what is sent', () => {
  it('a visit: every event is one the API takes, with how long ago it was and no hour', async () => {
    await open('/en');
    stats.openedPage('/en/p/rack', 'featured');
    cart.useCart.getState().add({ id: A, slug: 'rack' }, 2);
    await later(2000);
    stats.openedPage('/en/checkout', 'featured');
    stats.detailsFilled();
    stats.leftWrong(['phone', 'city']);
    stats.wasRefused('COD_LIMIT');
    stats.sentTransfer();
    await later();
    expect(names()).toEqual(['page', 'page', 'add', 'look', 'page', 'checkout', 'details', 'wrong', 'refused', 'transfer']);
    for (const c of calls) {
      expect(shopVisitBatchSchema.safeParse(c).success).toBe(true);
      for (const e of c.events) expect(shopVisitEventSchema.safeParse(e).error).toBeUndefined();
    }
    expect(of('add')[0]).toMatchObject({ page: '/p', product: A, qty: 2, lines: [{ product: A, qty: 2 }] });
    expect(of('add')[0]!.ago).toBeGreaterThanOrEqual(5000);
    expect(of('checkout')[0]).toMatchObject({ lines: [{ product: A, qty: 2 }] });
    expect(new Set(calls.map((c) => c.visit)).size).toBe(1);
    // A date or an hour; the bare year turns up in a random id now and then.
    expect(JSON.stringify(calls)).not.toMatch(/2026-\d\d-\d\d|\d\d:\d\d:\d\d/);
    expect(vi.mocked(fetch).mock.calls[0]).toMatchObject(['http://api.test/api/v1/public/shop/visits', { method: 'POST', keepalive: true, credentials: 'omit' }]);
  });

  it('together and a little later, never at once', async () => {
    await open();
    await later(4900);
    expect(calls).toHaveLength(0);
    await later(1100);
    expect(calls).toHaveLength(1);
  });

  it('at once when they leave, and what is sent never says it again', async () => {
    await open();
    await later(3000);
    see(false);
    window.dispatchEvent(new Event('pagehide'));
    await later();
    expect(names()).toEqual(['page', 'look']);
    expect(of('look')[0]).toMatchObject({ page: '/', ms: 3000 });
  });

  it('no more in one call than the API takes, and nothing lost', async () => {
    await open();
    for (let i = 0; i < 200; i++) cart.useCart.getState().setQty(A, 1);
    cart.useCart.getState().add({ id: A, slug: 'a' });
    for (let i = 0; i < 95; i++) cart.useCart.getState().setQty(A, (i % 9) + 2);
    await later();
    expect(of('quantity')).toHaveLength(95);
    for (const [, init] of vi.mocked(fetch).mock.calls) {
      const body = String((init as { body: string }).body);
      expect(JSON.parse(body).events.length).toBeLessThanOrEqual(SHOP_VISIT_MAX_EVENTS);
      expect(new TextEncoder().encode(body).length).toBeLessThan(SHOP_VISIT_MAX_BYTES);
    }
  });

  it('a full cart changed again and again still fits', async () => {
    await open();
    for (let i = 0; i < 20; i++) cart.useCart.getState().add({ id: crypto.randomUUID(), slug: `p${i}` });
    const { lines, setQty } = cart.useCart.getState();
    for (let n = 2; n < 6; n++) for (const l of lines) setQty(l.productId, n);
    await later();
    expect(of('add').length + of('quantity').length).toBe(100);
    for (const [, init] of vi.mocked(fetch).mock.calls) expect((init as { body: string }).body.length).toBeLessThan(SHOP_VISIT_MAX_BYTES);
  });
});

describe('pages', () => {
  it('is the kind of page: never the order, the phone or the key in its address', async () => {
    await open('/en/order/SF-1234567?phone=01012345678');
    for (const p of ['/ar/confirm/SF-1234567', '/ar/account', '/en/some/thing-else', '/ar/c/helmets']) stats.openedPage(p, 'featured');
    await later();
    expect(of('page').map((e) => [e.page, e.slug])).toEqual([['/order', undefined], ['/confirm', undefined], ['/account', undefined], ['/not-found', undefined], ['/c', 'helmets']]);
    // The random ids are left out: one of them can hold "0101" by chance.
    const sent = JSON.stringify(calls).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'id');
    expect(sent).toContain('"page":"/order"');
    expect(sent).not.toMatch(/1234567|0101|thing-else/);
  });

  it('a guide is that guide, the list of them is a page of its own', async () => {
    await open('/en/guides');
    for (const p of ['/en/guides/choose-helmet-headset', '/ar/guides/choose-helmet-headset', '/en/guides/']) stats.openedPage(p, 'featured');
    await later();
    expect(of('page').map((e) => [e.page, e.slug])).toEqual([['/guides', undefined], ['/guide', 'choose-helmet-headset'], ['/guides', undefined]]);
  });

  it('drawn twice, or in the other language, is one opening', async () => {
    await open('/en/cart');
    stats.openedPage('/en/cart', 'featured');
    stats.openedPage('/ar/cart', 'featured');
    await later();
    expect(of('page')).toHaveLength(1);
  });

  it('back out of the browser’s memory is another opening', async () => {
    await open('/en/cart');
    await later(2000);
    const back = new Event('pageshow');
    Object.assign(back, { persisted: true });
    window.dispatchEvent(back);
    await later(2000);
    // An ordinary load says it too.
    window.dispatchEvent(new Event('pageshow'));
    await later();
    expect(of('page')).toHaveLength(2);
  });

  it('the office’s preview of a product is not a visit', async () => {
    await open('/en/product-preview/abc');
    touch();
    cart.useCart.getState().add({ id: A, slug: 'rack' });
    see(false);
    await later();
    expect(calls).toEqual([]);
  });

  it('a page the browser prepared before anyone asked for it counts when it is shown', async () => {
    Object.assign(document, { prerendering: true });
    await open('/en/products');
    stats.detailsFilled();
    await later();
    expect(calls).toEqual([]);
    delete (document as unknown as Record<string, unknown>).prerendering;
    document.dispatchEvent(new Event('prerenderingchange'));
    await later();
    expect(names()).toEqual(['page', 'details']);
  });

  it('is looked at only while it is in front of them, and touched', async () => {
    await open('/en/about');
    await later(10_000);
    touch();
    see(false);
    await later(20 * MINUTE);
    see(true);
    await later(4000);
    see(false);
    await later(1000);
    expect(of('look').map((e) => e.ms)).toEqual([10_000, 4000]);
  });

  it('left open overnight was read for five minutes, and the morning is a new visit', async () => {
    await open('/en/about');
    await later(9 * 60 * MINUTE);
    touch();
    await later();
    const [night, morning] = [calls.filter((c) => c.visit === calls[0]!.visit), calls.filter((c) => c.visit !== calls[0]!.visit)];
    expect(night.flatMap((c) => c.events).map((e) => [e.name, e.ms])).toEqual([['page', undefined], ['look', 5 * MINUTE]]);
    // The night’s visit ended when it was last read, not when it was sent.
    expect(night.flatMap((c) => c.events)[1]!.ago).toBeGreaterThan(8.8 * 60 * MINUTE);
    expect(morning.flatMap((c) => c.events).map((e) => e.name)).toEqual(['page']);
    expect(morning[0]!.visitor).toBe(night[0]!.visitor);
  });
});

describe('one visit', () => {
  it('goes on across page loads and tabs until half an hour without a touch', async () => {
    await open('/en');
    await later(29 * MINUTE);
    await open('/en/cart');
    await later((SHOP_VISIT_IDLE_MINUTES + 1) * MINUTE);
    await open('/en/cart');
    await later();
    const ids = calls.map((c) => c.visit);
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(2);
    expect(new Set(calls.map((c) => c.visitor)).size).toBe(1);
  });

  it('is kept alive by a touch', async () => {
    await open('/en');
    for (let i = 0; i < 5; i++) {
      await later(20 * MINUTE);
      touch();
    }
    stats.openedPage('/en/cart', 'featured');
    await later();
    expect(new Set(calls.map((c) => c.visit)).size).toBe(1);
  });

  it('a clock set back a year starts a new one rather than an endless one', async () => {
    await open('/en');
    await later();
    vi.setSystemTime(new Date('2025-12-27T12:00:00Z'));
    await open('/en');
    await later();
    expect(new Set(calls.map((c) => c.visit)).size).toBe(2);
  });

  it('says where it came from once, and never our own pages', async () => {
    Object.defineProperty(document, 'referrer', { configurable: true, value: 'https://www.google.com/search?q=01012345678' });
    await open('/en?utm_source=fb&utm_medium=cpc&utm_campaign=winter');
    await later();
    expect(calls[0]!.from).toEqual({ host: 'www.google.com', source: 'fb', medium: 'cpc', campaign: 'winter' });
    expect(JSON.stringify(calls)).not.toContain('0101');
    // The visit after it, on a page still open, came from nowhere.
    await later(40 * MINUTE);
    touch();
    await later();
    expect(calls.at(-1)!.from).toBeUndefined();
    Object.defineProperty(document, 'referrer', { configurable: true, value: `${window.location.origin}/en/cart` });
    localStorage.clear();
    calls = [];
    await open('/en');
    await later();
    expect(calls[0]!.from).toEqual({});
    Object.defineProperty(document, 'referrer', { configurable: true, value: '' });
  });

  it('rubbish kept on the device is a new visitor, not a crash', async () => {
    for (const junk of ['null', '{"who":1}', 'x', '[]', '{"who":"a","id":"b"}']) {
      localStorage.setItem('sf-visit', junk);
      calls = [];
      await open('/en');
      await later();
      expect(shopVisitBatchSchema.safeParse(calls[0]).success, junk).toBe(true);
    }
  });
});

describe('the cart', () => {
  it('says what went in, how many, and what came out; an order empties it without a word', async () => {
    await open('/en/cart');
    const { add, setQty, remove, clear } = cart.useCart.getState();
    add({ id: A, slug: 'a' });
    add({ id: B, slug: 'b' }, 3);
    setQty(A, 4);
    setQty(A, 4);
    remove(B);
    stats.orderPlaced();
    clear();
    await later();
    expect(sent().slice(1).map((e) => [e.name, e.product, e.qty, (e.lines as unknown[]).length])).toEqual([
      ['add', A, 1, 1],
      ['add', B, 3, 2],
      ['quantity', A, 4, 2],
      ['remove', B, 3, 1],
    ]);
    // The next one taken out by hand is said again.
    add({ id: A, slug: 'a' });
    remove(A);
    await later();
    expect(names().slice(-2)).toEqual(['add', 'remove']);
  });
});

describe('buttons', () => {
  it('by a name of their own or by where they lead, never by their words', async () => {
    await open('/en/order/SF-1234567');
    show(`
      <button data-stat="copy_instapay" id="copy">01012345678</button>
      <button id="none">Ahmed</button>
      <button data-theme-switch id="theme"><i id="in">x</i></button>
      <a href="https://wa.me/201012345678?text=SF-1234567" id="wa">x</a>
      <a href="tel:+201012345678" id="tel">x</a>
      <a href="mailto:a@b.c" id="mail">x</a>
      <a href="https://www.facebook.com/sf" id="fb">x</a>
      <a href="https://notfacebook.com/" id="other">x</a>
      <a href="https://ipn.eg/S/x/instapay/abc" id="ip">x</a>
      <a href="/ar/order/SF-1234567" hreflang="ar" id="ar">x</a>
      <a href="/en/p/rack" id="p">x</a>
      <a href="/en/p/rack" data-stat="banner" id="banner">x</a>
      <a href="/en/products" id="all">x</a>
      <a href="/en/terms" id="terms">x</a>
      <a href="#main" id="skip">x</a>`);
    for (const id of ['copy', 'none', 'in', 'wa', 'tel', 'mail', 'fb', 'other', 'ip', 'ar', 'p', 'banner', 'all', 'terms', 'skip']) press(`#${id}`);
    await later();
    expect(of('button').map((e) => e.button)).toEqual(['copy_instapay', 'light', 'whatsapp', 'phone', 'email', 'facebook', 'open_instapay', 'arabic', 'open_product', 'banner', 'all_products']);
    expect(JSON.stringify(calls)).not.toMatch(/0101|SF-|Ahmed/);
  });
});

describe('searches', () => {
  const list = (words: string, found: number) => show(`<main data-found="${found}" data-found-for="${words}"></main>`);

  it('counts the words left standing, not every pause on the way to them', async () => {
    await open('/en/products');
    for (const w of ['he', 'helm', 'helmet']) {
      stats.searched(w);
      await later(700);
    }
    list('helmet', 0);
    await later(8000);
    expect(of('search').map((e) => [e.words, e.results])).toEqual([['helmet', 0]]);
    // Back on the list from a product, it is the same search.
    stats.searched('');
    stats.searched('helmet');
    await later(8000);
    expect(of('search')).toHaveLength(1);
  });

  it('words already in the address as the page loads were not searched for now', async () => {
    list('rack', 4);
    await open('/en/products?search=rack');
    await later(8000);
    expect(of('search')).toEqual([]);
  });

  it('waits for the list of those words, and gives up if it never comes', async () => {
    await open('/en/products');
    list('rack', 4);
    stats.searched('mirror');
    await later(60_000);
    expect(of('search')).toEqual([]);
  });

  it('something else pressed means they were done', async () => {
    await open('/en/products');
    list('rack', 4);
    stats.searched('rack');
    touch();
    await later();
    expect(of('search').map((e) => e.words)).toEqual(['rack']);
  });
});

describe('never in the way', () => {
  it('leaves a visit alone after three refusals, in every tab, and begins again with the next', async () => {
    answer = () => Promise.resolve({ ok: false });
    await open('/en');
    for (let i = 0; i < 8; i++) {
      stats.wasRefused('OTHER');
      await later();
    }
    expect(calls).toHaveLength(3);
    await open('/en/cart');
    await later();
    expect(calls).toHaveLength(3);
    answer = () => Promise.resolve({ ok: true });
    await later(31 * MINUTE);
    touch();
    await later();
    expect(calls).toHaveLength(4);
  });

  it('a line that drops for a moment loses nothing', async () => {
    answer = () => Promise.reject(new TypeError('offline'));
    await open('/en');
    await later();
    answer = () => Promise.resolve({ ok: true });
    stats.openedPage('/en/cart', 'featured');
    await later();
    const ids = sent().filter((e) => e.name === 'page').map((e) => e.id);
    expect(calls).toHaveLength(2);
    // The same event again, by the same id: the API counts it once.
    expect(ids[1]).toBe(ids[0]);
    expect(ids).toHaveLength(3);
  });

  it('what waited for the line goes in calls the API still takes', async () => {
    answer = () => Promise.reject(new TypeError('offline'));
    await open('/en');
    for (let i = 0; i < 19; i++) stats.wasRefused('NETWORK');
    await later(10);
    answer = () => Promise.resolve({ ok: true });
    for (let i = 0; i < 19; i++) stats.sentTransfer();
    await later();
    expect(new Set(sent().map((e) => e.id)).size).toBe(39);
    for (const c of calls) expect(c.events.length).toBeLessThanOrEqual(SHOP_VISIT_MAX_EVENTS);
  });

  it('fetch, storage and the address failing are nobody’s problem', async () => {
    vi.stubGlobal('fetch', () => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await open('/en');
    expect(() => {
      stats.wasRefused('OTHER');
      see(false);
    }).not.toThrow();
    await later();
    set.mockRestore();
  });

  it('a browser driven by a program is not a visitor', async () => {
    Object.defineProperty(navigator, 'webdriver', { configurable: true, value: true });
    await open('/en');
    touch();
    see(false);
    await later();
    expect(calls).toEqual([]);
    expect(localStorage.getItem('sf-visit')).toBeNull();
  });
});

describe('a device that is not counted', () => {
  it('?count=off stops it for good, says so, and leaves the address clean; ?count=on starts it again', async () => {
    await open('/en');
    await later();
    calls = [];
    await open('/en?count=off&sort=newest');
    const said = async () => (await import('./notice')).useNotice.getState().notice?.key;
    expect(await said()).toBe('visits.off');
    expect(window.location.search).toBe('?sort=newest');
    expect(localStorage.getItem('sf-visit')).toBeNull();
    touch();
    see(false);
    see(true);
    await open('/en/cart');
    stats.openedPage('/en/checkout', 'featured');
    await later();
    expect(calls).toEqual([]);
    await open('/en?count=on');
    expect(await said()).toBe('visits.on');
    await later();
    expect(names()).toEqual(['page']);
  });

  it('nothing else after ?count= does anything', async () => {
    await open('/en?count=1');
    await later();
    expect(names()).toEqual(['page']);
    expect(window.location.search).toBe('?count=1');
  });
});

describe('the visit an order is placed in', () => {
  it('is named by its random number, or not at all', async () => {
    const { visitHeader } = await import('./visit-id');
    expect(visitHeader()).toEqual({});
    await open('/en/checkout');
    await later();
    expect(visitHeader()).toEqual({ 'x-shop-visit': calls[0]!.visit });
    // What would make the order itself fail is not sent.
    localStorage.setItem('sf-visit', JSON.stringify({ id: 'a\nb', who: 'x', at: 1 }));
    expect(visitHeader()).toEqual({});
  });
});
