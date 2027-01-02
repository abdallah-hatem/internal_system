import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import type { ShopStats, ShopStatsVisit } from '@/shared-contract/shop-stats';
import { StoreStats } from './store-stats';
import { DELETED, emptyStats, fullStats, leftMeta, leftVisits, makeStory, makeVisit } from './fixtures.test-util';

/** The address, as Next keeps it: whoever writes the history makes the page read it again. */
const nav = vi.hoisted(() => ({ query: '', listeners: new Set<() => void>() }));
const goTo = (url: string) => {
  nav.query = url.split('?')[1] ?? '';
  act(() => nav.listeners.forEach((l) => l()));
};
vi.mock('next/navigation', async (importOriginal) => {
  const { useMemo, useSyncExternalStore } = await import('react');
  return {
    ...(await importOriginal<typeof import('next/navigation')>()),
    usePathname: () => '/en/store-stats',
    useSearchParams: () => {
      const query = useSyncExternalStore((l) => (nav.listeners.add(l), () => nav.listeners.delete(l)), () => nav.query, () => nav.query);
      return useMemo(() => new URLSearchParams(query), [query]);
    },
  };
});

type Params = Record<string, string | number>;
let stats: ShopStats | Error;
let rows: ShopStatsVisit[];
let story: unknown;
/** Set to hold an answer back until the test lets it go. */
let hold: Promise<void> | null = null;
const get = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: async (url: string, opts?: { params?: Params }) => {
      get(url, opts?.params);
      if (hold) await hold;
      if (url === '/shop/stats') {
        if (stats instanceof Error) throw stats;
        return { data: { data: { ...stats, from: opts!.params!.from, to: opts!.params!.to } } };
      }
      if (url === '/shop/stats/left') return { data: { data: rows, meta: { ...leftMeta, page: opts!.params!.page, total: rows.length ? 34 : 0, totalPages: rows.length ? 4 : 0 } } };
      if (url.startsWith('/shop/stats/visits/')) {
        if (story instanceof Error) throw story;
        return { data: { data: story } };
      }
      throw new Error(url);
    },
  },
}));

const asked = (url: string) => get.mock.calls.filter(([u]) => u === url).map(([, p]) => p as Params);
const problems: string[] = [];

function open(query = '', locale: 'en' | 'ar' = 'en') {
  nav.query = query;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo" onError={(e) => problems.push(e.message)}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <StoreStats />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const pick = async (trigger: HTMLElement, name: string | RegExp) => {
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name }));
};
const period = () => screen.getAllByRole('combobox')[0];
const plain = (el: Element | null) => (el?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');

/** jsdom has neither; the option list measures itself, and the page scrolls to the list it was asked for. */
const scrolled = vi.fn();
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = function (this: Element) { scrolled(this); };

beforeEach(() => {
  scrolled.mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  // Half past midnight in Cairo: the day there is already the 27th.
  vi.setSystemTime(new Date('2026-12-26T22:30:00Z'));
  stats = fullStats;
  rows = leftVisits;
  story = makeStory();
  hold = null;
  problems.length = 0;
  get.mockClear();
  vi.spyOn(window.history, 'pushState').mockImplementation((_s, _t, url) => goTo(String(url)));
  vi.spyOn(window.history, 'replaceState').mockImplementation((_s, _t, url) => goTo(String(url)));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  // A word missing or a value not given, in any test, is a failure of the page.
  expect(problems).toEqual([]);
});

describe('the period', () => {
  it('opens on the last seven Cairo days, and asks for the list of the same days', async () => {
    open();
    await screen.findByTestId('figure-visits');
    await screen.findAllByTestId('left-visit');
    expect(asked('/shop/stats')).toEqual([{ from: '2026-12-21', to: '2026-12-27' }]);
    expect(asked('/shop/stats/left')).toEqual([{ from: '2026-12-21', to: '2026-12-27', page: 1, pageSize: 10 }]);
  });

  it('another period goes in the address, keeps the filter, and never keeps a page of the other days', async () => {
    open('stopped=cart&page=3');
    await screen.findAllByTestId('left-visit');
    await pick(period(), 'Yesterday');
    expect(nav.query).toBe('stopped=cart&period=yesterday');
    await waitFor(() => expect(asked('/shop/stats/left').at(-1)).toEqual({ from: '2026-12-26', to: '2026-12-26', stopped: 'cart', page: 1, pageSize: 10 }));
    await pick(period(), 'Last 7 days');
    expect(nav.query).toBe('stopped=cart');
  });

  it('chosen dates start from the days on screen; clearing them goes back to the week', async () => {
    open();
    await screen.findByTestId('figure-visits');
    expect(screen.queryByTestId('store-stats-date-range')).toBeNull();
    await pick(period(), 'Choose dates');
    expect(nav.query).toBe('period=custom&from=2026-12-21&to=2026-12-27');
    fireEvent.click(await screen.findByTestId('store-stats-dates-clear'));
    expect(nav.query).toBe('');
  });

  it('an address nobody could mean asks for the week, and the API is never sent it', async () => {
    open('period=custom&from=2026-12-27&to=2026-12-01');
    await screen.findByTestId('figure-visits');
    expect(asked('/shop/stats')).toEqual([{ from: '2026-12-21', to: '2026-12-27' }]);
  });

  it('while other days load, the last figures stay and say they are old', async () => {
    open();
    await screen.findByTestId('figure-visits');
    let release = () => {};
    hold = new Promise((r) => (release = r));
    await pick(period(), 'Today');
    const figures = screen.getByTestId('store-stats-figures');
    expect(plain(figures)).toContain('214');
    expect(figures.parentElement!.getAttribute('aria-busy')).toBe('true');
    release();
    await waitFor(() => expect(screen.getByTestId('store-stats-figures').parentElement!.getAttribute('aria-busy')).toBeNull());
  });
});

describe('the figures', () => {
  it('each has the period before beside it, and the rate says what it is of', async () => {
    open();
    const card = async (k: string) => plain(await screen.findByTestId(`figure-${k}`));
    expect(await card('visitors')).toBe('Visitors171138 before');
    expect(await card('visits')).toBe('Visits214180 before');
    expect(await card('orders')).toBe('Orders89 before');
    expect(await card('rate')).toBe('Per 100 visits3.37 of 214 visits ordered4.4 before');
    expect(await card('sales')).toBe('Store sales14,250.00 EGP11,900.00 EGP before');
    expect(plain(screen.getByTestId('store-stats-notes'))).toContain('8 orders were placed in these days, and 7 counted visits ordered.');
  });

  it('days nobody counted are not "0 before": only orders and sales have a before', async () => {
    stats = { ...fullStats, beforeCounted: false, countingSince: '2026-12-26' };
    open();
    for (const k of ['visitors', 'visits', 'rate']) {
      expect(plain(await screen.findByTestId(`figure-${k}`))).toContain('Counted since Dec 26, 2026');
      expect(plain(screen.getByTestId(`figure-${k}`))).not.toContain('before');
    }
    expect(plain(screen.getByTestId('figure-orders'))).toContain('9 before');
  });

  it('days that are over are compared whole; days with today in them up to the same hour', async () => {
    open('period=yesterday');
    await waitFor(() => expect(plain(screen.getByTestId('store-stats-notes'))).toContain('Compared with the day before.'));
    await pick(period(), 'Last 7 days');
    await waitFor(() => expect(plain(screen.getByTestId('store-stats-notes'))).toContain('Compared with the 7 days before, up to the same hour.'));
  });

  it('visits with nothing in them: no NaN, no Infinity, no share of nothing', async () => {
    stats = { ...emptyStats, countingSince: '2026-11-02', now: { ...emptyStats.now, visits: 1, visitors: 1, ordersPer100Visits: 0 } };
    rows = [];
    open();
    await screen.findByText('Nobody left with something in the cart');
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined|null|—%/);
    for (const text of ['No page was opened in these days.', 'No button was pressed in these days.', 'Nobody searched in these days.', 'No field stopped anybody.', 'Nobody was refused.'])
      expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('with nothing to show', () => {
  it('before the first visit ever it says when counting starts, and asks for no list', async () => {
    stats = emptyStats;
    open();
    expect(await screen.findByText('No visits yet')).toBeTruthy();
    expect(asked('/shop/stats/left')).toEqual([]);
    expect(screen.queryByTestId('path-to-order')).toBeNull();
    expect(plain(screen.getByTestId('figure-rate'))).toBe('Per 100 visits—');
  });

  it('quiet days offer the last thirty; those offer nothing more', async () => {
    stats = { ...emptyStats, countingSince: '2026-11-02', beforeCounted: true };
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Show the last 30 days' }));
    await waitFor(() => expect(asked('/shop/stats').at(-1)).toEqual({ from: '2026-11-28', to: '2026-12-27' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show the last 30 days' })).toBeNull());
    expect(screen.getByText('Nobody opened the store in these days')).toBeTruthy();
  });

  it('an answer that failed says so, never "no visits", and can be asked again', async () => {
    stats = new Error('down');
    open();
    await screen.findByTestId('load-error');
    expect(screen.queryByText('No visits yet')).toBeNull();
    stats = fullStats;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(plain(await screen.findByTestId('figure-visits'))).toContain('214');
  });
});

describe('from visit to order', () => {
  it('each step has its count, its share beside it, and how many ended there', async () => {
    open();
    expect(plain(await screen.findByTestId('step-opened'))).toBe('Opened the store214 100%64 left here');
    expect(plain(screen.getByTestId('step-checkout'))).toBe('Opened checkout22 10%9 left here');
    // An order is not leaving.
    expect(plain(screen.getByTestId('step-ordered'))).toBe('Ordered7 3%');
    expect(screen.getByText('2 visits are still going on, so not counted as gone.')).toBeTruthy();
  });

  it('pressing who left at a step lists them; the steps before the cart have no list to press for', async () => {
    open('page=2');
    await screen.findAllByTestId('left-visit');
    expect(within(screen.getByTestId('step-opened')).queryByRole('button')).toBeNull();
    fireEvent.click(within(screen.getByTestId('step-checkout')).getByRole('button', { name: 'See the 9 visits that left here' }));
    expect(nav.query).toBe('stopped=checkout');
    await waitFor(() => expect(asked('/shop/stats/left').at(-1)).toMatchObject({ stopped: 'checkout', page: 1 }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Left without ordering' }));
    expect(scrolled).toHaveBeenCalledWith(screen.getByTestId('left-without-ordering'));
  });
});

describe('left without ordering', () => {
  it('a row says when, on what, from where, what was in the cart, where they stopped and why', async () => {
    open();
    const [first, second, third, fourth] = await screen.findAllByTestId('left-visit');
    expect(plain(first)).toContain('Phone, Facebook');
    expect(plain(first)).toContain('2 ×B35 Bluetooth headset for helmets');
    expect(plain(first)).toContain('After their details');
    expect(plain(first)).toContain('Not enough pieces');
    expect(plain(first)).toContain('5,650.00 EGP');
    expect(plain(second)).toContain('Missing or wrong: Mobile number, The place on the map, Address');
    expect(plain(second)).toContain('Straight to the store');
    expect(plain(third)).toContain('and 2 more');
    expect(plain(third)).toContain('Came back and ordered');
    expect(plain(fourth)).toContain('Emptied the cart');
    expect(plain(screen.getByTestId('left-without-ordering'))).toContain('34 visits with 48,730.00 EGP left in the cart.');
  });

  it('a step typed in the address that is not one narrows nothing', async () => {
    open('stopped=opened');
    await screen.findAllByTestId('left-visit');
    expect(asked('/shop/stats/left')[0]).not.toHaveProperty('stopped');
  });

  it('nobody at the chosen step offers everyone, not "nobody left"', async () => {
    rows = [];
    open('stopped=details');
    await screen.findByText('Nobody stopped here');
    expect(screen.queryByText('Nobody left with something in the cart')).toBeNull();
    rows = leftVisits;
    fireEvent.click(screen.getByRole('button', { name: 'Show all of them' }));
    expect(await screen.findAllByTestId('left-visit')).toHaveLength(4);
    expect(nav.query).toBe('');
  });

  it('the next page asks the API, and pages of ten are what it is asked for', async () => {
    open();
    await screen.findAllByTestId('left-visit');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(asked('/shop/stats/left').at(-1)).toMatchObject({ page: 2, pageSize: 10 }));
    // Another page of the list is not another period: the figures are not asked for again.
    expect(asked('/shop/stats')).toHaveLength(1);
  });
});

describe('one visit', () => {
  it('opens with every step in words and its time, and closes', async () => {
    open();
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    const dialog = await screen.findByRole('dialog');
    const steps = (await within(dialog).findAllByTestId('story-step')).map(plain);
    expect(steps[0]).toContain('Opened LS2 FF800 Storm II full face helmet, matt black');
    expect(steps[0]).toContain('looked for 1 min 20 s');
    expect(steps[1]).toContain('Pressed “Add to cart”');
    expect(steps.some((s) => s.includes('Searched for “سماعة”: 2 products'))).toBe(true);
    expect(steps.some((s) => s.includes('Changed the quantity of B35 Bluetooth headset for helmets to 2'))).toBe(true);
    expect(steps.some((s) => s.includes('Could not go on. Missing or wrong: Mobile number, The place on the map'))).toBe(true);
    expect(steps.at(-1)).toContain('Was refused: Not enough pieces');
    expect(plain(dialog)).toContain('Lasted 7 min 35 s');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a visit whose steps were cleared after 180 days keeps its summary and says why', async () => {
    story = makeStory({ events: [] });
    open();
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    expect(await screen.findByText('The steps of a visit are kept for 180 days. Only its summary is left.')).toBeTruthy();
    expect(plain(screen.getByRole('dialog'))).toContain('Last in the cart');
  });

  it('one that did not load says so, and is asked for again', async () => {
    story = new Error('gone');
    open();
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTestId('load-error');
    story = makeStory();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect((await within(dialog).findAllByTestId('story-step')).length).toBeGreaterThan(5);
  });

  it('a button, a page and a refusal this office has no words for yet are shown as they are', async () => {
    const [e] = makeStory().events;
    story = makeStory({
      events: [
        { ...e, product: null, page: '/new-page' as never },
        { ...e, name: 'button', target: 'new_button' },
        { ...e, name: 'refused', target: 'NEW_CODE' },
        { ...e, name: 'add', product: DELETED, count: 1 },
      ],
    });
    open();
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    const steps = (await screen.findAllByTestId('story-step')).map(plain);
    expect(steps[0]).toContain('new-page');
    expect(steps[1]).toContain('new_button');
    expect(steps[2]).toContain('NEW_CODE');
    expect(steps[3]).toContain('Added to cart: A deleted product, 1 piece');
  });
});

describe('the lists', () => {
  const table = async (id: string) => within(await screen.findByTestId(id)).getAllByRole('row').slice(1).map(plain);

  it('products by name with counts first, a deleted one said to be deleted', async () => {
    open();
    const products = await table('stats-products');
    expect(products[0]).toBe('LS2 FF800 Storm II full face helmet, matt black821721%34%');
    expect(products[4]).toBe('A deleted product300%00%');
  });

  it('pages are named, a category by its own name; the rest wait behind one press', async () => {
    open();
    const pages = await table('stats-pages');
    expect(pages).toHaveLength(5);
    expect(pages[0]).toBe('Home page15613121 s38');
    expect(pages[2]).toContain('Category: Helmets');
    fireEvent.click(within(screen.getByTestId('stats-pages')).getByRole('button', { name: 'Show all 14' }));
    const all = await table('stats-pages');
    expect(all).toHaveLength(14);
    // A page nobody's time was measured on has none, not zero seconds.
    expect(all[13]).toBe('Another page11—1');
  });

  it('searches keep the order the API chose: nothing found first, though others were searched more', async () => {
    open();
    expect(await table('stats-searches')).toEqual(['chain oil9Nothing', 'جوانتي شتوي5Nothing', 'ls2146', 'سماعة112']);
  });

  it('one of many is not 0%, and nearly all is not 100%', async () => {
    stats = { ...fullStats, now: { ...fullStats.now, visits: 400 }, sources: [{ source: 'constructor', visits: 399, ordered: 0 }, { source: null, visits: 1, ordered: 1 }] };
    open();
    expect(await table('stats-sources')).toEqual(['constructor39999.8%00%', 'Straight to the store10.3%1100%']);
  });

  it('the hours: the busiest is said, and each one when pointed at', async () => {
    open();
    const line = await screen.findByTestId('hours-line');
    expect(plain(line)).toBe('Busiest: 8:00 PM, 23 visits');
    fireEvent.pointerEnter(screen.getByTestId('hour-3'));
    expect(plain(line)).toBe('3:00 AM: no visits');
  });
});

describe('own visits', () => {
  it('copies the link that stops this device, for the store of this office', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy the link' }));
    expect(writeText).toHaveBeenCalledWith('http://localhost:3002/en?count=off');
    expect(await screen.findByText('Link copied. Open it on each of your devices.')).toBeTruthy();
    writeText.mockRejectedValueOnce(new Error('refused'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy the link' }));
    expect(await screen.findByText('Could not copy. Select the link and copy it.')).toBeTruthy();
  });
});

describe('in Arabic', () => {
  it('everything is said, products by their Arabic name and by the other where there is none', async () => {
    rows = [makeVisit()];
    open('', 'ar');
    const products = plain(await screen.findByTestId('stats-products'));
    expect(products).toContain('خوذة LS2 FF800 ستورم 2 كاملة، أسود مطفي');
    expect(products).toContain('Summer gloves with knuckle guard');
    expect(plain(screen.getByTestId('step-cart'))).toBe('أضاف إلى السلة41 19%19 انتهت هنا');
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    const steps = (await screen.findAllByTestId('story-step')).map(plain);
    expect(steps.some((s) => s.includes('أضاف إلى السلة: سماعة بلوتوث B35 للخوذة، قطعة واحدة'))).toBe(true);
    expect(document.body.textContent).not.toMatch(/storeStats\.|[٠-٩]/);
  });
});

describe('where visits were', () => {
  const places = () => screen.findByTestId('stats-places');

  it('draws the cities it knows, lists them all with what is not known last, and names the countries', async () => {
    open();
    const card = await places();
    expect(within(card).getAllByTestId('map-dot')).toHaveLength(6);
    expect(plain(within(card).getByTestId('egypt-map'))).toContain('Cairo 84');
    expect(plain(card)).toContain('Saudi Arabia 4');
    expect(plain(card)).toContain('Not known 20');
    const table = within(card).getByTestId('stats-cities');
    expect(plain(table)).not.toContain('City not known');
    fireEvent.click(within(table).getByRole('button', { name: /8/ }));
    expect(plain(table)).toContain('Bilbeis');
    expect(plain(table)).toContain('City not known');
  });

  it('says it in Arabic, and keeps a name it has no Arabic for', async () => {
    open('', 'ar');
    const card = await places();
    expect(plain(card)).toContain('القاهرة');
    expect(plain(card)).toContain('المملكة العربية السعودية');
    expect(plain(card)).not.toContain('Cairo');
  });

  it('visits from before the city was kept say so, without a map', async () => {
    stats = { ...fullStats, countries: [{ country: null, visits: 214, carts: 41, ordered: 7 }], cities: [] };
    open();
    const card = await places();
    expect(plain(card)).toContain('No places in these days');
    expect(within(card).queryByTestId('egypt-map')).toBeNull();
  });

  it('visits only from abroad keep the map, empty', async () => {
    stats = { ...fullStats, countries: [{ country: 'SA', visits: 3, carts: 0, ordered: 0 }], cities: [] };
    open();
    const card = await places();
    expect(within(card).queryAllByTestId('map-dot')).toHaveLength(0);
    expect(plain(card)).toContain('No visit from Egypt');
  });

  it('stands beside each visit that left, and in its window', async () => {
    rows = [
      makeVisit(),
      makeVisit({ id: '10000000-0000-4000-8000-000000000011', country: 'SA', city: 'Riyadh' }),
      makeVisit({ id: '10000000-0000-4000-8000-000000000012', country: 'EG', city: null }),
      makeVisit({ id: '10000000-0000-4000-8000-000000000013', country: null, city: null }),
    ];
    open();
    await screen.findAllByTestId('left-visit');
    expect(screen.getAllByTestId('left-place').map(plain)).toEqual(['Cairo', 'Riyadh, Saudi Arabia', 'Egypt', 'Not known']);
    fireEvent.click(screen.getAllByTestId('left-visit')[0]);
    expect(plain(await screen.findByTestId('visit-story'))).toContain('CityCairo');
  });
});

describe('the guides among the pages', () => {
  it.each([
    ['en', 'Guide: How to choose a Bluetooth headset for your helmet', 'Guides', 'Page not found'],
    ['ar', 'دليل: كيف تختار سماعة بلوتوث لخوذتك', 'الأدلة', 'صفحة غير موجودة'],
  ] as const)('%s: each by its title, and a page that is not there by what it is', async (locale, ...names) => {
    open('', locale);
    const table = await screen.findByTestId('stats-pages');
    fireEvent.click(within(table).getByRole('button', { name: /14/ }));
    for (const name of names) expect(plain(table)).toContain(name);
  });

  it('is named in a visit too', async () => {
    story = makeStory({ events: [{ ...makeStory().events[0], product: null, page: '/guide', target: 'choose-helmet-headset' }] });
    open();
    fireEvent.click((await screen.findAllByTestId('left-visit'))[0]);
    expect(plain(await screen.findByTestId('story-step'))).toContain('Guide: How to choose a Bluetooth headset for your helmet');
  });
});
