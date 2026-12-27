import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { address } from '@/test/address';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { viewPath } from '@/lib/page-views';
import type { RemainderView } from '@/lib/cycle-remainder';
import { RemainderPanel, remainderGoods } from './remainder-panel';
import { CyclePartPills, RemainderPill } from './cycle-parts';

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER' as string,
  search: '',
  pushes: [] as Array<{ to: string; opts: unknown }>,
  remainder: null as unknown,
  ledgerParams: [] as Array<Record<string, unknown>>,
  expenses: [] as unknown[],
  posts: [] as Array<{ url: string; body: unknown }>,
  damages: { locked: null, damageable: {}, damages: [] } as unknown,
  refusal: null as null | { code: string; message: string; params?: Record<string, string | number> },
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('next/navigation', async () => {
  const { useAddress } = await import('@/test/address');
  return {
  useRouter: () => ({
    push: (to: string, opts?: unknown) => state.pushes.push({ to, opts }),
    replace: vi.fn(),
  }),
  usePathname: () => '/en/cycles/c-1/details',
  useSearchParams: () => useAddress(state.search),
  };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const BATCHES = [
  { id: 'b1', productId: 'p-h', product: { name: 'Phone holder H' }, receivedQty: '2', remainingQty: '2', atShopsQty: '0', damagedQty: '0', landedUnitCostEgp: '100' },
  { id: 'b2', productId: 'p-pad', product: { name: 'Brake pad' }, receivedQty: '18', remainingQty: '18', atShopsQty: '0', damagedQty: '0', landedUnitCostEgp: '100' },
  { id: 'b3', productId: 'p-y30', product: { name: 'Y30' }, receivedQty: '2', remainingQty: '0', atShopsQty: '2', damagedQty: '0', landedUnitCostEgp: '100' },
  { id: 'b4', productId: 'p-mirror', product: { name: 'Mirror' }, receivedQty: '2', remainingQty: '0', atShopsQty: '2', damagedQty: '0', landedUnitCostEgp: '100' },
];

const participant = (id: string, name: string, pct: string, share: string) => ({
  participantId: id,
  userId: `u-${id}`,
  name,
  type: 'CORE_PARTNER',
  sharePct: pct,
  shareEgp: share,
  leftInEgp: null,
  putInEgp: '0.00',
  toComeEgp: share,
  owedEgp: '0.00',
});

const S1: RemainderView = {
  id: 'r-1',
  code: 'CYC-2026-0001 · R',
  status: 'SELLING',
  createdAt: '2026-12-01T10:00:00Z',
  parent: { id: 'c-1', code: 'CYC-2026-0001', status: 'SELLING' },
  state: 'OPEN',
  settlementStatus: null,
  movedOn: '2026-12-01T00:00:00Z',
  reason: 'Settle the main part now',
  units: '20.000',
  samplesUnits: '4.000',
  goodsEgp: '16904.87',
  carriedEgp: '1214.88',
  capitalEgp: '18119.75',
  carriedCosts: [
    { kind: 'charge', category: 'salaries', totalEgp: '5000.00', carriedEgp: '437.08' },
    { kind: 'charge', category: 'fuel', totalEgp: '2650.00', carriedEgp: '231.65' },
    { kind: 'charge', category: 'other', totalEgp: '835.70', carriedEgp: '73.05' },
    { kind: 'loss', category: null, totalEgp: '1624.17', carriedEgp: '141.98' },
    { kind: 'exchange', category: null, totalEgp: '3787.84', carriedEgp: '331.12' },
  ],
  share: '0.087417',
  funded: false,
  participants: [
    participant('pa', 'Abdallah', '37.6277', '6818.04'),
    participant('ps', 'Shady', '31.1862', '5650.85'),
    participant('pf', 'Fares', '31.1862', '5650.86'),
  ],
  undo: { allowed: true },
};

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/cycles/c-1/remainder') return Promise.resolve({ data: { data: state.remainder } });
      if (url === '/cycles/r-1') return Promise.resolve({ data: { data: { id: 'r-1', inventoryBatches: BATCHES } } });
      if (url === '/cycles/r-1/damages') return Promise.resolve({ data: { data: state.damages } });
      if (url === '/analytics/cycle-profitability') {
        return Promise.resolve({
          data: {
            data: [
              { cycleId: 'c-1', cycleCode: 'CYC-2026-0001', kind: 'MAIN', parent: null, profit: 33188.91, totalRevenue: 1, totalCost: 1, roiPct: 10 },
              { cycleId: 'r-1', cycleCode: 'CYC-2026-0001 · R', kind: 'REMAINDER', parent: { id: 'c-1', code: 'CYC-2026-0001' }, profit: 609.24, totalRevenue: 1800, totalCost: 1190.76, roiPct: -13.4, roiBasis: 'capital' },
            ],
          },
        });
      }
      if (url === '/ledger') {
        state.ledgerParams.push(config?.params ?? {});
        return Promise.resolve({ data: { data: state.expenses, meta: { total: state.expenses.length, totalPages: 1, page: 1, pageSize: 10 } } });
      }
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body?: unknown) => {
      state.posts.push({ url, body });
      if (state.refusal) return Promise.reject({ response: { status: 400, data: { error: state.refusal } } });
      return Promise.resolve({ data: { data: { id: 'r-1', status: 'CANCELLED' } } });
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
  state.role = 'CORE_PARTNER';
  state.search = '';
  state.pushes = [];
  state.remainder = structuredClone(S1);
  state.ledgerParams = [];
  state.expenses = [];
  state.posts = [];
  state.refusal = null;
  state.damages = { locked: null, damageable: { b1: '2', b2: '18', b3: '0', b4: '0' }, damages: [] };
});
afterEach(() => cleanup());

function wrap(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('the pills and the list’s tag (S1, S7, S18)', () => {
  it('S1 — “Remainder open”, and no “Main part settled” before the main part is paid', () => {
    wrap(<CyclePartPills mainSettled={false} tag={{ id: 'r-1', code: 'X · R', status: 'SELLING', state: 'OPEN' }} />);
    expect(screen.getByTestId('remainder-pill').textContent).toBe(en.remainder.pillOpen);
    expect(screen.queryByTestId('main-settled-pill')).toBeNull();
  });

  it('S7 — once the main part is paid: “Main part settled” · “Remainder open”', () => {
    wrap(<CyclePartPills mainSettled tag={{ id: 'r-1', code: 'X · R', status: 'SELLING', state: 'OPEN' }} />);
    expect(screen.getByTestId('main-settled-pill').textContent).toBe(en.remainder.pillMainSettled);
    expect(screen.getByTestId('remainder-pill').textContent).toBe(en.remainder.pillOpen);
  });

  it('S18 — the cycles list’s tag reads “Remainder settled” once its own settlement is paid; Arabic too', () => {
    wrap(<RemainderPill tag={{ id: 'r-1', code: 'X · R', status: 'CLOSED', state: 'SETTLED' }} />);
    expect(screen.getByTestId('remainder-pill').textContent).toBe(en.remainder.pillSettled);
    cleanup();
    wrap(<RemainderPill tag={{ id: 'r-1', code: 'X · R', status: 'SELLING', state: 'OPEN' }} />, 'ar');
    expect(screen.getByTestId('remainder-pill').textContent).toBe(ar.remainder.pillOpen);
  });
});

describe('the remainder page (spec 12)', () => {
  it.each(['overview', 'money', 'stock'])('keeps the %s layout during initial loading', async (tab) => {
    state.search = 'tab=' + tab;
    wrap(<RemainderPanel parentId="c-1" onUndone={vi.fn()} />);
    expect(screen.getByTestId('remainder-' + tab + '-skeleton')).toBeTruthy();
    await screen.findByTestId('remainder-panel');
    expect(screen.queryByTestId('remainder-' + tab + '-skeleton')).toBeNull();
  });

  const panel = async (locale: 'en' | 'ar' = 'en') => {
    const onUndone = vi.fn();
    wrap(<RemainderPanel parentId="c-1" onUndone={onUndone} />, locale);
    await screen.findByTestId('remainder-panel');
    return { onUndone };
  };

  it('keeps an old bookmark from opening a replacement remainder', async () => {
    wrap(<RemainderPanel parentId="c-1" expectedId="old-id" onUndone={vi.fn()} />, 'en');
    expect(await screen.findByText(en.remainder.goneTitle)).toBeTruthy();
    expect(screen.queryByTestId('remainder-panel')).toBeNull();
  });

  it('S1 — where its goods are: 20 on the shelf, 4 at shops, none sold; a line per product', async () => {
    await panel();
    await waitFor(() => expect(screen.getAllByTestId('remainder-tile-value')[0].textContent).toBe('20'));
    const tiles = Object.fromEntries(
      screen.getAllByTestId('remainder-tile').map((t) => [t.dataset.place, within(t).getByTestId('remainder-tile-value').textContent]),
    );
    expect(tiles).toEqual({ shelf: '20', atShops: '4', sold: '0', lost: '0' });
    fireEvent.click(screen.getByTestId('tab-stock'));
    expect(screen.getAllByTestId('remainder-product')).toHaveLength(4);
    const y30 = screen.getAllByTestId('remainder-product').find((p) => p.dataset.product === 'Y30')!;
    expect(within(y30).getAllByRole('cell').map(cell => cell.textContent)).toEqual(['0','2','0','0']);
  });

  it('marks a unit damaged from its Stock tab, as on any other cycle, on the batch it lies in', async () => {
    state.search = 'tab=stock';
    wrap(<RemainderPanel parentId="c-1" onUndone={() => {}} />);
    const row = (name: string) => screen.getAllByTestId('remainder-product').find((r) => r.dataset.product === name)!;
    const button = await waitFor(() => within(row('Brake pad')).getByTestId('mark-damaged'));
    // Nothing on the shelf, only at shops: nothing to mark here.
    expect(within(row('Y30')).queryByTestId('mark-damaged')).toBeNull();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('CYC-2026-0001 · R');
    fireEvent.change(within(dialog).getByTestId('damage-qty'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: en.damages.save }));
    await waitFor(() => expect(state.posts.map((x) => x.url)).toEqual(['/inventory/batches/b2/damages']));
  });

  it('no damage button for an investor, nor while the remainder is being settled', async () => {
    state.search = 'tab=stock';
    state.role = 'TEMP_INVESTOR';
    wrap(<RemainderPanel parentId="c-1" onUndone={() => {}} />);
    await screen.findByText('Brake pad');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('mark-damaged')).toBeNull();
    cleanup();
    state.role = 'CORE_PARTNER';
    state.damages = { locked: { code: 'X', params: {} }, damageable: { b1: '2', b2: '18' }, damages: [] };
    wrap(<RemainderPanel parentId="c-1" onUndone={() => {}} />);
    await screen.findByText('Brake pad');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('mark-damaged')).toBeNull();
  });

  it('opens the money tab for a legacy paged expense link and clears paging on tab change', async () => {
    state.search = 'page=2';
    await panel();
    expect(screen.getByTestId('tab-money').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('tab-overview'));
    expect(address()).toBe('/en/cycles/c-1/details');
  });

  it('a written-off sample is lost, not sold: 24 kept = 19 on the shelf + 3 sold + 1 written off + 1 damaged', () => {
    const g = remainderGoods(
      [{ id: 'b', productId: 'p', product: { name: 'Pad' }, receivedQty: '24', remainingQty: '19', atShopsQty: '0', damagedQty: '1', writtenOffQty: '1', landedUnitCostEgp: '100' }],
      'en',
    );
    expect(g.totals).toEqual({ shelf: 19, atShops: 0, sold: 3, lost: 2 });
    expect(g.totals.shelf + g.totals.atShops + g.totals.sold + g.totals.lost).toBe(24);
  });

  it('its ROI reads over its capital and says so', async () => {
    await panel();
    const card = screen.getByTestId('remainder-profit-card');
    await waitFor(() => expect(within(card).getByTestId('cycle-roi-label').textContent).toBe(en.cycles.roiOnCapital));
    expect(card.textContent).toContain('-13.4%');
  });

  it('S1 — its cost: goods 16,904.87 + carried 1,214.88 = 18,119.75, with the same five carried lines', async () => {
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    const cost = screen.getByTestId('remainder-cost');
    expect(within(cost).getByTestId('remainder-capital').textContent).toMatch(/16,904\.87.*1,214\.88.*18,119\.75/);
    fireEvent.click(within(cost).getByTestId('remainder-show-costs'));
    expect(within(cost).getAllByTestId('carried-line')).toHaveLength(5);
  });

  it('S1 — before the main part is paid, every share is “to come from CYC-2026-0001’s payout”', async () => {
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    const rows = screen.getAllByTestId('remainder-partner');
    expect(rows.map((r) => r.dataset.name)).toEqual(['Abdallah', 'Shady', 'Fares']);
    expect(rows[0].textContent).toMatch(/37\.6277%/);
    expect(rows[0].textContent).toMatch(/6,818\.04/);
    for (const cell of screen.getAllByTestId('remainder-partner-funding')) {
      expect(cell.textContent).toBe(en.remainder.toCome.replace('{cycle}', 'CYC-2026-0001'));
    }
  });

  it('the Funding text wraps instead of being cut at one line (cut off at 1280 wide)', async () => {
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    for (const cell of screen.getAllByTestId('remainder-partner-funding')) {
      expect(cell.querySelector('.truncate')).toBeNull();
      expect(cell.querySelector('.line-clamp-2')).toBeNull();
    }
  });

  it('S7, S10 — once paid: left in from the payout; a partner whose payout fell short still owes the rest', async () => {
    const r = structuredClone(S1);
    r.funded = true;
    r.participants = r.participants.map((p) => ({ ...p, leftInEgp: p.shareEgp, putInEgp: p.shareEgp, toComeEgp: '0.00' }));
    r.participants[2] = { ...r.participants[2], leftInEgp: '2998.88', putInEgp: '2998.88', owedEgp: '2651.98' };
    state.remainder = r;
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    const cells = screen.getAllByTestId('remainder-partner-funding').map((c) => c.textContent);
    expect(cells[0]).toBe(en.remainder.leftIn.replace('{cycle}', 'CYC-2026-0001'));
    expect(cells[2]).toContain(en.remainder.leftIn.replace('{cycle}', 'CYC-2026-0001'));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('85');
    expect(screen.getByTestId('paid-of-target').textContent).toContain('2,651.98');
    expect(cells[2]).toMatch(/2,651\.98/);
  });

  it('S12 — its expenses are the ledger’s own list, asked of the server for the remainder’s expense rows only', async () => {
    state.expenses = [
      { id: 'l-1', category: 'fuel', amount: 300, currency: 'EGP', reason: 'Fuel for deliveries', occurredOn: '2026-12-05', createdAt: '2026-12-05T10:00:00Z' },
    ];
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    const row = await screen.findByTestId('remainder-expense');
    expect(row.textContent).toContain(en.codes.ledgerCategory.fuel);
    expect(row.textContent).toMatch(/300\.00/);
    expect(state.ledgerParams.at(-1)).toMatchObject({ cycleId: 'r-1', type: 'EXPENSE', page: 1 });
  });

  it('no expenses yet: says so, and where one is recorded', async () => {
    await panel();
    fireEvent.click(screen.getByTestId('tab-money'));
    const box = screen.getByTestId('remainder-expenses');
    await within(box).findByText(en.remainder.expensesEmpty);
  });

  it('its profit is its own line of the profitability figure, not the main part’s', async () => {
    await panel();
    const card = screen.getByTestId('remainder-profit-card');
    await waitFor(() => expect(within(card).getByTestId('cycle-profit-value').textContent).toMatch(/609\.24/));
  });

  it('Settle the remainder opens the settlements view with the remainder chosen (parent paid)', async () => {
    state.remainder = { ...structuredClone(S1), funded: true };
    await panel();
    fireEvent.click(screen.getByTestId('remainder-settle'));
    expect(state.pushes.map((p) => p.to)).toEqual([`/en${viewPath('settlements', { cycle: 'r-1' })}`]);
  });

  it('S20 — before the parent is paid: no Settle, and why in one line', async () => {
    await panel();
    expect(screen.queryByTestId('remainder-settle')).toBeNull();
    expect(screen.getByTestId('remainder-settle-why').textContent).toBe(
      en.remainder.settleAfterParent.replace('{code}', 'CYC-2026-0001'),
    );
  });

  it('S18 — once settled: no Settle, and it says so', async () => {
    state.remainder = { ...structuredClone(S1), funded: true, state: 'SETTLED' };
    await panel();
    expect(screen.queryByTestId('remainder-settle')).toBeNull();
    expect(screen.getByTestId('remainder-settle-why').textContent).toBe(en.remainder.settleDone);
  });

  it('an investor sees no Settle the remainder', async () => {
    state.role = 'TEMP_INVESTOR';
    state.remainder = { ...structuredClone(S1), funded: true };
    await panel();
    expect(screen.queryByTestId('remainder-settle')).toBeNull();
    expect(screen.queryByTestId('remainder-settle-why')).toBeNull();
  });

  it('S22 — Undo keep open asks why, posts it, then hands back to Main part', async () => {
    const { onUndone } = await panel();
    fireEvent.click(screen.getByTestId('remainder-undo'));
    const d = document.querySelector('[data-shipment-dialog="undo-keep-open"]') as HTMLElement;
    fireEvent.click(within(d).getByRole('button', { name: en.remainder.undo }));
    expect(within(d).getByRole('alert').textContent).toBe(en.transfers.reasonRequired);
    expect(state.posts).toEqual([]);
    fireEvent.change(within(d).getByTestId('undo-keep-open-reason'), { target: { value: 'Kept open by mistake' } });
    fireEvent.click(within(d).getByRole('button', { name: en.remainder.undo }));
    await waitFor(() => expect(onUndone).toHaveBeenCalled());
    expect(state.posts).toEqual([{ url: '/cycles/c-1/remainder/undo', body: { reason: 'Kept open by mistake' } }]);
  });

  it('S22 second time — a refusal from the server is shown translated, and nothing hands back', async () => {
    state.refusal = { code: 'REMAINDER_HAS_ACTIVITY', message: 'x', params: { cycle: 'CYC-2026-0001 · R', what: 'sale' } };
    const { onUndone } = await panel();
    fireEvent.click(screen.getByTestId('remainder-undo'));
    const d = document.querySelector('[data-shipment-dialog="undo-keep-open"]') as HTMLElement;
    fireEvent.change(within(d).getByTestId('undo-keep-open-reason'), { target: { value: 'x' } });
    fireEvent.click(within(d).getByRole('button', { name: en.remainder.undo }));
    const alert = await within(d).findByTestId('shipment-refusal');
    expect(alert.textContent).toContain(`(${en.codes.remainderActivity.sale})`);
    expect(onUndone).not.toHaveBeenCalled();
  });

  it('S13/S24 — when the server would refuse, no Undo, and why — what happened said in words (Arabic too)', async () => {
    state.remainder = { ...structuredClone(S1), undo: { allowed: false, code: 'REMAINDER_HAS_ACTIVITY', params: { cycle: 'CYC-2026-0001 · R', what: 'expense' } } };
    await panel();
    expect(screen.queryByTestId('remainder-undo')).toBeNull();
    expect(screen.getByTestId('remainder-undo-why').textContent).toBe(
      en.errors.REMAINDER_HAS_ACTIVITY.replace('{cycle}', 'CYC-2026-0001 · R').replace('{what}', en.codes.remainderActivity.expense),
    );
    cleanup();
    await panel('ar');
    expect(screen.getByTestId('remainder-undo-why').textContent).toContain(ar.codes.remainderActivity.expense);
  });

  it('S23 — after the main part is paid: no Undo, and the main part’s lock is said', async () => {
    state.remainder = { ...structuredClone(S1), undo: { allowed: false, code: 'REMAINDER_PARENT_LOCKED', params: { cycle: 'CYC-2026-0001' } } };
    await panel();
    expect(screen.queryByTestId('remainder-undo')).toBeNull();
    expect(screen.getByTestId('remainder-undo-why').textContent).toBe(
      en.errors.REMAINDER_PARENT_LOCKED.replace('{cycle}', 'CYC-2026-0001'),
    );
  });

  it('an investor sees the tab and no Undo', async () => {
    state.role = 'TEMP_INVESTOR';
    await panel();
    expect(screen.queryByTestId('remainder-undo')).toBeNull();
  });

  it('S22 — a remainder undone elsewhere: the tab says there is none, rather than a blank', async () => {
    state.remainder = null;
    wrap(<RemainderPanel parentId="c-1" onUndone={() => {}} />);
    expect(await screen.findByText(en.remainder.goneTitle)).toBeTruthy();
  });
});
