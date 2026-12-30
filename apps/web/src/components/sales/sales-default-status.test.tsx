import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { filterShows } from '@/components/ui/list-filters.testing';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';

/**
 * Sales opens on partially paid orders and samples together (owner
 * 2026-12-30), 9 cards per page: with no `?status=` the list asks for both; a
 * status in the link, or `?status=ALL`, is respected.
 * The summary cards above the list stay all-time and unfiltered (2026-12-01).
 */

const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p@x.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
  useParams: () => ({ locale: 'en' }),
  usePathname: () => '/en/sales',
}));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children }: { children: unknown }) => children }));

const calls = vi.hoisted(() => ({ get: [] as { url: string; params?: Record<string, unknown> }[] }));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, unknown> }) => {
      calls.get.push({ url, params: opts?.params });
      return Promise.resolve({
        data: { data: [], meta: { nextCursor: null, page: 1, pageSize: 9, total: 0, totalPages: 0 } },
      });
    },
    post: () => new Promise(() => {}),
  },
}));

import SalesPage from '@/app/[locale]/sales/page';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  nav.query = '';
  nav.replace.mockReset();
  calls.get = [];
});
afterEach(cleanup);

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <SalesPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const asked = (url: string) => calls.get.filter((c) => c.url === url).map((c) => c.params?.status ?? '');
const orderCalls = () => calls.get.filter((c) => c.url === '/sales/orders');
const statusValue = () => filterShows('sales-status-filter');

const OPENS_ON = 'PARTIALLY_PAID,SAMPLES';

describe('Sales opens on Partially paid + samples (9 cards/page)', () => {
  it('with no status in the address, the list asks for both and pageSize 9, and Filters shows it', async () => {
    renderPage();
    await waitFor(() => expect(asked('/sales/orders')).toContain(OPENS_ON));
    expect(orderCalls()[0].params?.pageSize).toBe(9);
    // The summary cards ask with no filter at all.
    expect(asked('/analytics/top-orders').length).toBeGreaterThan(0);
    expect(asked('/analytics/top-orders')).toEqual(asked('/analytics/top-orders').map(() => ''));
    expect(statusValue()).toBe(en.sales.partiallyPaidAndSamples);
  });

  it('on ?status=ALL every order is asked for: no status sent, All chosen', async () => {
    nav.query = 'status=ALL';
    renderPage();
    await waitFor(() => expect(asked('/sales/orders').length).toBeGreaterThan(0));
    expect(asked('/sales/orders')).toEqual(asked('/sales/orders').map(() => ''));
    expect(statusValue()).toBe(en.sales.all);
  });

  it('a link with its own status keeps it for the list, and the cards stay all time', async () => {
    nav.query = 'status=PAID';
    renderPage();
    await waitFor(() => expect(asked('/sales/orders')).toContain('PAID'));
    expect(asked('/sales/orders')).not.toContain(OPENS_ON);
    await waitFor(() => expect(asked('/analytics/top-orders').length).toBeGreaterThan(0));
    expect(asked('/analytics/top-orders')).toEqual(asked('/analytics/top-orders').map(() => ''));
    expect(statusValue()).toBe(en.sales.paid);
  });

  it.each([
    ['PARTIALLY_PAID', en.sales.partiallyPaid],
    ['SAMPLES', en.sales.samplesFilter],
    ['CONFIRMED,PARTIALLY_PAID', en.sales.owing],
  ])('each of the others is still its own filter: %s', async (status, label) => {
    nav.query = `status=${status}`;
    renderPage();
    await waitFor(() => expect(asked('/sales/orders')).toContain(status));
    expect(asked('/sales/orders')).not.toContain(OPENS_ON);
    expect(statusValue()).toBe(label);
  });

  it('changing the filters changes the list request; the cards request and figures stay the same', async () => {
    renderPage();
    await waitFor(() => expect(asked('/sales/orders')).toContain(OPENS_ON));
    await waitFor(() => expect(asked('/analytics/top-orders').length).toBeGreaterThan(0));
    const cardCalls = () => calls.get.filter((c) => c.url === '/analytics/top-orders');
    const firstCards = cardCalls()[0];
    for (const q of ['status=PAID', 'status=ALL', 'status=PAID&search=zzz&customerId=c-1']) {
      cleanup();
      calls.get = [];
      nav.query = q;
      renderPage();
      await waitFor(() => expect(asked('/sales/orders').length).toBeGreaterThan(0));
      await waitFor(() => expect(cardCalls().length).toBeGreaterThan(0));
      expect(cardCalls().every((c) => c.params === undefined || Object.keys(c.params).length === 0)).toBe(true);
      expect(cardCalls()[0].params).toEqual(firstCards.params);
    }
    expect(asked('/sales/orders')).not.toContain(OPENS_ON);
  });
});
