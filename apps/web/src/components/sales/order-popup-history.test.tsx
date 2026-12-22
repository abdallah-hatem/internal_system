import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';

/**
 * The sale order popup reached the way a partner reaches it — the Sales list,
 * a click on the order — with its Adjust price action and its History tab
 * (BUSINESS_LOGIC §4, owner 2026-10-22).
 */

const role = vi.hoisted(() => ({ value: 'CORE_PARTNER' }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p@x.z', role: role.value }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ locale: 'en' }),
  usePathname: () => '/en/sales',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const data = vi.hoisted(() => ({
  orders: [] as unknown[],
  detail: {} as Record<string, unknown>,
  history: {} as Record<string, unknown>,
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      // A list asks for a page and is told the total (server-side lists, 2026-10-25).
      const page = (rows: unknown[]) =>
        Promise.resolve({
          data: { data: rows, meta: { nextCursor: null, page: 1, pageSize: 10, total: rows.length, totalPages: 1 } },
        });
      if (url === '/sales/orders') return page(data.orders);
      const h = url.match(/^\/sales\/orders\/([^/]+)\/history$/);
      if (h) return Promise.resolve({ data: { data: data.history[h[1]] } });
      const m = url.match(/^\/sales\/orders\/([^/]+)$/);
      if (m) return Promise.resolve({ data: { data: data.detail[m[1]] } });
      return page([]);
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

const order = (id: string, orderNo: string, status: string, outstanding: string) => ({
  id,
  orderNo,
  customerId: 'c-1',
  customer: { displayName: 'Koshary' },
  channel: 'B2B',
  status,
  total: '3750.00',
  outstanding,
  currency: 'EGP',
  version: 1,
  createdAt: '2026-10-01T09:00:00.000Z',
  orderedAt: '2026-10-01T09:00:00.000Z',
  items: [
    {
      id: `${id}-i`,
      productId: 'p-1',
      product: { name: 'Q58', sku: 'Q58' },
      quantity: '3',
      unitPrice: '1250',
      discount: '0',
      lineTotal: '3750',
      allocations: [],
    },
  ],
  paymentAllocations: [],
  contractPlan: null,
  samples: null,
});
const history = (id: string, orderNo: string, owes: string) => ({
  orderId: id,
  orderNo,
  status: 'CONFIRMED',
  events: [
    { kind: 'CREATED', date: '2026-10-01', at: '2026-10-01T09:00:00.000Z', by: 'Abdallah', reference: orderNo, amount: '3750.00', effect: '0.00', owes: '0.00' },
    { kind: 'CONFIRMED', date: '2026-10-01', at: '2026-10-01T09:00:00.001Z', by: 'Abdallah', reference: orderNo, amount: '3750.00', effect: '3750.00', owes },
  ],
  products: [
    { saleItemId: `${id}-i`, product: 'Q58', productAr: null, startedWith: '3', returned: '0', holds: '3', soldAt: '1250.00', priceNow: '1250.00' },
  ],
  owes,
  replayedOwes: owes,
});

beforeEach(() => {
  role.value = 'CORE_PARTNER';
  const confirmed = order('o-1', 'ORD-2026-00002', 'CONFIRMED', '3750.00');
  const draft = order('o-2', 'ORD-2026-00003', 'DRAFT', '0.00');
  data.orders = [confirmed, draft];
  data.detail = { 'o-1': confirmed, 'o-2': draft };
  data.history = { 'o-1': history('o-1', 'ORD-2026-00002', '3750.00'), 'o-2': history('o-2', 'ORD-2026-00003', '0.00') };
});
afterEach(cleanup);

function renderPage(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{<SalesPage />}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

async function openOrder(orderNo: string) {
  const table = await screen.findByTestId('sales-table');
  fireEvent.click(table.querySelector<HTMLElement>(`[data-testid="sale-row"][data-order-no="${orderNo}"]`)!);
}

/** The actions beyond the bar's two. */
async function openMore() {
  fireEvent.click(await screen.findByTestId('order-more'));
}
/** Open an item on its stock and cost. */
async function openItem(name = 'Q58') {
  fireEvent.click(await screen.findByRole('button', { name }));
}

describe('the sale order popup', () => {
  it('a confirmed sale offers Adjust price, which opens the popup on its lines', async () => {
    renderPage();
    await openOrder('ORD-2026-00002');
    await openMore();
    fireEvent.click(await screen.findByTestId('order-adjust-price'));
    const dialog = await screen.findByTestId('adjust-price-dialog');
    expect(dialog.textContent).toContain('ORD-2026-00002');
    expect(await within(dialog).findByRole('combobox')).toBeTruthy();
  });

  it('a draft does not offer it', async () => {
    renderPage();
    await openOrder('ORD-2026-00003');
    await screen.findByRole('button', { name: en.sales.confirm });
    await openMore();
    expect(await screen.findByRole('button', { name: en.sales.cancel })).toBeTruthy();
    expect(screen.queryByTestId('order-adjust-price')).toBeNull();
  });

  it('what happened sits beside the items, ending on what the order owes; the next order shows its own', async () => {
    renderPage();
    await openOrder('ORD-2026-00002');
    const timeline = await screen.findByTestId('order-history');
    expect(within(timeline).getByTestId('history-owes').textContent).toContain('3,750.00');
    expect(within(timeline).getAllByText(en.sales.history.kinds.CONFIRMED).length).toBeGreaterThan(0);
    await openItem();
    expect(screen.getByTestId('order-item-open')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: en.common.close }));
    await openOrder('ORD-2026-00003');
    // A draft has nothing to add up to: it says so instead of two zeros.
    expect(await screen.findByText(en.sales.noPaymentsDraftHint)).toBeTruthy();
    expect(screen.queryByTestId('history-totals')).toBeNull();
    // And nothing left open from the order before.
    expect(screen.queryByTestId('order-item-open')).toBeNull();
  });

  it('an allocation names its batch by cycle and check-in day, not by a raw id (known bug, 2026-10-27)', async () => {
    const confirmed = order('o-1', 'ORD-2026-00002', 'CONFIRMED', '3750.00');
    confirmed.items[0].allocations = [
      {
        id: 'al-1',
        inventoryBatchId: '7f3c9a12-0000-4000-8000-000000000001',
        qty: 3,
        unitCostEgp: '117.30',
        inventoryBatch: { createdAt: '2026-09-09T10:00:00.000Z', cycle: { code: 'CYC-2026-0001' } },
      },
    ] as never[];
    data.detail['o-1'] = confirmed;
    renderPage();
    await openOrder('ORD-2026-00002');
    await openItem();
    const batch = await screen.findByTestId('allocation-batch');
    expect(batch.textContent).toContain('CYC-2026-0001');
    expect(batch.textContent).toContain('checked in');
    expect(screen.queryByText(/#7f3c9a12/)).toBeNull();
  });

  it('the batch line may wrap inside its column, so it never runs over the COGS beside it (UI audit H1)', async () => {
    const confirmed = order('o-1', 'ORD-2026-00002', 'CONFIRMED', '3750.00');
    confirmed.items[0].allocations = [
      {
        id: 'al-1',
        inventoryBatchId: '7f3c9a12-0000-4000-8000-000000000001',
        qty: 3,
        unitCostEgp: '117.30',
        cogsEgp: '351.90',
        inventoryBatch: { createdAt: '2026-09-09T10:00:00.000Z', cycle: { code: 'CYC-H26-03' } },
      },
    ] as never[];
    data.detail['o-1'] = confirmed;
    renderPage();
    await openOrder('ORD-2026-00002');
    await openItem();
    const batch = await screen.findByTestId('allocation-batch');
    // Nothing between the batch line and its row holds it on one line…
    const card = screen.getByTestId('allocation-row');
    for (let el: HTMLElement | null = batch; el && el !== card; el = el.parentElement) {
      expect(el.className).not.toMatch(/whitespace-nowrap|\btruncate\b/);
    }
    // …but the cycle code itself stays whole, and so does the cost.
    expect(within(batch).getByText('CYC-H26-03').className).toContain('whitespace-nowrap');
    expect(screen.getByTestId('allocation-unit-cost').className).toContain('whitespace-nowrap');
  });

  // Re-check H1 (2026-11-06): beside the COGS the text column was ~60px at 320,
  // so names were cut to 4-5 letters and break-words split "استُلمت" mid-word.
  it.each(['en', 'ar'] as const)(
    'on a phone the COGS sits under the product and batch line, which get the full width (re-check H1, %s)',
    async (locale) => {
      const confirmed = order('o-1', 'ORD-2026-00002', 'CONFIRMED', '3750.00');
      confirmed.items[0].allocations = [
        {
          id: 'al-1',
          inventoryBatchId: '7f3c9a12-0000-4000-8000-000000000001',
          qty: 3,
          unitCostEgp: '2658.21',
          cogsEgp: '7974.63',
          inventoryBatch: { createdAt: '2026-09-04T10:00:00.000Z', cycle: { code: 'CYC-H26-03' } },
        },
      ] as never[];
      data.detail['o-1'] = confirmed;
      renderPage(locale);
      await openOrder('ORD-2026-00002');
      await openItem();
      const row = await screen.findByTestId('allocation-row');
      const rowClasses = row.className.split(/\s+/);
      // Stacked on a phone, one row again from sm up.
      expect(rowClasses).toContain('flex-col');
      expect(rowClasses).toEqual(expect.arrayContaining(['sm:flex-row', 'sm:items-center', 'sm:justify-between']));
      expect(rowClasses).not.toContain('flex-row');
      // The COGS is the row's second line, not a column beside the text.
      const cogs = within(row).getByTestId('allocation-cogs');
      expect(cogs.parentElement).toBe(row);
      expect(cogs.textContent).toContain('7,974.63');
      expect(cogs.contains(screen.getByTestId('allocation-batch'))).toBe(false);
      expect(cogs.className.split(/\s+/)).not.toContain('shrink-0');
      expect(cogs.className.split(/\s+/)).toContain('sm:shrink-0');
      // No class between the batch text and its row breaks a word in two.
      for (let el: HTMLElement | null = screen.getByTestId('allocation-batch'); el && el !== row; el = el.parentElement) {
        expect(el.className).not.toMatch(/break-words|break-all|wrap-break-word|wrap-anywhere/);
      }
      if (locale === 'ar') expect(screen.getByTestId('allocation-batch').textContent).toContain('استُلمت');
    },
  );

  it('in Arabic the sections and the actions are Arabic', async () => {
    renderPage('ar');
    await openOrder('ORD-2026-00002');
    expect(await screen.findByText(ar.sales.details.happened)).toBeTruthy();
    fireEvent.click(await screen.findByTestId('order-more'));
    expect((await screen.findByTestId('order-adjust-price')).textContent).toContain('تعديل السعر');
  });
});
