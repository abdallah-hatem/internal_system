import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import SettlementsPage from '@/components/views/settlements-view';

/**
 * Paying out with some left in, and reversing, reached from the settlement's
 * own card (BUSINESS_LOGIC §8; pictures 23-0 and 20-0, owner 2026-12-24). The
 * figures are the server's: what each is handed, never worked out here.
 */

const state = vi.hoisted(() => ({
  list: [] as unknown[],
  posts: [] as { url: string; body: unknown }[],
  answer: null as null | ((url: string) => Promise<unknown>),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('next/navigation', async () => {
  const { useAddress } = await import('@/test/address');
  return {
    useParams: () => ({ locale: 'en' }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => '/en/partners',
    useSearchParams: () => useAddress('view=settlements'),
  };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) =>
      Promise.resolve({
        data: { data: url === '/settlements' ? state.list : [], meta: { nextCursor: null, total: 1, page: 1, totalPages: 1 } },
      }),
    post: (url: string, body: unknown) => {
      state.posts.push({ url, body });
      return state.answer ? state.answer(url) : Promise.resolve({ data: { data: {} } });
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

const line = (pid: string, name: string, type: 'CORE_PARTNER' | 'TEMP_INVESTOR', component: string, amount: string, exitedOn: string | null = null) => ({
  id: `${pid}-${component}`,
  component,
  amount,
  participant: {
    id: pid,
    participantType: type,
    exitedOn,
    ...(type === 'CORE_PARTNER'
      ? { partner: { id: `user-${pid}`, email: `${pid}@x.z`, partner: { displayName: name } } }
      : { investor: { email: `${pid}@x.z`, partner: { displayName: name } } }),
  },
});
const payout = (participantId: string, paidEgp: string, more: Record<string, string> = {}) => ({
  participantId,
  type: 'CORE_PARTNER',
  sharePct: '33.33',
  profitShareEgp: '0.00',
  investorFeeEgp: '0.00',
  feeReceivedEgp: '0.00',
  capitalBackEgp: '0.00',
  runningCostsEgp: '0.00',
  runningCostsFrom: null,
  runningCostsTo: null,
  runningCostsStatus: 'none',
  paidEgp,
  ...more,
});

const settlement = (over: Record<string, unknown> = {}) => ({
  id: 's-1',
  status: 'APPROVED',
  cycle: { id: 'c-1', code: 'CYC-1', status: 'SETTLEMENT' },
  revenueEgp: '900.00',
  cogsEgp: '300.00',
  expensesEgp: '0.00',
  grossProfitEgp: '600.00',
  unsoldValueEgp: '0.00',
  unitsSold: '3',
  unitsRemaining: '0',
  lines: [
    // The investor first: partners are listed before them whatever the order.
    line('inv', 'Investor One', 'TEMP_INVESTOR', 'CAPITAL_RETURN', '200.00'),
    line('p1', 'Partner One', 'CORE_PARTNER', 'CAPITAL_RETURN', '300.00'),
    line('p1', 'Partner One', 'CORE_PARTNER', 'PROFIT_SHARE', '100.10'),
    line('p2', 'Partner Two', 'CORE_PARTNER', 'CAPITAL_RETURN', '300.00'),
    line('p2', 'Partner Two', 'CORE_PARTNER', 'PROFIT_SHARE', '100.20'),
  ],
  breakdown: {
    revenueEgp: '900.00',
    cogsEgp: '300.00',
    costs: [],
    expensesEgp: '0.00',
    cycleProfitEgp: '600.00',
    leftoversMovedEgp: '0.00',
    participants: [payout('inv', '200.00'), payout('p1', '390.10'), payout('p2', '400.20')],
  },
  ...over,
});

beforeEach(() => {
  state.list = [settlement()];
  state.posts = [];
  state.answer = null;
});
afterEach(cleanup);

const refuse = (code: string, message: string, params: Record<string, unknown> = {}) => () =>
  Promise.reject({ isAxiosError: true, response: { status: 400, data: { error: { code, message, params } } } });

async function openPage(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <SettlementsPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return screen.findByTestId('settlement-card');
}
async function openLeaveIn(locale: 'en' | 'ar' = 'en') {
  const m = locale === 'ar' ? ar : en;
  const card = await openPage(locale);
  fireEvent.click(within(card).getByRole('button', { name: m.accounts.payLeaveIn }));
  return screen.findByTestId('leave-in-dialog');
}
const row = (d: HTMLElement, name: string) => within(d).getAllByTestId('leave-in-row').find((r) => r.textContent!.includes(name))!;
const pick = (d: HTMLElement, name: string, what: string) => fireEvent.click(within(row(d, name)).getByRole('radio', { name: what }));
const text = (d: HTMLElement, id: string) => within(d).getByTestId(id).textContent;

describe('Pay out, leaving some in', () => {
  it('each payout is what the server hands over — not capital and profit added up here — and all of it leaves at first', async () => {
    const d = await openLeaveIn();
    expect(within(d).getAllByTestId('leave-in-row').map((r) => r.querySelector('[data-slot="money"]')!.textContent)).toEqual([
      '390.10 EGP',
      '400.20 EGP',
      '200.00 EGP',
    ]);
    expect(text(d, 'leave-in-out')).toBe('Leaves the business990.30 EGP');
    expect(text(d, 'leave-in-stays')).toBe('Stays in running accounts0.00 EGP');
    // An investor has no running account to leave it in.
    expect(within(row(d, 'Investor One')).queryByRole('radio')).toBeNull();
  });

  it('one leaves it: the two figures move together, back again too, and only they are sent, once', async () => {
    state.answer = () => new Promise(() => {});
    const d = await openLeaveIn();
    pick(d, 'Partner One', en.accounts.leavesIt);
    pick(d, 'Partner Two', en.accounts.leavesIt);
    expect(text(d, 'leave-in-out')).toBe('Leaves the business200.00 EGP');
    pick(d, 'Partner Two', en.accounts.leavesIt);
    pick(d, 'Partner One', en.accounts.takesIt);
    expect(text(d, 'leave-in-out')).toBe('Leaves the business590.10 EGP');
    expect(text(d, 'leave-in-stays')).toBe('Stays in running accounts400.20 EGP');
    const pay = within(d).getByTestId('leave-in-pay');
    act(() => {
      pay.click();
      pay.click();
    });
    await waitFor(() => expect(state.posts).toEqual([{ url: '/settlements/s-1/pay', body: { leaveInPartnerUserIds: ['user-p2'] } }]));
  });

  it('nobody leaves any: nothing about it is sent', async () => {
    const d = await openLeaveIn();
    fireEvent.click(within(d).getByTestId('leave-in-pay'));
    await waitFor(() => expect(state.posts).toEqual([{ url: '/settlements/s-1/pay', body: {} }]));
    await waitFor(() => expect(screen.queryByTestId('leave-in-dialog')).toBeNull());
  });

  it('what their share of a remainder keeps is neither: handed less, and its own line', async () => {
    const s = settlement();
    s.breakdown = {
      ...s.breakdown,
      remainderCode: 'CYC-1-R',
      participants: [
        payout('inv', '200.00'),
        payout('p1', '390.10', { handedEgp: '290.10', leftInRemainderEgp: '-100.00', leftInRemainderStatus: 'projected' }),
        payout('p2', '400.20'),
      ],
    } as typeof s.breakdown;
    state.list = [s];
    const d = await openLeaveIn();
    expect(row(d, 'Partner One').textContent).toContain('290.10 EGP');
    expect(text(d, 'leave-in-out')).toBe('Leaves the business890.30 EGP');
    expect(text(d, 'leave-in-remainder')).toBe('Left in the remainder CYC-1-R100.00 EGP');
  });

  it('nothing to hand over is nothing to leave, and never lowers what leaves; one already paid out is not listed', async () => {
    const s = settlement();
    s.lines.push(line('gone', 'Investor Gone', 'TEMP_INVESTOR', 'CAPITAL_RETURN', '50.00', '2026-11-01'));
    s.breakdown.participants = [payout('inv', '200.00'), payout('p1', '-30.00'), payout('p2', '0.00'), payout('gone', '0.00')];
    state.list = [s];
    const d = await openLeaveIn();
    expect(within(d).getAllByTestId('leave-in-row')).toHaveLength(3);
    expect(within(d).queryByRole('radio')).toBeNull();
    expect(text(d, 'leave-in-out')).toBe('Leaves the business200.00 EGP');
  });

  it('without the server’s figures it shows none, and can still be paid', async () => {
    state.list = [settlement({ breakdown: undefined })];
    const d = await openLeaveIn();
    expect(d.querySelector('[data-slot="money"]')).toBeNull();
    pick(d, 'Partner One', en.accounts.leavesIt);
    fireEvent.click(within(d).getByTestId('leave-in-pay'));
    await waitFor(() => expect(state.posts[0].body).toEqual({ leaveInPartnerUserIds: ['user-p1'] }));
  });

  it('a refusal is said in the pop-up, once, with the choice kept', async () => {
    state.answer = refuse('PAYOUT_LEFT_IN_NOT_A_PARTNER', 'x', { cycle: 'CYC-1' });
    const d = await openLeaveIn();
    pick(d, 'Partner Two', en.accounts.leavesIt);
    fireEvent.click(within(d).getByTestId('leave-in-pay'));
    const said = (await within(d).findByTestId('leave-in-refusal')).textContent!;
    expect(said).toContain('CYC-1');
    expect(document.body.textContent!.split(said)).toHaveLength(2);
    expect(within(row(d, 'Partner Two')).getByRole('radio', { name: en.accounts.leavesIt }).getAttribute('aria-checked')).toBe('true');
  });

  it('unsold stock: the prompt takes over, and closing anyway still sends who leaves it in', async () => {
    let first = true;
    state.answer = () => {
      if (!first) return Promise.resolve({ data: { data: {} } });
      first = false;
      return refuse('CYCLE_HAS_UNSOLD_STOCK', 'x', { cycle: 'CYC-1', cycleId: 'c-1', units: '3', value: '300.00' })();
    };
    const d = await openLeaveIn();
    pick(d, 'Partner Two', en.accounts.leavesIt);
    fireEvent.click(within(d).getByTestId('leave-in-pay'));
    fireEvent.click(await screen.findByTestId('unsold-close-anyway'));
    await waitFor(() => expect(state.posts).toHaveLength(2));
    expect(state.posts[1].body).toEqual({ acceptRemainingStock: true, leaveInPartnerUserIds: ['user-p2'] });
    await waitFor(() => expect(screen.queryByTestId('unsold-close-anyway')).toBeNull());
  });

  it('closing anyway refused: said in the prompt, which stays', async () => {
    state.answer = (url) =>
      state.posts.length === 1
        ? refuse('CYCLE_HAS_UNSOLD_STOCK', 'x', { cycle: 'CYC-1', cycleId: 'c-1', units: '3', value: '300.00' })()
        : refuse('PAYOUT_LEFT_IN_TWICE', `again ${url}`)();
    const card = await openPage();
    fireEvent.click(within(card).getByRole('button', { name: en.settlementsPage.markPaid }));
    fireEvent.click(await screen.findByTestId('unsold-close-anyway'));
    expect((await screen.findByTestId('unsold-problem')).textContent).toBe(en.errors.PAYOUT_LEFT_IN_TWICE);
    expect(screen.getByTestId('unsold-refusal')).toBeTruthy();
  });

  it('Arabic', async () => {
    const d = await openLeaveIn('ar');
    expect(d.textContent).toContain(ar.accounts.leaveInAsk);
    pick(d, 'Partner One', ar.accounts.leavesIt);
    expect(text(d, 'leave-in-stays')).toContain(ar.accounts.staysInAccounts);
  });
});

describe('Reversing a settlement', () => {
  const openReverse = async () => {
    const card = await openPage();
    fireEvent.click(within(card).getByRole('button', { name: en.settlementsPage.reverse }));
    return screen.findByTestId('reverse-settlement-dialog');
  };
  const effects = (d: HTMLElement) => [...d.querySelectorAll('[data-slot="confirm-effects"] li')].map((li) => li.textContent);
  const submit = (d: HTMLElement) => fireEvent.submit(d.querySelector('form')!);

  it('not paid: it only stops, and says nothing of payouts coming back', async () => {
    const d = await openReverse();
    expect(effects(d)[0]).toBe(`Stops${en.settlementsPage.reverseUnpaid}`);
    expect(d.textContent).not.toContain(en.settlementsPage.reversePayouts);
  });

  it('paid: the payouts come back, and what was left in comes off the accounts', async () => {
    state.list = [settlement({ status: 'PAID' })];
    const d = await openReverse();
    expect(effects(d).slice(0, 2)).toEqual([
      `Goes back${en.settlementsPage.reversePayouts}`,
      `Comes off${en.settlementsPage.reverseLeftIn}`,
    ]);
  });

  it('needs three letters of why; then sends them trimmed, once, and closes', async () => {
    const d = await openReverse();
    const why = d.querySelector<HTMLTextAreaElement>('#reverse-reason')!;
    submit(d);
    fireEvent.change(why, { target: { value: ' ab  ' } });
    submit(d);
    expect(state.posts).toEqual([]);
    expect(within(d).getByRole('alert')).toBeTruthy();
    fireEvent.change(why, { target: { value: '  wrong costs ' } });
    submit(d);
    submit(d);
    await waitFor(() => expect(screen.queryByTestId('reverse-settlement-dialog')).toBeNull());
    expect(state.posts).toEqual([{ url: '/settlements/s-1/reverse', body: { reason: 'wrong costs' } }]);
  });

  it('refused: said in the pop-up, once, the reason kept; opened again it starts empty', async () => {
    state.answer = refuse('SETTLEMENT_OWED_TAKEN_LATER', 'x', { cycle: 'CYC-9' });
    let d = await openReverse();
    fireEvent.change(d.querySelector('#reverse-reason')!, { target: { value: 'wrong costs' } });
    submit(d);
    const said = (await within(d).findByTestId('reverse-settlement-refusal')).textContent!;
    expect(said).toContain('CYC-9');
    expect(document.body.textContent!.split(said)).toHaveLength(2);
    expect(d.querySelector<HTMLTextAreaElement>('#reverse-reason')!.value).toBe('wrong costs');
    fireEvent.click(within(d).getByRole('button', { name: en.common.cancel }));
    fireEvent.click(within(screen.getByTestId('settlement-card')).getByRole('button', { name: en.settlementsPage.reverse }));
    d = await screen.findByTestId('reverse-settlement-dialog');
    expect(d.querySelector<HTMLTextAreaElement>('#reverse-reason')!.value).toBe('');
  });
});
