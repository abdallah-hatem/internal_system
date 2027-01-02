import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
const auth = vi.hoisted(() => ({ name: 'Omar' as string | null }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'x@y.z', role: 'CORE_PARTNER', displayName: auth.name } }),
}));
const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get } }));

import DashboardPage from '@/app/[locale]/dashboard/page';
import { businessToday } from '@/lib/dates';
import { DashboardGreeting, dayPart } from './greeting';

const KPIS = {
  cashFromSalesEgp: 1000, profitOnCollectedEgp: 100, profitToCollectEgp: 50, receivables: 900,
  inventoryValue: 3000, unitsInStock: 42, lowStockAlerts: 7, activeCycles: 3,
  owedToLenders: { lines: [{ currency: 'AED', owed: '200.00', rateToEgp: '13', owedEgp: '2600.00' }], totalEgp: '2600.00', missingRate: false },
  month: { revenue: 500, collected: 400, netProfit: 60, expenses: 40 },
};
const NOTHING = {
  ...KPIS, lowStockAlerts: 0, activeCycles: 0, owedToLenders: { lines: [], totalEgp: '0.00', missingRate: false },
};
const row = (i: number, overdue: string, outstanding = '100.00') => ({
  customerId: `c${i}`, customer: `Shop ${i}`, outstanding, overdue, openOrders: 1, oldestUnpaidOn: '2026-12-01',
});
const COLLECT = { totalOwed: '900.00', totalOverdue: '42.50', customers: 3, rows: [row(1, '30.00'), row(2, '12.50'), row(3, '0.00', '500.00')] };
const CLEAR = { totalOwed: '0.00', totalOverdue: '0.00', customers: 0, rows: [] };

type Answer = unknown | Error | 'pending';
const QUIET = { rows: [], owedEgp: '0.00', expectedEgp: '0.00', accountsEgp: '0.00', afterEgp: '0.00', downPaymentsEgp: '0.00', afterWithDownPaymentsEgp: '0.00', missingRate: false };
const answers: { dash: Answer; collect: Answer; top: Answer; coming: Answer } = { dash: KPIS, collect: COLLECT, top: [], coming: QUIET };
beforeEach(() => {
  auth.name = 'Omar';
  Object.assign(answers, { dash: KPIS, collect: COLLECT, top: [], coming: QUIET });
  get.mockReset();
  get.mockImplementation((url: string) => {
    const a = url === '/coming-payments' ? answers.coming : url.startsWith('/analytics/dashboard') ? answers.dash : url.startsWith('/customers/to-collect') ? answers.collect : answers.top;
    if (a === 'pending') return new Promise(() => {});
    return a instanceof Error ? Promise.reject(a) : Promise.resolve({ data: { data: a } });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function wrap(ui: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const page = (locale: 'en' | 'ar' = 'en') => wrap(<DashboardPage />, locale);
const attention = () => screen.getByTestId('needs-attention');
const title = (id: string) => within(screen.getByTestId(id)).getByTestId('attention-title').textContent;

describe('Needs attention lists what the server says needs doing', () => {
  it('low stock, overdue, lenders — in that order, each opening its list', async () => {
    page();
    await screen.findByTestId('attention-overdue');
    const links = within(attention()).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/inventory?stock=low', '/customers?sort=balance', '/lenders']);
    expect(title('tile-lowStockAlerts')).toBe('7 products below their minimum stock');
    expect(title('attention-overdue')).toBe('2 customers are overdue — 42.50 EGP');
    expect(title('tile-owedToLenders')).toBe('Owed to lenders: 2,600.00 EGP');
    expect(screen.getByTestId('attention-count').textContent).toBe('3');
    // The first to chase is the API's first row, not whoever owes the most.
    expect(within(screen.getByTestId('attention-overdue')).getByTestId('attention-sub').textContent).toContain('Shop 1');
  });

  it('one of each reads singular; Arabic counts in Arabic', async () => {
    answers.dash = { ...KPIS, lowStockAlerts: 1 };
    answers.collect = { ...COLLECT, totalOverdue: '30.00', rows: [row(1, '30.00'), row(2, '0.00')], customers: 2 };
    page();
    await screen.findByTestId('attention-overdue');
    expect(title('tile-lowStockAlerts')).toBe('1 product below its minimum stock');
    expect(title('attention-overdue')).toContain('1 customer is overdue');
    cleanup();
    answers.dash = { ...KPIS, lowStockAlerts: 2 };
    answers.collect = COLLECT;
    page('ar');
    await screen.findByTestId('attention-overdue');
    expect(title('tile-lowStockAlerts')).toContain('منتجان');
    expect(title('attention-overdue')).toContain('عميلان متأخران');
    expect(title('attention-overdue')).toContain('42.50 EGP');
  });

  it('more overdue than the list holds: "at least", never the five shown as if they were all', async () => {
    answers.collect = { totalOwed: '9000.00', totalOverdue: '4000.00', customers: 12, rows: [1, 2, 3, 4, 5].map((i) => row(i, '10.00')) };
    page();
    await screen.findByTestId('attention-overdue');
    expect(title('attention-overdue')).toBe('At least 5 customers are overdue — 4,000.00 EGP');
    cleanup();
    // Exactly five owe, all overdue: that is all of them.
    answers.collect = { totalOwed: '500.00', totalOverdue: '50.00', customers: 5, rows: [1, 2, 3, 4, 5].map((i) => row(i, '10.00')) };
    page();
    await screen.findByTestId('attention-overdue');
    expect(title('attention-overdue')).toBe('5 customers are overdue — 50.00 EGP');
  });

  const missingGoods = (pieces: number, records = 1, over = {}) => ({
    pieces, records, first: { cycleId: 'cy-2', cycleCode: 'CYC-2026-0002', product: 'Q08 headset', productAr: null, ...over },
  });

  it('a missing piece with no answer yet: what it is, where, and it opens that cycle on its Shipment tab', async () => {
    answers.dash = { ...NOTHING, missingGoods: missingGoods(1) };
    answers.collect = CLEAR;
    page();
    const el = await screen.findByTestId('attention-missing');
    expect(attention().contains(el)).toBe(true);
    expect(title('attention-missing')).toBe('1 piece is missing, not sure yet');
    expect(within(el).getByTestId('attention-sub').textContent).toBe('Q08 headset · CYC-2026-0002');
    expect(el.getAttribute('href')).toBe('/cycles/cy-2/details?tab=shipment');
    expect(screen.getByTestId('attention-count').textContent).toBe('1');
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('several missing: how many in all, and which to start with; Arabic counts in Arabic', async () => {
    answers.dash = { ...KPIS, missingGoods: missingGoods(5, 2) };
    page();
    await screen.findByTestId('attention-missing');
    expect(title('attention-missing')).toBe('5 pieces are missing, not sure yet');
    expect(within(screen.getByTestId('attention-missing')).getByTestId('attention-sub').textContent).toBe('Start with Q08 headset · CYC-2026-0002');
    expect(screen.getByTestId('attention-count').textContent).toBe('4');
    cleanup();
    answers.dash = { ...KPIS, missingGoods: missingGoods(2, 1, { productAr: 'سماعة' }) };
    page('ar');
    await screen.findByTestId('attention-missing');
    expect(title('attention-missing')).toContain('قطعتان مفقودتان');
    expect(within(screen.getByTestId('attention-missing')).getByTestId('attention-sub').textContent).toContain('سماعة');
  });

  it('none missing, or an API that does not say: no line, and nothing claimed', async () => {
    for (const goods of [undefined, { pieces: 0, records: 0, first: null }]) {
      answers.dash = { ...NOTHING, missingGoods: goods };
      answers.collect = CLEAR;
      page();
      await screen.findByText('Nothing needs attention');
      expect(screen.queryByTestId('attention-missing')).toBeNull();
      cleanup();
    }
  });

  const samplesTooLong = (units: number, orders = 1, over = {}) => ({
    units, orders, moreThanDays: 10, first: { orderId: 'o-6', shop: 'Nile Motors', days: 73, ...over },
  });

  it('samples at a shop too long: how many, where, for how long, and one order opens itself (owner 2026-12-30)', async () => {
    answers.dash = { ...NOTHING, samplesTooLong: samplesTooLong(118) };
    answers.collect = CLEAR;
    page();
    const el = await screen.findByTestId('attention-samples');
    expect(attention().contains(el)).toBe(true);
    expect(title('attention-samples')).toBe('118 samples at shops for more than 10 days');
    expect(within(el).getByTestId('attention-sub').textContent).toBe('Nile Motors · 73 days');
    expect(el.getAttribute('href')).toBe('/sales?order=o-6');
    expect(screen.getByTestId('attention-count').textContent).toBe('1');
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('several orders too long: which to start with, and it opens Sales on Samples; Arabic counts in Arabic', async () => {
    answers.dash = { ...KPIS, samplesTooLong: samplesTooLong(122, 2) };
    page();
    await screen.findByTestId('attention-samples');
    expect(within(screen.getByTestId('attention-samples')).getByTestId('attention-sub').textContent).toBe('Start with Nile Motors · 73 days');
    expect(screen.getByTestId('attention-samples').getAttribute('href')).toBe('/sales?status=SAMPLES');
    expect(screen.getByTestId('attention-count').textContent).toBe('4');
    cleanup();
    answers.dash = { ...KPIS, samplesTooLong: samplesTooLong(1, 1, { days: 11 }) };
    page('ar');
    await screen.findByTestId('attention-samples');
    expect(title('attention-samples')).toContain('قطعة واحدة عند المحلات كعينات منذ أكثر من 10 أيام');
    expect(within(screen.getByTestId('attention-samples')).getByTestId('attention-sub').textContent).toContain('11 يوماً');
  });

  it('no samples too long, or an API that does not say: no line, and nothing claimed', async () => {
    for (const samples of [undefined, { units: 0, orders: 0, moreThanDays: 10, first: null }]) {
      answers.dash = { ...NOTHING, samplesTooLong: samples };
      answers.collect = CLEAR;
      page();
      await screen.findByText('Nothing needs attention');
      expect(screen.queryByTestId('attention-samples')).toBeNull();
      cleanup();
    }
  });

  it('a debt in a currency with no rate still needs attention, though it adds nothing to the pounds', async () => {
    answers.dash = { ...NOTHING, owedToLenders: { lines: [{ currency: 'HKD', owed: '1000.00', rateToEgp: null, owedEgp: null }], totalEgp: '0.00', missingRate: true } };
    answers.collect = CLEAR;
    page();
    const el = await screen.findByTestId('tile-owedToLenders');
    expect(attention().contains(el)).toBe(true);
    expect(el.textContent).toContain('1,000.00 HKD');
    expect(within(el).getByTestId('owed-to-lenders-no-rate')).toBeTruthy();
  });

  it('active cycles are normal running: a Right now row, and alone they need no attention (owner 2026-12-22)', async () => {
    answers.dash = { ...NOTHING, activeCycles: 3 };
    answers.collect = CLEAR;
    page();
    expect(attention().contains(await screen.findByText('Nothing needs attention'))).toBe(true);
    const el = within(screen.getByTestId('dashboard-right-now')).getByTestId('tile-activeCycles');
    expect(within(el).getByTestId('stat-figure').textContent).toBe('3');
    expect(el.getAttribute('href')).toBe('/cycles');
  });

  it('nothing to do: says so, with no count, and the zero figures stay on the page as rows with their links', async () => {
    answers.dash = NOTHING;
    answers.collect = CLEAR;
    page();
    const clear = await screen.findByText('Nothing needs attention');
    expect(attention().contains(clear)).toBe(true);
    expect(screen.queryByTestId('attention-count')).toBeNull();
    const now = within(screen.getByTestId('dashboard-right-now'));
    for (const [key, figure, href] of [
      ['lowStockAlerts', '0', '/inventory?stock=low'],
      ['owedToLenders', '0.00 EGP', '/lenders'],
      ['activeCycles', '0', '/cycles'],
    ]) {
      const el = now.getByTestId(`tile-${key}`);
      expect(within(el).getByTestId('stat-figure').textContent).toBe(figure);
      expect(el.getAttribute('href')).toBe(href);
    }
  });
});

describe('loading and failure never read as zero or as nothing to do', () => {
  it('the figures fail: no figure is drawn, the page says so, and Try again brings them', async () => {
    answers.dash = new Error('500');
    answers.collect = CLEAR;
    page();
    const alert = await screen.findByTestId('dashboard-error');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(document.querySelector('[data-testid^="tile-"]')).toBeNull();
    expect(screen.queryByTestId('stat-figure')).toBeNull();
    expect(attention().textContent).toContain(en.dashboard.attention.figuresUnknown);
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
    answers.dash = KPIS;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect((await screen.findByTestId('tile-revenue')).textContent).toContain('500.00');
    expect(screen.queryByTestId('dashboard-error')).toBeNull();
  });

  it('the figures fail but overdue is known: overdue is still listed', async () => {
    answers.dash = new Error('500');
    page();
    await screen.findByTestId('dashboard-error');
    expect(await screen.findByTestId('attention-overdue')).toBeTruthy();
  });

  it('who is overdue fails: neither "nothing overdue" nor "nothing needs attention"', async () => {
    answers.dash = NOTHING;
    answers.collect = new Error('500');
    page();
    await waitFor(() => expect(screen.getByTestId('receivables-overdue').textContent).toBe(en.dashboard.overdueUnknown));
    expect(within(attention()).getByRole('alert').textContent).toBe(en.dashboard.attention.overdueUnknown);
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
    expect(screen.queryByText('Nothing overdue')).toBeNull();
    // The balance itself did arrive, and shows.
    expect(screen.getByTestId('tile-receivables').textContent).toContain('900.00');
  });

  it('who is overdue still loading: a placeholder, no verdict and no count', async () => {
    answers.dash = NOTHING;
    answers.collect = 'pending';
    page();
    await screen.findByTestId('tile-revenue');
    expect(within(attention()).getAllByTestId('skeleton-row')).toHaveLength(1);
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
    expect(screen.queryByText('Nothing overdue')).toBeNull();
    cleanup();
    answers.dash = KPIS;
    page();
    await screen.findByTestId('tile-revenue');
    expect(screen.queryByTestId('attention-count')).toBeNull();
  });

  it('top products fail: an error, not "No sales yet"', async () => {
    answers.top = new Error('500');
    page();
    const card = await screen.findByTestId('top-products');
    expect((await within(card).findByRole('alert')).textContent).toBe(en.dashboard.topProductsError);
    expect(within(card).queryByText('No sales yet')).toBeNull();
  });
});

describe('the headline figures say what they are made of', () => {
  it('To collect: the profit still to come and what is overdue, from the server', async () => {
    page();
    const el = await screen.findByTestId('tile-receivables');
    expect(within(el).getByTestId('stat-badge').textContent).toBe('+50 profit to come');
    await waitFor(() => expect(within(el).getByTestId('receivables-overdue').textContent).toBe('42.50 EGP of it overdue'));
    expect(within(el).getByTestId('stat-figure').textContent).toBe('900.00 EGP');
  });

  it('nothing overdue, once known, is said', async () => {
    answers.collect = { ...COLLECT, totalOverdue: '0.00', rows: [row(3, '0.00')] };
    page();
    await waitFor(() => expect(screen.getByTestId('receivables-overdue').textContent).toBe('Nothing overdue'));
    expect(screen.queryByTestId('attention-overdue')).toBeNull();
  });

  it('a losing month keeps its minus and its loss tone, with the revenue under it', async () => {
    answers.dash = { ...KPIS, month: { ...KPIS.month, netProfit: -1234567.89 } };
    page();
    const el = await screen.findByTestId('tile-netProfit');
    expect(within(el).getByTestId('stat-figure').textContent).toBe('-1,234,567.89 EGP');
    expect(el.getAttribute('data-tone')).toBe('loss');
    expect(within(el).getByTestId('net-profit-sold').textContent).toBe('500.00 EGP sold');
  });

  it('huge amounts are shown whole, never abbreviated or cut', async () => {
    const huge = 123456789012.55;
    answers.dash = { ...KPIS, inventoryValue: huge, cashFromSalesEgp: huge, month: { ...KPIS.month, revenue: huge } };
    page();
    await screen.findByTestId('tile-revenue');
    for (const key of ['stock', 'cashFromSales', 'revenue']) {
      const figure = within(screen.getByTestId(`tile-${key}`)).getByTestId('stat-figure');
      expect(figure.textContent, key).toBe('123,456,789,012.55 EGP');
      expect(figure.className).not.toMatch(/truncate|overflow-hidden/);
    }
    // A row whose figure does not fit beside its label drops it to the next line.
    const row_ = within(screen.getByTestId('tile-stock')).getByTestId('stat-figure').parentElement!;
    expect(row_.className.split(/\s+/)).toContain('flex-wrap');
  });
});

describe('the greeting', () => {
  it.each([
    ['2026-12-22T21:59:00Z', 'evening'], // 23:59 in Cairo
    ['2026-12-22T22:00:00Z', 'morning'], // midnight
    ['2026-12-22T09:59:00Z', 'morning'],
    ['2026-12-22T10:00:00Z', 'afternoon'],
    ['2026-12-22T14:59:00Z', 'afternoon'],
    ['2026-12-22T15:00:00Z', 'evening'],
    ['2026-07-22T09:00:00Z', 'afternoon'], // summer time: noon
  ])('%s is %s in Cairo', (at, part) => {
    expect(dayPart(new Date(at))).toBe(part);
  });

  it("names the partner and Cairo's day, not UTC's", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T22:30:00Z')); // 00:30 on the 18th in Cairo
    wrap(<DashboardGreeting name="Omar" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning, Omar');
    expect(screen.getByTestId('dashboard-date').textContent).toBe('Friday 18 December 2026');
    cleanup();
    wrap(<DashboardGreeting name="عمر" />, 'ar');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('صباح الخير يا عمر');
    expect(screen.getByTestId('dashboard-date').textContent).toBe('الجمعة 18 ديسمبر 2026');
  });

  it.each([null, undefined, '', '   '])('no name (%j): greets without a stray comma', (name) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T08:00:00Z'));
    wrap(<DashboardGreeting name={name} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning');
  });
});

describe('a repeating bill in Needs attention (§9, owner 2027-01-01)', () => {
  const day = (n: number) => new Date(Date.parse(`${businessToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const bill = (n: number, over: object = {}) => ({
    kind: 'BILL', id: `b${n}`, name: 'Server rent', amount: '645.00', currency: 'EGP', amountEgp: '645.00', dueOn: day(n), late: n < 0, due: true, ...over,
  });
  const coming = (...rows: object[]) => ({ ...QUIET, rows });

  it.each([
    [3, 'Server rent is due in 3 days'],
    [1, 'Server rent is due tomorrow'],
    [0, 'Server rent is due today'],
    [-1, 'Server rent is 1 day late'],
    [-9, 'Server rent is 9 days late'],
  ])('%i days away reads "%s" and opens the window to pay it', async (n, words) => {
    answers.coming = coming(bill(n));
    page();
    await screen.findByTestId('attention-bills');
    expect(title('attention-bills')).toBe(words);
    expect(screen.getByTestId('attention-bills').getAttribute('href')).toBe(`/dashboard?bill=b${n}`);
  });

  it('not yet due, freight left and a guess are not for today: nothing here', async () => {
    answers.coming = coming(
      bill(20, { due: false }),
      { kind: 'HANDOVER', id: 'h', number: 1, cycle: { id: 'c', code: 'C' }, amount: '2000.00', currency: 'AED', amountEgp: '1.00' },
    );
    answers.dash = NOTHING;
    answers.collect = CLEAR;
    page();
    expect(await screen.findByText('Nothing needs attention')).toBeTruthy();
    expect(screen.getAllByTestId('coming-row')).toHaveLength(2);
  });

  it('several say how many, and name the first', async () => {
    answers.coming = coming(bill(-2), bill(1, { name: 'Domain' }));
    page();
    await screen.findByTestId('attention-bills');
    expect(title('attention-bills')).toBe('2 bills to pay');
    expect(within(screen.getByTestId('attention-bills')).getByTestId('attention-sub').textContent).toBe('Start with Server rent');
  });

  it('not answered, or failed, is never "Nothing needs attention"', async () => {
    Object.assign(answers, { dash: NOTHING, collect: CLEAR, coming: 'pending' });
    page();
    await screen.findByTestId('dashboard-headlines');
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
    cleanup();
    answers.coming = new Error('down');
    page();
    expect(await screen.findByText('Repeating bills could not be checked.')).toBeTruthy();
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });
});
