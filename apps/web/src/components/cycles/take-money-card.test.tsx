import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Prisma } from '../../../../api/node_modules/@prisma/client';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { businessToday } from '@/lib/dates';
import * as server from '../../../../api/src/common/take-money';
import { FundingCard, type CardParticipant } from './funding-card';
import { accountFundingFixture } from './funding-card.fixture';
import { splitTake, type TakeMoneyView } from './take-money-card';

/**
 * Taking money from a cycle (BUSINESS_LOGIC §8, owner 2026-11-10): profit and
 * capital in one take. Since 2026-12-27 what each person can take is on their
 * own card in the Money tab, beside what they put in (`FundingCard`). The server owns every figure and
 * rule; these pin what the card says, that the dialog shows the cut — profit
 * first, then capital — before Take is pressed, that a value the reader typed
 * is never overwritten, that the limit is said before asking, that the
 * server's refusal reaches the reader, and that a locked cycle offers nothing.
 */

type Refusal = { code: string; message: string; params?: Record<string, unknown> };

const state = vi.hoisted(() => ({
  view: null as unknown as TakeMoneyView,
  userId: 'u-a',
  role: 'CORE_PARTNER',
  /** The funding read fails: the people come from the take alone. */
  fundingFails: false,
  reads: 0,
  posts: [] as Array<{ url: string; body: unknown }>,
  /** A coded refusal the next POST answers with. */
  refusal: null as null | Refusal,
  /** POSTs never answer: a save in flight. */
  hang: false,
  /** What GET /cycles/c-1/participants/:id/exit answers (§8, 2026-11-27). */
  exitPreview: null as unknown,
  exitReads: [] as string[],
  /** A coded refusal the exit preview answers with. */
  exitRefusal: null as null | Refusal,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: state.userId, email: 'abdallah@motoparts.com', role: state.role }, isLoading: false }),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/c-1/take') {
        state.reads += 1;
        return Promise.resolve({ data: { data: state.view } });
      }
      if (url === '/cycles/c-1/account-funding') {
        if (state.fundingFails) return Promise.reject(new Error('network'));
        return Promise.resolve({ data: { data: fundingFor(state.view) } });
      }
      if (/\/participants\/[^/]+\/exit$/.test(url)) {
        state.exitReads.push(url);
        if (state.exitRefusal) {
          const error = state.exitRefusal;
          return Promise.reject(
            Object.assign(new Error(error.message), { isAxiosError: true, response: { status: 400, data: { error } } }),
          );
        }
        return Promise.resolve({ data: { data: state.exitPreview } });
      }
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body: unknown) => {
      state.posts.push({ url, body });
      if (state.hang) return new Promise(() => {});
      if (state.refusal) {
        const error = state.refusal;
        state.refusal = null;
        return Promise.reject(
          Object.assign(new Error(error.message), { isAxiosError: true, response: { status: 400, data: { error } } }),
        );
      }
      return Promise.resolve({ data: { data: { takenOn: businessToday() } } });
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

const taken = (id: string, kind: 'PROFIT' | 'CAPITAL', who: string, name: string, amount: string, extra: Partial<TakeMoneyView['taken'][number]> = {}) => ({
  id,
  kind,
  userId: `u-${who}`,
  name,
  amountEgp: amount,
  takenOn: '2026-11-01',
  note: null,
  createdAt: '2026-11-01T10:00:00Z',
  reversedAt: null,
  reversalReason: null,
  settled: false,
  ...extra,
});

/**
 * Abdallah: 20,000 profit and 40,000 capital he can take (60,000 in all), owes
 * 1,500, 1,125 of his share being investors' fees; Setta, an investor: 9,000
 * of profit after his 2,250 fee and 14,000 of capital (23,000 in all) —
 * investors take profit too since 2026-11-16.
 */
function fixture(over: Partial<TakeMoneyView> = {}): TakeMoneyView {
  return {
    cycleId: 'c-1',
    cycleCode: 'CYC-2026-0001',
    locked: null,
    problem: null,
    profitEgp: '90000.00',
    sharePaidPct: '50.00',
    collectedProfitEgp: '45000.00',
    toFundEgp: '200000.00',
    recoveredEgp: '140000.00',
    recoveredPct: '70.00',
    people: [
      {
        userId: 'u-a',
        name: 'Abdallah',
        participantType: 'CORE_PARTNER',
        profit: {
          sharePct: '50.0000',
          shareOfCollectedEgp: '22500.00',
          investorFeeEgp: '0.00',
          feeReceivedEgp: '1125.00',
          takenEgp: '1000.00',
          owedEgp: '1500.00',
          availableEgp: '20000.00',
        },
        capital: { contributionEgp: '55000.00', recoveredEgp: '40000.00', takenEgp: '0.00', availableEgp: '40000.00' },
        availableEgp: '60000.00',
      },
      {
        userId: 'u-m',
        name: 'Setta',
        participantType: 'TEMP_INVESTOR',
        profit: {
          sharePct: '25.0000',
          shareOfCollectedEgp: '9000.00',
          investorFeeEgp: '2250.00',
          feeReceivedEgp: '0.00',
          takenEgp: '0.00',
          owedEgp: '0.00',
          availableEgp: '9000.00',
        },
        capital: { contributionEgp: '20000.00', recoveredEgp: '14000.00', takenEgp: '0.00', availableEgp: '14000.00' },
        availableEgp: '23000.00',
      },
    ],
    taken: [
      taken('t-1', 'PROFIT', 'a', 'Abdallah', '1000.00'),
      taken('t-2', 'CAPITAL', 'm', 'Setta', '500.00', { reversedAt: '2026-11-02T10:00:00Z', reversalReason: 'typed twice' }),
      taken('t-3', 'CAPITAL', 'a', 'Abdallah', '2000.00', { settled: true }),
    ],
    ...over,
  };
}

beforeEach(() => {
  state.view = fixture();
  state.userId = 'u-a';
  state.role = 'CORE_PARTNER';
  state.fundingFails = false;
  state.reads = 0;
  state.posts = [];
  state.refusal = null;
  state.hang = false;
  state.exitPreview = null;
  state.exitReads = [];
  state.exitRefusal = null;
});
afterEach(cleanup);

/** The cycle's participants, as the people the take names. */
const onCycle = (view: TakeMoneyView): CardParticipant[] =>
  (view.people ?? []).map((p) => {
    const user = { email: `${p.userId}@x.test`, partner: { displayName: p.name } };
    const core = p.participantType === 'CORE_PARTNER';
    return {
      id: `p-${p.userId.slice(2)}`,
      participantType: p.participantType,
      contributionAmount: p.capital.contributionEgp,
      customProfitPct: null,
      partner: core ? user : null,
      investor: core ? null : user,
    };
  });

/** What the funding answers for the same people: a user id on what was put in, a participant id on their row. */
function fundingFor(view: TakeMoneyView) {
  const f = accountFundingFixture({ participants: onCycle(view) });
  const user = (id: string) => id.replace('u-p-', 'u-');
  f.putIn.byPartner = f.putIn.byPartner.map((p) => ({ ...p, partnerUserId: user(p.partnerUserId) }));
  f.partners = f.partners.map((p) => ({ ...p, partnerUserId: user(p.partnerUserId) }));
  return f;
}

function wrap(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <FundingCard
            cycle={{ id: 'c-1', code: 'CYC-2026-0001', status: 'SELLING', currency: 'EGP', fundingLock: null, participants: onCycle(state.view) }}
            totals={{ profitBasis: 'CONTRIBUTIONS', cycleCostEgp: '0', landedEgp: '0', transferredInEgp: '0', toFundEgp: '0', lenderFinancedEgp: '0' }}
            lenderNames={[]}
            canFinance
            onPaidByLender={() => {}}
          />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/ /g, ' ');
const rowOf = (id: string) =>
  screen.getAllByTestId('take-person').find((r) => r.getAttribute('data-person') === `u-${id}`)!;
const takenRow = (id: string) => screen.getAllByTestId('taken-row').find((r) => r.getAttribute('data-taken') === id)!;
const dialog = () => screen.getByTestId('take-money-dialog');
const amountInput = () => dialog().querySelector<HTMLInputElement>('#take-money-amount')!;
function typeInto(input: HTMLInputElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}
const submitTake = (label = en.takeMoney.take) => fireEvent.click(within(dialog()).getByRole('button', { name: label }));
/** The Money tab once both reads are in. */
async function loaded() {
  await screen.findByTestId('take-money-card');
  return screen.getByTestId('funding-card');
}
/** The whole card of one person: what they put in, what they can take, the buttons. */
const personCard = (id: string) => screen.getAllByTestId('paid-row').find((r) => r.dataset.person === `u-${id}`)!;
async function openTake(id = 'a') {
  await screen.findByTestId('take-money-card');
  fireEvent.click(within(personCard(id)).getByTestId('take-money'));
  return screen.findByTestId('take-money-dialog');
}

describe('the card reads the server’s figures', () => {
  it('says what is kept back for a partner’s share of the running costs (§8, 2026-12-22) — only his', async () => {
    const view = fixture();
    view.people[0].profit!.runningCostsEgp = '215.00';
    state.view = view;
    wrap();
    await screen.findByTestId('take-money-card');
    expect(text(within(rowOf('a')).getByTestId('take-running-costs'))).toBe('215.00 EGP is kept back for their share of the running costs');
    expect(within(rowOf('m')).queryByTestId('take-running-costs')).toBeNull();
  });

  it('per person: profit and capital he can take, taken so far, and the total — the investor’s profit after his fee (2026-11-16)', async () => {
    wrap();
    const card = await screen.findByTestId('take-money-card');
    expect(text(within(card).getByTestId('take-money-collected'))).toBe('45,000.00 EGP');
    expect(text(within(card).getByTestId('take-money-recovered'))).toBe('70%');
    expect(text(card)).toContain('140,000.00 EGP of 200,000.00 EGP');
    const a = rowOf('a');
    expect(text(within(a).getByTestId('take-profit-room'))).toBe('20,000.00 EGP');
    expect(text(within(a).getByTestId('take-capital-room'))).toBe('40,000.00 EGP');
    expect(text(within(a).getByTestId('take-taken'))).toBe('Profit 1,000.00 EGPCapital 0.00 EGP');
    expect(text(within(a).getByTestId('take-total'))).toBe('60,000.00 EGP');
    expect(text(within(a).getByTestId('take-owes'))).toBe('Owes 1,500.00 EGP from an earlier payout');
    expect(within(a).queryByTestId('take-running-costs')).toBeNull();
    const m = rowOf('m');
    expect(text(within(personCard('m')).getByTestId('money-investor'))).toBe(en.takeMoney.investor);
    expect(text(m)).not.toContain(en.takeMoney.noProfitShare);
    expect(text(within(m).getByTestId('take-profit-room'))).toBe('9,000.00 EGP');
    expect(text(within(m).getByTestId('take-fee'))).toBe('Profit after their fee of 2,250.00 EGP');
    expect(text(within(m).getByTestId('take-taken'))).toBe('Profit 0.00 EGPCapital 0.00 EGP');
    expect(text(within(m).getByTestId('take-total'))).toBe('23,000.00 EGP');
    expect(within(m).queryByTestId('take-fee-received')).toBeNull();
    expect(text(within(a).getByTestId('take-fee-received'))).toBe('Includes 1,125.00 EGP of investors’ fees');
    expect(within(a).queryByTestId('take-fee')).toBeNull();
  });

  it('one history: each row labelled profit or capital; undone struck through with its reason; settled marked; Undo only on what stands', async () => {
    wrap();
    await screen.findByTestId('take-money-card');
    expect(text(within(takenRow('t-1')).getByTestId('taken-kind'))).toBe(en.takeMoney.kindPROFIT);
    expect(text(within(takenRow('t-2')).getByTestId('taken-kind'))).toBe(en.takeMoney.kindCAPITAL);
    expect(text(within(takenRow('t-2')).getByTestId('taken-reversed'))).toBe('Undone: typed twice');
    expect(within(takenRow('t-2')).queryByTestId('undo-taken')).toBeNull();
    expect(text(within(takenRow('t-3')).getByTestId('taken-settled'))).toBe(en.takeMoney.settledCAPITAL);
    expect(within(takenRow('t-3')).queryByTestId('undo-taken')).toBeNull();
    expect(within(takenRow('t-1')).getByTestId('undo-taken')).toBeTruthy();
    // Inside a page with forms: no button here may submit one.
    for (const b of within(screen.getByTestId('take-money-card')).getAllByRole('button')) {
      expect(b.getAttribute('type')).toBe('button');
    }
  });

  it('Arabic: no English left, amounts left-to-right', async () => {
    wrap('ar');
    const card = await loaded();
    expect(card.textContent).toContain(ar.takeMoney.colTotal);
    expect(card.textContent).toContain(ar.takeMoney.kindCAPITAL);
    for (const word of [en.takeMoney.historyHeading, en.takeMoney.colTotal, en.takeMoney.takeMoney, 'Investor', 'Undone', 'Profit', 'Capital']) {
      expect(card.textContent).not.toContain(word);
    }
    for (const m of card.querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
  });

  it('nothing taken, nobody on the cycle: says so', async () => {
    state.view = fixture({ people: [], taken: [] });
    wrap();
    const card = await screen.findByTestId('take-money-card');
    expect(card.textContent).toContain(en.takeMoney.noPeople);
    expect(card.textContent).toContain(en.takeMoney.noneYet);
    expect(screen.queryByTestId('take-money')).toBeNull();
  });
});

describe('locked or not yet possible', () => {
  it('approved settlement: no Take, no Undo, and why', async () => {
    state.view = fixture({ locked: 'SETTLEMENT_APPROVED' });
    wrap();
    const card = await screen.findByTestId('take-money-card');
    expect(screen.queryByTestId('take-money')).toBeNull();
    expect(within(card).queryAllByTestId('undo-taken')).toHaveLength(0);
    // What was reckoned before it was settled is no longer theirs to take: no figure under "Can take now".
    expect(text(within(rowOf('a')).getByTestId('take-total'))).toBe(en.takeMoney.nothingNow);
    expect(text(rowOf('a'))).not.toContain('60,000.00');
    expect(text(within(rowOf('a')).getByTestId('take-taken'))).toContain('1,000.00 EGP');
    expect(text(screen.getByTestId('take-money-locked'))).toBe(
      en.takeMoney.locked.replace('{reason}', en.codes.profitDrawLock.SETTLEMENT_APPROVED),
    );
  });

  it('a closed cycle says so in Arabic, never the raw status', async () => {
    state.view = fixture({ locked: 'CLOSED' });
    wrap('ar');
    const locked = await screen.findByTestId('take-money-locked');
    expect(locked.textContent).toContain(ar.codes.profitDrawLock.CLOSED);
    expect(locked.textContent).not.toContain('CLOSED');
  });

  it('no split yet: says no profit can be taken — capital still can', async () => {
    const people = fixture().people.map((p) => ({ ...p, profit: p.profit && { ...p.profit, availableEgp: '0.00' }, availableEgp: p.capital.availableEgp }));
    state.view = fixture({ problem: 'CYCLE_NOT_FUNDED', profitEgp: null, collectedProfitEgp: '0.00', people });
    wrap();
    expect(text(await screen.findByTestId('take-money-problem'))).toBe(en.takeMoney.problem);
    await openTake();
    typeInto(amountInput(), '100');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is100.00 EGP capital');
  });

  it('a read that fails says so with a retry, not a blank card', async () => {
    state.view = { data: [] } as unknown as TakeMoneyView;
    wrap();
    expect(await screen.findByTestId('take-money-error')).toBeTruthy();
    // The funding beside it is still there.
    expect(screen.getByTestId('funding-paid')).toBeTruthy();
    expect(screen.queryByTestId('take-money')).toBeNull();
  });
});

describe('one card per person: what they put in beside what they can take (owner 2026-12-27)', () => {
  it('each person once, partner and investor alike, joined across the two answers', async () => {
    wrap();
    const card = await loaded();
    expect(within(card).getAllByTestId('paid-row').map((r) => text(within(r).getByTestId('money-person-name')))).toEqual(['Abdallah', 'Setta']);
    expect(text(within(personCard('a')).getByTestId('paid-amount'))).toBe('55,000.00 EGP');
    expect(text(within(personCard('m')).getByTestId('paid-amount'))).toBe('20,000.00 EGP');
    // An investor has no account to look into.
    expect(within(personCard('a')).getByTestId('paid-details')).toBeTruthy();
    expect(within(personCard('m')).queryByTestId('paid-details')).toBeNull();
  });

  it('two investors with the same name keep their own money', async () => {
    const v = fixture();
    const twin = { ...v.people[1], userId: 'u-n', capital: { ...v.people[1].capital, contributionEgp: '7000.00' }, availableEgp: '1.00' };
    state.view = { ...v, people: [...v.people, twin].map((p) => ({ ...p, participantId: `p-${p.userId.slice(2)}` })) };
    wrap();
    const card = await loaded();
    expect(within(card).getAllByTestId('paid-row')).toHaveLength(3);
    expect(text(within(personCard('m')).getByTestId('paid-amount'))).toBe('20,000.00 EGP');
    expect(text(within(personCard('n')).getByTestId('paid-amount'))).toBe('7,000.00 EGP');
    expect(text(within(personCard('n')).getByTestId('take-total'))).toBe('1.00 EGP');
  });

  it('put in nothing and nothing to take: said so; Take still opens and says why, but is not the red button', async () => {
    const v = fixture();
    const zero = { ...v.people[0], capital: { ...v.people[0].capital, contributionEgp: '0.00', availableEgp: '0.00' }, profit: { ...v.people[0].profit!, availableEgp: '0.00' }, availableEgp: '0.00' };
    state.view = { ...v, people: [zero, v.people[1]] };
    wrap();
    await loaded();
    expect(text(within(personCard('a')).getByTestId('share-put-in'))).toBe(en.fundingCard.card.nothingIn);
    expect(text(within(rowOf('a')).getByTestId('take-total'))).toBe('0.00 EGP');
    expect(within(rowOf('a')).getByTestId('take-total').className).not.toContain('text-success');
    expect(within(personCard('a')).getByTestId('take-money').className).not.toContain('bg-primary');
    expect(within(personCard('m')).getByTestId('take-money').className).toContain('bg-primary');
  });

  it('the funding cannot be read: the people and what they can take are still there', async () => {
    state.fundingFails = true;
    wrap();
    await screen.findByTestId('take-money-card');
    expect(screen.getByTestId('funding-card-error')).toBeTruthy();
    expect(text(within(rowOf('a')).getByTestId('take-total'))).toBe('60,000.00 EGP');
    expect(await openTake('m')).toBeTruthy();
  });

  it('a role with no right to either reads neither', async () => {
    state.role = 'TEMP_INVESTOR';
    const { container } = wrap();
    await new Promise((r) => setTimeout(r, 30));
    expect(state.reads).toBe(0);
    expect(container.querySelector('[data-testid="paid-row"]')).toBeNull();
    expect(screen.queryByTestId('take-money')).toBeNull();
  });
});

describe('Take', () => {
  it('opens on the person whose card it was pressed on, with their rooms and their total as the max', async () => {
    wrap();
    const d = await openTake();
    expect(d.querySelector<HTMLInputElement>('input[name="person"]')!.value).toBe('u-a');
    expect(text(within(d).getByTestId('take-rooms'))).toBe('Profit 20,000.00 EGP · Capital 40,000.00 EGP');
    expect(text(within(d).getByTestId('take-money-max'))).toBe('Can take now60,000.00 EGP');
    expect(within(d).queryByTestId('take-split')).toBeNull();
  });

  it('each card’s button names its person and opens on them, whoever is signed in — the second time too', async () => {
    state.userId = 'u-other';
    wrap();
    let d = await openTake('m');
    expect(within(personCard('m')).getByTestId('take-money').getAttribute('aria-label')).toBe('Take money: Setta');
    expect(d.querySelector<HTMLInputElement>('input[name="person"]')!.value).toBe('u-m');
    expect(text(within(d).getByTestId('take-money-max'))).toBe('Can take now23,000.00 EGP');
    fireEvent.click(within(d).getByRole('button', { name: en.common.cancel }));
    await waitFor(() => expect(screen.queryByTestId('take-money-dialog')).toBeNull());
    d = await openTake('a');
    expect(d.querySelector<HTMLInputElement>('input[name="person"]')!.value).toBe('u-a');
  });

  it('60,000 shows “20,000 profit + 40,000 capital” before Take, and sends one take of 60,000', async () => {
    wrap();
    await openTake();
    typeInto(amountInput(), '60000');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is20,000.00 EGP profit + 40,000.00 EGP capital');
    submitTake();
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]).toEqual({
      url: '/cycles/c-1/take',
      body: { userId: 'u-a', amountEgp: 60000, takenOn: businessToday(), note: undefined },
    });
  });

  it('within his profit the split is profit only; a piastre over it starts on capital', async () => {
    wrap();
    await openTake();
    typeInto(amountInput(), '20000');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is20,000.00 EGP profit');
    typeInto(amountInput(), '20000.01');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is20,000.00 EGP profit + 0.01 EGP capital');
  });

  it('an investor’s take is his profit first, then capital (2026-11-16)', async () => {
    wrap();
    await openTake('m');
    expect(text(within(dialog()).getByTestId('take-rooms'))).toBe('Profit 9,000.00 EGP · Capital 14,000.00 EGP');
    typeInto(amountInput(), '5000');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is5,000.00 EGP profit');
    typeInto(amountInput(), '10000');
    expect(text(within(dialog()).getByTestId('take-split'))).toBe('This take is9,000.00 EGP profit + 1,000.00 EGP capital');
    typeInto(amountInput(), '23000.01');
    expect(within(dialog()).queryByTestId('take-split')).toBeNull();
  });

  it('"Take all available" fills his whole total; an amount he typed afterwards is his, not overwritten', async () => {
    wrap();
    await openTake();
    fireEvent.click(within(dialog()).getByTestId('take-all'));
    expect(amountInput().value.replace(/,/g, '')).toBe('60000');
    typeInto(amountInput(), '123');
    // A re-render (the card read again) must not put the total back.
    await waitFor(() => expect(state.reads).toBeGreaterThanOrEqual(1));
    expect(amountInput().value).toBe('123');
    submitTake();
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect((state.posts[0].body as { amountEgp: number }).amountEgp).toBe(123);
  });

  it('a piastre over his total is refused before asking, with no split shown; zero too', async () => {
    wrap();
    await openTake();
    typeInto(amountInput(), '60000.01');
    expect(within(dialog()).queryByTestId('take-split')).toBeNull();
    expect(text(within(dialog()).getByTestId('take-left'))).toBe('More than there is, by0.01 EGP');
    submitTake();
    expect(text(await screen.findByTestId('take-money-problem'))).toBe('Abdallah can take at most 60,000.00 EGP now.');
    typeInto(amountInput(), '0');
    submitTake();
    expect(text(await screen.findByTestId('take-money-problem'))).toBe(en.takeMoney.notPositive);
    expect(state.posts).toHaveLength(0);
  });

  it('nothing left to take: says so, and offers no “take all”', async () => {
    state.view = fixture({
      people: [
        {
          ...fixture().people[1],
          profit: { ...fixture().people[1].profit!, availableEgp: '0.00' },
          capital: { ...fixture().people[1].capital, availableEgp: '0.00' },
          availableEgp: '0.00',
        },
      ],
    });
    wrap();
    await openTake('m');
    expect(within(dialog()).queryByTestId('take-all')).toBeNull();
    typeInto(amountInput(), '1');
    submitTake();
    expect(text(await screen.findByTestId('take-money-problem'))).toBe('Setta has nothing to take now.');
  });

  it('the server is the authority: its refusal is shown in the reader’s language, the form stays open, the card is read again', async () => {
    state.refusal = {
      code: 'TAKE_OVER_AVAILABLE',
      message: 'x',
      params: { partner: 'Abdallah', cycle: 'CYC-2026-0001', available: '3,000.00', profit: '1,000.00', capital: '2,000.00' },
    };
    wrap('ar');
    await openTake();
    typeInto(amountInput(), '5000');
    submitTake(ar.takeMoney.take);
    const problem = await screen.findByTestId('take-money-problem');
    expect(problem.textContent).toContain('3,000.00');
    expect(problem.textContent).toContain('CYC-2026-0001');
    expect(problem.textContent).not.toMatch(/can take at most/);
    expect(dialog()).toBeTruthy();
    await waitFor(() => expect(state.reads).toBeGreaterThanOrEqual(2));
  });

  it('pressed twice while saving sends one request', async () => {
    state.hang = true;
    wrap();
    await openTake();
    typeInto(amountInput(), '1000');
    submitTake();
    submitTake();
    fireEvent.submit(document.getElementById('take-money-form')!);
    await waitFor(() => expect(state.posts).toHaveLength(1));
  });

  it('after it is saved the card is read again; opened a second time the form starts clean', async () => {
    wrap();
    await openTake();
    typeInto(amountInput(), '1000');
    submitTake();
    await waitFor(() => expect(screen.queryByTestId('take-money-dialog')).toBeNull());
    await waitFor(() => expect(state.reads).toBeGreaterThanOrEqual(2));
    await openTake();
    expect(amountInput().value).toBe('');
    expect(screen.queryByTestId('take-money-problem')).toBeNull();
    expect(screen.queryByTestId('take-split')).toBeNull();
  });
});

describe('Undo', () => {
  async function openUndo(id = 't-1') {
    wrap();
    await screen.findByTestId('take-money-card');
    fireEvent.click(within(takenRow(id)).getByTestId('undo-taken'));
    return screen.findByTestId('undo-taken-dialog');
  }
  const submit = (d: HTMLElement) => within(d).getByRole('button', { name: en.takeMoney.undo });

  it('worded for what it undoes: profit here, with what goes back into the cash', async () => {
    const d = await openUndo();
    expect(d.textContent).toContain(en.takeMoney.undoTitlePROFIT);
    const back = text(d.querySelector('[data-slot="outcome-list"] li'));
    expect(back).toBe(`Goes back${text(takenRow('t-1').querySelector('[data-slot="money"]'))} to the business’s cash`);
  });

  it('needs a reason: none, or only spaces, cannot be sent', async () => {
    const d = await openUndo();
    fireEvent.click(submit(d));
    expect(within(d).getByRole('alert').textContent).toBe(en.common.sayWhy);
    fireEvent.change(d.querySelector('textarea[name="reason"]')!, { target: { value: '   ' } });
    fireEvent.click(submit(d));
    fireEvent.submit(d.querySelector('form')!);
    expect(within(d).getByRole('alert').textContent).toBe(en.common.sayWhy);
    await new Promise((r) => setTimeout(r, 50));
    expect(state.posts).toHaveLength(0);
  });

  it('sends the reason, trimmed, for that one part only', async () => {
    const d = await openUndo();
    fireEvent.change(d.querySelector('textarea[name="reason"]')!, { target: { value: '  entered on the wrong cycle ' } });
    fireEvent.click(submit(d));
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]).toEqual({ url: '/profit-draws/t-1/reverse', body: { reason: 'entered on the wrong cycle' } });
  });

  it('pressed twice while undoing sends one request', async () => {
    state.hang = true;
    const d = await openUndo();
    fireEvent.change(d.querySelector('textarea[name="reason"]')!, { target: { value: 'wrong' } });
    fireEvent.click(submit(d));
    fireEvent.click(submit(d));
    await waitFor(() => expect(state.posts).toHaveLength(1));
  });

  it('the server’s refusal (settled meanwhile) is said, not a generic failure', async () => {
    state.refusal = { code: 'PROFIT_DRAW_SETTLED', message: 'This was taken off a paid settlement.' };
    const d = await openUndo();
    fireEvent.change(d.querySelector('textarea[name="reason"]')!, { target: { value: 'wrong' } });
    fireEvent.click(submit(d));
    expect(text(await screen.findByTestId('undo-taken-problem'))).toBe(en.errors.PROFIT_DRAW_SETTLED);
  });
});

describe('the preview cuts as the server does (rule 11)', () => {
  const D = (v: number) => new Prisma.Decimal(v).div(100);
  const cases: Array<[number, number, number]> = [
    [6_000_000, 2_000_000, 5_000_000],
    [1_500_000, 2_000_000, 5_000_000],
    [2_000_000, 2_000_000, 5_000_000],
    [2_000_001, 2_000_000, 5_000_000],
    [7_000_000, 2_000_000, 5_000_000],
    [7_000_001, 2_000_000, 5_000_000],
    [10_000, 0, 50_000],
    [50_000, -30_000, 50_000],
    [50_001, -30_000, 50_000],
    [0, 100, 100],
    [-1, 100, 100],
    [30, 10, 20],
  ];
  it.each(cases)('%i of %i profit + %i capital', (amount, profit, capital) => {
    const mine = splitTake(amount, profit, capital);
    const theirs = server.splitTake(D(amount), D(profit), D(capital));
    expect(mine && [mine.profit, mine.capital]).toEqual(
      theirs && [theirs.profit.mul(100).toNumber(), theirs.capital.mul(100).toNumber()],
    );
  });
});

describe('every new word, in both languages', () => {
  type Tree = { [k: string]: string | Tree };
  const at = (tree: Tree, path: string) => path.split('.').reduce<Tree | string | undefined>((n, k) => (n as Tree)?.[k], tree);
  const params = (s: string) => [...s.matchAll(/\{(\w+)[,}]|<(\w+)>/g)].map((m) => m[1] ?? m[2]).sort();

  const KEYS = [
    ...Object.entries(en.takeMoney).flatMap(([k, v]) =>
      typeof v === 'string' ? [`takeMoney.${k}`] : Object.keys(v).map((s) => `takeMoney.${k}.${s}`),
    ),
    ...Object.keys(en.codes.profitDrawLock).map((k) => `codes.profitDrawLock.${k}`),
    ...[
      'TAKE_OVER_AVAILABLE', 'CAPITAL_BACK_NOT_ON_CYCLE', 'CAPITAL_BACK_OVER_AVAILABLE',
      'PROFIT_DRAW_NOT_ON_CYCLE', 'PROFIT_DRAW_OVER_AVAILABLE', 'PROFIT_DRAW_CYCLE_LOCKED', 'PROFIT_DRAW_REASON_REQUIRED',
      'PROFIT_DRAW_ALREADY_REVERSED', 'PROFIT_DRAW_SETTLED', 'PROFIT_DRAW_AMOUNT_NOT_POSITIVE', 'PROFIT_DRAW_AMOUNT_PRECISION',
      'EXIT_NOT_AN_INVESTOR', 'EXIT_ALREADY_EXITED', 'EXIT_CYCLE_LOCKED', 'EXIT_NO_PARTNER_LEFT', 'EXIT_PAYOUT_NEGATIVE',
      'EXIT_PARTICIPANT_EXITED',
    ].map((k) => `errors.${k}`),
    'codes.dateField.MONEY_TAKEN',
    'codes.dateField.INVESTOR_EXITED',
    'codes.auditAction.INVESTOR_EXIT',
    'fundingCard.investorExited',
    'settlementsPage.exitedLine',
    'settlementsPage.exitedTag',
    'partners.exitedOn',
  ];

  it('each is in English and Arabic, not empty, with the same placeholders', () => {
    expect(KEYS.length).toBeGreaterThan(60);
    for (const key of KEYS) {
      const e = at(en as unknown as Tree, key);
      const a = at(ar as unknown as Tree, key);
      expect(typeof e, key).toBe('string');
      expect(typeof a, key).toBe('string');
      expect((e as string).trim(), key).not.toBe('');
      expect((a as string).trim(), key).not.toBe('');
      expect(params(a as string), key).toEqual(params(e as string));
    }
  });

  it('the combined refusal carries the params the API sends', () => {
    expect(params(en.errors.TAKE_OVER_AVAILABLE)).toEqual(['available', 'capital', 'cycle', 'partner', 'profit']);
  });

  it('the exit refusals carry the params the API sends (§8, 2026-11-27)', () => {
    expect(params(en.errors.EXIT_ALREADY_EXITED)).toEqual(['cycle', 'day', 'name']);
    expect(params(en.errors.EXIT_PAYOUT_NEGATIVE)).toEqual(['cycle', 'name', 'owes']);
    expect(params(en.errors.EXIT_CYCLE_LOCKED)).toEqual(['cycle']);
    expect(params(en.errors.EXIT_PARTICIPANT_EXITED)).toEqual(['day']);
  });
});

describe('an investor paid out and removed (§8, owner 2026-11-27)', () => {
  /** CYC-2026-0001's Eraiby as the server reckons him today. */
  const PREVIEW = {
    participantId: 'p-m',
    userId: 'u-m',
    name: 'Setta',
    cycleProfitEgp: '34433.90',
    sharePct: '13.6701',
    capitalEgp: '27500.00',
    grossProfitEgp: '4707.15',
    investorFeeEgp: '0.00',
    profitEgp: '4707.15',
    takenProfitEgp: '0.00',
    takenCapitalEgp: '0.00',
    payProfitEgp: '4707.15',
    payCapitalEgp: '27500.00',
    payoutEgp: '32207.15',
  };
  const withIds = (view: TakeMoneyView): TakeMoneyView => ({
    ...view,
    people: view.people.map((p) => ({ ...p, participantId: `p-${p.userId.slice(2)}`, exit: null })),
  });
  const exited = (): TakeMoneyView => {
    const v = withIds(fixture());
    return {
      ...v,
      remainingRecoveredPct: '61.50',
      people: v.people.map((p) =>
        p.userId === 'u-m'
          ? {
              ...p,
              exit: {
                exitedOn: '2026-11-27',
                capitalEgp: '27500.00',
                profitEgp: '4707.15',
                feeEgp: '0.00',
                sharePct: '13.6701',
                paidEgp: '32207.15',
              },
              availableEgp: '0.00',
            }
          : p,
      ),
      taken: [taken('t-x', 'CAPITAL', 'm', 'Setta', '27500.00', { exit: true }), ...v.taken],
    };
  };
  const exitDialog = () => screen.getByTestId('exit-investor-dialog');
  async function openExit() {
    await screen.findByTestId('take-money-card');
    fireEvent.click(within(personCard('m')).getByTestId('exit-investor'));
    return screen.findByTestId('exit-investor-dialog');
  }

  it('only an investor has “Pay out and remove”, a partner never; a locked cycle offers it to nobody', async () => {
    state.view = withIds(fixture());
    wrap();
    await screen.findByTestId('take-money-card');
    expect(within(personCard('m')).getByTestId('exit-investor').textContent).toContain(en.takeMoney.exit.button);
    expect(within(personCard('a')).queryByTestId('exit-investor')).toBeNull();
    cleanup();
    state.view = { ...withIds(fixture()), locked: 'SETTLEMENT_APPROVED' };
    wrap();
    await screen.findByTestId('take-money-card');
    expect(screen.queryByTestId('exit-investor')).toBeNull();
  });

  it('the dialog shows the server’s figures — capital, his share with its %, the payout — asks only the day, and sends that', async () => {
    state.view = withIds(fixture());
    state.exitPreview = PREVIEW;
    wrap();
    await openExit();
    await within(exitDialog()).findByTestId('exit-figures');
    expect(state.exitReads).toEqual(['/cycles/c-1/participants/p-m/exit']);
    expect(text(within(exitDialog()).getByTestId('exit-capital'))).toBe('27,500.00 EGP');
    expect(text(within(exitDialog()).getByTestId('exit-profit'))).toBe('4,707.15 EGP');
    expect(text(exitDialog())).toContain('13.67% of 34,433.90 EGP');
    expect(within(exitDialog()).queryByTestId('exit-taken-profit')).toBeNull();
    expect(text(within(exitDialog()).getByTestId('exit-payout'))).toBe('32,207.15 EGP');
    expect(text(within(exitDialog()).getByTestId('exit-split'))).toBe('4,707.15 EGP profit + 27,500.00 EGP capital');
    expect(text(within(exitDialog()).getByTestId('exit-from'))).toBe(en.takeMoney.exit.from);
    // No amount field: the server decides what he is paid.
    expect(exitDialog().querySelector('input[name="amountEgp"]')).toBeNull();
    fireEvent.click(within(exitDialog()).getByRole('button', { name: en.takeMoney.exit.submit }));
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0].url).toBe('/cycles/c-1/participants/p-m/exit');
    expect(state.posts[0].body).toEqual({ exitedOn: businessToday(), note: undefined });
  });

  it('what he already took comes off, each on its own line', async () => {
    state.view = withIds(fixture());
    state.exitPreview = {
      ...PREVIEW,
      takenProfitEgp: '4473.75',
      takenCapitalEgp: '22972.73',
      payProfitEgp: '233.40',
      payCapitalEgp: '4527.27',
      payoutEgp: '4760.67',
    };
    wrap();
    await openExit();
    await within(exitDialog()).findByTestId('exit-figures');
    expect(text(within(exitDialog()).getByTestId('exit-taken-profit'))).toContain('4,473.75');
    expect(text(within(exitDialog()).getByTestId('exit-taken-capital'))).toContain('22,972.73');
    expect(text(within(exitDialog()).getByTestId('exit-payout'))).toBe('4,760.67 EGP');
  });

  it('the server refuses the reckoning (a loss he would owe): said in Arabic, and nothing can be sent', async () => {
    state.view = withIds(fixture());
    state.exitRefusal = {
      code: 'EXIT_PAYOUT_NEGATIVE',
      message: 'Setta has already taken 100.00 EGP more…',
      params: { name: 'Setta', cycle: 'CYC-2026-0001', owes: '100.00' },
    };
    wrap('ar');
    await openExit();
    const alert = await within(exitDialog()).findByTestId('exit-investor-problem');
    expect(alert.textContent).toContain('100.00');
    expect(alert.textContent).not.toContain('already taken');
    const save = within(exitDialog()).getByRole('button', { name: ar.takeMoney.exit.submit });
    expect(save.hasAttribute('disabled')).toBe(true);
    fireEvent.click(save);
    expect(state.posts).toHaveLength(0);
  });

  it('after: greyed, “Exited … · paid 32,207.15”, no rooms, no buttons, not in the Take list; his exit rows cannot be undone', async () => {
    state.view = exited();
    wrap();
    const card = await loaded();
    const row = within(card).getByTestId('take-person-exited');
    expect(within(personCard('m')).queryByRole('button')).toBeNull();
    expect(text(within(row).getByTestId('take-exited-line'))).toMatch(/^Exited .*2026 · paid 32,207\.15 EGP$/);
    expect(text(row)).toContain('Capital 27,500.00 EGP · profit 4,707.15 EGP');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(within(row).queryByTestId('take-profit-room')).toBeNull();
    expect(text(within(card).getByTestId('take-money-remaining-recovered'))).toBe(
      'After the exits: 61.5% of the remaining partners’ capital',
    );
    const exitRow = takenRow('t-x');
    expect(text(within(exitRow).getByTestId('taken-exit'))).toBe(en.takeMoney.exit.paidAtExit);
    expect(within(exitRow).queryByTestId('undo-taken')).toBeNull();
    const dlg = await openTake();
    fireEvent.click(within(dlg).getByRole('combobox'));
    expect(screen.queryByRole('option', { name: 'Setta' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Abdallah' })).toBeTruthy();
  });

  it('Arabic: the exited row and the dialog have no English left', async () => {
    state.view = exited();
    wrap('ar');
    const card = await loaded();
    const row = within(card).getByTestId('take-person-exited');
    expect(row.textContent).toContain(ar.takeMoney.exit.exitedBadge);
    for (const word of ['Exited', 'paid', 'Capital', 'profit', 'After the exits']) {
      expect(card.textContent).not.toContain(word);
    }
    for (const m of row.querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
    cleanup();
    state.view = withIds(fixture());
    state.exitPreview = PREVIEW;
    wrap('ar');
    await openExit();
    await within(exitDialog()).findByTestId('exit-figures');
    expect(exitDialog().textContent).toContain(ar.takeMoney.exit.payout);
    for (const word of ['Their capital', 'Paid to them now', 'Date paid', 'Pay out and remove']) {
      expect(exitDialog().textContent).not.toContain(word);
    }
  });
});
