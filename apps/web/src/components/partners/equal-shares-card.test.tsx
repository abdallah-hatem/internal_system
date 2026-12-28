import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { EqualSharesCard, type EqualAcross } from './equal-shares-card';

const state = vi.hoisted(() => ({ data: null as unknown, fail: false, reads: 0, role: 'CORE_PARTNER' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'u', role: state.role }, isLoading: false }) }));
vi.mock('@/lib/api', () => ({
  api: {
    get: () => {
      state.reads += 1;
      return state.fail ? Promise.reject(new Error('network')) : Promise.resolve({ data: { data: state.data } });
    },
  },
}));

const partner = (id: string, name: string, two: string, three: string, totalEgp: string, behindEgp: string, nextEgp: string, afterEgp: string) => ({
  partnerUserId: id, name, totalEgp, behindEgp, nextEgp, afterEgp,
  byCycle: [{ cycleId: 'c2', egp: two }, { cycleId: 'c3', egp: three }],
});
const across = (): EqualAcross => ({
  partners: [
    partner('a', 'Abdallah', '65862.26', '14364.00', '80226.26', '0.00', '9918.44', '90144.70'),
    partner('j', 'Joe', '74300.00', '0.00', '74300.00', '5926.26', '15844.69', '90144.69'),
  ],
  stillToPayEgp: '45600.00',
  cycles: [
    { cycleId: 'c2', code: 'CYC-2', stillToPayEgp: '45600.00', evenUp: [] },
    { cycleId: 'c3', code: 'CYC-3', stillToPayEgp: '0.00', evenUp: [] },
  ],
  leftOut: [{ cycleId: 'r', code: 'CYC-1 · R', reason: 'NOT_ALL_PARTNERS' }],
});

function show(locale: 'en' | 'ar' = 'en') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
        <EqualSharesCard />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const text = (n: Element) => n.textContent!.replace(/[\u2066-\u2069\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : ''));

afterEach(() => {
  cleanup();
  Object.assign(state, { data: null, fail: false, reads: 0, role: 'CORE_PARTNER' });
});

describe('Equal shares', () => {
  it('says who is behind, what each pays next, and which cycle is left out', async () => {
    state.data = across();
    show();
    const [a, j] = await screen.findAllByTestId('equal-across-partner');
    expect(text(a)).toContain('Not behind');
    expect(text(j)).toMatch(/5,926\.26.*behind/);
    expect(screen.getAllByTestId('equal-across-next').map(text)[1]).toMatch(/15,844\.69/);
    expect(screen.getAllByTestId('equal-across-owing').map(text)).toEqual([expect.stringMatching(/CYC-2: 45,600/)]);
    expect(text(screen.getByTestId('equal-across-left-out'))).toContain('CYC-1 · R is not counted');
  });

  it('nothing left to pay: no "pays next" of zero, and it says the next cost evens it', async () => {
    const d = across();
    d.stillToPayEgp = '0.00';
    d.cycles[0].stillToPayEgp = '0.00';
    state.data = d;
    show();
    expect(text(await screen.findByTestId('equal-across-paid'))).toBe(en.equalAcross.nothingToPay);
    expect(screen.queryByTestId('equal-across-next')).toBeNull();
  });

  it('no cycle shared by all, or an answer it does not know: draws nothing', async () => {
    state.data = { ...across(), cycles: [] };
    const { container } = show();
    await vi.waitFor(() => expect(container.innerHTML).toBe(''));
    cleanup();
    state.data = [];
    const other = show();
    await vi.waitFor(() => expect(other.container.innerHTML).toBe(''));
  });

  it('a failure offers to try again; an investor never asks', async () => {
    state.fail = true;
    show();
    expect(await screen.findByRole('alert')).toBeTruthy();
    cleanup();
    state.reads = 0;
    state.role = 'TEMP_INVESTOR';
    expect(show().container.innerHTML).toBe('');
    expect(state.reads).toBe(0);
  });

  it('in Arabic', async () => {
    state.data = across();
    show('ar');
    expect(await screen.findByText(ar.equalAcross.title)).toBeTruthy();
  });
});
