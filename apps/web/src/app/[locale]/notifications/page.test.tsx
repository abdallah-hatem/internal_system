import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentProps } from 'react';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { dayGroup } from '@/lib/notification-days';
import { notificationGo, notificationHref } from '@/lib/notification-href';
import { kindOf } from '../../../../../api/src/common/notification-kinds';
import NotificationsPage from './page';

/** The inbox: filters, day headings, named links, several read at once (Notifications B, owner 2026-12-22). */

const nav = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/en/notifications',
}));
vi.mock('../../../i18n/navigation', () => ({
  Link: ({ onClick, ...rest }: ComponentProps<'a'>) => <a {...rest} onClick={(e) => { e.preventDefault(); onClick?.(e); }} />,
}));

interface Row { id: string; eventType: string; title: string; kind: string | null; readAt: string | null; createdAt: string; payloadJson?: Record<string, unknown> }
let rows: Row[] = [];
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/api', () => ({ api: { get, post } }));

const row = (id: string, eventType: string, minutesAgo: number, read = false, payloadJson?: Record<string, unknown>): Row => ({
  id, eventType, title: `News ${id}`, kind: kindOf(eventType), payloadJson,
  readAt: read ? new Date().toISOString() : null,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

beforeEach(() => {
  nav.query = '';
  rows = [
    row('a', 'SHOP_ORDER_PLACED', 0, false, { shopOrderId: 'o-1' }),
    row('b', 'LOW_STOCK_DETECTED', 0),
    row('c', 'PAYMENT_RECEIVED', 60 * 24 * 40, true),
    row('d', 'GENERAL', 60 * 24 * 41),
  ];
  get.mockReset().mockImplementation(async (_url: string, { params }: { params: Record<string, unknown> }) => {
    const unread = rows.filter((n) => !n.readAt).length;
    const data = rows.filter((n) => !params.show || (params.show === 'unread' ? !n.readAt : n.kind === params.show));
    return {
      data: {
        data,
        meta: {
          unreadCount: unread,
          ...(params.page ? { total: data.length, totalPages: 1, page: 1, counts: { all: rows.length, unread, money: 1, shop: 1, stock: 1, cycle: 0 } } : {}),
        },
      },
    };
  });
  post.mockReset().mockImplementation(async (url: string, body?: { ids: string[] }) => {
    const ids = body?.ids ?? (url.endsWith('read-all') ? rows.map((n) => n.id) : [url.split('/')[2]]);
    rows = rows.map((n) => (ids.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n));
    return { data: {} };
  });
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tree = (locale: 'en' | 'ar', client: QueryClient) => (
  <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
    <QueryClientProvider client={client}>
      <ToastProvider><NotificationsPage /></ToastProvider>
    </QueryClientProvider>
  </NextIntlClientProvider>
);
function open(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(tree(locale, client));
  return { again: () => view.rerender(tree(locale, client)) };
}
const shown = async () => {
  await waitFor(() => expect(screen.getAllByTestId('notification-row').length).toBeGreaterThan(0));
  return screen.getAllByTestId('notification-row');
};
const rowOf = (id: string) => screen.getByText(`News ${id}`).closest('li')!;
const filter = (v: string) => screen.getByTestId('notification-filters').querySelector<HTMLButtonElement>(`[data-value="${v}"]`)!;
const w = en.notificationInbox;

describe('the inbox', () => {
  it('rows sit under their day, newest day first, and a day with nothing has no heading', async () => {
    open();
    await shown();
    expect([...document.querySelectorAll('[data-group]')].map((g) => g.getAttribute('data-group'))).toEqual(['today', 'earlier']);
    expect(screen.queryByText(w.groups.yesterday)).toBeNull();
  });

  it('each row names where it opens; one with nowhere to go is not a link', async () => {
    open();
    await shown();
    const link = within(rowOf('a')).getByRole('link', { name: w.go.onlineOrder });
    expect(link.getAttribute('href')).toBe('/online-orders?order=o-1');
    expect(within(rowOf('d')).queryByRole('link')).toBeNull();
    expect(within(rowOf('d')).getByText(w.forInformation)).toBeTruthy();
  });

  it('opening an unread one marks it read; opening a read one asks nothing', async () => {
    open();
    await shown();
    fireEvent.click(within(rowOf('c')).getByRole('link'));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(rowOf('b')).getByRole('link'));
    await waitFor(() => expect(rowOf('b').hasAttribute('data-unread')).toBe(false));
    expect(post.mock.calls).toEqual([['/notifications/b/read']]);
  });

  it('two ticked are read together, the rest left alone', async () => {
    open();
    await shown();
    expect(within(rowOf('c')).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(rowOf('a')).getByRole('checkbox'));
    fireEvent.click(within(rowOf('d')).getByRole('checkbox'));
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: w.markSelected }));
    await waitFor(() => expect(rowOf('a').hasAttribute('data-unread')).toBe(false));
    expect(post.mock.calls).toEqual([['/notifications/read', { ids: ['a', 'd'] }]]);
    expect(rowOf('b').hasAttribute('data-unread')).toBe(true);
    expect(screen.queryByRole('button', { name: w.markSelected })).toBeNull();
  });

  it('the tick above takes every unread one here, never a read one, and gives them back', async () => {
    open();
    await shown();
    const all = within(screen.getByTestId('notification-select')).getByRole('checkbox');
    fireEvent.click(all);
    expect(screen.getByText('3 selected')).toBeTruthy();
    fireEvent.click(all);
    expect(screen.queryByRole('button', { name: w.markSelected })).toBeNull();
  });

  it('a ticked one read on its own is no longer counted, so nothing unseen is sent', async () => {
    open();
    await shown();
    fireEvent.click(within(rowOf('a')).getByRole('checkbox'));
    fireEvent.click(within(rowOf('b')).getByRole('checkbox'));
    fireEvent.click(within(rowOf('a')).getByRole('button', { name: en.notifications.markRead }));
    await waitFor(() => expect(screen.getByText('1 selected')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: w.markSelected }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/notifications/read', { ids: ['b'] }));
  });

  it('marking fails: it says so and the ticks stay', async () => {
    open();
    await shown();
    post.mockRejectedValueOnce({});
    fireEvent.click(within(rowOf('a')).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: w.markSelected }));
    expect(await screen.findByText(w.markFailed)).toBeTruthy();
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  it('filters: counts from the API, the choice in the address, and that is what is asked for', async () => {
    const page = open();
    await shown();
    expect(filter('all').textContent).toBe('All4');
    expect(filter('unread').textContent).toBe('Unread3');
    expect(filter('cycle').textContent).toBe('Cycles0');
    expect(filter('all').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(filter('stock'));
    expect(vi.mocked(window.history.replaceState).mock.calls.at(-1)![2]).toBe('/en/notifications?show=stock');
    nav.query = 'show=stock';
    page.again();
    await waitFor(() => expect(screen.getAllByTestId('notification-row')).toHaveLength(1));
    expect(get.mock.calls.at(-1)![1].params).toMatchObject({ show: 'stock', page: 1 });
    expect(filter('stock').getAttribute('aria-pressed')).toBe('true');
  });

  it('a filter the page does not have, typed in the address, is All and is not sent', async () => {
    nav.query = 'show=gossip';
    open();
    expect(await shown()).toHaveLength(4);
    expect(filter('all').getAttribute('aria-pressed')).toBe('true');
    for (const [, { params }] of get.mock.calls) expect(params).not.toHaveProperty('show');
  });

  it('nothing unread is good news; an empty kind says so; both lead back to everything', async () => {
    rows = rows.map((n) => ({ ...n, readAt: 'x' }));
    nav.query = 'show=unread';
    open();
    expect(await screen.findByText(w.allRead)).toBeTruthy();
    expect(screen.getByRole('button', { name: w.showAll })).toBeTruthy();
    expect(screen.queryByTestId('notification-select')).toBeNull();
    cleanup();
    nav.query = 'show=cycle';
    open();
    expect(await screen.findByText(w.noneOfKind)).toBeTruthy();
  });

  it('a list that fails to load says so, never "No notifications"', async () => {
    get.mockRejectedValue({});
    open();
    expect(await screen.findByText(w.loadFailed)).toBeTruthy();
    expect(screen.queryByText(en.notifications.noNotifications)).toBeNull();
  });

  it('in Arabic: the filters, headings and links are Arabic', async () => {
    open('ar');
    await shown();
    expect(filter('money').textContent).toBe(`${ar.notificationInbox.show.money}1`);
    expect(screen.getByText(ar.notificationInbox.groups.today)).toBeTruthy();
    expect(within(rowOf('b')).getByRole('link').textContent).toBe(ar.notificationInbox.go.inventory);
  });
});

describe('dayGroup — by Cairo’s calendar', () => {
  const now = new Date('2026-12-22T08:00:00Z'); // 10:00 in Cairo
  it.each([
    ['2026-12-22T07:59:00Z', 'today'],
    ['2026-12-21T22:01:00Z', 'today'], // 00:01 in Cairo, though UTC says the 21st
    ['2026-12-21T21:59:00Z', 'yesterday'], // ten hours ago, and yesterday
    ['2026-12-20T21:59:00Z', 'week'],
    ['2026-12-16T10:00:00Z', 'week'],
    ['2026-12-15T10:00:00Z', 'earlier'],
    ['2026-12-23T10:00:00Z', 'today'], // a clock ahead of ours
  ])('%s is %s', (at, group) => expect(dayGroup(at, now)).toBe(group));
});

describe('notificationGo — every link has its own words', () => {
  it.each([
    ['SHOP_ORDER_PLACED', { shopOrderId: '1' }, 'onlineOrder'], ['SHOP_ORDER_PLACED', {}, 'onlineOrders'],
    ['SALE_CONFIRMED', { orderId: '1' }, 'sale'], ['SALE_CREATED', {}, 'sales'], ['PAYMENT_OVERDUE', {}, 'contracts'],
    ['PAYMENT_RECEIVED', {}, 'payments'], ['LOW_STOCK_DETECTED', {}, 'inventory'], ['LOW_STOCK', { productId: '1' }, 'product'],
    ['CYCLE_CREATED', { cycleId: '1' }, 'cycle'], ['CYCLE_CREATED', {}, 'cycles'], ['SHOP_SIGNED_UP', {}, 'customers'],
    ['LENDER_OVERDUE', {}, 'lenders'], ['WEBSITE_INQUIRY_RECEIVED', {}, 'website'], ['SETTLEMENT_PAID', {}, 'settlements'],
    ['ORDER_REQUEST_SUBMITTED', {}, 'requests'], ['SHIPMENT_CREATED', {}, 'cycles'],
  ] as const)('%s %o: %s', (eventType, payloadJson, go) => {
    expect(notificationGo(notificationHref({ eventType, payloadJson }, true)!)).toBe(go);
    expect(ar.notificationInbox.go[go]).toBeTruthy();
  });
});
