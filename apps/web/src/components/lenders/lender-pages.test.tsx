import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddress } from '@/test/address';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import LendersPage from '@/app/[locale]/lenders/page';
import LenderPage from '@/app/[locale]/lenders/[id]/page';
import { ToastProvider } from '@/components/ui/toast';
import { addMonths } from '@/components/sales/contract-plan';
import { businessToday } from '@/lib/dates';

/**
 * Lenders and one lender (owner 2026-12-24, design A for both), and the
 * pop-ups about their money (pictures 16, 17 and 20). What each must never do:
 * say a figure the API did not send, record something twice, or choose a debt
 * for the reader.
 */

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER',
  lenders: {} as unknown,
  lender: {} as unknown,
  rates: [] as { currency: string; rateToEgp: string }[],
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useParams: () => ({ locale: 'en', id: 'l-1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/en/lenders',
  useSearchParams: () => useAddress(),
}));
vi.mock('@/lib/currency-rates', () => ({
  useCurrencyRates: () => Object.fromEntries(state.rates.map((r) => [r.currency, Number(r.rateToEgp)])),
}));
vi.mock('@/lib/api', () => ({
  api: { get: state.get, post: state.post, put: state.put, delete: state.remove },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

const today = businessToday();
const daysFromToday = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);

const standing = (over: Record<string, unknown> = {}) => ({
  owed: [{ currency: 'USD', owed: '1000.00' }],
  repaidPercent: 67,
  repaid: [{ currency: 'USD', amount: '2000.00' }],
  repaidEgp: '100800.00',
  exchangeDiffEgp: '1200.00',
  lastRepaidOn: '2026-10-05',
  overdueAmounts: [],
  overdueSince: null,
  nextDue: null,
  owedToday: { totalEgp: '50860.00', missingRate: false },
  ...over,
});
const repayment = (over: Record<string, unknown> = {}) => ({
  id: 'r-1', paidOn: '2026-10-05', amountEgp: '100800.00', rateToEgp: '50.4000', cleared: '2000.00',
  clearedAtOrderRateEgp: '99600.00', exchangeDiffEgp: '1200.00', reversedAt: null, reversalReason: null, ...over,
});
const financing = (over: Record<string, unknown> = {}) => ({
  id: 'f-1', lender: { id: 'l-1', name: 'Hassan' }, purchaseOrder: { id: 'po-1', reference: 'PO-2026-0005' }, handover: null,
  cycle: { id: 'c-1', code: 'CYC-2026-0002', status: 'SELLING' }, currency: 'USD', amount: '3000.00', fxRateToEgp: '49.8000',
  amountEgp: '149400.00', paidOn: '2026-07-08', removedAt: null, repaid: '2000.00', owed: '1000.00', repaidPercent: 67,
  paidEgp: '100800.00', exchangeDiffEgp: '1200.00', repayments: [repayment()], plan: null, ...over,
});
const plan = (over: Record<string, unknown> = {}) => ({
  id: 'pl-1', agreedOn: '2026-10-10', total: '1000.00', paid: '0.00', remaining: '1000.00', overdue: '0.00', isOverdue: false,
  instalments: [
    { id: 'i-1', sequence: 1, dueOn: '2027-01-10', amount: '500.00', paid: '0.00', outstanding: '500.00', state: 'UPCOMING' },
    { id: 'i-2', sequence: 2, dueOn: '2027-02-10', amount: '500.00', paid: '0.00', outstanding: '500.00', state: 'UPCOMING' },
  ],
  ...over,
});
/** A second debt, in dirhams, never repaid. */
const dirhams = (over: Record<string, unknown> = {}) =>
  financing({
    id: 'f-2', purchaseOrder: { id: 'po-2', reference: 'PO-2026-0009' }, currency: 'AED', amount: '7000.00', fxRateToEgp: '13.0000',
    amountEgp: '91000.00', repaid: '0.00', owed: '7000.00', repaidPercent: 0, paidEgp: '0.00', exchangeDiffEgp: '0.00', repayments: [], ...over,
  });
const lender = (over: Record<string, unknown> = {}) => ({
  id: 'l-1', name: 'Hassan', phone: null, financingCount: 1, open: [financing()], ...standing(), ...over,
});
const meta = (over: Record<string, unknown> = {}) => ({
  owedEgp: '147810.00', overdueEgp: '48475.00', overdueAmounts: [{ currency: 'AED', amount: '3500.00' }],
  nextDue: { dueOn: '2027-01-10', amounts: [{ currency: 'USD', amount: '500.00' }] }, missingRate: false, ...over,
});

function show(ui: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const text = (id: string) => screen.getByTestId(id).textContent!.replace(/\s+/g, ' ');
const t = en.lenders;

beforeEach(() => {
  state.role = 'CORE_PARTNER';
  state.rates = [{ currency: 'USD', rateToEgp: '50.86' }, { currency: 'AED', rateToEgp: '13.85' }];
  for (const f of [state.get, state.post, state.put, state.remove]) f.mockReset();
  state.lenders = { data: [lender()], meta: meta() };
  state.lender = { data: { id: 'l-1', name: 'Hassan', phone: null, notes: null, ...standing(), financings: [financing()] } };
  state.get.mockImplementation((url: string, opts?: { params?: { rateToEgp: string } }) => {
    if (url === '/lenders') return Promise.resolve({ data: state.lenders });
    if (url === '/lenders/l-1') return Promise.resolve({ data: state.lender });
    if (url.endsWith('/quote')) {
      const owed = url.includes('f-2') ? 7000 : 1000;
      return Promise.resolve({ data: { data: { owed: String(owed), settlingEgp: (owed * Number(opts!.params!.rateToEgp)).toFixed(2) } } });
    }
    return Promise.reject(new Error(url));
  });
});
afterEach(cleanup);

describe('the Lenders page', () => {
  const card = () => screen.findByTestId('lender-card');

  it('says what is left, what it is in pounds, how far it is repaid, and the three figures', async () => {
    show(<LendersPage />);
    const c = (await card()).textContent!;
    expect(c).toContain('1,000.00 USD');
    expect(c).toContain('about 50,860.00 EGP today');
    expect(c).toContain('67% repaid');
    expect(text('figure-owed')).toContain('147,810.00 EGP');
    expect(text('figure-overdue')).toContain('48,475.00 EGP');
    expect(text('figure-next')).toBe('Due next, Jan 10, 2027500.00 USD');
  });

  it.each([
    ['late', { overdueAmounts: [{ currency: 'AED', amount: '3500.00' }], overdueSince: daysFromToday(-4), nextDue: { dueOn: daysFromToday(9), amounts: [{ currency: 'AED', amount: '1.00' }] } }, '3,500.00 AED overdue 4 days', 'bad'],
    ['late since yesterday', { overdueAmounts: [{ currency: 'AED', amount: '1.00' }], overdueSince: daysFromToday(-1) }, '1.00 AED overdue 1 day', 'bad'],
    ['late in two currencies', { overdueAmounts: [{ currency: 'AED', amount: '3500.00' }, { currency: 'USD', amount: '500.00' }], overdueSince: daysFromToday(-4) }, '3,500.00 AED + 500.00 USD overdue 4 days', 'bad'],
    ['due today', { nextDue: { dueOn: today, amounts: [{ currency: 'USD', amount: '500.00' }] } }, '500.00 USD due today', 'next'],
    ['due later', { nextDue: { dueOn: '2027-01-10', amounts: [{ currency: 'USD', amount: '500.00' }] } }, '500.00 USD due Jan 10, 2027', 'next'],
    ['all repaid', { owed: [], repaidPercent: 100, lastRepaidOn: '2026-11-02' }, 'Repaid in full on Nov 2, 2026', 'good'],
  ])('%s: one pill says it', async (_, over, said, tone) => {
    state.lenders = { data: [lender(over)], meta: meta() };
    show(<LendersPage />);
    await card();
    expect(text('lender-pill')).toBe(said);
    expect(screen.getByTestId('lender-pill').getAttribute('data-tone')).toBe(tone);
  });

  it('owed with no plan, or never having paid for anything, makes no pill and no made-up percent', async () => {
    state.lenders = {
      data: [lender({ financingCount: 0, open: [], owed: [], repaidPercent: null, repaid: [], lastRepaidOn: null })],
      meta: meta({ owedEgp: '0.00', overdueAmounts: [], overdueEgp: '0.00', nextDue: null }),
    };
    show(<LendersPage />);
    const c = await card();
    expect(screen.queryByTestId('lender-pill')).toBeNull();
    expect(c.textContent).toContain(t.nothingOwed);
    expect(c.textContent).not.toContain('%');
    expect(c.textContent).not.toContain('0.00');
    expect(text('figure-owed')).toContain(t.nothingOwed);
    expect(text('figure-overdue')).toContain(t.nothingOverdue);
    expect(text('figure-next')).toContain(t.nothingPlanned);
    // Nothing to repay, so the button opens them instead.
    expect(within(c).queryByTestId('card-record-repayment')).toBeNull();
    expect(within(c).getByRole('link', { name: 'Open: Hassan' })).toBeTruthy();
  });

  it('a currency with no rate is said to be missing, never counted as nothing', async () => {
    state.lenders = {
      data: [lender({ owedToday: { totalEgp: '0.00', missingRate: true } })],
      meta: meta({ owedEgp: '0.00', overdueEgp: '0.00', missingRate: true }),
    };
    show(<LendersPage />);
    const c = await card();
    expect(c.textContent).toContain(t.noRate);
    expect(c.textContent).not.toContain('0.00 EGP');
    expect(text('figure-owed')).toContain('—');
    expect(text('figure-overdue')).toContain('3,500.00 AED');
  });

  it('the figures are of everybody, whatever is searched for; no match can be cleared', async () => {
    show(<LendersPage />);
    await card();
    fireEvent.change(screen.getByPlaceholderText(t.search), { target: { value: 'nobody' } });
    expect(screen.queryByTestId('lender-card')).toBeNull();
    expect(text('figure-owed')).toContain('147,810.00 EGP');
    fireEvent.click(screen.getByRole('button', { name: en.common.clearSearch }));
    expect(screen.getByTestId('lender-card')).toBeTruthy();
  });

  it('the search is in the address: there on a second visit, gone when cleared', async () => {
    window.history.replaceState(null, '', '/en/lenders?q=nobody');
    show(<LendersPage />);
    expect(await screen.findByRole('button', { name: en.common.clearSearch })).toBeTruthy();
    expect(screen.getByPlaceholderText<HTMLInputElement>(t.search).value).toBe('nobody');
    fireEvent.click(screen.getByRole('button', { name: en.common.clearSearch }));
    expect(screen.getByTestId('lender-card')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('a list that failed to load does not say there are no lenders', async () => {
    state.get.mockRejectedValue(new Error('offline'));
    show(<LendersPage />);
    expect(await screen.findByTestId('load-error')).toBeTruthy();
    expect(screen.queryByText(t.emptyTitle)).toBeNull();
    state.get.mockResolvedValue({ data: state.lenders });
    fireEvent.click(screen.getByRole('button', { name: en.loadError.retry }));
    await card();
  });

  it('an investor may read, and is offered no way to write', async () => {
    state.role = 'TEMP_INVESTOR';
    show(<LendersPage />);
    await card();
    expect(screen.queryByTestId('create-action')).toBeNull();
    expect(screen.queryByTestId('card-record-repayment')).toBeNull();
  });
});

const amountField = () => document.querySelector<HTMLInputElement>('#repayment-amount')!;
const rateField = () => document.querySelector<HTMLInputElement>('#repayment-rate')!;
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
const press = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));

async function openRepayment() {
  show(<LenderPage />);
  fireEvent.click(await screen.findByTestId('record-repayment'));
  return screen.getByTestId('record-repayment-dialog');
}

describe('Record repayment', () => {
  it('shows what the pounds clear as they are typed, and sends them once', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    await openRepayment();
    // Nothing typed: what is owed, and no guess at the rest.
    expect(text('repayment-effect')).toContain('1,000.00 USD');
    expect(screen.queryByTestId('effect-clears')).toBeNull();
    expect(rateField().value).toBe('50.86');

    type(amountField(), '25430');
    expect(text('effect-clears')).toContain('500.00 USD');
    expect(text('effect-after')).toContain('500.00 USD');
    // 25,430 less 500 at 49.80.
    expect(text('effect-rate')).toBe('Lost to the rate530.00 EGP');

    press(t.recordRepayment);
    press(t.recordRepayment);
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post.mock.calls).toEqual([
      ['/lender-financings/f-1/repayments', { amountEgp: 25430, rateToEgp: 50.86, paidOn: today }],
    ]);
  });

  it('a rate below the one it was lent at is a gain, not a negative loss', async () => {
    await openRepayment();
    type(rateField(), '49');
    type(amountField(), '24500');
    expect(text('effect-rate')).toBe('Gained on the rate400.00 EGP');
  });

  it('more than is owed is said at once, with nothing shown as cleared', async () => {
    await openRepayment();
    type(amountField(), '50860.01');
    expect(screen.queryByTestId('effect-clears')).toBeNull();
    expect(amountField().getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('#repayment-amount-note')!.textContent).toBe(
      '50,860.01 EGP is more than is owed: 1,000.00 is left, which 50,860.00 EGP pays off at 50.86.',
    );
  });

  it('“Pay it all” is the server’s figure, and clears everything', async () => {
    await openRepayment();
    await screen.findByTestId('settling-hint');
    fireEvent.click(screen.getByTestId('pay-all'));
    expect(amountField().value).toBe('50,860.00');
    expect(text('effect-after')).toContain('0.00 USD');
  });

  it('the next instalment is offered from the plan, never more than is owed, and not when it is all of it', async () => {
    const withPlan = (instalments: unknown[]) => {
      state.lender = { data: { ...(state.lender as { data: object }).data, financings: [financing({ plan: plan({ instalments }) })] } };
    };
    const i = (over: object) => ({ id: 'i', sequence: 1, dueOn: '2027-01-10', amount: '500.00', paid: '0.00', outstanding: '500.00', state: 'UPCOMING', ...over });
    withPlan([i({ state: 'PAID', paid: '500.00', outstanding: '0.00' }), i({ id: 'j', outstanding: '200.00' })]);
    await openRepayment();
    fireEvent.click(screen.getByTestId('pay-next'));
    expect(amountField().value).toBe('10,172.00');
    cleanup();

    withPlan([i({ outstanding: '1500.00' })]);
    await openRepayment();
    expect(screen.queryByTestId('pay-next')).toBeNull();
  });

  it('typed in their currency, the pounds follow it, and follow the rate when that is corrected', async () => {
    await openRepayment();
    const foreign = document.querySelector<HTMLInputElement>('#repayment-foreign')!;
    type(foreign, '500');
    expect(amountField().value).toBe('25,430.00');
    type(rateField(), '50');
    expect(amountField().value).toBe('25,000.00');
    expect(text('effect-clears')).toContain('500.00 USD');
    // Pounds typed after it are the pounds, and the other box no longer claims to be them.
    type(amountField(), '1000');
    expect(foreign.value).toBe('');
    expect(text('effect-clears')).toContain('20.00 USD');
  });

  it('a refusal keeps what was typed', async () => {
    state.post.mockRejectedValue({ response: { data: { error: { code: 'LENDER_REPAYMENT_BEFORE_FINANCING', message: 'x', params: { paidOn: '2026-07-08' } } } } });
    await openRepayment();
    type(rateField(), '51.5');
    type(amountField(), '1000');
    press(t.recordRepayment);
    await screen.findByText(/a repayment cannot be dated before that/);
    expect(rateField().value).toBe('51.5');
    expect(amountField().value).toBe('1,000');
    press(t.recordRepayment);
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(2));
  });

  it.each(['', '0'])('%s pounds is not saved', async (typed) => {
    state.post.mockReturnValue(new Promise(() => {}));
    await openRepayment();
    if (typed) type(amountField(), typed);
    expect(screen.queryByTestId('effect-clears')).toBeNull();
    press(t.recordRepayment);
    // Empty stops here; a zero goes to the server, whose rule it is (AMOUNT_NOT_POSITIVE).
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(typed ? 1 : 0));
  });

  it('two debts: it asks which, and a rate typed for one currency is not kept for the other', async () => {
    state.lenders = { data: [lender({ open: [financing(), dirhams()], financingCount: 2 })], meta: meta() };
    state.post.mockReturnValue(new Promise(() => {}));
    show(<LendersPage />);
    fireEvent.click(await screen.findByTestId('card-record-repayment'));
    // Nothing chosen, nothing to fill in, and nothing sent.
    expect(amountField()).toBeNull();
    press(t.recordRepayment);
    expect(state.post).not.toHaveBeenCalled();

    const pick = (id: string) => fireEvent.click(document.querySelector<HTMLInputElement>(`input[value="${id}"]`)!);
    pick('f-1');
    type(rateField(), '51');
    type(amountField(), '1000');
    pick('f-2');
    expect(rateField().value).toBe('13.85');
    expect(amountField().value).toBe('1,000');
    expect(text('repayment-effect')).toContain('7,000.00 AED');
    press(t.recordRepayment);
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post.mock.calls[0]).toEqual(['/lender-financings/f-2/repayments', { amountEgp: 1000, rateToEgp: 13.85, paidOn: today }]);
  });
});

describe('Agree a plan', () => {
  const amounts = () => [...document.querySelectorAll<HTMLInputElement>('[data-testid="plan-part"] input[data-field^="amount-"]')].map((i) => i.value);
  const days = () => [...document.querySelectorAll<HTMLInputElement>('input[type="hidden"][name^="dueOn-"]')].map((i) => i.value);
  const split = (value: string) => fireEvent.click(document.querySelector<HTMLInputElement>(`input[name="split"][value="${value}"]`)!);
  const open = async (owed = '1000.00') => {
    state.lender = { data: { ...(state.lender as { data: object }).data, financings: [financing({ owed })] } };
    show(<LenderPage />);
    fireEvent.click(await screen.findByRole('button', { name: t.setPlan }));
  };

  it('equal parts a month apart, the last taking the odd piastre, add up to what is owed', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    await open();
    expect(amounts()).toEqual(['500.00', '500.00']);
    split('3');
    expect(amounts()).toEqual(['333.33', '333.33', '333.34']);
    expect(days()).toEqual([1, 2, 3].map((n) => addMonths(today, n)));
    expect(text('plan-total')).toBe(`1,000.00 USD${t.allPlanned}`);
    press(t.savePlan);
    press(t.savePlan);
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post.mock.calls).toEqual([
      ['/lender-financings/f-1/plan', { instalments: [333.33, 333.33, 333.34].map((amount, i) => ({ dueOn: addMonths(today, i + 1), amount })) }],
    ]);
  });

  it('“My own” keeps what is there, and adds and removes parts', async () => {
    await open();
    split('4');
    split('own');
    expect(amounts()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Remove part 2' }));
    expect(text('plan-total')).toBe('750.00 USD250.00 USD is not planned');
    fireEvent.click(screen.getByRole('button', { name: t.addInstalment }));
    expect(amounts()).toEqual(['250.00', '250.00', '250.00', '']);
    // A part with no day or amount is not a plan.
    press(t.savePlan);
    expect(state.post).not.toHaveBeenCalled();
  });

  it('more than is owed is said before it is sent', async () => {
    await open();
    type(document.querySelector<HTMLInputElement>('input[data-field="amount-0"]')!, '600');
    expect(text('plan-total')).toBe('1,100.00 USD100.00 USD more than is owed');
  });
});

describe('one lender', () => {
  it('the two rates are said of one repayment, and not of several', async () => {
    show(<LenderPage />);
    await screen.findByTestId('financing-card');
    expect(text('lender-rate-result')).toBe('Lost to the rate1,200.00 EGPpaid at 50.40, bought at 49.80');
    cleanup();
    state.lender = {
      data: { ...(state.lender as { data: object }).data, financings: [financing({ repayments: [repayment(), repayment({ id: 'r-2', rateToEgp: '51.0000' })] })] },
    };
    show(<LenderPage />);
    await screen.findByTestId('financing-card');
    expect(text('lender-rate-result')).toContain(en.exchangeResult.lossHint);
    expect(text('lender-rate-result')).not.toContain('50.4');
  });

  it('a reversed repayment keeps its place, says why, and cannot be reversed again', async () => {
    state.lender = {
      data: {
        ...(state.lender as { data: object }).data,
        financings: [financing({ repayments: [repayment({ reversedAt: '2026-10-06', reversalReason: 'Wrong lender' }), repayment({ id: 'r-2' })] })],
      },
    };
    show(<LenderPage />);
    const rows = await screen.findAllByTestId('repayment-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Reversed: Wrong lender');
    expect(within(rows[0]).queryByTestId('reverse-repayment')).toBeNull();
    expect(within(rows[1]).getByTestId('reverse-repayment')).toBeTruthy();
  });

  it('reversing says what goes, comes back and stays, asks why, and does it once', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    show(<LenderPage />);
    fireEvent.click(await screen.findByTestId('reverse-repayment'));
    const dialog = screen.getByTestId('reverse-repayment-dialog');
    expect([...dialog.querySelectorAll('[data-outcome]')].map((o) => o.getAttribute('data-outcome'))).toEqual(['goes', 'returns', 'stays']);
    expect(dialog.textContent).toContain('100,800.00 EGP');
    expect(dialog.textContent).toContain('2,000.00 USD');
    press(t.reverse);
    expect(state.post).not.toHaveBeenCalled();
    fireEvent.change(document.querySelector('#lender-reason')!, { target: { value: ' Wrong day ' } });
    press(t.reverse);
    press(t.reverse);
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post.mock.calls).toEqual([['/lender-repayments/r-1/reverse', { reason: 'Wrong day' }]]);
  });

  it('cancelling a plan counts only what is still to come', async () => {
    const [first, second] = plan().instalments;
    state.lender = {
      data: {
        ...(state.lender as { data: object }).data,
        financings: [financing({ plan: plan({ instalments: [{ ...first, state: 'PAID', paid: '500.00', outstanding: '0.00' }, { ...second, paid: '100.00', outstanding: '400.00' }] }) })],
      },
    };
    show(<LenderPage />);
    const rows = await screen.findAllByTestId('plan-instalment');
    expect(rows[0].textContent).toContain('Paid');
    expect(rows[1].textContent).toContain('400.00 USD left');
    expect(rows[1].textContent).toContain('Next');
    fireEvent.click(screen.getByRole('button', { name: t.cancelPlan }));
    const dialog = screen.getByTestId('cancel-plan-dialog');
    expect(dialog.textContent).toContain('the 1 instalment still to come');
    expect(dialog.textContent).toContain('what is owed: 1,000.00 USD');
  });

  it('nothing owed: no repayment and no plan is offered', async () => {
    state.lender = {
      data: { id: 'l-1', name: 'Hassan', phone: null, notes: null, ...standing({ owed: [], repaidPercent: 100 }), financings: [financing({ owed: '0.00', repaid: '3000.00', repaidPercent: 100 })] },
    };
    show(<LenderPage />);
    await screen.findByTestId('financing-card');
    expect(screen.queryByTestId('record-repayment')).toBeNull();
    expect(screen.queryByRole('button', { name: t.setPlan })).toBeNull();
    expect(text('financing-owed')).toBe('0.00 USD');
  });

  it('a payment with a repayment standing cannot be removed, nor its lender deleted', async () => {
    show(<LenderPage />);
    await screen.findByTestId('financing-card');
    expect(screen.queryByTestId('remove-payment')).toBeNull();
    fireEvent.click(screen.getByTestId('delete-action'));
    expect(screen.getByTestId('confirm-blocked').textContent).toContain('They still have 1 payment on record');
    expect(within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: en.common.delete }).disabled).toBe(true);
  });

  it('a removed payment is out of sight until asked for, and offers nothing', async () => {
    state.lender = {
      data: { ...(state.lender as { data: object }).data, ...standing({ owed: [], repaid: [], repaidPercent: null }), financings: [dirhams({ removedAt: '2026-10-01' })] },
    };
    show(<LenderPage />);
    expect(await screen.findByText(t.noFinancings)).toBeTruthy();
    expect(screen.queryByTestId('financing-card')).toBeNull();
    fireEvent.click(screen.getByTestId('toggle-removed'));
    const card = screen.getByTestId('financing-card');
    expect(card.textContent).toContain(t.removed);
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByTestId('record-repayment')).toBeNull();
  });

  it('an investor sees the money and no way to move it', async () => {
    state.role = 'TEMP_INVESTOR';
    state.lender = { data: { ...(state.lender as { data: object }).data, financings: [financing({ plan: plan() }), dirhams()] } };
    show(<LenderPage />);
    expect(await screen.findAllByTestId('financing-card')).toHaveLength(2);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('data-testid'))).toEqual(['back-link']);
  });

  it('reads in Arabic, with every word there', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    state.lender = { data: { ...(state.lender as { data: object }).data, financings: [financing({ plan: plan() })] } };
    show(<LenderPage />, 'ar');
    await screen.findByTestId('financing-card');
    expect(text('lender-rate-result')).toContain(ar.lenders.lostToRate);
    expect(errors.mock.calls.flat().map(String).filter((e) => /MISSING_MESSAGE|FORMATTING/.test(e))).toEqual([]);
    errors.mockRestore();
  });
});

describe('Add and edit a lender', () => {
  const name = () => document.querySelector<HTMLInputElement>('input[name="name"]')!;

  it('says what comes next, refuses no name, and saves once on two clicks', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    show(<LendersPage />);
    await screen.findByTestId('lender-card');
    fireEvent.click(screen.getByTestId('create-action'));
    expect(screen.getByText(t.nextStep)).toBeTruthy();
    press(t.create);
    expect(state.post).not.toHaveBeenCalled();
    fireEvent.input(name(), { target: { value: 'Karim' } });
    press(t.create);
    press(t.create);
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post).toHaveBeenCalledTimes(1);
    expect(state.post.mock.calls[0]).toEqual(['/lenders', expect.objectContaining({ name: 'Karim' })]);
  });

  it('closed and opened again, it is empty', async () => {
    show(<LendersPage />);
    await screen.findByTestId('lender-card');
    fireEvent.click(screen.getByTestId('create-action'));
    fireEvent.input(name(), { target: { value: 'Karim' } });
    press(en.common.cancel);
    fireEvent.click(screen.getByTestId('create-action'));
    expect(name().value).toBe('');
  });

  it('editing starts from what is there, without the note for a new one, and a refusal keeps what was typed', async () => {
    state.put.mockRejectedValue({ response: { data: { error: { code: 'NOT_FOUND', message: 'x', params: { entity: 'lender' } } } } });
    show(<LenderPage />);
    fireEvent.click(await screen.findByTestId('edit-action'));
    expect(name().value).toBe('Hassan');
    expect(screen.queryByText(t.nextStep)).toBeNull();
    fireEvent.input(name(), { target: { value: 'Hassan A.' } });
    press(en.common.save);
    await waitFor(() => expect(state.put).toHaveBeenCalledTimes(1));
    expect(state.put.mock.calls[0][0]).toBe('/lenders/l-1');
    await waitFor(() => expect(name().value).toBe('Hassan A.'));
  });
});
