import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetRecentOrders, keepOrderPhone, recentOrders, rememberOrder, savedOrdersScript } from './recent-orders';
import { checkoutKey, clearCheckoutKey, clearShopSession, orderPhone, rememberOrderPhone } from './session';

const KEY = 'sf-recent-orders';
const DAY = 24 * 60 * 60e3;
const now = Date.parse('2026-12-24T10:00:00Z');
const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
const numbers = (n = now) => recentOrders(n).map((o) => o.number);

/** Private windows and locked-down browsers: even reading the property throws. */
function blocked() {
  for (const area of ['localStorage', 'sessionStorage'] as const) {
    vi.spyOn(window, area, 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
  }
}
const full = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clearShopSession();
});

describe('the orders kept on this device', () => {
  it('keeps the number and the date, and nothing else', () => {
    rememberOrder('SF-1234567', now);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([{ number: 'SF-1234567', at: at(0) }]);
  });

  it('keeps the last 3, newest first, and the same one once', () => {
    ['SF-1000001', 'SF-1000002', 'SF-1000003', 'SF-1000004', 'SF-1000003'].forEach((n, i) => rememberOrder(n, now + i));
    expect(numbers()).toEqual(['SF-1000003', 'SF-1000004', 'SF-1000002']);
  });

  it('one opened again takes its place by the day it was placed, not the day it was opened', () => {
    rememberOrder('SF-1000003', now);
    rememberOrder('SF-1000001', now - 5 * DAY, now);
    rememberOrder('SF-1000002', now - 2 * DAY, now);
    expect(numbers()).toEqual(['SF-1000003', 'SF-1000002', 'SF-1000001']);
    // A fourth, older than the three kept, does not push one of them out.
    rememberOrder('SF-1000000', now - 9 * DAY, now);
    expect(numbers()).toEqual(['SF-1000003', 'SF-1000002', 'SF-1000001']);
  });

  it.each([['older than 30 days', now - 31 * DAY], ['with no readable date', NaN]])('one %s is not kept', (_what, placed) => {
    rememberOrder('SF-1000001', placed, now);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('forgets one after 30 days, from the device as well as the page', () => {
    rememberOrder('SF-1000001', now);
    rememberOrder('SF-1000002', now + DAY);
    expect(numbers(now + 30 * DAY - 1)).toEqual(['SF-1000002', 'SF-1000001']);
    expect(numbers(now + 30 * DAY)).toEqual(['SF-1000002']);
    expect(localStorage.getItem(KEY)).not.toContain('SF-1000001');
    expect(numbers(now + 90 * DAY)).toEqual([]);
  });

  it.each([
    ['not JSON', '{oops'],
    ['a number', '5'],
    ['null', 'null'],
    ['an object', '{"number":"SF-1234567"}'],
    ['rows of rubbish', JSON.stringify([null, 5, 'x', {}, { number: 7, at: at(0) }, { number: 'SF-1234567' }, { number: 'SF-1234567', at: 'soon' }])],
    ['something that is not an order number', JSON.stringify([{ number: '../../account', at: at(0) }, { number: 'SF-12', at: at(0) }])],
    ['a date years ahead', JSON.stringify([{ number: 'SF-1234567', at: at(-400) }])],
  ])('reads %s as no orders, and still remembers the next', (_what, stored) => {
    localStorage.setItem(KEY, stored);
    expect(numbers()).toEqual([]);
    rememberOrder('SF-7654321', now);
    expect(numbers()).toEqual(['SF-7654321']);
  });

  it('drops anything stored beside the number, the date and a real phone, and rows past the third', () => {
    const row = (n: number, more: object) => ({ number: `SF-100000${n}`, at: at(n), ...more });
    localStorage.setItem(KEY, JSON.stringify([row(1, { phone: '01012345678', name: 'Ahmed' }), row(2, { phone: 'junk' }), row(3, { phone: 7 }), row(4, {})]));
    expect(recentOrders(now)).toEqual([row(1, { phone: '01012345678' }), row(2, {}), row(3, {})]);
    expect(localStorage.getItem(KEY)).not.toMatch(/Ahmed|junk|SF-1000004/);
  });

  describe('the phone a guest placed it with', () => {
    it('opens the order without asking, on that order only', () => {
      rememberOrder('SF-1234567', now, now);
      rememberOrder('SF-7654321', now, now);
      vi.setSystemTime(now);
      keepOrderPhone('SF-1234567', '01012345678');
      expect(orderPhone('SF-1234567')).toBe('01012345678');
      expect(orderPhone('SF-7654321')).toBeNull();
      expect(orderPhone('SF-0000000')).toBeNull();
    });

    it('stays when the order is opened again, and is not invented for one only opened here', () => {
      vi.setSystemTime(now);
      rememberOrder('SF-1234567', now, now);
      keepOrderPhone('SF-1234567', '01012345678', { known: true });
      expect(orderPhone('SF-1234567')).toBeNull();
      keepOrderPhone('SF-1234567', '01012345678');
      rememberOrder('SF-1234567', now, now);
      expect(orderPhone('SF-1234567')).toBe('01012345678');
    });

    it('follows a phone the shop corrected, once the order opened with it', () => {
      vi.setSystemTime(now);
      rememberOrder('SF-1234567', now, now);
      keepOrderPhone('SF-1234567', '01012345678');
      keepOrderPhone('SF-1234567', '01112345678', { known: true });
      expect(recentOrders(now)[0]!.phone).toBe('01112345678');
    });

    it.each(['', '123', '٠١٠١٢٣٤٥٦٧٨', '<b>'])('never keeps %j', (phone) => {
      vi.setSystemTime(now);
      rememberOrder('SF-1234567', now, now);
      keepOrderPhone('SF-1234567', phone);
      expect(localStorage.getItem(KEY)).not.toMatch(/phone/);
    });
  });

  it('never keeps what is not an order number', () => {
    for (const n of ['', '1234567', 'sf-1234567', 'SF-12345678', '01012345678']) rememberOrder(n, now);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('signing out forgets them: the next person on this device is not shown them', () => {
    rememberOrder('SF-1234567', now);
    clearShopSession();
    expect(numbers()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe('storage that is blocked or full never breaks a page', () => {
  it.each([
    ['blocked', blocked],
    ['full', full],
  ])('%s: nothing throws, and this page still knows its order', (_what, breakIt) => {
    breakIt();
    const key = checkoutKey();
    // The same key for a retry, or one checkout could become two orders.
    expect(checkoutKey()).toBe(key);
    clearCheckoutKey();
    expect(checkoutKey()).not.toBe(key);
    rememberOrderPhone('SF-1234567', '01012345678');
    expect(orderPhone('SF-1234567')).toBe('01012345678');
    rememberOrder('SF-1234567', now);
    expect(numbers()).toEqual(['SF-1234567']);
    forgetRecentOrders();
    expect(numbers()).toEqual([]);
  });

  it('rubbish where the tab keeps its key and phones is read as nothing', () => {
    sessionStorage.setItem('sf-checkout-key', 'rubbish');
    expect(checkoutKey()).toMatch(/^[0-9a-f-]{36}$/);
    expect(checkoutKey()).toBe(sessionStorage.getItem('sf-checkout-key'));
    for (const bad of ['null', '5', '{oops', '{"SF-1234567":{"a":1}}']) {
      sessionStorage.setItem('sf-order-phones', bad);
      expect(orderPhone('SF-1234567')).toBeNull();
    }
    rememberOrderPhone('SF-1234567', '01012345678');
    expect(orderPhone('SF-1234567')).toBe('01012345678');
  });
});

/** Owner 2026-12-31: a refresh moves nothing. The script opens the list's place before React knows how many orders there are. */
describe('the place kept for the list', () => {
  const opened = (most: number) => {
    document.body.innerHTML = `<ul hidden>${'<li hidden><bdi>SF-0000000</bdi></li>'.repeat(most)}</ul><script></script>`;
    Object.defineProperty(document, 'currentScript', { value: document.querySelector('script'), configurable: true });
    new Function(savedOrdersScript(most))();
    Reflect.deleteProperty(document, 'currentScript');
    return document.querySelector('ul')!.hidden ? [] : [...document.querySelectorAll('li:not([hidden]) bdi')].map((e) => e.textContent);
  };
  const o = (n: number, daysAgo = 1) => ({ number: `SF-000000${n}`, at: at(daysAgo) });
  it.each([
    ['nothing kept', null],
    ['none', []],
    ['one', [o(1)]],
    ['three', [o(1), o(2), o(3)]],
    ['more than are kept', [o(1), o(2), o(3), o(4)]],
    ['one twice', [o(1), o(1), o(2)]],
    ['one too old', [o(1), o(2, 31)]],
    ['one dated ahead', [o(1, -5), o(2)]],
    ['rubbish among them', [null, 5, { number: 'x', at: at(1) }, { number: 'SF-0000001' }, { number: 'SF-0000001', at: 'soon' }, o(2)]],
    ['not a list', { number: 'SF-0000001' }],
  ])('is for as many as will be shown: %s', (_, stored) => {
    vi.useFakeTimers({ now });
    for (const most of [1, 3]) {
      localStorage.clear();
      if (stored !== null) localStorage.setItem(KEY, JSON.stringify(stored));
      const place = opened(most);
      // The numbers too: one a little wider took a second line on a phone, and the form still moved by it.
      expect(place).toEqual(recentOrders(now).slice(0, most).map((x) => x.number));
    }
  });
  it('keeps quiet when the device refuses, or holds what is no JSON', () => {
    vi.useFakeTimers({ now });
    localStorage.setItem(KEY, '{');
    expect(opened(3)).toEqual([]);
    blocked();
    expect(opened(3)).toEqual([]);
  });
});
