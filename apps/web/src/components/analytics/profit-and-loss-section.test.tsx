import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import AnalyticsPage from '@/app/[locale]/analytics/page';
import {
  ProfitAndLossSection,
  chartBars,
  isQuietPeriod,
  periodParams,
  waterfallRows,
  type Granularity,
  type PnlBucket,
  type ProfitAndLoss,
} from './profit-and-loss-section';

/**
 * Profit and loss at the top of Analytics, "Where the money went" (owner
 * 2026-12-01, option A; BUSINESS_LOGIC §9). The figures are the API's; this
 * lays them out — the net profit line, the waterfall from sales to net, the
 * largest expenses and a tile per day, week or month — keeps the period in
 * the address and asks for the days it names.
 */

const nav = vi.hoisted(() => ({ query: '', push: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/en/analytics',
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
}));

const get = vi.fn();
let reply: Promise<unknown> | (() => Promise<unknown>);
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, string> }) => {
      get(url, opts?.params);
      // The rest of the Analytics page asks for lists; only the P&L is an object.
      if (!url.startsWith('/analytics/profit-and-loss')) return Promise.resolve({ data: { data: [] } });
      // A breakdown (pnl-breakdown.test.tsx covers it): an empty one here.
      if (url === '/analytics/profit-and-loss/breakdown') return Promise.resolve({ data: { data: EMPTY_BREAKDOWN } });
      const r = typeof reply === 'function' ? reply() : reply;
      return r.then((data) => ({ data: { data } }));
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

const EMPTY_BREAKDOWN = {
  empty: true,
  totals: { salesEgp: 0, cogsEgp: 0, grossProfitEgp: 0, expensesEgp: 0, recoveredEgp: 0, otherIncomeEgp: 0, deliveryFeesEgp: 0, exchangeDifferenceEgp: 0, netProfitEgp: 0 },
  sections: {},
};

const bucket = (key: string, from: string, to: string, salesEgp: number, netProfitEgp: number): PnlBucket => ({
  key,
  from,
  to,
  salesEgp,
  grossProfitEgp: Math.round(salesEgp * 0.38 * 100) / 100,
  expensesEgp: 0,
  netProfitEgp,
});

/** This month to today (Sun Oct 18, 2026) by day, as the API sends it: every day, quiet ones too. */
function octoberDays(): PnlBucket[] {
  return Array.from({ length: 18 }, (_, i) => {
    const d = `2026-10-${String(i + 1).padStart(2, '0')}`;
    // Cents everywhere, a loss on the 4th and the 12th, nothing on the 7th.
    const sales = i === 6 ? 0 : 1_000 + i * 100.15;
    const net = i === 3 ? -2_500.5 : i === 11 ? -0.05 : i === 6 ? 0 : 150.1 + i;
    return { key: d, from: d, to: d, salesEgp: sales, grossProfitEgp: Math.round(sales * 38) / 100, expensesEgp: 10.01 * i, netProfitEgp: net };
  });
}

/** This month so far: within a breakdown's 31 days, so every line opens the period. */
const PNL: ProfitAndLoss = {
  from: '2026-10-01',
  to: '2026-10-18',
  allTime: false,
  salesEgp: 1_342_567.89,
  cogsEgp: 832_000,
  grossProfitEgp: 510_567.89,
  grossProfitPctOfSales: 38,
  expensesEgp: 385_712.4,
  recoveredEgp: 400,
  otherIncomeEgp: 0, deliveryFeesEgp: 0,
  exchangeDifferenceEgp: 210,
  netProfitEgp: 125_045.49,
  netProfitPctOfSales: 9.3,
  expensesByCategory: [
    { category: 'rent', amountEgp: 200_000 },
    { category: 'goods_lost', amountEgp: 100_000 },
    { category: 'fuel', amountEgp: 50_000 },
    { category: 'salaries', amountEgp: 30_000 },
    { category: 'bank_fees', amountEgp: 4_000.25 },
    { category: 'utilities', amountEgp: 1_712.15 },
  ],
  granularity: 'day',
  buckets: octoberDays(),
};

/** A period with nothing in it at all, as the API answers one. */
const QUIET: ProfitAndLoss = {
  ...PNL,
  salesEgp: 0,
  cogsEgp: 0,
  grossProfitEgp: 0,
  grossProfitPctOfSales: null,
  expensesEgp: 0,
  recoveredEgp: 0,
  otherIncomeEgp: 0, deliveryFeesEgp: 0,
  exchangeDifferenceEgp: 0,
  netProfitEgp: 0,
  netProfitPctOfSales: null,
  expensesByCategory: [],
  buckets: octoberDays().map((b) => ({ ...b, salesEgp: 0, grossProfitEgp: 0, expensesEgp: 0, netProfitEgp: 0 })),
};

/** `n` buckets of a granularity, as the API cuts them (shape only; the figures are made up). */
function bucketsOf(granularity: Granularity, n: number): PnlBucket[] {
  return Array.from({ length: n }, (_, i) => {
    if (granularity === 'month') {
      const m = new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(2026, i + 1, 0)).toISOString().slice(0, 10);
      return bucket(m.slice(0, 7), m, end, 1_000 * (i + 1), 100 * (i % 3) - 50);
    }
    const step = granularity === 'week' ? 7 : 1;
    const from = new Date(Date.UTC(2026, 7, 1) + i * step * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(2026, 7, 1) + (i * step + step - 1) * 86_400_000).toISOString().slice(0, 10);
    return bucket(from, from, to, 1_000 * (i + 1), 100 * (i % 3) - 50);
  });
}

function renderIn(locale: 'en' | 'ar' = 'en', what: 'section' | 'page' = 'section') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>{what === 'page' ? <AnalyticsPage /> : <ProfitAndLossSection />}</QueryClientProvider>
    </NextIntlClientProvider>
  );
  const view = render(tree());
  // A fresh element, as a navigation gives: the same one would let React skip the render.
  return { ...view, again: () => view.rerender(tree()) };
}

const line = (key: string) => screen.getByTestId('pnl-waterfall').querySelector<HTMLElement>(`[data-line="${key}"]`);
const amountOf = (key: string) => line(key)!.querySelector('[data-amount]')!;
const barOf = (key: string) => line(key)!.querySelector<HTMLElement>('[data-bar]')!;
const breakdownCalls = () => get.mock.calls.filter(([url]) => url === '/analytics/profit-and-loss/breakdown').map(([, p]) => p);
/** Opens the tiles folded behind "Show all (N)". */
const showAll = () => fireEvent.click(screen.getByTestId('pnl-buckets-more'));
const closeBreakdown = () =>
  fireEvent.click(within(screen.getByTestId('pnl-breakdown')).getByRole('button', { name: en.common.close }));

beforeEach(() => {
  nav.query = '';
  nav.push.mockReset();
  vi.spyOn(window.history, 'pushState').mockImplementation((_state, _title, url) => nav.push(String(url)));
  get.mockReset();
  reply = () => Promise.resolve(PNL);
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-18T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe('periodParams — Cairo days', () => {
  it('this month, last month (across a new year), this year, all time, custom', () => {
    expect(periodParams('month', '2026-02-14', { from: '', to: '' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodParams('lastMonth', '2026-01-05', { from: '', to: '' })).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodParams('lastMonth', '2028-03-31', { from: '', to: '' })).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodParams('year', '2026-10-18', { from: '', to: '' })).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodParams('all', '2026-10-18', { from: '2026-01-01', to: '' })).toEqual({});
    expect(periodParams('custom', '2026-10-18', { from: '2026-03-04', to: '' })).toEqual({ from: '2026-03-04' });
  });
});

describe('waterfallRows — where each bar sits', () => {
  const row = (d: ProfitAndLoss, key: string) => waterfallRows(d).rows.find((r) => r.key === key)!;

  it('sales fill the track; cost of goods starts at the gross-profit edge; expenses end there; gross and net start at zero', () => {
    const sales = row(PNL, 'sales');
    const cogs = row(PNL, 'cogs');
    const gross = row(PNL, 'gross');
    const expenses = row(PNL, 'expenses');
    const net = row(PNL, 'net');
    expect([sales.start, sales.width]).toEqual([0, 100]);
    expect(cogs.start).toBeCloseTo(gross.width, 6);
    expect(cogs.start + cogs.width).toBeCloseTo(100, 6);
    expect(gross.start).toBe(0);
    expect(gross.width).toBeCloseTo((510_567.89 / 1_342_567.89) * 100, 6);
    expect(expenses.start + expenses.width).toBeCloseTo(gross.width, 6);
    expect(net.start).toBe(0);
    expect(net.width).toBeCloseTo((125_045.49 / 1_342_567.89) * 100, 6);
    // Nothing below zero: no zero mark.
    expect(waterfallRows(PNL).zero).toBe(0);
  });

  it('the amounts are the API’s, signed as they move profit — nothing added up', () => {
    expect(waterfallRows(PNL).rows.map((r) => [r.key, r.amount, r.kind])).toEqual([
      ['sales', 1_342_567.89, 'start'],
      ['cogs', -832_000, 'minus'],
      ['gross', 510_567.89, 'subtotal'],
      ['expenses', -385_712.4, 'minus'],
      ['recovered', 400, 'plus'],
      ['exchange', -210, 'minus'],
      ['net', 125_045.49, 'total'],
    ]);
  });

  it('no sales and a loss: the scale is the largest line, so the bars still draw, and a zero mark sits at the end', () => {
    const d: ProfitAndLoss = { ...QUIET, expensesEgp: 500, netProfitEgp: -500 };
    const { rows, zero } = waterfallRows(d);
    const expenses = rows.find((r) => r.key === 'expenses')!;
    const net = rows.find((r) => r.key === 'net')!;
    expect([expenses.start, expenses.width]).toEqual([0, 100]);
    expect([net.start, net.width]).toEqual([0, 100]);
    expect(zero).toBe(100);
    for (const r of rows) {
      expect(Number.isFinite(r.start)).toBe(true);
      expect(Number.isFinite(r.width)).toBe(true);
    }
  });

  it('sales, then a loss bigger than the gross profit: the running level goes below zero and the scale takes it in', () => {
    const d: ProfitAndLoss = { ...PNL, salesEgp: 1_000, cogsEgp: 800, grossProfitEgp: 200, expensesEgp: 500, recoveredEgp: 0, exchangeDifferenceEgp: 0, netProfitEgp: -300 };
    const { rows, zero } = waterfallRows(d);
    // Scale −300 … 1,000: zero sits 300/1300 along.
    expect(zero).toBeCloseTo((300 / 1_300) * 100, 6);
    for (const r of rows) {
      expect(r.start).toBeGreaterThanOrEqual(0);
      expect(r.start + r.width).toBeLessThanOrEqual(100 + 1e-9);
    }
    const net = rows.find((r) => r.key === 'net')!;
    expect(net.start).toBeCloseTo(0, 6);
    expect(net.width).toBeCloseTo(zero, 6);
  });

  it('an income above sales (recovered, other income) widens the scale instead of running off the track', () => {
    const d: ProfitAndLoss = { ...PNL, salesEgp: 100, cogsEgp: 0, grossProfitEgp: 100, expensesEgp: 0, recoveredEgp: 0, otherIncomeEgp: 100, exchangeDifferenceEgp: 0, netProfitEgp: 200 };
    const other = waterfallRows(d).rows.find((r) => r.key === 'otherIncome')!;
    expect(other.start + other.width).toBeCloseTo(100, 6);
    expect(waterfallRows(d).rows.find((r) => r.key === 'sales')!.width).toBeCloseTo(50, 6);
  });
});

describe('isQuietPeriod', () => {
  it('only when every figure, category and bucket is zero', () => {
    expect(isQuietPeriod(QUIET)).toBe(true);
    expect(isQuietPeriod(PNL)).toBe(false);
    expect(isQuietPeriod({ ...QUIET, exchangeDifferenceEgp: 1 })).toBe(false);
    // Offsetting days still happened: a +100 and a −100 are not a quiet period.
    const buckets = QUIET.buckets.map((b, i) => (i === 0 ? { ...b, netProfitEgp: 100 } : i === 1 ? { ...b, netProfitEgp: -100 } : b));
    expect(isQuietPeriod({ ...QUIET, buckets })).toBe(false);
  });
});

describe('the net profit line', () => {
  it('this month by default (owner 2026-10-19): asks for this month’s days; net profit to the piastre, green, its share of sales', async () => {
    renderIn();
    const net = await screen.findByTestId('pnl-net-value');
    expect(get).toHaveBeenCalledWith('/analytics/profit-and-loss', { from: '2026-10-01', to: '2026-10-31' });
    expect(get).not.toHaveBeenCalledWith('/analytics/profit-and-loss', {});
    expect(net.textContent).toBe('125,045.49 EGP');
    expect(net.className).toContain('text-success');
    expect(screen.getByTestId('pnl-pct').textContent).toBe('9.3% of sales');
    expect(screen.getByTestId('pnl-pct').className).toContain('text-success');
    expect(screen.getByTestId('pnl-net-note').textContent).toBe('Net profit');
    expect(screen.getByTestId('pnl-range').textContent).toBe('Oct 1, 2026 – today');
    expect(within(screen.getByTestId('pnl-period')).getByRole('button', { name: 'This month' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByTestId('pnl-period')).getByRole('button', { name: 'All time' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('a loss: red, called a loss — on the line and on the waterfall’s total — never green', async () => {
    reply = () => Promise.resolve({ ...PNL, netProfitEgp: -1234.5, netProfitPctOfSales: -6.2 });
    renderIn();
    const net = await screen.findByTestId('pnl-net-value');
    expect(net.className).toContain('text-destructive');
    expect(net.className).not.toContain('text-success');
    expect(net.textContent).toBe('-1,234.50 EGP');
    expect(screen.getByTestId('pnl-net').getAttribute('data-loss')).toBe('true');
    expect(screen.getByTestId('pnl-net-note').textContent).toBe('Net loss');
    expect(screen.getByTestId('pnl-pct').textContent).toBe('-6.2% of sales');
    expect(screen.getByTestId('pnl-pct').className).toContain('text-destructive');
    expect(line('net')!.querySelector('[data-label]')!.textContent).toBe('Net loss');
    expect(amountOf('net').textContent).toBe('−1,235');
    expect(amountOf('net').className).toContain('text-destructive');
  });

  it('a loss with nothing sold: no share of sales at all (never NaN%), and the bars still draw', async () => {
    reply = () => Promise.resolve({ ...QUIET, expensesEgp: 500, netProfitEgp: -500, expensesByCategory: [{ category: 'rent', amountEgp: 500 }] });
    renderIn();
    await screen.findByTestId('pnl-net-value');
    expect(screen.queryByTestId('pnl-pct')).toBeNull();
    expect(screen.getByTestId('pnl-gross-pct').textContent).toBe('— of sales');
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
    expect(screen.queryByTestId('pnl-empty')).toBeNull();
  });

  it('in Arabic the loss keeps its minus inside the amount’s LTR run, and says so in Arabic', async () => {
    reply = () => Promise.resolve({ ...PNL, netProfitEgp: -1234.5, netProfitPctOfSales: -6.2 });
    renderIn('ar');
    const net = await screen.findByTestId('pnl-net-value');
    const money = net.querySelector('[data-slot="money"]')!;
    expect(money.getAttribute('dir')).toBe('ltr');
    expect(money.textContent!.startsWith('-')).toBe(true);
    expect(screen.getByTestId('pnl-net-note').textContent).toBe(ar.analytics.pnl.netLoss);
    expect(amountOf('net').querySelector('bdi[dir="ltr"]')!.textContent).toBe('−1,235');
  });
});

describe('the waterfall', () => {
  it('sales, cost of goods, gross profit, expenses, the non-zero extras, net profit — the API’s figures in order', async () => {
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    const rows = [...screen.getByTestId('pnl-waterfall').querySelectorAll<HTMLElement>('[data-line]')];
    // Other income is zero, so it is not shown; recovered and the exchange loss are.
    expect(rows.map((r) => r.getAttribute('data-line'))).toEqual(['sales', 'cogs', 'gross', 'expenses', 'recovered', 'exchange', 'net']);
    expect(rows.map((r) => r.querySelector('[data-label]')!.textContent)).toEqual([
      'Sales',
      en.analytics.pnl.breakdown.cogs,
      'Gross profit',
      'Expenses',
      en.analytics.pnl.recovered,
      en.exchangeResult.loss,
      'Net profit',
    ]);
    // Whole pounds on the line; the exact figure on hover and for a screen reader.
    expect(rows.map((r) => r.querySelector('[data-amount]')!.textContent)).toEqual([
      '1,342,568',
      '−832,000',
      '510,568',
      '−385,712',
      '+400',
      '−210',
      '125,045',
    ]);
    expect(amountOf('sales').getAttribute('title')).toBe('1,342,567.89 EGP');
    expect(amountOf('expenses').getAttribute('title')).toBe('-385,712.40 EGP');
    expect(amountOf('net').getAttribute('title')).toBe('125,045.49 EGP');
    expect(line('gross')!.getAttribute('aria-label')).toBe('Gross profit: 510,567.89 EGP');
    // Gross profit is the subtotal with its share of sales; net profit the total, after a rule.
    expect(line('gross')!.getAttribute('data-kind')).toBe('subtotal');
    expect(line('gross')!.querySelector('[data-label]')!.parentElement!.className).toContain('font-semibold');
    expect(screen.getByTestId('pnl-gross-pct').textContent).toBe('38.0% of sales');
    expect(line('net')!.getAttribute('data-kind')).toBe('total');
    expect(line('net')!.className).toContain('border-t');
    expect(amountOf('net').className).toContain('text-success');
  });

  it('other income shows only when it is not zero, as a plus', async () => {
    reply = () => Promise.resolve({ ...PNL, deliveryFeesEgp: 75, otherIncomeEgp: 150.4, recoveredEgp: 0 });
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(line('recovered')).toBeNull();
    expect(amountOf('otherIncome').textContent).toBe('+150');
    // Delivery paid by online buyers has its own line (owner 2026-12-27).
    expect(amountOf('deliveryFees').textContent).toBe('+75');
    expect(line('deliveryFees')!.textContent).toContain('Delivery fees');
    expect(line('otherIncome')!.getAttribute('data-kind')).toBe('plus');
  });

  // Owner 2026-11-06: an exchange difference says loss or gain, never "difference".
  // The API's figure is above zero for a loss (more pounds paid than the debt
  // was worth) and below for a gain (`exchangeResult`).
  describe('the exchange line says loss or gain', () => {
    it('a loss: "Exchange-rate loss", the figure red with a minus', async () => {
      reply = () => Promise.resolve({ ...PNL, exchangeDifferenceEgp: 3183.74 });
      renderIn();
      await screen.findByTestId('pnl-waterfall');
      expect(line('exchange')!.querySelector('[data-label]')!.textContent).toBe('Exchange-rate loss');
      expect(amountOf('exchange').textContent).toBe('−3,184');
      expect(amountOf('exchange').className).toContain('text-destructive');
      expect(amountOf('exchange').getAttribute('title')).toBe('-3,183.74 EGP');
      expect(line('exchange')!.textContent).not.toMatch(/difference/i);
    });

    it('a gain: "Exchange-rate gain", the figure green with a plus', async () => {
      reply = () => Promise.resolve({ ...PNL, exchangeDifferenceEgp: -1200 });
      renderIn();
      await screen.findByTestId('pnl-waterfall');
      expect(line('exchange')!.querySelector('[data-label]')!.textContent).toBe('Exchange-rate gain');
      expect(amountOf('exchange').textContent).toBe('+1,200');
      expect(amountOf('exchange').className).toContain('text-success');
      expect(line('exchange')!.getAttribute('data-kind')).toBe('plus');
    });

    it('zero: no line at all', async () => {
      reply = () => Promise.resolve({ ...PNL, exchangeDifferenceEgp: 0 });
      renderIn();
      await screen.findByTestId('pnl-waterfall');
      expect(line('exchange')).toBeNull();
    });

    it('in Arabic: the loss in words', async () => {
      reply = () => Promise.resolve({ ...PNL, exchangeDifferenceEgp: 3183.74 });
      renderIn('ar');
      await screen.findByTestId('pnl-waterfall');
      expect(line('exchange')!.querySelector('[data-label]')!.textContent).toBe(ar.exchangeResult.loss);
      expect(amountOf('exchange').querySelector('bdi[dir="ltr"]')!.textContent).toBe('−3,184');
    });
  });

  it('a line opens what made the whole period; closed and opened from a tile, it is that tile’s days', async () => {
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(screen.getByTestId('pnl-hint').textContent).toBe(en.analytics.pnl.breakdown.clickHint);
    const expenses = line('expenses')!;
    expect(expenses.tagName).toBe('BUTTON');
    expect(expenses.getAttribute('type')).toBe('button');
    fireEvent.click(expenses);
    const popup = screen.getByTestId('pnl-breakdown');
    expect([popup.getAttribute('data-from'), popup.getAttribute('data-to')]).toEqual(['2026-10-01', '2026-10-18']);
    expect(within(popup).getByRole('heading', { level: 2 }).textContent).toBe('Oct 1, 2026 – today');
    expect(breakdownCalls()).toEqual([{ from: '2026-10-01', to: '2026-10-18' }]);

    // The second visit: a week's tile now, then a day of it — the dialog is that day's, not the period's.
    closeBreakdown();
    expect(screen.queryByTestId('pnl-breakdown')).toBeNull();
    fireEvent.click(screen.getByTestId('pnl-buckets').querySelector('[data-bucket="2026-10-03"]')!);
    fireEvent.click(within(screen.getByTestId('pnl-week')).getByRole('button', { name: 'See what made Thu, Oct 8, 2026' }));
    const day = screen.getByTestId('pnl-breakdown');
    expect([day.getAttribute('data-from'), day.getAttribute('data-to')]).toEqual(['2026-10-08', '2026-10-08']);
    expect(within(day).getByRole('heading', { level: 2 }).textContent).toBe('Thu, Oct 8, 2026');
  });

  it('a period longer than a breakdown reaches (31 days): the lines are not buttons, the hint says to pick a period — never a dead end', async () => {
    nav.query = 'period=year';
    reply = () => Promise.resolve({ ...PNL, from: '2026-01-01', granularity: 'month', buckets: bucketsOf('month', 10) });
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(line('sales')!.tagName).toBe('DIV');
    expect(screen.getByTestId('pnl-waterfall').querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByTestId('pnl-hint').textContent).toBe(en.analytics.pnl.breakdown.clickHintLong);
    fireEvent.click(line('sales')!);
    expect(screen.queryByTestId('pnl-breakdown')).toBeNull();
    // A month still opens.
    fireEvent.click(screen.getByTestId('pnl-buckets').querySelector('[data-bucket="2026-03"]')!);
    const popup = screen.getByTestId('pnl-breakdown');
    expect([popup.getAttribute('data-from'), popup.getAttribute('data-to')]).toEqual(['2026-03-01', '2026-03-31']);
  });

  it('a period of exactly 31 days still opens from a line; 32 days does not', async () => {
    reply = () => Promise.resolve({ ...PNL, from: '2026-09-18', to: '2026-10-18' });
    const { unmount } = renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(line('net')!.tagName).toBe('BUTTON');
    unmount();
    reply = () => Promise.resolve({ ...PNL, from: '2026-09-17', to: '2026-10-18' });
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(line('net')!.tagName).toBe('DIV');
  });
});

describe('a period with nothing in it', () => {
  it('a calm empty state — no hero of zero, no row of zero bars, no tiles', async () => {
    reply = () => Promise.resolve(QUIET);
    renderIn();
    expect((await screen.findByTestId('pnl-empty')).textContent).toBe(en.analytics.pnl.empty);
    expect(screen.queryByTestId('pnl-waterfall')).toBeNull();
    expect(screen.queryByTestId('pnl-net')).toBeNull();
    expect(screen.queryByTestId('pnl-buckets')).toBeNull();
  });

  it('nothing recorded yet (all time, no first day): the same empty state, and the range says so', async () => {
    nav.query = 'period=all';
    reply = () => Promise.resolve({ ...QUIET, from: null, allTime: true, buckets: [] });
    renderIn();
    await screen.findByTestId('pnl-empty');
    expect(screen.getByTestId('pnl-range').textContent).toBe(en.analytics.pnl.nothingYet);
  });

  it('in Arabic', async () => {
    reply = () => Promise.resolve(QUIET);
    renderIn('ar');
    expect((await screen.findByTestId('pnl-empty')).textContent).toBe(ar.analytics.pnl.empty);
  });
});

describe('the largest expenses', () => {
  it('the largest four, by name, as bars; then one line folding the rest with its total; it opens in place and closes again', async () => {
    renderIn();
    const names = () =>
      within(screen.getByTestId('pnl-categories'))
        .getAllByRole('listitem')
        .map((li) => li.querySelector('bdi')!.textContent);
    await screen.findByTestId('pnl-categories');
    expect(screen.getByText(en.analytics.pnl.largestExpenses)).toBeTruthy();
    expect(names()).toEqual([
      en.codes.ledgerCategory.rent,
      en.analytics.pnl.goodsLost,
      en.codes.ledgerCategory.fuel,
      en.codes.ledgerCategory.salaries,
    ]);
    const more = screen.getByTestId('pnl-more');
    // 4,000.25 + 1,712.15, added in piastres: no 5,712.400000001.
    expect(more.textContent).toBe('2 more categories·5,712.40 EGP');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.getAttribute('type')).toBe('button');

    fireEvent.click(more);
    expect(names()).toHaveLength(6);
    expect(names().slice(4)).toEqual([en.codes.ledgerCategory.bank_fees, en.codes.ledgerCategory.utilities]);
    expect(more.textContent).toBe('Show fewer');
    expect(more.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(more);
    expect(names()).toHaveLength(4);
  });

  it('four or fewer: no fold line at all', async () => {
    reply = () => Promise.resolve({ ...PNL, expensesByCategory: PNL.expensesByCategory.slice(0, 4) });
    renderIn();
    await screen.findByTestId('pnl-categories');
    expect(screen.queryByTestId('pnl-more')).toBeNull();
  });

  it('none in the period, though something sold: says so', async () => {
    reply = () => Promise.resolve({ ...PNL, expensesByCategory: [] });
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(screen.getByText(en.analytics.pnl.noExpenses)).toBeTruthy();
  });
});

describe('by period', () => {
  const tiles = () => [...screen.getByTestId('pnl-buckets').querySelectorAll<HTMLElement>('[data-bucket]')];

  it.each([
    ['week', 9, 'By week'],
    ['month', 10, 'By month'],
  ] as const)('one tile per %s bucket, as the API cuts them, under its heading — twelve or fewer, all shown, no fold', async (granularity, n, says) => {
    reply = () => Promise.resolve({ ...PNL, granularity, buckets: bucketsOf(granularity, n) });
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(strip.getAttribute('data-granularity')).toBe(granularity);
    expect(strip.getAttribute('data-folded')).toBeNull();
    expect(tiles()).toHaveLength(n);
    expect(screen.getByText(says)).toBeTruthy();
    expect(screen.queryByTestId('pnl-buckets-more')).toBeNull();
  });

  // Review 2026-12-01: Last month by day showed its newest twelve days, nearly
  // all "no sales", and hid Nov 5 (+12,037) and Nov 1 (−1,624) behind "Show
  // all (30)". Days are folded into weeks on every screen now.
  it('a month by day is five week tiles on a wide screen — no fold, no hidden day — and its busy days are in their week', async () => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const d = `2026-11-${String(i + 1).padStart(2, '0')}`;
      return bucket(d, d, d, i === 4 ? 40_000 : 0, i === 4 ? 12_037 : i === 0 ? -1_624 : 0);
    });
    reply = () => Promise.resolve({ ...PNL, from: '2026-11-01', to: '2026-11-30', granularity: 'day', buckets: days });
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(strip.getAttribute('data-folded')).toBe('week');
    expect(strip.getAttribute('data-granularity')).toBe('week');
    expect(screen.getByText('By week')).toBeTruthy();
    expect(tiles().map((t) => t.getAttribute('data-bucket'))).toEqual(['2026-10-31', '2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28']);
    expect(screen.queryByTestId('pnl-buckets-more')).toBeNull();
    // Nov 1–6, cut at the month's start: the loss and the big day together.
    const first = tiles()[0];
    expect(first.firstElementChild!.textContent).toBe('Nov 1');
    expect(first.querySelector('[data-testid="pnl-bucket-net"]')!.textContent).toBe('+10,413');
    expect(first.querySelector('[data-testid="pnl-bucket-sales"]')!.textContent).toBe('40,000 sold');
    // Its days are one tap away, each with its own figure.
    fireEvent.click(first);
    const week = screen.getByTestId('pnl-week');
    const net = (d: string) => week.querySelector(`li[data-day="${d}"] [data-testid="pnl-day-net"]`)!.textContent;
    expect(net('2026-11-01')).toBe('-1,624.00');
    expect(net('2026-11-05')).toBe('12,037.00');
  });

  it('31 days by day in Arabic: five weeks, the Arabic heading, no fold', async () => {
    const days = Array.from({ length: 31 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 7, 1) + i * 86_400_000).toISOString().slice(0, 10);
      return bucket(d, d, d, 100, 10);
    });
    reply = () => Promise.resolve({ ...PNL, from: '2026-08-01', to: '2026-08-31', buckets: days });
    renderIn('ar');
    await screen.findByTestId('pnl-buckets');
    expect(tiles()).toHaveLength(5);
    expect(screen.getByText(ar.analytics.pnl.byTitle.week)).toBeTruthy();
    expect(screen.queryByTestId('pnl-buckets-more')).toBeNull();
  });

  it('more than twelve weeks or months (All time by week): the newest twelve, oldest first; "Show all (20)" opens the rest in place and folds them again', async () => {
    reply = () => Promise.resolve({ ...PNL, granularity: 'week', buckets: bucketsOf('week', 20) });
    renderIn();
    await screen.findByTestId('pnl-buckets');
    const all = bucketsOf('week', 20).map((b) => b.key);
    expect(tiles().map((t) => t.getAttribute('data-bucket'))).toEqual(all.slice(8));
    const more = screen.getByTestId('pnl-buckets-more');
    expect(more.getAttribute('type')).toBe('button');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.textContent).toBe('Show all (20)');
    fireEvent.click(more);
    expect(tiles().map((t) => t.getAttribute('data-bucket'))).toEqual(all);
    expect(more.textContent).toBe(en.analytics.pnl.showFewer);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(more);
    expect(tiles()).toHaveLength(12);
  });

  it('in Arabic the fold says so in Arabic', async () => {
    reply = () => Promise.resolve({ ...PNL, granularity: 'month', buckets: bucketsOf('month', 14) });
    renderIn('ar');
    await screen.findByTestId('pnl-buckets');
    expect(screen.getByTestId('pnl-buckets-more').textContent).toBe('عرض الكل (14)');
    showAll();
    expect(tiles()).toHaveLength(14);
  });

  it('each tile: its name, its net profit (a loss red with a minus, a quiet one muted) and its sales, "no sales" at zero', async () => {
    reply = () =>
      Promise.resolve({
        ...PNL,
        granularity: 'week',
        buckets: [
          bucket('2026-08-01', '2026-08-01', '2026-08-07', 1_000, 150.1),
          bucket('2026-08-08', '2026-08-08', '2026-08-14', 2_101.65, -2_500.5),
          bucket('2026-08-15', '2026-08-15', '2026-08-21', 0, 0),
          bucket('2026-08-22', '2026-08-22', '2026-08-28', 2_101.65, -0.05),
        ],
      });
    renderIn();
    await screen.findByTestId('pnl-buckets');
    const tile = (key: string) => screen.getByTestId('pnl-buckets').querySelector<HTMLElement>(`[data-bucket="${key}"]`)!;
    const net = (key: string) => tile(key).querySelector('[data-testid="pnl-bucket-net"]')!;
    const sales = (key: string) => tile(key).querySelector('[data-testid="pnl-bucket-sales"]')!;
    expect(tile('2026-08-01').firstElementChild!.textContent).toBe('Aug 1');
    expect(net('2026-08-01').textContent).toBe('+150');
    expect(net('2026-08-01').className).toContain('text-success');
    expect(sales('2026-08-01').textContent).toBe('1,000 sold');
    expect(net('2026-08-08').textContent).toBe('−2,501');
    expect(net('2026-08-08').className).toContain('text-destructive');
    expect(tile('2026-08-08').getAttribute('data-loss')).toBe('true');
    expect(net('2026-08-15').textContent).toBe('0');
    expect(net('2026-08-15').className).toContain('text-muted-foreground');
    expect(sales('2026-08-15').textContent).toBe('no sales');
    // −0.05 rounds to nothing in whole pounds: no sign on a zero, but still a loss to a screen reader.
    expect(net('2026-08-22').textContent).toBe('0');
    expect(tile('2026-08-22').getAttribute('aria-label')).toBe('Aug 22 – Aug 28, 2026: Sales 2,101.65 EGP, Net profit -0.05 EGP');
    // Oldest first: time runs in the reading direction.
    expect(tiles().map((t) => t.getAttribute('data-bucket'))).toEqual(['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22']);
  });

  it('every column shares the card’s width — nothing scrolls sideways, however many there are', async () => {
    reply = () => Promise.resolve({ ...PNL, granularity: 'week', buckets: bucketsOf('week', 20) });
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    showAll();
    expect(strip.className).not.toMatch(/overflow-x/);
    for (const li of strip.children) expect(li.className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']));
    // Twenty names do not fit: some hide, and the newest always keeps its own.
    const names = tiles().map((c) => c.firstElementChild!.firstElementChild!.className);
    expect(names.some((c) => c.includes('invisible'))).toBe(true);
    expect(names.at(-1)).not.toContain('invisible');
  });

  it('the bars: one scale for sales and net profit, a loss red and under the line, sales never below it', async () => {
    reply = () =>
      Promise.resolve({
        ...PNL,
        granularity: 'week',
        buckets: [
          bucket('2026-08-01', '2026-08-01', '2026-08-07', 3_000, 1_000),
          bucket('2026-08-08', '2026-08-08', '2026-08-14', 0, -1_000),
          bucket('2026-08-15', '2026-08-15', '2026-08-21', 0, 0),
        ],
      });
    renderIn();
    await screen.findByTestId('pnl-buckets');
    const at = (i: number, which: 'sales' | 'net') => {
      const el = tiles()[i].querySelector<HTMLElement>(`[data-bar="${which}"]`)!;
      return { bottom: el.style.bottom, height: el.style.height, red: el.className.includes('bg-destructive') };
    };
    // From −1,000 to 3,000: the zero line is a quarter of the way up.
    expect(at(0, 'sales')).toEqual({ bottom: '25%', height: '75%', red: false });
    expect(at(0, 'net')).toEqual({ bottom: '25%', height: '25%', red: false });
    expect(at(1, 'net')).toEqual({ bottom: '0%', height: '25%', red: true });
    expect(at(1, 'sales').height).toBe('0%');
    expect(at(2, 'net').height).toBe('0%');
    expect(screen.getByTestId('pnl-chart-top').textContent).toBe('3,000');
    // The bars and the lines behind them are one height, at every width.
    const heights = (el: Element) => el.className.split(' ').filter((c) => /(^|:)h-/.test(c));
    const lines = screen.getByTestId('pnl-chart-top').parentElement!;
    for (const c of tiles()) {
      const plot = c.querySelector('[data-bar="net"]')!.parentElement!;
      expect(heights(plot)).toEqual(heights(lines));
      expect(heights(plot).filter((h) => h.startsWith('@')).every((h) => h.includes('/chart:'))).toBe(true);
    }
  });

  it('all zero, or nothing but losses, still draws: no bar off the chart, no NaN', () => {
    expect(chartBars([{ salesEgp: 0, netProfitEgp: 0 }])).toEqual({ hi: 0, zero: 0, bars: [{ sales: { bottom: 0, height: 0 }, net: { bottom: 0, height: 0 } }] });
    const lost = chartBars([{ salesEgp: 0, netProfitEgp: -400 }]);
    expect(lost.zero).toBe(100);
    expect(lost.bars[0].net).toEqual({ bottom: 0, height: 100 });
  });

  it('a tile opens that bucket’s breakdown; another tile after closing opens its own', async () => {
    reply = () => Promise.resolve({ ...PNL, granularity: 'week', buckets: bucketsOf('week', 3) });
    renderIn();
    await screen.findByTestId('pnl-buckets');
    fireEvent.click(tiles()[1]);
    const popup = screen.getByTestId('pnl-breakdown');
    expect([popup.getAttribute('data-from'), popup.getAttribute('data-to')]).toEqual(['2026-08-08', '2026-08-14']);
    expect(within(popup).getByRole('heading', { level: 2 }).textContent).toBe('Aug 8 – Aug 14, 2026');
    closeBreakdown();
    fireEvent.click(tiles()[0]);
    expect(screen.getByTestId('pnl-breakdown').getAttribute('data-from')).toBe('2026-08-01');
  });
});

describe('the section in its place', () => {
  it('choosing All time writes it to the address, and the address is what is asked for', async () => {
    const { again } = renderIn();
    await screen.findByTestId('pnl-net');
    fireEvent.click(within(screen.getByTestId('pnl-period')).getByRole('button', { name: 'All time' }));
    expect(nav.push).toHaveBeenCalledWith('/en/analytics?period=all');

    // The router changed the address: the section reads it back.
    nav.query = 'period=all';
    again();
    await vi.waitFor(() => expect(get).toHaveBeenLastCalledWith('/analytics/profit-and-loss', {}));
    expect(within(screen.getByTestId('pnl-period')).getByRole('button', { name: 'All time' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('back to This month drops the period from the address; Custom starts on this month so far', async () => {
    nav.query = 'period=year';
    renderIn();
    await screen.findByTestId('pnl-net');
    expect(get).toHaveBeenCalledWith('/analytics/profit-and-loss', { from: '2026-01-01', to: '2026-12-31' });
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    expect(nav.push).toHaveBeenLastCalledWith('/en/analytics');
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(nav.push).toHaveBeenLastCalledWith('/en/analytics?period=custom&from=2026-10-01&to=2026-10-18');
  });

  it('a custom range from the address: asks for its days and shows the two date pickers', async () => {
    nav.query = 'period=custom&from=2026-03-01&to=2026-04-15';
    renderIn();
    await screen.findByTestId('pnl-net');
    expect(get).toHaveBeenCalledWith('/analytics/profit-and-loss', { from: '2026-03-01', to: '2026-04-15' });
    expect(screen.getByTestId('pnl-date-range')).toBeTruthy();
  });

  it('days in the address with no period (a link someone kept) are a custom range, not all time', async () => {
    nav.query = 'from=2026-05-01&to=2026-05-31';
    renderIn();
    await screen.findByTestId('pnl-net');
    expect(get).toHaveBeenCalledWith('/analytics/profit-and-loss', { from: '2026-05-01', to: '2026-05-31' });
    expect(screen.getByRole('button', { name: 'Custom' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('an unknown period in the address is the default, this month', async () => {
    nav.query = 'period=fortnight';
    renderIn();
    await screen.findByTestId('pnl-net');
    expect(get).toHaveBeenCalledWith('/analytics/profit-and-loss', { from: '2026-10-01', to: '2026-10-31' });
  });

  it('each line of How it adds up draws its bar where the cascade puts it; a loss marks zero', async () => {
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    for (const r of waterfallRows(PNL).rows) {
      expect(parseFloat(barOf(r.key).style.insetInlineStart)).toBeCloseTo(r.start, 3);
      expect(parseFloat(barOf(r.key).style.width)).toBeCloseTo(Math.max(0.6, r.width), 3);
    }
    expect(document.querySelector('[data-zero]')).toBeNull();
    cleanup();
    reply = () => Promise.resolve({ ...PNL, salesEgp: 100, cogsEgp: 60, grossProfitEgp: 40, expensesEgp: 140, recoveredEgp: 0, otherIncomeEgp: 0, deliveryFeesEgp: 0, exchangeDifferenceEgp: 0, netProfitEgp: -100 });
    renderIn();
    await screen.findByTestId('pnl-waterfall');
    expect(barOf('net').className).toContain('bg-destructive');
    expect(document.querySelectorAll('[data-zero]')).toHaveLength(waterfallRows({ ...PNL, salesEgp: 100, cogsEgp: 60, grossProfitEgp: 40, expensesEgp: 140, recoveredEgp: 0, otherIncomeEgp: 0, deliveryFeesEgp: 0, exchangeDifferenceEgp: 0, netProfitEgp: -100 }).rows.length);
  });

  it('while it loads: a skeleton in the new shape — the chart beside the figures, the waterfall rows — and no spinner', async () => {
    reply = () => new Promise(() => {});
    renderIn();
    const skeleton = await screen.findByTestId('pnl-skeleton');
    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.children).toHaveLength(2);
    expect(within(skeleton).getByTestId('pnl-skeleton-hero')).toBeTruthy();
    expect(within(skeleton).getByTestId('pnl-skeleton-waterfall').querySelectorAll('[data-skeleton-line]')).toHaveLength(5);
    expect(within(skeleton).getByTestId('pnl-skeleton-chart').querySelectorAll('[data-skeleton-column]')).toHaveLength(5);
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(screen.queryByTestId('pnl-net')).toBeNull();
  });

  it('the Analytics page no longer has a Revenue by month card, nor asks for it; Top products and cycles stay', async () => {
    renderIn('en', 'page');
    await screen.findByTestId('pnl-waterfall');
    expect(document.body.textContent).not.toMatch(/Revenue by month/i);
    expect(get.mock.calls.some(([url]) => String(url).includes('revenue-by-month'))).toBe(false);
    expect(screen.getByText(en.analytics.topProducts)).toBeTruthy();
    expect(screen.getByText(en.analytics.cycleProfitability)).toBeTruthy();
  });

  it('in Arabic: Arabic words, Latin digits, amounts their own LTR runs', async () => {
    reply = () => Promise.resolve({ ...PNL, granularity: 'month', from: '2026-10-01', buckets: bucketsOf('month', 2) });
    renderIn('ar');
    await screen.findByTestId('pnl-waterfall');
    expect(screen.getByText(ar.analytics.pnl.title)).toBeTruthy();
    expect(line('gross')!.querySelector('[data-label]')!.textContent).toBe(ar.analytics.pnl.grossProfit);
    expect(line('cogs')!.querySelector('[data-label]')!.textContent).toBe(ar.analytics.pnl.breakdown.cogs);
    expect(screen.getByRole('button', { name: ar.analytics.pnl.periods.all })).toBeTruthy();
    expect(screen.getByTestId('pnl-pct').textContent).toBe('9.3% من المبيعات');
    expect(screen.getByTestId('pnl-net-value').textContent).toBe('125,045.49 EGP');
    expect(screen.getByTestId('pnl-net-note').textContent).toBe(ar.analytics.pnl.netProfit);
    expect(amountOf('cogs').querySelector('bdi[dir="ltr"]')!.textContent).toBe('−832,000');
    expect(screen.getByText(ar.analytics.pnl.largestExpenses)).toBeTruthy();
    expect(screen.getByText(ar.analytics.pnl.byTitle.month)).toBeTruthy();
    expect(within(screen.getByTestId('pnl-categories')).getByText(ar.codes.ledgerCategory.rent)).toBeTruthy();
    expect(screen.getByTestId('pnl-more').textContent).toContain('فئتان أخريان');
    const jan = screen.getByTestId('pnl-buckets').querySelector<HTMLElement>('[data-bucket="2026-01"]')!;
    expect(jan.textContent).toContain('يناير');
    expect(jan.querySelector('[data-testid="pnl-bucket-sales"]')!.textContent).toBe('مبيعات 1,000');
    expect(jan.querySelector('[data-testid="pnl-bucket-net"] bdi[dir="ltr"]')!.textContent).toBe('−50');
  });
});

/**
 * A phone-width screen, switchable mid-test as a rotation is: `matchMedia`
 * answers the app's phone query (below Tailwind's `sm`, 640px) from `width`,
 * and `resize(w)` tells every listener, as the browser does.
 */
const screenWidth = { width: 1440, listeners: new Set<() => void>() };
function installMatchMedia() {
  window.matchMedia = ((query: string) => {
    const max = Number(/max-width:\s*([\d.]+)px/.exec(query)?.[1] ?? Infinity);
    return {
      get matches() {
        return screenWidth.width <= max;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => screenWidth.listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => screenWidth.listeners.delete(fn),
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}
function resize(width: number) {
  screenWidth.width = width;
  act(() => screenWidth.listeners.forEach((fn) => fn()));
}

describe('a by-day period is shown by week — on a phone since 2026-10-19 (Option 1), on every width since 2026-12-01', () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    screenWidth.listeners.clear();
    screenWidth.width = 390;
    installMatchMedia();
    nav.query = 'period=month';
    reply = () => Promise.resolve(PNL);
  });
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  const keys = (strip: HTMLElement) => [...strip.querySelectorAll('[data-bucket]')].map((b) => b.getAttribute('data-bucket'));
  const names = (strip: HTMLElement) => [...strip.querySelectorAll('[data-bucket]')].map((b) => b.firstElementChild!.textContent);

  it('at 390px: four Saturday–Friday weeks cut to the month and today, short names, "By week"', async () => {
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(strip.getAttribute('data-folded')).toBe('week');
    expect(strip.getAttribute('data-granularity')).toBe('week');
    expect(keys(strip)).toEqual([
      '2026-09-26', // Thu–Fri Oct 1–2, cut at the month's start
      '2026-10-03',
      '2026-10-10',
      '2026-10-17', // Sat–Sun Oct 17–18, cut at today
    ]);
    expect(names(strip)).toEqual(['Oct 1', 'Oct 3', 'Oct 10', 'today']);
    expect(screen.getByText('By week')).toBeTruthy();
    // The week of the 4th lost money overall.
    expect(strip.querySelector('[data-bucket="2026-10-03"]')!.getAttribute('data-loss')).toBe('true');
    expect(strip.querySelector('[data-bucket="2026-10-10"]')!.getAttribute('data-loss')).toBeNull();
  });

  it('a week’s tile says its exact totals — the sum of its days, to the piastre', async () => {
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    // Oct 3–9 (i = 2..8): sales 1000 + i * 100.15, the 7th (i = 6) quiet.
    const sales = [2, 3, 4, 5, 7, 8].reduce((s, i) => s + Math.round((1_000 + i * 100.15) * 100), 0) / 100;
    const net = [2, 4, 5, 7, 8].reduce((s, i) => s + Math.round((150.1 + i) * 100), 0) / 100 - 2_500.5;
    expect(sales).toBe(8_904.35);
    expect(Math.round(net * 100) / 100).toBe(-1_724);
    const week = strip.querySelector<HTMLElement>('[data-bucket="2026-10-03"]')!;
    expect(week.getAttribute('aria-label')).toBe('Oct 3 – Oct 9, 2026: Sales 8,904.35 EGP, Net profit -1,724.00 EGP');
    expect(week.querySelector('[data-testid="pnl-bucket-net"]')!.textContent).toBe('−1,724');
    expect(week.querySelector('[data-testid="pnl-bucket-sales"]')!.textContent).toBe('8,904 sold');
  });

  it('tapping a week opens its own days: sales and net profit each, losses red, the week’s total under them', async () => {
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(screen.queryByTestId('pnl-week')).toBeNull();
    fireEvent.click(strip.querySelector('[data-bucket="2026-10-03"]')!);
    const week = screen.getByTestId('pnl-week');
    expect(week.getAttribute('role')).toBe('dialog');
    expect(within(week).getByRole('heading').textContent).toBe('Oct 3 – Oct 9, 2026');
    const days = [...within(week).getByTestId('pnl-week-days').querySelectorAll('li')];
    expect(days.map((d) => d.getAttribute('data-day'))).toEqual([
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
    const cell = (d: Element, id: string) => d.querySelector(`[data-testid="${id}"]`)!;
    expect(days[0].textContent).toContain('Sat, Oct 3');
    expect(days[6].textContent).toContain('Fri, Oct 9');
    expect(cell(days[0], 'pnl-day-sales').textContent).toBe('1,200.30');
    expect(cell(days[1], 'pnl-day-net').textContent).toBe('-2,500.50');
    expect(cell(days[1], 'pnl-day-net').className).toContain('text-destructive');
    expect(days[1].getAttribute('data-loss')).toBe('true');
    expect(cell(days[0], 'pnl-day-net').className).toContain('text-success');
    // The quiet day is there, at zero, not missing.
    expect(cell(days[4], 'pnl-day-sales').textContent).toBe('0.00');
    // The total is the days added up, and equals the tile's.
    expect(within(week).getByTestId('pnl-week-sales').textContent).toBe('8,904.35');
    expect(within(week).getByTestId('pnl-week-net').textContent).toBe('-1,724.00');
    expect(within(week).getByTestId('pnl-week-net').className).toContain('text-destructive');

    // Closed, and opened again on another week: that week's days, not the last ones.
    fireEvent.click(within(week).getByRole('button', { name: en.common.close }));
    expect(screen.queryByTestId('pnl-week')).toBeNull();
    fireEvent.click(strip.querySelector('[data-bucket="2026-10-17"]')!);
    const last = screen.getByTestId('pnl-week');
    expect([...last.querySelectorAll('li')].map((d) => d.getAttribute('data-day'))).toEqual(['2026-10-17', '2026-10-18']);
    // Today is named as today.
    expect(last.querySelectorAll('li')[1].textContent).toContain('today');
  });

  it('the first, cut week opens only the days inside the period', async () => {
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    fireEvent.click(strip.querySelector('[data-bucket="2026-09-26"]')!);
    const week = screen.getByTestId('pnl-week');
    expect(within(week).getByRole('heading').textContent).toBe('Oct 1 – Oct 2, 2026');
    expect([...week.querySelectorAll('li')].map((d) => d.getAttribute('data-day'))).toEqual(['2026-10-01', '2026-10-02']);
  });

  it('at 1440px the same period is the same four weeks (review 2026-12-01) — a tap opens the week’s days, and a day its own breakdown', async () => {
    screenWidth.width = 1440;
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(strip.getAttribute('data-folded')).toBe('week');
    expect(keys(strip)).toEqual(['2026-09-26', '2026-10-03', '2026-10-10', '2026-10-17']);
    expect(screen.getByText('By week')).toBeTruthy();
    expect(screen.queryByText('By day')).toBeNull();
    expect(screen.queryByTestId('pnl-buckets-more')).toBeNull();
    fireEvent.click(strip.querySelector('[data-bucket="2026-10-03"]')!);
    fireEvent.click(within(screen.getByTestId('pnl-week')).getByRole('button', { name: 'See what made Sun, Oct 4, 2026' }));
    expect(screen.queryByTestId('pnl-week')).toBeNull();
    expect(screen.getByTestId('pnl-breakdown').getAttribute('data-from')).toBe('2026-10-04');
  });

  it('every width is the same weeks: resizing between phone and desktop changes nothing and asks the API nothing; an open week stays open', async () => {
    renderIn();
    await screen.findByTestId('pnl-buckets');
    const strip = () => screen.getByTestId('pnl-buckets');
    const asked = () => get.mock.calls.filter(([url]) => url === '/analytics/profit-and-loss').length;
    const before = asked();
    expect(keys(strip())).toHaveLength(4);
    fireEvent.click(strip().querySelector('[data-bucket="2026-10-10"]')!);
    expect(screen.getByTestId('pnl-week').getAttribute('data-week')).toBe('2026-10-10');

    for (const w of [639, 640, 900, 1440, 390]) {
      resize(w);
      expect(keys(strip())).toEqual(['2026-09-26', '2026-10-03', '2026-10-10', '2026-10-17']);
      expect(screen.getByTestId('pnl-week').getAttribute('data-week')).toBe('2026-10-10');
    }
    expect(asked()).toBe(before);
  });

  it.each([
    ['week', 9, 'By week'],
    ['month', 10, 'By month'],
  ] as const)('a period the API sends by %s is the same on a phone: its own buckets, nothing to fold — a tap opens that bucket’s breakdown', async (granularity, n, says) => {
    reply = () => Promise.resolve({ ...PNL, granularity, buckets: bucketsOf(granularity, n) });
    renderIn();
    const strip = await screen.findByTestId('pnl-buckets');
    expect(strip.getAttribute('data-folded')).toBeNull();
    expect(strip.getAttribute('data-granularity')).toBe(granularity);
    expect(keys(strip)).toHaveLength(n);
    expect(screen.getByText(says)).toBeTruthy();
    fireEvent.click(strip.querySelector('[data-bucket]')!);
    expect(screen.queryByTestId('pnl-week')).toBeNull();
    expect(screen.getByTestId('pnl-breakdown')).toBeTruthy();
  });

  it('in Arabic: the heading and the opened days are Arabic, minus signs kept', async () => {
    renderIn('ar');
    const strip = await screen.findByTestId('pnl-buckets');
    expect(keys(strip)).toHaveLength(4);
    expect(screen.getByText(ar.analytics.pnl.byTitle.week)).toBeTruthy();
    expect(names(strip)[3]).toBe(ar.analytics.pnl.today);

    fireEvent.click(strip.querySelector('[data-bucket="2026-10-03"]')!);
    const week = screen.getByTestId('pnl-week');
    expect(week.textContent).toContain(ar.analytics.pnl.weekTotal);
    expect(week.textContent).toContain(ar.analytics.pnl.netProfit);
    const net = week.querySelectorAll('li')[1].querySelector('[data-testid="pnl-day-net"]')!;
    expect(net.textContent).toBe('-2,500.50');
    // The minus stays with the digits: they are one LTR run inside the cell.
    expect(net.querySelector('bdi[dir="ltr"]')!.textContent).toBe('-2,500.50');
    expect(week.querySelectorAll('li')[0].textContent).toContain('السبت');
  });
});
