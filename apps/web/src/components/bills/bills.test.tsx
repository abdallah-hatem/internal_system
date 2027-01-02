import { readFileSync } from 'node:fs';
import { useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { businessToday } from '@/lib/dates';
import { ComingPayments } from '@/components/dashboard/coming-payments';
import { BillWindows } from './bill-windows';
import { BILL_CATEGORIES, BILL_REMIND_BEFORE, daysUntil, showBills, type Bill, type ComingData, type ComingRow } from './bills';

/**
 * What is still to pay, and the bills that repeat (§12, §9, owner 2027-01-01).
 * What these windows must never do: pay twice, pay a month nobody meant, lose
 * what was typed, or show a guess as something owed.
 */

const state = vi.hoisted(() => ({
  bills: [] as unknown, coming: {} as unknown, get: vi.fn(), post: vi.fn(), put: vi.fn(), listeners: new Set<() => void>(),
}));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/lib/currency-rates', () => ({ useCurrencyRates: () => ({ AED: 14.5, USD: 53 }) }));
vi.mock('@/lib/api', () => ({ api: { get: state.get, post: state.post, put: state.put } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
// As Next does it: history.pushState and replaceState move useSearchParams.
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => {
    const query = useSyncExternalStore(
      (on) => (state.listeners.add(on), () => state.listeners.delete(on)),
      () => window.location.search,
    );
    return new URLSearchParams(query);
  },
}));

const moved = () => state.listeners.forEach((l) => l());
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
  for (const k of ['pushState', 'replaceState'] as const) {
    const was = window.history[k].bind(window.history);
    window.history[k] = (...a: Parameters<History['pushState']>) => { was(...a); moved(); };
  }
});

const dayFrom = (n: number) => new Date(Date.parse(`${businessToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rent = (over: Partial<Bill> = {}): Bill => ({
  id: 'b-1', name: 'Server rent', category: 'server', amount: '645.00', currency: 'EGP', every: 'MONTH',
  nextDueOn: dayFrom(2), thenOn: dayFrom(33), remindDaysBefore: 3, due: true, late: false, ...over,
});
const comingOf = (rows: Partial<ComingRow>[], over: Partial<ComingData> = {}): ComingData => ({
  rows: rows as ComingRow[], owedEgp: '29705.60', expectedEgp: '29060.60', accountsEgp: '95500.00', afterEgp: '36733.80', downPaymentsEgp: '0.00', afterWithDownPaymentsEgp: '36733.80', missingRate: false, ...over,
});

beforeEach(() => {
  window.history.replaceState(null, '', '/en/dashboard?keep=1');
  state.bills = [rent()];
  state.coming = comingOf([]);
  state.get.mockReset().mockImplementation((url: string) => {
    const a = url === '/recurring-bills' ? state.bills : url === '/coming-payments' ? state.coming
      : [{ partnerUserId: 'p-2', name: 'Partner Two', active: true }, { partnerUserId: 'p-3', name: 'Gone', active: false }];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve({ data: { data: a } });
  });
  state.post.mockReset().mockResolvedValue({ data: { data: {} } });
  state.put.mockReset().mockResolvedValue({ data: { data: {} } });
});
afterEach(cleanup);

function show(ui: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const open = (next: Parameters<typeof showBills>[0]) => act(() => showBills(next));
const amountIn = (d: HTMLElement) => d.querySelector<HTMLInputElement>('input[id$="-amount"]')!;
const submit = (d: HTMLElement) => fireEvent.submit(d.querySelector('form') ?? d.closest('form')!);
const payWindow = async () => {
  await screen.findByTestId('bill-pay-save');
  return screen.getByTestId('bill-pay');
};
const refusal = (code: string, params: object) => Object.assign(new Error(code), { response: { data: { error: { code, message: code, params } } } });

describe('paying a bill', () => {
  it('opens on the usual amount and today, and sends the day it is for', async () => {
    show(<BillWindows />);
    open({ bill: 'b-1' });
    const d = await payWindow();
    expect(Number(amountIn(d).value.replace(/,/g, ''))).toBe(645);
    submit(d);
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(1));
    expect(state.post).toHaveBeenCalledWith('/recurring-bills/b-1/pay', { dueOn: dayFrom(2), amount: 645, currency: 'EGP', paidOn: businessToday() });
    await waitFor(() => expect(screen.queryByTestId('bill-pay')).toBeNull());
    expect(window.location.search).toBe('?keep=1');
  });

  it('pressed twice, it is sent once', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    show(<BillWindows />);
    open({ bill: 'b-1' });
    const d = await payWindow();
    submit(d);
    submit(d);
    expect(state.post).toHaveBeenCalledTimes(1);
  });

  it('another partner paid it meanwhile: refused in words, the day and the amount typed stay as they were', async () => {
    state.post.mockRejectedValue(refusal('BILL_ALREADY_PAID', { name: 'Server rent', date: dayFrom(33) }));
    show(<BillWindows />);
    open({ bill: 'b-1' });
    const d = await payWindow();
    fireEvent.change(amountIn(d), { target: { value: '700' } });
    state.bills = [rent({ nextDueOn: dayFrom(33), due: false })];
    submit(d);
    expect((await screen.findByTestId('bill-refusal')).textContent).toContain('already paid');
    await waitFor(() => expect(state.get.mock.calls.filter(([u]) => u === '/recurring-bills').length).toBeGreaterThan(1));
    expect(Number(amountIn(d).value)).toBe(700);
    submit(d);
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(2));
    // Never the next month's by itself: still the day it was opened for.
    expect(state.post.mock.calls[1][1]).toMatchObject({ dueOn: dayFrom(2), amount: 700 });
  });

  it.each(['0', '', '-5'])('an amount of "%s" is stopped before it is sent', async (typed) => {
    show(<BillWindows />);
    open({ bill: 'b-1' });
    const d = await payWindow();
    fireEvent.change(amountIn(d), { target: { value: typed } });
    if (Number(amountIn(d).value) > 0) return; // the field itself dropped the minus
    submit(d);
    expect((await screen.findByTestId('bill-refusal')).textContent).toContain('more than zero');
    expect(state.post).not.toHaveBeenCalled();
  });

  it('in dirhams it carries the rate; an old alert says nothing is due yet', async () => {
    state.bills = [rent({ currency: 'AED', amount: '50.00', due: false })];
    show(<BillWindows />);
    open({ bill: 'b-1' });
    const d = await payWindow();
    expect(screen.getByTestId('bill-not-due').textContent).toContain('Nothing is due yet');
    submit(d);
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(1));
    expect(state.post.mock.calls[0][1]).toMatchObject({ currency: 'AED', amount: 50, fxRateToEgp: 14.5 });
  });

  it('a bill that was stopped says so, with nothing to press but Close', async () => {
    show(<BillWindows />);
    open({ bill: 'nope' });
    expect(await screen.findByText(en.bills.goneHint)).toBeTruthy();
    expect(screen.queryByTestId('bill-pay-save')).toBeNull();
  });

  it('could not be read: says so, and never that it is gone', async () => {
    state.bills = new Error('down');
    show(<BillWindows />);
    open({ bill: 'b-1' });
    expect(await screen.findByText(en.bills.loadFailed)).toBeTruthy();
    expect(screen.queryByText(en.bills.goneHint)).toBeNull();
  });
});

describe('the list and a bill’s form', () => {
  it('add, closed without saving, opened again: empty; paying from the list comes back to it', async () => {
    show(<BillWindows />);
    open('list');
    fireEvent.click(await screen.findByTestId('bill-add'));
    const form = screen.getByTestId('bill-form');
    expect(screen.queryByTestId('bills-list')).toBeNull();
    fireEvent.change(form.querySelector('input[name="name"]')!, { target: { value: 'Rent' } });
    fireEvent.click(form.querySelector('[data-dialog-cancel]')!);
    fireEvent.click(await screen.findByTestId('bill-add'));
    expect(screen.getByTestId('bill-form').querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe('');
    fireEvent.click(screen.getByTestId('bill-form').querySelector('[data-dialog-cancel]')!);
    fireEvent.click(await screen.findByTestId('bill-row-pay'));
    fireEvent.click((await payWindow()).querySelector('[data-dialog-cancel]')!);
    expect(await screen.findByTestId('bills-list')).toBeTruthy();
  });

  it('says what is missing, one at a time, and sends nothing', async () => {
    show(<BillWindows />);
    open('list');
    fireEvent.click(await screen.findByTestId('bill-add'));
    const form = screen.getByTestId('bill-form');
    const says = async (text: string) => {
      submit(form);
      expect((await screen.findByTestId('bill-refusal')).textContent).toBe(text);
    };
    await says(en.bills.needsName);
    fireEvent.change(form.querySelector('input[name="name"]')!, { target: { value: '   ' } });
    await says(en.bills.needsName);
    fireEvent.change(form.querySelector('input[name="name"]')!, { target: { value: 'Server rent' } });
    await says(en.errors.LEDGER_AMOUNT_NOT_POSITIVE);
    fireEvent.change(amountIn(form), { target: { value: '645' } });
    await says(en.ledger.chooseCategory);
    fireEvent.click(form.querySelector('[data-category="server"]')!);
    await says(en.bills.needsDay);
    expect(state.post).not.toHaveBeenCalled();
  });

  it('editing keeps what was not touched, and a refusal keeps what was typed', async () => {
    state.put.mockRejectedValueOnce(refusal('BILL_DAY_TOO_FAR', { date: '2029-01-01' }));
    show(<BillWindows />);
    open('list');
    fireEvent.click(await screen.findByTestId('bill-edit'));
    const form = screen.getByTestId('bill-form');
    fireEvent.change(amountIn(form), { target: { value: '700' } });
    submit(form);
    expect((await screen.findByTestId('bill-refusal')).textContent).toContain('more than a year away');
    expect(Number(amountIn(form).value)).toBe(700);
    submit(form);
    await waitFor(() => expect(state.put).toHaveBeenCalledTimes(2));
    expect(state.put).toHaveBeenLastCalledWith('/recurring-bills/b-1', {
      name: 'Server rent', category: 'server', amount: 700, currency: 'EGP', every: 'MONTH', nextDueOn: dayFrom(2), remindDaysBefore: 3,
    });
  });

  it('stopping asks first', async () => {
    show(<BillWindows />);
    open('list');
    fireEvent.click(await screen.findByTestId('bill-edit'));
    fireEvent.click(screen.getByTestId('bill-stop'));
    expect(state.post).not.toHaveBeenCalled();
    const ask = screen.getByTestId('bill-stop-dialog');
    fireEvent.submit(ask.querySelector('form')!);
    await waitFor(() => expect(state.post).toHaveBeenCalledWith('/recurring-bills/b-1/stop'));
  });

  it('none yet says how to add one; not read says that instead', async () => {
    state.bills = [];
    show(<BillWindows />);
    open('list');
    expect(await screen.findByText(en.bills.none)).toBeTruthy();
    cleanup();
    state.bills = new Error('down');
    show(<BillWindows />);
    expect(await screen.findByText(en.bills.loadFailed)).toBeTruthy();
    expect(screen.queryByText(en.bills.none)).toBeNull();
  });

  it('offers what the server takes, and nothing it refuses', () => {
    const api = readFileSync('../api/src/common/recurring-bills.ts', 'utf8');
    expect(api).toContain(`BILL_REMIND_BEFORE = [${BILL_REMIND_BEFORE.join(', ')}]`);
    expect(BILL_CATEGORIES).toContain('server');
    expect(BILL_CATEGORIES).not.toContain('extra_freight');
  });
});

describe('the Coming payments card', () => {
  const cycle = { id: 'c-2', code: 'CYC-2026-0002' };
  const ROWS: Partial<ComingRow>[] = [
    { kind: 'BILL', id: 'b-1', name: 'Server rent', amount: '645.00', currency: 'EGP', amountEgp: '645.00', dueOn: dayFrom(-2), late: true, due: true, every: 'YEAR', category: 'server' },
    { kind: 'SUPPLIER', id: 'o-1', name: 'Factory One', cycle, amount: '100.00', currency: 'USD', amountEgp: '5300.00' },
    { kind: 'LENDER', id: 'f-1', lenderId: 'l-1', name: 'A friend', cycle: null, amount: '10.00', currency: 'GBP', amountEgp: null, dueOn: businessToday() },
    { kind: 'HANDOVER', id: 'h-1', number: 1, cycle, amount: '2000.00', currency: 'AED', amountEgp: '29060.60' },
    { kind: 'ONWARD_FREIGHT', id: 'c-3', cycle: { id: 'c-3', code: 'CYC-2026-0003' }, pieces: 100, amount: '2000.00', currency: 'AED', amountEgp: '29060.60', estimate: true },
  ];

  it('each line opens where it is paid; only the guess says About', async () => {
    state.coming = comingOf(ROWS);
    show(<ComingPayments />);
    const rows = await screen.findAllByTestId('coming-row');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      '/dashboard?bill=b-1', '/cycles?open=o-1&view=purchases', '/lenders/l-1', '/cycles/c-2/details?tab=shipment', '/cycles/c-3/details?tab=shipment',
    ]);
    expect(rows.map((r) => within(r).queryByTestId('coming-about') !== null)).toEqual([false, false, false, false, true]);
    expect(rows[0].textContent).toContain('2 days late');
    expect(rows[0].textContent).toContain('every year');
    expect(rows[2].textContent).toContain('today');
    expect(rows[2].textContent).toContain('No rate');
    expect(rows[3].textContent).toContain('Handover 1');
    expect(rows[4].textContent).toContain('100 pieces');
  });

  it('a bill opens its window over the page; held with a key, the link is left alone', async () => {
    state.coming = comingOf(ROWS);
    show(<><ComingPayments /><BillWindows /></>);
    const [bill] = await screen.findAllByTestId('coming-row');
    const stay = (e: Event) => e.preventDefault();
    document.addEventListener('click', stay);
    fireEvent.click(bill, { metaKey: true });
    expect(window.location.search).toBe('?keep=1');
    document.removeEventListener('click', stay);
    fireEvent.click(bill);
    expect(window.location.search).toBe('?keep=1&bill=b-1');
    expect(await payWindow()).toBeTruthy();
  });

  it('not enough in the accounts: says short by how much, never a minus called left', async () => {
    state.coming = comingOf(ROWS, { afterEgp: '-1250.50', missingRate: true });
    show(<ComingPayments />);
    const after = await screen.findByTestId('coming-after');
    expect(after.textContent).toContain('Short by');
    expect(after.textContent).toContain('1,250.50');
    expect(after.textContent).not.toContain('-');
    expect(screen.getByTestId('coming-no-rate')).toBeTruthy();
  });

  it('down payments: said under the accounts, and what they change under what is short', async () => {
    state.coming = comingOf(ROWS, { accountsEgp: '95512.07', afterEgp: '-154219.68', downPaymentsEgp: '100000.00', afterWithDownPaymentsEgp: '-54219.68' });
    show(<ComingPayments />);
    const accounts = await screen.findByTestId('coming-accounts');
    expect(accounts.querySelector('dd')!.textContent).toContain('95,512.07');
    expect(within(accounts).getByTestId('coming-down').textContent).toBe('+ 100,000.00 customers’ down payments');
    expect(screen.getByTestId('coming-after').textContent).toContain('154,219.68');
    expect(screen.getByTestId('coming-after-with').textContent).toBe('54,219.68 if you use them');
  });

  it('enough only with the down payments: says what would be left, not a second shortage', async () => {
    state.coming = comingOf(ROWS, { afterEgp: '-1250.50', downPaymentsEgp: '2000.00', afterWithDownPaymentsEgp: '749.50' });
    show(<ComingPayments />);
    expect((await screen.findByTestId('coming-after-with')).textContent).toBe('749.50 left if you use them');
  });

  it.each(['0.00', '-5.00', undefined])('no down payments (%s): the card says nothing of them', async (downPaymentsEgp) => {
    state.coming = comingOf(ROWS, { downPaymentsEgp } as Partial<ComingData>);
    show(<ComingPayments />);
    await screen.findByTestId('coming-after');
    expect(screen.queryByTestId('coming-down')).toBeNull();
    expect(screen.queryByTestId('coming-after-with')).toBeNull();
  });

  it('nothing to pay says so only when the server said it; a failure offers Try again', async () => {
    show(<ComingPayments />);
    expect(await screen.findByText(en.comingPayments.none)).toBeTruthy();
    cleanup();
    state.coming = new Error('down');
    show(<ComingPayments />);
    expect(await screen.findByText(en.comingPayments.failed)).toBeTruthy();
    expect(screen.queryByText(en.comingPayments.none)).toBeNull();
    state.coming = comingOf(ROWS);
    fireEvent.click(screen.getByText(en.comingPayments.tryAgain));
    expect(await screen.findAllByTestId('coming-row')).toHaveLength(5);
  });

  it('a long list stays short until asked for, and nothing is left out of the totals', async () => {
    state.coming = comingOf(Array.from({ length: 9 }, (_, i) => ({ ...ROWS[1], id: `o-${i}` })));
    show(<ComingPayments />);
    expect(await screen.findAllByTestId('coming-row')).toHaveLength(6);
    fireEvent.click(screen.getByText('Show all 9'));
    expect(screen.getAllByTestId('coming-row')).toHaveLength(9);
    expect(screen.queryByTestId('coming-all')).toBeNull();
  });

  it('Arabic says it in Arabic, the numbers left to right', async () => {
    state.coming = comingOf(ROWS);
    show(<ComingPayments />, 'ar');
    const rows = await screen.findAllByTestId('coming-row');
    expect(rows[0].textContent).toContain('متأخرة يومين');
    expect(rows[4].textContent).toContain('100 قطعة');
    expect(rows[3].querySelector('[data-slot="money"]')!.getAttribute('dir')).toBe('ltr');
  });

  it('days are counted in whole days, both ways', () => {
    expect([daysUntil(businessToday()), daysUntil(dayFrom(1)), daysUntil(dayFrom(-7)), daysUntil(dayFrom(31))]).toEqual([0, 1, -7, 31]);
  });
});
