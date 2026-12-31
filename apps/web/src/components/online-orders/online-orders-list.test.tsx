import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { filterShows, pickFilter } from '@/components/ui/list-filters.testing';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { OnlineOrdersList } from './online-orders-list';
import { useShopNeedsActionCount } from './use-shop-counts';
import { makeOrder } from './fixtures.test-util';

let search = '';
const replace = vi.fn((url: string) => {
  search = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
});
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace }),
  usePathname: () => '/en/online-orders',
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** What the API answers to GET /shop/orders, per call: the rows in the order it chose, and its meta. */
let rows: OfficeShopOrder[] = [];
let needsAction = 0;
/** GET /shop/orders/summary: today's online sales, or null for a server that refuses. */
let today: { todaySalesEgp: string; todaySalesCount: number } | null = null;
const get = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, unknown> }) => {
      get(url, opts?.params);
      if (url === '/shop/orders') {
        return Promise.resolve({
          data: {
            data: opts?.params?.pageSize === 1 ? rows.slice(0, 1) : rows,
            meta: {
              total: rows.length,
              totalPages: 1,
              page: 1,
              pageSize: 10,
              counts: { all: 24, toShip: 4, toCheck: 2, toConfirm: 3, shipped: 5 },
              needsAction,
            },
          },
        });
      }
      if (url === '/shop/orders/summary') {
        return today
          ? Promise.resolve({ data: { data: today } })
          : Promise.reject({ response: { status: 500, data: {} } });
      }
      if (url.startsWith('/shop/orders/'))
        return Promise.resolve({ data: { data: rows.find((r) => url.endsWith(r.id)) } });
      return Promise.reject({
        response: { status: 404, data: { error: { code: 'NOT_FOUND', params: { entity: 'route' } } } },
      });
    },
    post: vi.fn(),
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  search = '';
  replace.mockClear();
  vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, url) => replace(String(url)));
  get.mockReset();
  needsAction = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function wrap(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('the Online orders list', () => {
  it('asks the API for its default order (no status) and keeps the needs-action orders it puts first, marked', async () => {
    // As the API sends them: a proof to check and a call to make first, then newest.
    rows = [
      makeOrder({ id: id(1), number: 'SHOP-1', status: 'PAYMENT_SUBMITTED' }),
      makeOrder({ id: id(2), number: 'SHOP-2', status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD' }),
      makeOrder({ id: id(3), number: 'SHOP-3', status: 'SHIPPED' }),
      makeOrder({ id: id(4), number: 'SHOP-4', status: 'DELIVERED' }),
    ];
    render(wrap(<OnlineOrdersList />));
    expect(screen.getByTestId('online-order-cards-skeleton').children).toHaveLength(10);
    const shown = await screen.findAllByTestId('online-order-row');
    expect(screen.queryByTestId('online-order-cards-skeleton')).toBeNull();
    expect(shown.map((r) => r.textContent?.match(/SHOP-\d/)?.[0])).toEqual(['SHOP-1', 'SHOP-2', 'SHOP-3', 'SHOP-4']);
    expect(shown.map((r) => r.getAttribute('data-needs-action'))).toEqual(['true', 'true', null, null]);
    const listCall = get.mock.calls.find(([u, p]) => u === '/shop/orders' && p.pageSize !== 1)!;
    expect(listCall[1]).not.toHaveProperty('status');
  });

  it('a payment that came late is marked on its row, and read out with it', async () => {
    rows = [
      makeOrder({ id: id(1), number: 'SHOP-1', paidLate: true }),
      makeOrder({ id: id(2), number: 'SHOP-2' }),
      makeOrder({ id: id(3), number: 'SHOP-3', paidLate: true, status: 'EXPIRED' }),
    ];
    render(wrap(<OnlineOrdersList />));
    const shown = await screen.findAllByTestId('online-order-row');
    expect(shown.map((r) => within(r).queryByTestId('paid-late')?.textContent)).toEqual([
      en.onlineOrders.paidLate,
      undefined,
      undefined,
    ]);
    expect(document.getElementById(`order-summary-${id(1)}`)?.textContent).toContain(en.onlineOrders.paidLate);
    expect(document.getElementById(`order-summary-${id(2)}`)?.textContent).not.toContain(en.onlineOrders.paidLate);
  });

  const PAST = { delivered: 1, refused: 0, excused: 0, returned: 0, cancelled: 0, expired: 0, open: 0, noCash: false };

  it('a phone that turned a parcel away before is marked on its row, and read out with it', async () => {
    rows = [
      makeOrder({ id: id(1), number: 'SHOP-1', phonePast: { ...PAST, refused: 2 } }),
      makeOrder({ id: id(2), number: 'SHOP-2', phonePast: PAST }),
      makeOrder({ id: id(3), number: 'SHOP-3', phonePast: { ...PAST, delivered: 0 } }),
    ];
    render(wrap(<OnlineOrdersList />));
    const shown = await screen.findAllByTestId('online-order-row');
    expect(shown.map((r) => within(r).queryByTestId('phone-past-mark')?.textContent)).toEqual(['Refused before: 2', 'Other orders: 1', undefined]);
    expect(document.getElementById(`order-summary-${id(1)}`)?.textContent).toContain('Refused before: 2');
    expect(document.getElementById(`order-summary-${id(2)}`)?.textContent).not.toContain('Refused');
  });

  it("pressing a phone's past closes the order and lists all of that phone's, whatever the list was narrowed to", async () => {
    rows = [makeOrder({ id: id(1), number: 'SHOP-1', buyerPhone: '01055555555', phonePast: PAST })];
    search = `order=${id(1)}&status=toCheck&payment=INSTAPAY&period=today&page=2`;
    const { rerender } = render(wrap(<OnlineOrdersList />));
    fireEvent.click(await screen.findByTestId('phone-past'));
    expect(screen.queryByTestId('online-order-detail')).toBeNull();
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders?q=01055555555');
    rerender(wrap(<OnlineOrdersList />));
    await waitFor(() => expect(get.mock.calls.some(([u, p]) => u === '/shop/orders' && p.search === '01055555555' && p.page === 1)).toBe(true));
    const asked = get.mock.calls.find(([u, p]) => u === '/shop/orders' && p.search)![1];
    for (const narrowed of ['status', 'payment', 'period']) expect(asked).not.toHaveProperty(narrowed);
  });

  it('the To ship card requests both preparing statuses', async () => {
    rows = [];
    const { rerender } = render(wrap(<OnlineOrdersList />));
    fireEvent.click(await screen.findByRole('button', { name: /^To ship/, pressed: false }));
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders?status=toShip');
    rerender(wrap(<OnlineOrdersList />));
    await waitFor(() =>
      expect(
        get.mock.calls.some(([u, p]) => u === '/shop/orders' && p.status === 'PAID,CONFIRMED' && p.pageSize !== 1),
      ).toBe(true),
    );
  });

  it('the Shipped card has its count, asks for what is out with the courier, and pressing it again shows all', async () => {
    rows = [];
    const { rerender } = render(wrap(<OnlineOrdersList />));
    fireEvent.click(await screen.findByRole('button', { name: 'Shipped 5', pressed: false }));
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders?status=shipped');
    rerender(wrap(<OnlineOrdersList />));
    await waitFor(() =>
      expect(get.mock.calls.some(([u, p]) => u === '/shop/orders' && p.status === 'SHIPPED' && p.pageSize !== 1)).toBe(true),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Shipped 5', pressed: true }));
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders');
  });

  it('takes counts for every card from the list response without extra page requests', async () => {
    rows = [makeOrder()];
    render(wrap(<OnlineOrdersList />));
    expect(await screen.findByRole('button', { name: 'All orders 24', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Orders to confirm 3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Payments to check 2' })).toBeTruthy();
    expect(get.mock.calls.filter(([u]) => u === '/shop/orders')).toHaveLength(1);
  });

  it('combines payment, date and status on the server and clears all on page one', async () => {
    rows = [makeOrder()];
    search = 'page=2&status=toShip&period=yesterday&payment=COD&q=Ahmed';
    render(wrap(<OnlineOrdersList />));
    await screen.findByTestId('online-order-row');
    expect(get).toHaveBeenCalledWith(
      '/shop/orders',
      expect.objectContaining({
        page: 2,
        search: 'Ahmed',
        payment: 'COD',
        period: 'yesterday',
        status: 'PAID,CONFIRMED',
      }),
    );
    expect(document.querySelector('select')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders');
  });

  it('takes just the payment filter off without losing date or status', async () => {
    rows = [makeOrder()];
    search = 'status=toShip&period=today&payment=COD&page=2';
    render(wrap(<OnlineOrdersList />));
    await screen.findAllByTestId('online-order-row');
    expect(filterShows('online-orders-payment-filter')).toBe(en.codes.shopPaymentMethod.COD);
    await pickFilter('online-orders-payment-filter', en.common.any);
    expect(replace).toHaveBeenLastCalledWith('/en/online-orders?status=toShip&period=today');
  });

  it("today's online sales are the API's figure and count, and a dash when it cannot be read", async () => {
    rows = [];
    today = { todaySalesEgp: '1250.00', todaySalesCount: 3 };
    render(wrap(<OnlineOrdersList />));
    const strip = await screen.findByTestId('online-orders-summary');
    await waitFor(() => expect(strip.textContent).toContain('1,250'));
    expect(strip.textContent).toContain('3 orders became sales today');
    cleanup();
    today = null;
    render(wrap(<OnlineOrdersList />));
    const again = await screen.findByTestId('online-orders-summary');
    await waitFor(() => expect(again.textContent).toContain(en.onlineOrders.summary.todayUnavailable));
  });

  it("a notification's ?order= opens that order", async () => {
    rows = [makeOrder({ id: id(7), number: 'SHOP-7' })];
    search = `order=${id(7)}`;
    render(wrap(<OnlineOrdersList />));
    expect(await screen.findByTestId('online-order-detail')).toBeTruthy();
  });
});

function Badge({ enabled }: { enabled: boolean }) {
  return <span data-testid="badge">{useShopNeedsActionCount(enabled)}</span>;
}

describe("the sidebar's badge", () => {
  it("is the API's needs-action count, not the rows on a page", async () => {
    rows = [makeOrder()];
    needsAction = 5;
    render(wrap(<Badge enabled />));
    await waitFor(() => expect(screen.getByTestId('badge').textContent).toBe('5'));
  });

  it('asks nothing for a role that cannot see Online orders', async () => {
    needsAction = 5;
    render(wrap(<Badge enabled={false} />));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('badge').textContent).toBe('0');
    expect(get).not.toHaveBeenCalled();
  });

  it('marks each order with how its buyer came, in words too, and nothing on one that does not say', async () => {
    rows = [
      makeOrder({ id: id(1), number: 'SF-1000001', buyerKind: 'GOOGLE' }),
      makeOrder({ id: id(2), number: 'SF-1000002', buyerKind: 'APPLE' }),
      makeOrder({ id: id(3), number: 'SF-1000003', buyerKind: 'GUEST' }),
      makeOrder({ id: id(4), number: 'SF-1000004' }),
    ];
    render(wrap(<OnlineOrdersList />));
    const shown = await screen.findAllByTestId('online-order-row');
    expect(shown.map((r) => within(r).queryByTestId('kind-mark')?.textContent)).toEqual(['Google', 'Apple', 'Guest', undefined]);
    expect(shown[0].textContent).toContain('Signed in with Google');
  });
});
