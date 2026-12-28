import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { businessToday } from '@/lib/dates';
import { CostPayments, type CostToPay } from './cost-payments';

/**
 * What the business paid of an order or a leg, by the day it paid (§9, owner
 * 2026-12-28). What the section must never do: record twice, lose what was
 * typed on a refusal, or offer a payment to someone who may not record one.
 */

const state = vi.hoisted(() => ({ role: 'CORE_PARTNER', costs: [] as unknown[], get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('@/lib/currency-rates', () => ({ useCurrencyRates: () => ({ AED: 15 }) }));
vi.mock('@/lib/api', () => ({ api: { get: state.get, post: state.post } }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

const cost = (over: Partial<CostToPay> = {}): CostToPay => ({
  kind: 'ORDER', id: 'o-1', name: 'PO-2026-0003', currency: 'AED', total: '2093.91', paid: '0.00', friends: '0.00', toPay: '2093.91', payments: [], ...over,
});
const payment = { id: 'p-1', paidOn: '2026-11-20', amount: '2000.00', currency: 'AED', rateToEgp: '15.1', amountEgp: '30200.00', note: null };

function show(locale: 'en' | 'ar' = 'en') {
  const messages = locale === 'ar' ? ar : en;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <CostPayments cycleId="c-1" id="o-1" />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  state.role = 'CORE_PARTNER';
  state.costs = [cost()];
  state.get.mockReset().mockImplementation(() => Promise.resolve({ data: { data: { costs: state.costs } } }));
  state.post.mockReset().mockResolvedValue({ data: { data: { id: 'p-1' } } });
});
afterEach(cleanup);

const openForm = async () => {
  fireEvent.click(await screen.findByTestId('record-cost-payment'));
  return screen.findByTestId('cost-payment-dialog');
};
const amountOf = (d: HTMLElement) => d.querySelector<HTMLInputElement>('#cost-payment-amount')!;

describe('what is paid of an order', () => {
  it('says what is left, and records it on the day and at the rate given', async () => {
    show();
    expect((await screen.findByTestId('cost-to-pay')).textContent).toContain('2,093.91');
    const d = await openForm();
    expect(Number(amountOf(d).value.replace(/,/g, ''))).toBe(2093.91);
    fireEvent.change(d.querySelector('input[name="rateToEgp"]')!, { target: { value: '15.1' } });
    fireEvent.change(amountOf(d), { target: { value: '2000' } });
    fireEvent.submit(d.closest('form') ?? d.querySelector('form')!);
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(1));
    expect(state.post).toHaveBeenCalledWith('/purchases/o-1/payments', { paidOn: businessToday(), amount: 2000, rateToEgp: 15.1 });
  });

  it('a second press while the first is on its way records nothing more', async () => {
    let done: (v: unknown) => void = () => {};
    state.post.mockReturnValue(new Promise((r) => (done = r)));
    show();
    const d = await openForm();
    const form = d.closest('form') ?? d.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(state.post).toHaveBeenCalledTimes(1);
    done({ data: { data: {} } });
  });

  it('refused: the reason is said, and the amount typed is still there to correct', async () => {
    state.post.mockRejectedValue({
      response: { data: { error: { code: 'COST_PAYMENT_EXCEEDS_UNPAID', message: 'x', params: { toPay: '2,093.91', currency: 'AED', what: 'PO-2026-0003', asked: '9,000.00' } } } },
    });
    show();
    const d = await openForm();
    fireEvent.change(amountOf(d), { target: { value: '9000' } });
    fireEvent.submit(d.closest('form') ?? d.querySelector('form')!);
    await waitFor(() => expect(d.textContent).toContain('Only 2,093.91 AED of PO-2026-0003 is still to pay'));
    expect(Number(amountOf(d).value.replace(/,/g, ''))).toBe(9000);
  });

  it('paid in full: nothing left to record, each payment with its day, and undoing asks first', async () => {
    state.costs = [cost({ paid: '2093.91', toPay: '0.00', payments: [payment] })];
    show();
    expect((await screen.findByTestId('cost-to-pay')).textContent).toBe('Paid in full');
    expect(screen.queryByTestId('record-cost-payment')).toBeNull();
    expect(screen.getByTestId('cost-payment').textContent).toContain('30,200.00');
    fireEvent.click(screen.getByTestId('undo-cost-payment'));
    expect(state.post).not.toHaveBeenCalled();
    const ask = await screen.findByRole('dialog');
    fireEvent.click(within(ask).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.post).toHaveBeenCalledWith('/cost-payments/p-1/undo'));
  });

  it('a friend paid it: said so, and there is nothing to record', async () => {
    state.costs = [cost({ friends: '2093.91', toPay: '0.00' })];
    show();
    expect((await screen.findByTestId('cost-friends')).textContent).toContain('A friend paid');
    expect(screen.queryByTestId('record-cost-payment')).toBeNull();
  });

  it('nothing is shown where nothing costs anything, nor on a cycle that does not hold it', async () => {
    state.costs = [cost({ total: '0.00', toPay: '0.00' }), cost({ id: 'other' })];
    show();
    await waitFor(() => expect(state.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('cost-payments')).toBeNull();
  });
});

describe('who may', () => {
  it('support reads it and records nothing', async () => {
    state.role = 'ADMIN_SUPPORT';
    state.costs = [cost({ paid: '2000.00', toPay: '93.91', payments: [payment] })];
    show();
    await screen.findByTestId('cost-payment');
    expect(screen.queryByTestId('record-cost-payment')).toBeNull();
    expect(screen.queryByTestId('undo-cost-payment')).toBeNull();
  });

  it('an investor is not asked about it at all', async () => {
    state.role = 'TEMP_INVESTOR';
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(state.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cost-payments')).toBeNull();
  });
});

it('Arabic says all of it in Arabic', async () => {
  state.costs = [cost({ paid: '2000.00', toPay: '93.91', payments: [payment] })];
  show('ar');
  const section = await screen.findByTestId('cost-payments');
  expect(section.textContent).toContain('المدفوع للمورد');
  expect(section.textContent).not.toMatch(/costPayments\.|Paid|Undo/);
});
