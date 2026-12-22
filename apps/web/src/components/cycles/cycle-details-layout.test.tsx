import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { address } from '@/test/address';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import CycleDetailsPage from '@/app/[locale]/cycles/[cycleId]/details/page';

const state = vi.hoisted(() => ({
  originType: 'CHINA' as 'CHINA' | 'UAE_DIRECT',
  status: 'SELLING',
  child: false,
  hasRemainder: false,
  waitingQty: 48,
  search: '',
  pushes: [] as string[],
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p1@sf.com', role: 'CORE_PARTNER' }, isLoading: false }),
}));

vi.mock('next/navigation', async () => {
  const { useAddress } = await import('@/test/address');
  return {
  useParams: () => ({ cycleId: state.child ? 'rem-1' : 'c-1', locale: 'en' }),
  useRouter: () => ({ push: (to: string) => state.pushes.push(to), replace: (to: string) => state.pushes.push(to) }),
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

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/rem-1') return Promise.resolve({ data: { data: {
        id: 'rem-1', kind: 'REMAINDER', code: 'CYC-2026-0007 · R', status: 'SELLING',
        parent: { id: 'c-1', code: 'CYC-2026-0007' }, inventoryBatches: [],
      } } });
      if (url === '/cycles/c-1') {
        return Promise.resolve({
          data: {
            data: {
              id: 'c-1',
              code: 'CYC-2026-0007',
              originType: state.originType,
              status: state.status,
              currency: 'CNY',
              startedOn: '2026-08-10',
              participants: [{ id: 'p-1', participantType: 'CORE_PARTNER', contributionAmount: '500000' }],
              purchaseOrders: [
                {
                  id: 'po-1',
                  reference: 'PO-2026-0021',
                  supplier: { name: 'Taizhou Parts' },
                  orderedOn: '2026-08-10',
                  currency: 'CNY',
                  fxRateToEgp: '6.8812',
                  status: 'CONFIRMED',
                  items: [{ id: 'poi-1' }],
                },
              ],
              inventoryBatches: [
                {
                  id: 'b-1',
                  productId: 'prd-1',
                  receivedQty: '200',
                  remainingQty: '120',
                  landedUnitCostEgp: '150',
                  verificationStatus: 'VERIFIED',
                  product: { name: 'Q58 Max Headset' },
                },
              ],
              remainder: state.hasRemainder
                ? { id: 'rem-1', code: 'CYC-2026-0007-R', state: 'OPEN', status: 'SELLING' }
                : null,
              settlements: [],
            },
          },
        });
      }
      if (url === '/cycles/c-1/shipment') {
        return Promise.resolve({
          data: {
            data: {
              cycleId: 'c-1',
              code: 'CYC-2026-0007',
              status: state.status,
              accounted: true,
              totals: { ordered: 248, received: 200, lost: 0, onTheWay: 0, waiting: state.waitingQty },
              lines: [
                { purchaseOrderItemId: 'poi-1', productId: 'prd-1', productName: 'Q58 Max Headset', ordered: 248 },
              ],
              legs: state.originType === 'CHINA'
                ? [
                    {
                      legId: 'leg-1',
                      sequence: 1,
                      isLast: false,
                      status: 'ARRIVED',
                      arrivedOn: '2026-09-10',
                      entered: 248,
                      delivered: 248,
                      lost: 0,
                      onTheWay: 0,
                      received: null,
                      waiting: null,
                      origin: 'Guangzhou, China',
                      destination: 'Dubai, UAE',
                      lines: [
                        {
                          purchaseOrderItemId: 'poi-1',
                          entered: 248,
                          atOrigin: 0,
                          delivered: 248,
                          lost: 0,
                          onTheWay: 0,
                          received: null,
                          waiting: null,
                        },
                      ],
                      deliveries: [],
                    },
                    {
                      legId: 'leg-2',
                      sequence: 2,
                      isLast: true,
                      status: state.waitingQty > 0 ? 'PARTLY_ARRIVED' : 'ARRIVED',
                      arrivedOn: '2026-10-01',
                      entered: 248,
                      delivered: 200 + state.waitingQty,
                      lost: 0,
                      onTheWay: 0,
                      received: 200,
                      waiting: state.waitingQty,
                      origin: 'Dubai, UAE',
                      destination: 'Cairo, Egypt',
                      lines: [
                        {
                          purchaseOrderItemId: 'poi-1',
                          entered: 248,
                          atOrigin: 0,
                          delivered: 200 + state.waitingQty,
                          lost: 0,
                          onTheWay: 0,
                          received: 200,
                          waiting: state.waitingQty,
                        },
                      ],
                      deliveries: [],
                    },
                  ]
                : [
                    {
                      legId: 'leg-1',
                      sequence: 1,
                      isLast: true,
                      status: state.waitingQty > 0 ? 'PARTLY_ARRIVED' : 'ARRIVED',
                      arrivedOn: '2026-10-01',
                      entered: 248,
                      delivered: 200 + state.waitingQty,
                      lost: 0,
                      onTheWay: 0,
                      received: 200,
                      waiting: state.waitingQty,
                      origin: 'Dubai, UAE',
                      destination: 'Cairo, Egypt',
                      lines: [
                        {
                          purchaseOrderItemId: 'poi-1',
                          entered: 248,
                          atOrigin: 0,
                          delivered: 200 + state.waitingQty,
                          lost: 0,
                          onTheWay: 0,
                          received: 200,
                          waiting: state.waitingQty,
                        },
                      ],
                      deliveries: [],
                    },
                  ],
            },
          },
        });
      }
      if (url === '/cycles/c-1/transfers') {
        return Promise.resolve({ data: { data: { out: [], in: [] } } });
      }
      if (url === '/cycles/c-1/damages') {
        return Promise.resolve({ data: { data: { damages: [], locked: false } } });
      }
      if (url === '/analytics/cycle-profitability') {
        return Promise.resolve({
          data: {
            data: [
              {
                cycleCode: 'CYC-2026-0007',
                profit: 120000,
                totalRevenue: 600000,
                totalCost: 460000,
                lossesEgp: 0,
                expensesEgp: 20000,
                roiPct: 26.1,
              },
            ],
          },
        });
      }
      if (url === '/costing/cycles/c-1/landed-cost') {
        return Promise.resolve({
          data: {
            totals: {
              landedEgp: 520000,
              cycleCostEgp: 520000,
              transferredInEgp: 0,
              carriedInEgp: 0,
              lenderFinancedEgp: 0,
              profitBasis: 'CONTRIBUTIONS',
            },
          },
        });
      }
      if (url === '/cycles/c-1/financing') {
        return Promise.resolve({ data: { data: { financings: [] } } });
      }
      if (url === '/cycles/c-1/timeline') {
        return Promise.resolve({
          data: {
            data: {
              cycleId: 'c-1',
              code: 'CYC-2026-0007',
              summary: { from: '2026-08-10', to: '2026-10-05', days: 56, until: 'SELLING' },
              today: '2026-12-18',
              steps: [
                { key: 'ordered', kind: 'ORDERED', state: 'DONE', day: '2026-08-10', leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: null, since: null, soFar: null, flag: null, recorded: true },
                { key: 'received', kind: 'RECEIVED', state: 'DONE', day: '2026-10-01', leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: 'ONLY', since: null, soFar: null, flag: null, recorded: true },
                { key: 'selling', kind: 'SELLING', state: 'DONE', day: '2026-10-05', leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: null, since: null, soFar: null, flag: null, recorded: true },
                { key: 'settlement', kind: 'SETTLEMENT', state: 'UPCOMING', day: null, leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: null, since: null, soFar: null, flag: null, recorded: false },
                { key: 'closed', kind: 'CLOSED', state: 'UPCOMING', day: null, leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: null, since: null, soFar: null, flag: null, recorded: false },
                { key: 'extra', kind: 'CLOSED', state: 'UPCOMING', day: null, leg: null, part: null, parts: null, rest: false, completesLeg: false, receipt: null, since: null, soFar: null, flag: null, recorded: false },
              ],
            },
          },
        });
      }
      if (url === '/cycles/c-1/draws') {
        return Promise.resolve({ data: { data: { draws: [], collectedProfitEgp: 0, paidRatio: 0, participants: [] } } });
      }
      if (url === '/cycles/c-1/remainder') {
        return Promise.resolve({
          data: {
            data: {
              id: 'rem-1',
              code: 'CYC-2026-0007-R',
              status: 'SELLING',
              createdAt: '2026-12-06T00:00:00.000Z',
              startedOn: '2026-12-06',
              parent: { id: 'c-1', code: 'CYC-2026-0007', status: 'SELLING' },
              state: 'OPEN',
              settlementStatus: null,
              movedOn: '2026-12-06',
              reason: null,
              units: '0',
              samplesUnits: '0',
              goodsEgp: '0',
              carriedEgp: '0',
              capitalEgp: '0',
              carriedCosts: [],
              share: null,
              funded: false,
              participants: [],
              undo: { allowed: true },
            },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  state.originType = 'CHINA';
  state.status = 'SELLING';
  state.child = false;
  state.hasRemainder = false;
  state.waitingQty = 48;
  state.search = '';
  state.pushes = [];
});
afterEach(() => cleanup());

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CycleDetailsPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('Cycle Details Option B layout', () => {
  it('renders 4 KPI cards, 8-step China stage track, and underline tabs defaulting to Overview', async () => {
    wrap();
    const kpiGrid = await screen.findByTestId('cycle-kpi-grid');
    expect(within(kpiGrid).getAllByTestId('cycle-kpi-card')).toHaveLength(4);

    const track = screen.getByTestId('cycle-stage-track');
    const steps = within(track).getAllByTestId('cycle-stage-step');
    expect(steps).toHaveLength(8);
    expect(steps[5].getAttribute('data-state')).toBe('now');

    const tabs = screen.getByTestId('cycle-detail-tabs');
    expect(within(tabs).getByTestId('tab-overview').getAttribute('aria-selected')).toBe('true');
    expect((await within(tabs).findByTestId('tab-shipment-waiting')).textContent).toBe('48');
    expect(within(tabs).queryByTestId('tab-remainder')).toBeNull();

    // Overview renders goods location, profit, and compact timeline
    expect(await screen.findByTestId('goods-location')).toBeTruthy();
    expect(screen.getByTestId('cycle-profit-card')).toBeTruthy();
    expect(await screen.findByTestId('timeline-view-all')).toBeTruthy();
  });

  it('renders 6-step UAE direct stage track and switches between section tabs', async () => {
    state.originType = 'UAE_DIRECT';
    state.status = 'IN_TRANSIT_TO_EGYPT';
    state.waitingQty = 0;
    wrap();
    await screen.findByTestId('cycle-kpi-grid');

    const steps = within(screen.getByTestId('cycle-stage-track')).getAllByTestId('cycle-stage-step');
    expect(steps).toHaveLength(6);
    expect(steps[1].getAttribute('data-state')).toBe('now');
    expect(screen.queryByTestId('tab-shipment-waiting')).toBeNull();

    fireEvent.click(screen.getByTestId('tab-shipment'));
    expect(screen.getByTestId('tab-shipment').getAttribute('aria-selected')).toBe('true');
    expect(address()).toBe('/en/cycles/c-1/details?tab=shipment');

    fireEvent.click(screen.getByTestId('tab-stock'));
    expect(await screen.findByTestId('batch-remaining')).toBeTruthy();
    expect(address()).toBe('/en/cycles/c-1/details?tab=stock');

    fireEvent.click(screen.getByTestId('tab-timeline'));
    expect(await screen.findByTestId('timeline-card')).toBeTruthy();
    expect(screen.queryByTestId('timeline-view-all')).toBeNull();
  });

  it('opens the exact order and product from the stock tab and keeps the recorded FX precision', async () => {
    state.search = 'tab=stock';
    wrap();
    const panel = within(await screen.findByRole('tabpanel'));
    const purchase = await panel.findByRole('link', { name: 'PO-2026-0021' });
    expect(purchase.getAttribute('href')).toBe('/en/cycles?open=po-1&view=purchases');
    expect(panel.getByRole('link', { name: 'Q58 Max Headset' }).getAttribute('href')).toBe('/en/products/prd-1');
    expect(panel.getByText(/6\.8812/)).toBeTruthy();
    expect(panel.getByTestId('batch-remaining').textContent).toContain('120');
    // Positive remaining quantity alone never authorizes a write-off.
    expect(panel.queryByTestId('mark-damaged')).toBeNull();
  });

  it('links to the separate remainder from the parent without duplicating it as a tab', async () => {
    state.hasRemainder = true;
    wrap();
    expect((await screen.findByTestId('open-remainder')).getAttribute('href')).toBe('/en/cycles/rem-1/details');
    expect(screen.queryByTestId('tab-remainder')).toBeNull();
  });

  it('redirects old bookmarks to the remainder, preserving the expense page', async () => {
    state.hasRemainder = true;
    state.search = 'part=remainder&page=2';
    wrap();
    await waitFor(() => expect(state.pushes).toContain('/en/cycles/rem-1/details?page=2'));
  });

  it('opens the child directly with its own figures and a link back, without parent controls', async () => {
    state.child = true;
    wrap();
    expect((await screen.findByTestId('remainder-panel')).dataset.remainder).toBe('rem-1');
    expect(screen.getByTestId('open-parent').getAttribute('href')).toBe('/en/cycles/c-1/details');
    expect(screen.getAllByTestId('cycle-kpi-card')).toHaveLength(4);
    expect(screen.getAllByTestId('cycle-stage-step').map(step => step.dataset.state)).toEqual(['now','upcoming','upcoming']);
    expect(screen.getByTestId('tab-overview').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('tab-shipment')).toBeNull();
    expect(screen.queryByTestId('tab-timeline')).toBeNull();
    expect(screen.queryByTestId('keep-open')).toBeNull();
    expect(state.pushes).toEqual([]);
  });
});
