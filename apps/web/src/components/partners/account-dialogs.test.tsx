import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import {
  FundingTargetDialog,
  RecordAdvanceDialog,
  ReverseMovementDialog,
  WithdrawDialog,
  type AccountMovement,
  type PartnerAccount,
} from './account-dialogs';

/**
 * The partners' money pop-ups in the picked design (mockups 15-0, 21-0, 22-0):
 * the account before and after, beside what is typed. What the panel says must
 * be what the server books, and nothing is said that is not known.
 */

const state = vi.hoisted(() => ({
  writes: [] as Array<{ method: string; url: string; body: unknown }>,
  refuse: null as null | { code: string; params?: Record<string, string> },
  rates: {} as Record<string, number>,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/lib/currency-rates', () => ({ useCurrencyRates: () => state.rates }));
vi.mock('@/lib/api', () => {
  const write = (method: string) => (url: string, body: unknown) => {
    state.writes.push({ method, url, body });
    return state.refuse
      ? Promise.reject({ response: { status: 400, data: { error: { params: {}, ...state.refuse, message: 'English' } } } })
      : Promise.resolve({ data: { data: {} } });
  };
  return { api: { get: () => Promise.resolve({ data: { data: [] } }), post: write('POST'), put: write('PUT') } };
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
  state.writes = [];
  state.refuse = null;
  state.rates = { USD: 50.86, AED: 13.85 };
});
afterEach(() => cleanup());

const onClose = vi.fn();
beforeEach(() => onClose.mockClear());

function show(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, value: string) => {
  fireEvent.focus(field(id));
  fireEvent.change(field(id), { target: { value } });
  fireEvent.blur(field(id));
};
const text = (id: string) => screen.queryByTestId(id)?.textContent ?? null;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Partner paid a supplier (21-0)', () => {
  const partners = [
    { partnerUserId: 'u-a', name: 'Partner 1', balanceEgp: '100.50' },
    { partnerUserId: 'u-b', name: 'Partner 2', balanceEgp: '0.00' },
  ];
  const cycles = [
    { id: 'c-1', code: 'CYC-1', currency: 'USD' },
    { id: 'c-2', code: 'CYC-2', currency: 'EGP' },
  ];
  const open = (over: Partial<Parameters<typeof RecordAdvanceDialog>[0]> = {}) =>
    show(<RecordAdvanceDialog partners={partners} partnerUserId="u-a" cycles={cycles} cycleId="c-1" onClose={onClose} {...over} />);

  it('shows the account before, what it adds in pounds at the rate typed, and after; then sends what was typed', async () => {
    open();
    expect(text('advance-effect')).toContain('Before100.50 EGP');
    // Nothing typed: no made-up figure, and no "after".
    expect([text('advance-adds'), text('advance-after')]).toEqual(['This adds—', null]);
    type('advance-amount', '1200');
    expect([text('advance-adds'), text('advance-after')]).toEqual(['This adds61,032.00 EGP', 'After61,132.50 EGP']);
    const rate = document.querySelector<HTMLInputElement>('input[name="fxRateToEgp"]')!;
    fireEvent.change(rate, { target: { value: '50' } });
    expect(text('advance-adds')).toBe('This adds60,000.00 EGP');
    // The other partner's own account.
    fireEvent.click(screen.getByLabelText('Partner 2'));
    expect(text('advance-after')).toBe('After60,000.00 EGP');
    expect(text('advance-effect')).toContain('It counts towards CYC-1 only.');
    press(en.accounts.recordPayment);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({
      method: 'POST',
      url: '/partner-accounts/u-b/advances',
      body: { cycleId: 'c-1', amount: 1200, currency: 'USD', fxRateToEgp: 50 },
    });
  });

  it('no rate, or a rate of nothing: no figure in pounds', () => {
    open();
    type('advance-amount', '1200');
    const rate = document.querySelector<HTMLInputElement>('input[name="fxRateToEgp"]')!;
    for (const value of ['', '0', '-5']) {
      fireEvent.change(rate, { target: { value } });
      expect([value, text('advance-adds'), text('advance-after')]).toEqual([value, 'This adds—', null]);
    }
  });

  it('nobody chosen, no cycle, no amount: nothing is sent, and no account is shown as anybody’s', () => {
    open({ partnerUserId: undefined, cycleId: undefined });
    expect(text('advance-effect')).not.toContain('Before');
    expect(text('advance-effect')).toContain(en.accounts.cashStays);
    press(en.accounts.recordPayment);
    type('advance-amount', '10');
    press(en.accounts.recordPayment);
    expect(state.writes).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a refusal is said in the pop-up, which keeps what was typed; Enter while it is sent does not send it twice', async () => {
    state.refuse = { code: 'NOT_A_CORE_PARTNER' };
    open();
    type('advance-amount', '5');
    press(en.accounts.recordPayment);
    fireEvent.submit(document.getElementById('record-advance-form')!);
    const said = await screen.findByTestId('shipment-refusal');
    expect(said.textContent).toBeTruthy();
    expect(state.writes).toHaveLength(1);
    expect(field('advance-amount').value).toBe('5');
    expect(onClose).not.toHaveBeenCalled();
    // Typing again takes the refusal away; the second try goes.
    type('advance-amount', '6');
    expect(screen.queryByTestId('shipment-refusal')).toBeNull();
    state.refuse = null;
    press(en.accounts.recordPayment);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe('Take money out (22-0)', () => {
  const account = (over: Partial<PartnerAccount> = {}): PartnerAccount => ({
    partnerUserId: 'u-a',
    name: 'Partner 1',
    email: 'p1@example.com',
    active: true,
    balanceEgp: '90000.00',
    advancedEgp: '0',
    leftInEgp: '0',
    contributedEgp: '0',
    withdrawnEgp: '0',
    untiedEgp: '53848.37',
    byCycle: [],
    movements: [],
    ...over,
  });
  const figures = () => [text('withdraw-can-take'), text('withdraw-taking'), text('withdraw-left')];

  it('only money tied to no cycle can be taken: the panel, and "All of it", say that and not the whole balance', async () => {
    show(<WithdrawDialog account={account()} onClose={onClose} />);
    expect(figures()).toEqual(['Can be taken53,848.37 EGP', 'Taking now0.00 EGP', 'Left after53,848.37 EGP']);
    type('withdraw-amount', '20000');
    expect(figures().slice(1)).toEqual(['Taking now-20,000.00 EGP', 'Left after33,848.37 EGP']);
    fireEvent.click(screen.getByTestId('withdraw-all'));
    expect(field('withdraw-amount').value).toBe('53,848.37');
    expect(text('withdraw-left')).toBe('Left after0.00 EGP');
    press(en.accounts.takeItOut);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0]).toMatchObject({ url: '/partner-accounts/u-a/withdrawals', body: { amountEgp: 53848.37 } });
  });

  it('more than there is: never a balance below zero, but how far past it; the server has the last word, in the pop-up', async () => {
    show(<WithdrawDialog account={account()} onClose={onClose} />);
    type('withdraw-amount', '53848.38');
    expect(text('withdraw-left')).toBe('More than there is, by0.01 EGP');
    state.refuse = { code: 'ACCOUNT_BALANCE_TOO_LOW', params: { partner: 'P', balance: '1', amount: '2', short: '1' } };
    press(en.accounts.takeItOut);
    expect((await screen.findByTestId('shipment-refusal')).textContent).toBeTruthy();
    expect(field('withdraw-amount').value).toBe('53,848.38');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('nothing to take, or less than nothing: 0.00, and no button to take it all', () => {
    for (const untiedEgp of ['0.00', '-12.00']) {
      show(<WithdrawDialog account={account({ untiedEgp })} onClose={onClose} />);
      expect(text('withdraw-can-take')).toBe('Can be taken0.00 EGP');
      expect(screen.queryByTestId('withdraw-all')).toBeNull();
      cleanup();
    }
  });
});

describe('Reverse an entry', () => {
  const show1 = (kind: AccountMovement['kind'], signedEgp: string) =>
    show(
      <ReverseMovementDialog
        account={{ partnerUserId: 'u-a', name: 'Partner 1' }}
        movement={{ id: 'm-1', kind, signedEgp, cycleCode: kind === 'WITHDRAWAL' ? null : 'CYC-1' }}
        onClose={onClose}
      />,
    );
  const effects = () => [...document.querySelectorAll('[data-slot="confirm-effects"] li')].map((li) => li.textContent);

  it('says which way the money goes: a payment comes off, a withdrawal goes back, a contribution comes off its cycle too', () => {
    show1('ADVANCE', '300.00');
    expect(effects()).toEqual(['Comes off300.00 EGP from Partner 1’s account', `Stays${en.accounts.reverseStays}`]);
    expect(document.body.textContent).toContain(en.accounts.reverseHint);
    cleanup();
    show1('WITHDRAWAL', '-80.00');
    expect(effects()).toEqual(['Goes back80.00 EGP to Partner 1’s account', `Stays${en.accounts.reverseStays}`]);
    cleanup();
    show1('CONTRIBUTION', '-50.00');
    expect(effects()).toEqual([
      'Goes back50.00 EGP to Partner 1’s account',
      'Comes offthe same amount from what Partner 1 put into CYC-1',
      `Stays${en.accounts.reverseStays}`,
    ]);
  });

  it('asks why, sends it once, and says a refusal in place', async () => {
    show1('ADVANCE', '300.00');
    const dialog = within(screen.getByTestId('reverse-movement-dialog'));
    fireEvent.click(dialog.getByRole('button', { name: en.accounts.reverse }));
    expect(dialog.getByRole('alert').textContent).toBe(en.common.sayWhy);
    expect(state.writes).toEqual([]);
    state.refuse = { code: 'ADVANCE_ALREADY_DRAWN', params: { partner: 'P', cycle: 'CYC-1', drawn: '10', amount: '300' } };
    fireEvent.change(field('reverse-movement-reason'), { target: { value: ' Typed twice ' } });
    fireEvent.click(dialog.getByRole('button', { name: en.accounts.reverse }));
    fireEvent.submit(document.getElementById('reverse-movement-form')!);
    expect((await dialog.findByTestId('shipment-refusal')).textContent).toBeTruthy();
    expect(state.writes).toEqual([
      { method: 'POST', url: '/partner-accounts/u-a/movements/m-1/reverse', body: { reason: 'Typed twice' } },
    ]);
    expect(field('reverse-movement-reason').value).toBe(' Typed twice ');
  });
});

describe('Funding target (15-0)', () => {
  const open = (over: Partial<Parameters<typeof FundingTargetDialog>[0]> = {}) =>
    show(
      <FundingTargetDialog
        cycleId="c-1"
        code="CYC-1"
        cycleCurrency="EGP"
        target={{ amount: '700000.00', currency: 'EGP', fxRateToEgp: '1' }}
        putIn={{ totalEgp: '645000.00', inTargetCurrency: '645000.00' }}
        onClose={onClose}
        {...over}
      />,
    );

  it('how much of the target is in follows what is typed; it is whole only once all of it is in', () => {
    open();
    expect([text('target-put-in'), text('target-progress')]).toEqual([
      'Put in so far645,000.00 EGP',
      '92% of the target, 55,000.00 EGP to go',
    ]);
    type('target-amount', '645000.01');
    expect(text('target-progress')).toBe('99% of the target, 0.01 EGP to go');
    type('target-amount', '645000');
    expect(text('target-progress')).toBe(en.accounts.targetReached);
    // Nothing needed is not "reached".
    for (const value of ['', '0']) {
      type('target-amount', value);
      expect([value, text('target-progress')]).toEqual([value, null]);
    }
  });

  it('a dollar target reads the server’s figure; at another rate or currency no share is made up', () => {
    open({
      cycleCurrency: 'USD',
      target: { amount: '2000.00', currency: 'USD', fxRateToEgp: '50.0000' },
      putIn: { totalEgp: '81000.00', inTargetCurrency: '1600.00' },
    });
    expect([text('target-put-in'), text('target-progress')]).toEqual(['Put in so far1,600.00 USD', '80% of the target, 400.00 USD to go']);
    const rate = document.querySelector<HTMLInputElement>('input[name="fxRateToEgp"]')!;
    fireEvent.change(rate, { target: { value: '40' } });
    expect([text('target-put-in'), text('target-progress')]).toEqual(['Put in so far81,000.00 EGP', null]);
  });

  it('no target yet: nothing to remove; with one, Remove clears it and a double press does it once', async () => {
    open({ target: null, putIn: { totalEgp: '250.00', inTargetCurrency: null } });
    expect(screen.queryByTestId('remove-target')).toBeNull();
    press(en.accounts.saveTarget);
    expect(state.writes).toEqual([]);
    // In pounds, what is in is known before there is a target.
    type('target-amount', '1000');
    expect(text('target-progress')).toBe('25% of the target, 750.00 EGP to go');
    cleanup();
    open();
    fireEvent.click(screen.getByTestId('remove-target'));
    fireEvent.submit(document.getElementById('funding-target-form')!);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(state.writes).toEqual([{ method: 'PUT', url: '/cycles/c-1/funding-target', body: { amount: null } }]);
  });
});
