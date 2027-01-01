import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import CycleDetailsPage from '@/app/[locale]/cycles/[cycleId]/details/page';

/*
 * The Missing card on a cycle's Overview (BUSINESS_LOGIC §1, owner 2027-01-01:
 * "missing card should be in the overview as well"): the same card as the
 * Shipment tab, with what can be said about the pieces.
 */

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER',
  status: 'SELLING',
  missing: [] as object[],
  /** How the shipment answers: at once, when `arrive` is called, or never well. */
  shipment: 'now' as 'now' | 'held' | 'failed',
  arrive: () => {},
  posted: [] as unknown[],
  search: '',
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p1@sf.com', role: state.role }, isLoading: false }),
}));
vi.mock('next/navigation', async () => {
  const { useAddress } = await import('@/test/address');
  return {
    useParams: () => ({ cycleId: 'c-1', locale: 'en' }),
    useRouter: () => ({ push: () => {}, replace: () => {} }),
    usePathname: () => '/en/cycles/c-1/details',
    useSearchParams: () => useAddress(state.search),
  };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/ui/quick-create', () => ({
  FieldWithQuickCreate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const line = { purchaseOrderItemId: 'poi-1', entered: 50, atOrigin: 0, delivered: 49, lost: 0, onTheWay: 1, received: 49, waiting: 0 };
const shipment = () => ({
  cycleId: 'c-1',
  code: 'CYC-2026-0007',
  status: state.status,
  accounted: false,
  totals: { ordered: 50, received: 49, lost: 0, onTheWay: 1, waiting: 0 },
  lines: [{ purchaseOrderItemId: 'poi-1', productId: 'prd-1', productName: 'Q08 headset', productNameAr: 'سماعة Q08', ordered: 50 }],
  legs: [
    {
      legId: 'leg-1', sequence: 1, isLast: true, status: 'PARTLY_ARRIVED', arrivedOn: '2026-12-02',
      entered: 50, delivered: 49, lost: 0, onTheWay: 1, received: 49, waiting: 0,
      origin: 'Dubai, UAE', destination: 'Cairo, Egypt', lines: [line], deliveries: [],
    },
  ],
  missing: state.missing,
  missingRiskEgp: state.missing.length > 0 ? '868.91' : '0.00',
});

const answers: Record<string, () => unknown> = {
  '/cycles/c-1': () => ({
    id: 'c-1', code: 'CYC-2026-0007', originType: 'UAE_DIRECT', status: state.status, currency: 'AED', startedOn: '2026-10-10',
    participants: [], purchaseOrders: [], inventoryBatches: [], remainder: null, settlements: [],
  }),
  '/cycles/c-1/transfers': () => ({ out: [], in: [] }),
  '/cycles/c-1/damages': () => ({ damages: [], locked: false }),
  '/cycles/c-1/financing': () => ({ financings: [] }),
  '/analytics/cycle-profitability': () => [
    { cycleCode: 'CYC-2026-0007', profit: 120000, totalRevenue: 600000, totalCost: 480000, lossesEgp: 0, expensesEgp: 0, roiPct: 25 },
  ],
};
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/c-1/shipment') {
        if (state.shipment === 'failed') return Promise.reject(new Error('down'));
        const body = { data: { data: shipment() } };
        if (state.shipment === 'held') return new Promise((resolve) => (state.arrive = () => resolve(body)));
        return Promise.resolve(body);
      }
      return Promise.resolve({ data: { data: answers[url]?.() ?? [] } });
    },
    post: (url: string, body: unknown) => {
      state.posted.push([url, body]);
      return Promise.resolve({ data: {} });
    },
  },
}));

const gone = (over: object = {}) => ({
  id: 'm1', legId: 'leg-1', purchaseOrderItemId: 'poi-1', qty: 1, holder: 'SHIPPING_PROVIDER', missingSince: '2026-12-02',
  note: 'With customs', remindEveryDays: 14, costEgp: '868.91', paidEgp: null, leftEgp: '868.91', ...over,
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  Object.assign(state, { role: 'CORE_PARTNER', status: 'SELLING', missing: [gone()], shipment: 'now', posted: [], search: '' });
});
afterEach(cleanup);

const show = (locale: 'en' | 'ar' = 'en') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <CycleDetailsPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

describe('what is missing, on the Overview of its cycle', () => {
  it('shows the product, the note and the cost at risk, above the profit', async () => {
    show();
    const card = await screen.findByTestId('missing-card');
    expect(screen.getByTestId('tab-overview').getAttribute('aria-selected')).toBe('true');
    expect(card.textContent).toContain('Q08 headset');
    expect(card.textContent).toContain('With customs');
    expect(within(card).getByTestId('missing-risk').textContent).toContain('868.91');
    const profit = screen.getByTestId('cycle-profit-card');
    expect(card.compareDocumentPosition(profit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('can be answered there: the same question opens, about that product', async () => {
    show();
    fireEvent.click(await screen.findByTestId('missing-what'));
    expect((await screen.findByRole('dialog')).textContent).toContain('Q08 headset');
  });

  it('is one card on each tab, never two at once', async () => {
    show();
    await screen.findByTestId('missing-card');
    expect(screen.getAllByTestId('missing-card')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('tab-shipment'));
    await screen.findByTestId('shipment-panel');
    expect(screen.getAllByTestId('missing-card')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('tab-stock'));
    await waitFor(() => expect(screen.queryByTestId('missing-card')).toBeNull());
  });

  it('is not there when nothing is missing', async () => {
    state.missing = [];
    show();
    await screen.findByTestId('cycle-profit-card');
    expect(screen.queryByTestId('missing-card')).toBeNull();
  });

  it('offers an investor nothing the server would refuse', async () => {
    state.role = 'TEMP_INVESTOR';
    show();
    const card = await screen.findByTestId('missing-card');
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
  });

  it('takes no answer on a cycle being settled, unless part of it was already paid', async () => {
    state.status = 'SETTLEMENT';
    show();
    expect(within(await screen.findByTestId('missing-card')).queryAllByRole('button')).toHaveLength(0);
    cleanup();
    state.missing = [gone({ paidEgp: '300.00', leftEgp: '568.91' })];
    show();
    expect(within(await screen.findByTestId('missing-card')).getByTestId('missing-what')).toBeTruthy();
  });

  it('the Arabic page names the product in Arabic', async () => {
    show('ar');
    expect((await screen.findByTestId('missing-card')).textContent).toContain('سماعة Q08');
  });

  it('the profit waits for the shipment, so the card never lands on top of it', async () => {
    state.shipment = 'held';
    show();
    await screen.findByTestId('cycle-kpi-grid');
    expect(screen.queryByTestId('cycle-profit-card')).toBeNull();
    await act(async () => state.arrive());
    await screen.findByTestId('cycle-profit-card');
    expect(screen.getByTestId('missing-card')).toBeTruthy();
  });

  it('a shipment that cannot be read does not hide the profit', async () => {
    state.shipment = 'failed';
    show();
    await screen.findByTestId('cycle-profit-card');
    expect(screen.queryByTestId('missing-card')).toBeNull();
  });
});
