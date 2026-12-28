import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { FundingCard, type AccountFunding, type CardParticipant } from './funding-card';
import type { FundingTotals } from './funding-note';

/**
 * The cycle page's one Funding card (BUSINESS_LOGIC §8, owner 2026-10-26,
 * from a rendered sample: "build it like this"). The server owns every
 * figure; these pin what the card says about them — the three sections in
 * order, production's cycle 2 read the way the owner would read it, the lock
 * switching every control off with the reason, and the forms it opens
 * starting clean the second time.
 */

const state = vi.hoisted(() => ({
  funding: null as unknown as AccountFunding,
  get: 'ok' as 'ok' | 'never' | 'fail',
  /** Every `GET /cycles/c-2/partner-money/:id` asked (the Details dialog). */
  moneyReads: [] as string[],
  posts: [] as Array<{ url: string; body: unknown }>,
  puts: [] as Array<{ url: string; body: unknown }>,
  /** The people `GET /users` lists; `POST /users/investors` adds to it. */
  users: [] as Array<{ id: string; email: string; role: string; status: string; partner: { displayName: string } }>,
  /** Times `GET /users` was asked. */
  userReads: 0,
  /** A coded refusal the next `POST /users/investors` answers with. */
  investorRefusal: null as null | { code: string; message: string; params?: Record<string, unknown> },
  /** A coded refusal the next `PUT /cycles/:id/split` answers with. */
  splitRefusal: null as null | { code: string; message: string; params?: Record<string, unknown> },
  /** `GET /partner-accounts/equal-shares`: nothing counted unless a test says so. */
  across: null as unknown,
  /** Refuses the next write to a path ending with this. */
  refuseNext: null as null | { path: string; code: string; params?: Record<string, unknown> },
}));

const refusedNext = (url: string) => {
  const r = state.refuseNext;
  if (!r || !url.endsWith(r.path)) return null;
  state.refuseNext = null;
  return refused({ code: r.code, message: 'English', params: r.params });
};
const refused = (error: { code: string; message: string; params?: Record<string, unknown> }) =>
  Promise.reject(Object.assign(new Error(error.message), { isAxiosError: true, response: { status: 400, data: { error } } }));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-a', email: 'abdallah@motoparts.com', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/c-2/account-funding') {
        if (state.get === 'never') return new Promise(() => {});
        if (state.get === 'fail') return Promise.reject(new Error('network'));
        return Promise.resolve({ data: { data: state.funding } });
      }
      if (url === '/partner-accounts/equal-shares') return Promise.resolve({ data: { data: state.across } });
      if (url.startsWith('/cycles/c-2/partner-money/')) {
        state.moneyReads.push(url);
        return Promise.resolve({
          data: {
            data: {
              cycleId: 'c-2',
              cycleCode: 'CYC-2026-0002',
              partnerUserId: url.split('/').pop(),
              name: 'Abdallah',
              onCycle: true,
              forCycle: { movements: [], totalEgp: '0.00' },
              untied: { shown: false, movements: [], netEgp: '0.00', drawnHereEgp: '0.00', otherCyclesEgp: '0.00', stillUntiedEgp: '0.00', totalEgp: '0.00' },
              totals: { availableEgp: '0.00', intoCapitalEgp: '0.00', leftEgp: '0.00', leftForCycleEgp: '0.00', leftUntiedEgp: '0.00', enteredEgp: '0.00', putInEgp: '0.00' },
            },
          },
        });
      }
      if (url === '/currency-rates/map') return Promise.resolve({ data: { data: { USD: 50 } } });
      if (url === '/users') {
        state.userReads += 1;
        return Promise.resolve({ data: { data: [...state.users], meta: { nextCursor: null } } });
      }
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body: unknown) => {
      state.posts.push({ url, body });
      const no = refusedNext(url);
      if (no) return no;
      if (url === '/users/investors') {
        if (state.investorRefusal) {
          const error = state.investorRefusal;
          state.investorRefusal = null;
          return refused(error);
        }
        const name = String((body as { displayName?: unknown }).displayName);
        const user = { id: `u-new-${state.users.length}`, email: `investor-${state.users.length}@investors.invalid`, role: 'TEMP_INVESTOR', status: 'ACTIVE', partner: { displayName: name } };
        state.users = [user, ...state.users];
        return Promise.resolve({ data: { data: user } });
      }
      return Promise.resolve({ data: { data: { totalEgp: String((body as { totalEgp?: number }).totalEgp ?? 0), lines: [] } } });
    },
    put: (url: string, body: unknown) => {
      state.puts.push({ url, body });
      const no = refusedNext(url);
      if (no) return no;
      if (url.endsWith('/split') && state.splitRefusal) {
        const error = state.splitRefusal;
        state.splitRefusal = null;
        return refused(error);
      }
      return Promise.resolve({ data: { data: {} } });
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  // The pickers' list scrolls its active option into view; jsdom has no layout.
  Element.prototype.scrollIntoView ??= () => {};
});

const advance = (id: string, amountEgp: string, occurredOn = '2026-10-20') => ({
  id,
  kind: 'ADVANCE' as const,
  amountEgp,
  signedEgp: amountEgp,
  amount: amountEgp,
  currency: 'EGP',
  fxRateToEgp: '1',
  occurredOn,
  cycleId: 'c-2',
  cycleCode: 'CYC-2026-0002',
  settlementId: null,
  note: null,
  reversedAt: null,
  reversalReason: null,
});

const partnerRow = (id: string, name: string, share: string, available: string, cover: string, contribution = '0.00') => ({
  partnerUserId: `u-${id}`,
  participantId: `p-${id}`,
  name,
  shareEgp: share,
  stillToGiveEgp: share,
  coverEgp: cover,
  availableEgp: available,
  ownAdvancesEgp: available,
  untiedEgp: '0.00',
  elsewhereEgp: '0.00',
  balanceEgp: available,
  contributionEgp: contribution,
  fromAccountEgp: '0.00',
});

const putInRow = (
  id: string,
  name: string,
  v: { total?: string; entered?: string; fromAccount?: string; undrawn?: string; advances?: ReturnType<typeof advance>[] },
) => {
  const entered = v.entered ?? '0.00';
  const fromAccount = v.fromAccount ?? '0.00';
  return {
    partnerUserId: `u-${id}`,
    name,
    totalEgp: v.total ?? '0.00',
    inTargetCurrency: null,
    contributionEgp: (Number(entered) + Number(fromAccount)).toFixed(2),
    enteredEgp: entered,
    fromAccountEgp: fromAccount,
    undrawnAdvancesEgp: v.undrawn ?? '0.00',
    advances: v.advances ?? [],
  };
};

const person = (id: string, name: string, contribution = '0', type = 'CORE_PARTNER'): CardParticipant => ({
  id: `p-${id}`,
  participantType: type,
  contributionAmount: contribution,
  customProfitPct: null,
  partner: type === 'CORE_PARTNER' ? { email: `${id}@motoparts.com`, partner: { displayName: name } } : null,
  investor: type === 'CORE_PARTNER' ? null : { email: `${id}@x.test`, partner: { displayName: name } },
});

let cycleParticipants: CardParticipant[];
let totals: FundingTotals;

/**
 * Production on 2026-10-26: CYC-2026-0002, Abdallah advanced 50,775 and
 * Shady 10,000, Fares nothing; a target of 120,000 — thirds of 40,000.
 */
function cycleTwo(): AccountFunding {
  return {
    cycleId: 'c-2',
    code: 'CYC-2026-0002',
    status: 'PURCHASING',
    currency: 'EGP',
    fundingLock: null,
    closed: false,
    target: { amount: '120000.00', currency: 'EGP', fxRateToEgp: '1', amountEgp: '120000.00' },
    putIn: {
      totalEgp: '60775.00',
      inTargetCurrency: '60775.00',
      byPartner: [
        putInRow('a', 'Abdallah', { total: '50775.00', undrawn: '50775.00', advances: [advance('a1', '50775.00')] }),
        putInRow('s', 'Shady', {
          total: '10000.00',
          undrawn: '10000.00',
          advances: [advance('s1', '6000.00', '2026-10-18'), advance('s2', '4000.00', '2026-10-21')],
        }),
        putInRow('f', 'Fares', {}),
      ],
    },
    friends: null,
    paidSoFar: {
      totalEgp: '60775.00',
      inTargetCurrency: '60775.00',
      byPartner: [
        { partnerUserId: 'u-a', name: 'Abdallah', totalEgp: '50775.00', inTargetCurrency: '50775.00', intoCapitalEgp: '0.00', advances: [advance('a1', '50775.00')] },
        {
          partnerUserId: 'u-s',
          name: 'Shady',
          totalEgp: '10000.00',
          inTargetCurrency: '10000.00',
          intoCapitalEgp: '0.00',
          advances: [advance('s1', '6000.00', '2026-10-18'), advance('s2', '4000.00', '2026-10-21')],
        },
      ],
    },
    partners: [
      partnerRow('a', 'Abdallah', '40000.00', '50775.00', '10775.00'),
      partnerRow('s', 'Shady', '40000.00', '10000.00', '-30000.00'),
      partnerRow('f', 'Fares', '40000.00', '0.00', '-40000.00'),
    ],
    toFundEgp: '95000.00',
    investorsEgp: '0.00',
    partnersContributedEgp: '0.00',
    stillToContributeEgp: '95000.00',
    shares: { basis: 'TARGET', ofEgp: '120000.00', partnersEgp: '120000.00', stillEgp: '120000.00' },
    participants: [
      { participantId: 'p-a', participantType: 'CORE_PARTNER', name: 'Abdallah', contributionEgp: '0.00', customProfitPct: null, investorFeePct: null, profitPct: null },
      { participantId: 'p-s', participantType: 'CORE_PARTNER', name: 'Shady', contributionEgp: '0.00', customProfitPct: null, investorFeePct: null, profitPct: null },
      { participantId: 'p-f', participantType: 'CORE_PARTNER', name: 'Fares', contributionEgp: '0.00', customProfitPct: null, investorFeePct: null, profitPct: null },
    ],
    profitSplit: { basis: 'NONE', equal: false, problem: null },
  };
}

/**
 * Production on 2026-10-26: CYC-2026-0001, which Ahmad Eraiby paid in full
 * (193,380.87 EGP at his rate; the cost to fund 193,382.28). The partners
 * repaid him 201,168.99 in three dirham thirds at 14 / 14.50 / 14.90, and
 * each entered 67,056.33 as his contribution — no advances on it.
 */
function cycleOne(exchange = '7788.12', split: string[] | null = ['2596.04', '2596.04', '2596.04']): AccountFunding {
  const two = cycleTwo();
  const names = ['Abdallah', 'Shady', 'Fares'];
  return {
    ...two,
    cycleId: 'c-2',
    code: 'CYC-2026-0001',
    status: 'SELLING',
    currency: 'AED',
    target: null,
    putIn: {
      totalEgp: '201168.99',
      inTargetCurrency: null,
      byPartner: ['a', 's', 'f'].map((id, i) => putInRow(id, names[i], { total: '67056.33', entered: '67056.33' })),
    },
    friends: {
      names: ['Ahmad Eraiby'],
      financedEgp: '193380.87',
      repaidEgp: '201168.99',
      exchangeDifferenceEgp: exchange,
      exchangeSplit: split
        ? ['a', 's', 'f'].map((id, i) => ({ participantId: `p-${id}`, participantType: 'CORE_PARTNER', name: names[i], amountEgp: split[i] }))
        : null,
    },
    paidSoFar: { totalEgp: '0.00', inTargetCurrency: null, byPartner: [] },
    partners: ['a', 's', 'f'].map((id, i) => ({
      ...partnerRow(id, names[i], '67056.33', '0.00', '0.00', '67056.33'),
      stillToGiveEgp: '0.00',
    })),
    toFundEgp: '193382.28',
    partnersContributedEgp: '201168.99',
    stillToContributeEgp: '0.00',
    shares: { basis: 'REPAID', ofEgp: '201168.99', partnersEgp: '201168.99', stillEgp: '0.00', agreed: true },
    participants: two.participants.map((p, i) => ({ ...p, contributionEgp: '67056.33', profitPct: i === 2 ? '33.34' : '33.33' })),
    profitSplit: { basis: 'CONTRIBUTIONS', equal: true, problem: null },
  };
}

function asCycleOne(exchange?: string, split?: string[] | null) {
  state.funding = cycleOne(exchange, split);
  cycleParticipants = [person('a', 'Abdallah', '67056.33'), person('s', 'Shady', '67056.33'), person('f', 'Fares', '67056.33')];
  totals = {
    profitBasis: 'CONTRIBUTIONS',
    cycleCostEgp: '193382.28',
    landedEgp: '193382.28',
    transferredInEgp: '0.00',
    toFundEgp: '193382.28',
    lenderFinancedEgp: '193380.87',
  };
}

beforeEach(() => {
  state.funding = cycleTwo();
  state.get = 'ok';
  state.posts = [];
  state.puts = [];
  state.users = [
    { id: 'u-a', email: 'abdallah@motoparts.com', role: 'CORE_PARTNER', status: 'ACTIVE', partner: { displayName: 'Abdallah' } },
  ];
  state.userReads = 0;
  state.investorRefusal = null;
  state.splitRefusal = null;
  state.refuseNext = null;
  cycleParticipants =[person('a', 'Abdallah'), person('s', 'Shady'), person('f', 'Fares')];
  totals = { profitBasis: 'NONE', cycleCostEgp: '95000.00', landedEgp: '95000.00', transferredInEgp: '0.00', toFundEgp: '95000.00', lenderFinancedEgp: '0.00' };
});
afterEach(() => cleanup());

function wrap(locale: 'en' | 'ar' = 'en', opts: { lenders?: string[]; onPaidByLender?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return {
    client,
    ...render(
      <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
        <QueryClientProvider client={client}>
          <ToastProvider>
            <FundingCard
              cycle={{
                id: 'c-2',
                code: state.funding.code,
                status: state.funding.status,
                currency: 'EGP',
                fundingLock: state.funding.fundingLock,
                participants: cycleParticipants,
              }}
              totals={totals}
              lenderNames={opts.lenders ?? []}
              canFinance
              onPaidByLender={opts.onPaidByLender ?? (() => {})}
            />
          </ToastProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    ),
  };
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/ /g, ' ');
const rowsOf = (testId: string) => screen.getAllByTestId(testId);
function typeInto(input: HTMLInputElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('one Funding card, three sections in order', () => {
  it('target and paid so far, then contributions, then the profit split and who is on the cycle', async () => {
    wrap();
    const card = await screen.findByTestId('funding-card');
    const paid = within(card).getByTestId('funding-paid');
    const contributions = within(card).getByTestId('funding-contributions');
    const split = within(card).getByTestId('funding-split');
    expect(paid.compareDocumentPosition(contributions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(contributions.compareDocumentPosition(split) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Every button inside says it is a button: the card sits on a page with forms (CLAUDE.md §13).
    for (const b of within(card).getAllByRole('button')) expect(b.getAttribute('type')).toBe('button');
  });
});

describe('production’s cycle 2 (2026-10-26)', () => {
  it('reads 60,775 put in of a 120,000 target, with the bar, and each partner’s payments — Fares with nothing yet', async () => {
    wrap();
    expect(text(await screen.findByTestId('paid-of-target'))).toBe('60,775.00 EGP');
    // Rounded down to a tenth: 50.65% of it.
    expect(screen.getByTestId('funding-progress').getAttribute('aria-valuenow')).toBe('50.6');
    expect(text(screen.getByTestId('funding-needed'))).toBe('50.6% of the target, 120,000.00 EGP. 59,225.00 EGP to go.');
    expect(text(screen.getByTestId('funding-target'))).toContain('Target 120,000.00 EGP');
    const rows = rowsOf('paid-row');
    expect(rows).toHaveLength(3);
    expect(text(rows[0])).toContain('Abdallah');
    // Put in is what went into capital (owner 2026-12-02): nothing yet, and the
    // advance not drawn yet is the leftover line under his name, tied to this cycle.
    expect(text(within(rows[0]).getByTestId('share-put-in'))).toBe('Nothing put in yet');
    expect(text(within(rows[0]).getByTestId('paid-leftover'))).toBe('50,775.00 EGP left in their account · for this cycle');
    expect(text(within(rows[1]).getByTestId('paid-leftover'))).toBe('10,000.00 EGP left in their account · for this cycle');
    expect(text(within(rows[2]).getByTestId('share-put-in'))).toBe('Nothing put in yet');
    expect(within(rows[2]).queryByTestId('paid-leftover')).toBeNull();
    // The header still counts the undrawn money; the line under it says how it splits.
    expect(text(screen.getByTestId('paid-breakdown'))).toBe('Into capital 0.00 EGP · 60,775.00 EGP more left in partners’ accounts for this cycle');
    expect(screen.getByTestId('record-advance').textContent).toContain(en.fundingCard.recordWhatIPaid);
  });

  it('thirds of the target, 40,000 each: Abdallah covered with 10,775 over, Shady 30,000 short, Fares 40,000 short', async () => {
    wrap();
    const contributions = await screen.findByTestId('funding-contributions');
    expect(text(contributions.querySelector('h3'))).toBe('Contributions — equal thirds of the target, 120,000.00 EGP');
    const rows = within(contributions).getAllByTestId('share-row');
    expect(rows.map((r) => text(within(r).getByTestId('share-amount')))).toEqual(['40,000.00 EGP', '40,000.00 EGP', '40,000.00 EGP']);
    expect(rows.map((r) => text(within(r).getByTestId('share-available')))).toEqual(['50,775.00 EGP', '10,000.00 EGP', '0.00 EGP']);
    const pills = rows.map((r) => within(r).getByTestId('share-status'));
    expect(pills.map(text)).toEqual(['covered · 10,775.00 EGP left over', '30,000.00 EGP short', '40,000.00 EGP short']);
    expect(pills.map((p) => p.getAttribute('data-short'))).toEqual(['false', 'true', 'true']);
  });

  // Owner 2026-11-14: "0.00 EGP paid for this cycle ·" said nothing — only
  // the money that is there is named.
  it.each(['en', 'ar'] as const)('money tied to no cycle is named on a line of its own, only for who has any (%s)', async (locale) => {
    const f = cycleTwo();
    f.partners[0] = { ...f.partners[0], availableEgp: '60775.00', ownAdvancesEgp: '50775.00', untiedEgp: '10000.00' };
    state.funding = f;
    wrap(locale);
    const rows = await screen.findAllByTestId('paid-row');
    const free = within(rows[0]).getByTestId('paid-leftover-free');
    expect(text(free)).toContain('10,000.00 EGP');
    const m = locale === 'ar' ? ar : en;
    expect(free.getAttribute('title')).toBe(m.fundingCard.untiedTitle);
    expect(text(within(rows[0]).getByTestId('paid-leftover-tied'))).toContain('50,775.00 EGP');
    for (const r of rows.slice(1)) expect(within(r).queryByTestId('paid-leftover-free')).toBeNull();
    expect(text(rows[0])).toContain(m.fundingCard.colFromAdvances);
  });

  it('every partner row has a Details link that opens his money in this cycle; closing and opening another asks for that one', async () => {
    state.moneyReads = [];
    wrap();
    const rows = await screen.findAllByTestId('paid-row');
    const links = rows.map((r) => within(r).getByTestId('paid-details'));
    expect(links.map((l) => [l.textContent?.trim(), l.getAttribute('type'), l.getAttribute('aria-label')])).toEqual([
      ['Details', 'button', "Abdallah's money in this cycle"],
      ['Details', 'button', "Shady's money in this cycle"],
      ['Details', 'button', "Fares's money in this cycle"],
    ]);
    // The leftover line is unchanged by the link beside it.
    expect(text(within(rows[0]).getByTestId('paid-leftover'))).toBe('50,775.00 EGP left in their account · for this cycle');
    fireEvent.click(links[0]);
    const dialog = await screen.findByTestId('partner-money-dialog');
    expect(text(dialog)).toContain("Abdallah's moneyIn cycle CYC-2026-0002");
    expect(state.moneyReads).toEqual(['/cycles/c-2/partner-money/u-a']);
    fireEvent.click(document.querySelector('[data-dialog-footer] button')!);
    await waitFor(() => expect(screen.queryByTestId('partner-money-dialog')).toBeNull());
    fireEvent.click(links[1]);
    expect(text(await screen.findByTestId('partner-money-dialog'))).toContain("Shady's moneyIn cycle CYC-2026-0002");
    expect(state.moneyReads).toEqual(['/cycles/c-2/partner-money/u-a', '/cycles/c-2/partner-money/u-s']);
  });

  it('an investor has no account, so no Details link', async () => {
    const f = cycleTwo();
    f.putIn.byPartner = [
      ...f.putIn.byPartner,
      { ...f.putIn.byPartner[2], partnerUserId: 'u-i', name: 'Friend', participantType: 'TEMP_INVESTOR' },
    ];
    state.funding = f;
    wrap();
    const rows = await screen.findAllByTestId('paid-row');
    expect(rows).toHaveLength(4);
    expect(within(rows[3]).queryByTestId('paid-details')).toBeNull();
    expect(within(rows[0]).queryByTestId('paid-details')).not.toBeNull();
  });

  it('into capital: his contribution; part drawn from his account and part still an advance reads as both, counted once', async () => {
    state.funding.putIn.byPartner[0] = putInRow('a', 'Abdallah', {
      total: '50775.00',
      fromAccount: '10000.00',
      undrawn: '40775.00',
      advances: [advance('a1', '50775.00')],
    });
    wrap();
    const rows = await screen.findAllByTestId('paid-row');
    // Put in = into capital: the 10,000 drawn; the 40,775 not drawn is the leftover line.
    expect(text(within(rows[0]).getByTestId('paid-amount'))).toBe('10,000.00 EGP');
    expect(text(within(rows[0]).getByTestId('paid-how'))).toBe('from their account');
    expect(text(within(rows[0]).getByTestId('paid-leftover'))).toBe('40,775.00 EGP left in their account · for this cycle');
    // Paid, none of it drawn yet: said so, not a zero that looks like a figure.
    expect(text(within(rows[1]).getByTestId('share-put-in'))).toBe('Nothing put in yet');
  });

  it('nothing contributed yet: the split says settling is refused, and names who is on the cycle', async () => {
    wrap();
    expect(text(await screen.findByTestId('profit-split-line'))).toBe(en.fundingCard.splitNone);
    expect(text(screen.getByTestId('on-cycle'))).toBe('On this cycle: Abdallah, Shady, and Fares');
  });

  it('equal contributions read as equal thirds, 33.33 / 33.33 / 33.34', async () => {
    state.funding.profitSplit = { basis: 'CONTRIBUTIONS', equal: true, problem: null };
    state.funding.participants = state.funding.participants.map((p, i) => ({ ...p, profitPct: i === 2 ? '33.34' : '33.33' }));
    wrap();
    expect(text(await screen.findByTestId('profit-split-line'))).toBe('Equal thirds (33.33 / 33.33 / 33.34)');
  });
});

describe('no target, a friend paid, an investor', () => {
  it('no target: the bar is against the cost to fund, and so are the shares', async () => {
    state.funding.target = null;
    state.funding.paidSoFar.inTargetCurrency = null;
    state.funding.shares = { basis: 'COST_TO_FUND', ofEgp: '95000.00', partnersEgp: '95000.00', stillEgp: '95000.00' };
    wrap();
    expect(text(await screen.findByTestId('paid-so-far'))).toBe('60,775.00 EGP');
    expect(text(screen.getByTestId('funding-needed'))).toBe('63.9% of the 95,000.00 EGP this cycle needs. 34,225.00 EGP to go.');
    expect(screen.queryByTestId('paid-of-target')).toBeNull();
    expect(text(screen.getByTestId('funding-target'))).toContain(en.accounts.noTarget);
    expect(text(screen.getByTestId('funding-contributions').querySelector('h3'))).toBe(
      'Contributions — equal thirds of the cost to fund, 95,000.00 EGP',
    );
  });

  it('a friend paid it all: one line at the top names him and asks who repays him; his payment is offered from it', async () => {
    totals = { ...totals, lenderFinancedEgp: '95000.00' };
    const onPaidByLender = vi.fn();
    wrap('en', { lenders: ['Ahmad Eraiby'], onPaidByLender });
    const note = await screen.findByTestId('funding-note');
    expect(screen.getByTestId('funding-card').contains(note)).toBe(true);
    expect(text(within(note).getByTestId('funding-note-title'))).toBe(
      'Ahmad Eraiby paid 95,000.00 EGP for this cycle. Split who repays him between the partners.',
    );
    fireEvent.click(within(note).getByTestId('funding-note-lender'));
    expect(onPaidByLender).toHaveBeenCalledOnce();
  });

  it('a friend paid and the partners entered their shares: each one’s share of repaying him', async () => {
    totals = { ...totals, profitBasis: 'CONTRIBUTIONS', lenderFinancedEgp: '95000.00' };
    cycleParticipants = [person('a', 'Abdallah', '28500'), person('s', 'Shady', '28500'), person('f', 'Fares', '38000')];
    state.funding.participants = state.funding.participants.map((p, i) => ({
      ...p,
      contributionEgp: ['28500.00', '28500.00', '38000.00'][i],
      profitPct: ['30.00', '30.00', '40.00'][i],
    }));
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(screen.queryByTestId('funding-note')).toBeNull();
    const shares = await screen.findByTestId('repay-shares');
    expect(text(shares)).toContain("Each partner's share of repaying Ahmad Eraiby:");
    expect(text(screen.getByTestId('repay-share-p-f'))).toBe('Fares 38,000.00 EGP · 40% of the profit');
  });

  it('an investor keeps his own contribution row, with no share and no status', async () => {
    state.funding.participants.push({
      participantId: 'p-i', participantType: 'TEMP_INVESTOR', name: 'Karim', contributionEgp: '20000.00', customProfitPct: null, investorFeePct: '15.00', profitPct: null,
    });
    wrap();
    const row = (await screen.findByTestId('investor-row')).closest<HTMLElement>('[data-testid="paid-row"]')!;
    expect(text(row)).toContain('Karim');
    expect(text(row)).toContain('20,000.00 EGP');
    expect(text(row)).toContain('fee 15%');
    expect(within(row).queryByTestId('share-status')).toBeNull();
  });
});

describe('production’s cycle 1: a friend paid, the partners repaid him (owner 2026-10-26)', () => {
  it('reads 201,168.99 put in, 67,056.33 by each, as repaying Ahmad Eraiby — not zero', async () => {
    asCycleOne();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(text(await screen.findByTestId('paid-so-far'))).toBe('201,168.99 EGP');
    const rows = rowsOf('paid-row');
    expect(rows.map((r) => text(within(r).getByTestId('paid-amount')))).toEqual(['67,056.33 EGP', '67,056.33 EGP', '67,056.33 EGP']);
    expect(rows.map((r) => text(within(r).getByTestId('paid-how')))).toEqual([
      'repaid Ahmad Eraiby',
      'repaid Ahmad Eraiby',
      'repaid Ahmad Eraiby',
    ]);
  });

  it('shares are what each repaid him, as agreed — 67,056.33 each, every one covered with nothing left over', async () => {
    asCycleOne();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const contributions = await screen.findByTestId('funding-contributions');
    expect(text(contributions.querySelector('h3'))).toBe('Contributions — as the partners agreed, 201,168.99 EGP between them');
    const rows = within(contributions).getAllByTestId('share-row');
    expect(rows.map((r) => text(within(r).getByTestId('share-amount')))).toEqual(['67,056.33 EGP', '67,056.33 EGP', '67,056.33 EGP']);
    const pills = rows.map((r) => within(r).getByTestId('share-status'));
    expect(pills.map(text)).toEqual(['covered', 'covered', 'covered']);
    expect(pills.map((p) => p.getAttribute('data-short'))).toEqual(['false', 'false', 'false']);
  });

  it('states the exchange-rate loss as a loss — red, with a minus — taken from the profit, each partner’s part, and that capital comes back whole', async () => {
    asCycleOne();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const line = await screen.findByTestId('exchange-difference');
    expect(text(line)).toBe(
      'Exchange-rate loss on repaying Ahmad Eraiby: −7,788.12 EGP (2,596.04 EGP each) — on net, you paid 7,788.12 EGP more than it cost the cycle, so it is a cost to the cycle, taken from its profit; each partner still gets their full contribution back as capital.',
    );
    expect(line.getAttribute('data-gain')).toBe('false');
    const amount = line.querySelector('[data-result]')!;
    expect(amount.getAttribute('data-result')).toBe('loss');
    expect(amount.className).toContain('text-destructive');
    // Inside Contributions, after the shares.
    expect(screen.getByTestId('funding-contributions').contains(line)).toBe(true);
  });

  it('the rate fell: a gain, said as one, green with a plus — never a minus', async () => {
    asCycleOne('-1200.00', ['-400.00', '-400.00', '-400.00']);
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const line = await screen.findByTestId('exchange-difference');
    expect(line.getAttribute('data-gain')).toBe('true');
    expect(line.querySelector('[data-result]')!.className).toContain('text-success');
    expect(text(line)).toBe(
      'Exchange-rate gain on repaying Ahmad Eraiby: +1,200.00 EGP (400.00 EGP each) — on net, you paid 1,200.00 EGP less than it cost the cycle, so it adds to the cycle’s profit; each partner still gets their full contribution back as capital.',
    );
  });

  it('unequal parts are named one by one; no split to show leaves the figure alone', async () => {
    asCycleOne('1000.00', ['300.00', '300.00', '400.00']);
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const line = await screen.findByTestId('exchange-difference');
    expect(text(line)).toContain('−1,000.00 EGP (Abdallah 300.00 EGP · Shady 300.00 EGP · Fares 400.00 EGP) — on net, you paid 1,000.00 EGP more');
    cleanup();
    asCycleOne('1000.00', null);
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(text(await screen.findByTestId('exchange-difference'))).toContain('Ahmad Eraiby: −1,000.00 EGP — on net, you paid 1,000.00 EGP more');
  });

  it('the line has a How link only when there are repayments to explain; it opens them, the net the card’s figure', async () => {
    asCycleOne('-304.71', null);
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    await screen.findByTestId('exchange-difference');
    // No breakdown sent: nothing to open.
    expect(screen.queryByTestId('exchange-how')).toBeNull();
    cleanup();
    asCycleOne('-304.71', null);
    state.funding.friends = {
      ...state.funding.friends!,
      exchangeBreakdown: [
        {
          financingId: 'f-1',
          lender: 'Ahmad Eraiby',
          currency: 'AED',
          amount: '12999.13',
          fxRateToEgp: '15.2',
          amountEgp: '197586.78',
          paidOn: '2026-10-01',
          repaidEgp: '197282.07',
          exchangeDifferenceEgp: '-304.71',
          repayments: [
            { id: 'r1', paidOn: '2026-10-20', amountEgp: '60775.00', rateToEgp: '15.0443', cleared: '4039.73', exchangeDifferenceEgp: '-628.90' },
            { id: 'r2', paidOn: '2026-11-10', amountEgp: '32100.07', rateToEgp: '15.3431', cleared: '2092.15', exchangeDifferenceEgp: '324.19' },
          ],
        },
      ],
    };
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const how = await screen.findByTestId('exchange-how');
    expect(how.getAttribute('type')).toBe('button');
    expect(text(screen.getByTestId('exchange-difference'))).not.toContain('How');
    fireEvent.click(how);
    const dialog = await screen.findByTestId('exchange-breakdown');
    expect(screen.getAllByTestId('exchange-row')).toHaveLength(2);
    expect(text(within(dialog).getByTestId('exchange-total'))).toBe('Gained on the rate+304.71 EGP');
  });

  it('no line before he is repaid, none at an unchanged rate, and none where no friend paid', async () => {
    asCycleOne('0.00');
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    await screen.findByTestId('funding-card');
    expect(screen.queryByTestId('exchange-difference')).toBeNull();
    cleanup();
    asCycleOne();
    state.funding.friends = { ...state.funding.friends!, repaidEgp: '0.00' };
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    await screen.findByTestId('funding-card');
    expect(screen.queryByTestId('exchange-difference')).toBeNull();
    cleanup();
    state.funding = cycleTwo();
    wrap();
    await screen.findByTestId('funding-card');
    expect(screen.queryByTestId('exchange-difference')).toBeNull();
  });

  it('a contribution entered directly on a cycle no friend paid reads “contributed”', async () => {
    state.funding.putIn.byPartner[2] = putInRow('f', 'Fares', { total: '5000.00', entered: '5000.00' });
    wrap();
    const rows = await screen.findAllByTestId('paid-row');
    expect(text(within(rows[2]).getByTestId('paid-how'))).toBe('contributed');
  });

  it('reads in Arabic: repaying him, the exchange difference, the figures left-to-right', async () => {
    asCycleOne();
    wrap('ar', { lenders: ['Ahmad Eraiby'] });
    const card = await screen.findByTestId('funding-card');
    expect(card.textContent).not.toMatch(/(fundingCard|accounts|cycles)\.[a-zA-Z]/);
    expect(text(screen.getAllByTestId('paid-how')[0])).toBe('سدّد لـ Ahmad Eraiby');
    const line = screen.getByTestId('exchange-difference');
    expect(text(line)).toContain('خسارة فرق سعر الصرف في السداد لـ Ahmad Eraiby');
    expect(text(line)).toContain('لكل منهم');
    for (const m of line.querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
    expect(text(screen.getByTestId('paid-so-far'))).toContain('201,168.99');
  });
});

/**
 * CYC-2026-0001 as corrected 2026-10-27 (BUSINESS_LOGIC §18): Abdallah
 * 55,000, Shady 33,084.50, Fares 33,084.49 — the partners' 121,168.99 —
 * and two investors, Ahmad Eraiby 60,000 (his loan that stayed in) and
 * Mohammed Setta 20,000. Repaid 141,168.92; 201,168.99 put in. What the
 * server answers for it, with the profit split's percentages.
 */
function cycleOneCorrected(): AccountFunding {
  const one = cycleOne('3787.84', null);
  const core = [
    ['a', 'Abdallah', '55000.00', '27.34'],
    ['s', 'Shady', '33084.50', '16.45'],
    ['f', 'Fares', '33084.49', '16.45'],
  ] as const;
  const investors = [
    ['e', 'Ahmad Eraiby', '60000.00', '29.82'],
    ['m', 'Mohammed Setta', '20000.00', '9.94'],
  ] as const;
  return {
    ...one,
    putIn: {
      totalEgp: '201168.99',
      inTargetCurrency: null,
      byPartner: [
        ...core.map(([id, name, c]) => ({ ...putInRow(id, name, { total: c, entered: c }), participantType: 'CORE_PARTNER' as const })),
        ...investors.map(([id, name, c]) => ({ ...putInRow(id, name, { total: c, entered: c }), participantType: 'TEMP_INVESTOR' as const })),
      ],
    },
    friends: { ...one.friends!, financedEgp: '137381.08', repaidEgp: '141168.92' },
    partners: core.map(([id, name, c]) => ({ ...partnerRow(id, name, c, '0.00', '0.00', c), stillToGiveEgp: '0.00' })),
    investorsEgp: '80000.00',
    partnersContributedEgp: '121168.99',
    shares: { basis: 'PUT_IN', ofEgp: '201168.99', partnersEgp: '121168.99', stillEgp: '0.00', agreed: true },
    participants: [
      ...core.map(([id, name, c, pct]) => ({
        participantId: `p-${id}`, participantType: 'CORE_PARTNER', name, contributionEgp: c, customProfitPct: null, investorFeePct: null, profitPct: pct,
      })),
      ...investors.map(([id, name, c, pct]) => ({
        participantId: `p-${id}`, participantType: 'TEMP_INVESTOR', name, contributionEgp: c, customProfitPct: null, investorFeePct: null, profitPct: pct,
      })),
    ],
    profitSplit: { basis: 'CONTRIBUTIONS', equal: false, problem: null },
  };
}

function asCycleOneCorrected() {
  asCycleOne();
  state.funding = cycleOneCorrected();
  cycleParticipants = [
    person('a', 'Abdallah', '55000'),
    person('s', 'Shady', '33084.50'),
    person('f', 'Fares', '33084.49'),
    person('e', 'Ahmad Eraiby', '60000', 'TEMP_INVESTOR'),
    person('m', 'Mohammed Setta', '20000', 'TEMP_INVESTOR'),
  ];
}

describe('production’s cycle 1 as corrected: investors in the funding (owner 2026-10-27)', () => {
  it('reads 201,168.99 put in, not 121,168.99: the partners first, repaying him, then the investors, “invested”', async () => {
    asCycleOneCorrected();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(text(await screen.findByTestId('paid-so-far'))).toBe('201,168.99 EGP');
    const rows = rowsOf('paid-row');
    expect(rows.map((r) => text(r.querySelector('bdi')))).toEqual(['Abdallah', 'Shady', 'Fares', 'Ahmad Eraiby', 'Mohammed Setta']);
    expect(rows.map((r) => text(within(r).getByTestId('paid-amount')))).toEqual([
      '55,000.00 EGP',
      '33,084.50 EGP',
      '33,084.49 EGP',
      '60,000.00 EGP',
      '20,000.00 EGP',
    ]);
    // An investor's money is his investment — never "repaid Ahmad Eraiby", least of all Eraiby's own.
    expect(rows.map((r) => text(within(r).getByTestId('paid-how')))).toEqual([
      'repaid Ahmad Eraiby',
      'repaid Ahmad Eraiby',
      'repaid Ahmad Eraiby',
      'invested',
      'invested',
    ]);
  });

  it('each partner’s share is what he put in, as agreed — 55,000 / 33,084.50 / 33,084.49, all covered — under a heading that is true', async () => {
    asCycleOneCorrected();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const contributions = await screen.findByTestId('funding-contributions');
    const heading = text(contributions.querySelector('h3'));
    expect(heading).toBe('Contributions — as the partners agreed, 121,168.99 EGP between them');
    expect(heading).not.toContain('equal thirds');
    const rows = within(contributions).getAllByTestId('share-row');
    expect(rows.map((r) => text(within(r).getByTestId('share-amount')))).toEqual(['55,000.00 EGP', '33,084.50 EGP', '33,084.49 EGP']);
    expect(rows.map((r) => text(within(r).getByTestId('share-status')))).toEqual(['covered', 'covered', 'covered']);
    expect(text(contributions)).not.toContain('20,389.64');
  });

  it('the share of the cycle names all five at the profit split’s percentages, summing to 100 — not Abdallah 45.39% of the partners', async () => {
    asCycleOneCorrected();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const box = await screen.findByTestId('repay-shares');
    expect(text(box.querySelector('p'))).toBe("Each one's share of the cycle, repaying Ahmad Eraiby included:");
    const items = [...box.querySelectorAll('li')].map(text);
    expect(items).toEqual([
      'Abdallah 55,000.00 EGP · 27.34% of the profit',
      'Shady 33,084.50 EGP · 16.45% of the profit',
      'Fares 33,084.49 EGP · 16.45% of the profit',
      'Ahmad Eraiby 60,000.00 EGP · 29.82% of the profit',
      'Mohammed Setta 20,000.00 EGP · 9.94% of the profit',
    ]);
    expect(text(box)).not.toContain('45.39');
    // The same figures as the profit split line under it.
    expect(text(screen.getByTestId('profit-split-line'))).toBe('By contribution (27.34 / 16.45 / 16.45 / 29.82 / 9.94)');
  });

  it('a split with no basis shows amounts without percentages, never a figure the settlement would not use', async () => {
    asCycleOneCorrected();
    state.funding.participants = state.funding.participants.map((p) => ({ ...p, profitPct: null }));
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const box = await screen.findByTestId('repay-shares');
    expect(text(box)).not.toContain('%');
    expect(box.querySelectorAll('li')).toHaveLength(5);
  });

  it('contributions that do not make up the partners’ part: equal thirds of everything put in, the short partner named', async () => {
    asCycleOneCorrected();
    state.funding.shares = { basis: 'PUT_IN', ofEgp: '201168.99', partnersEgp: '121168.99', stillEgp: '7305.14', agreed: false };
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    const contributions = await screen.findByTestId('funding-contributions');
    expect(text(contributions.querySelector('h3'))).toBe(
      'Contributions — equal thirds of everything put into the cycle, 201,168.99 EGP',
    );
  });

  it('the second visit: an investor added after the card first loaded shows in the funding once it refreshes', async () => {
    asCycleOne();
    const { client } = wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(await screen.findAllByTestId('paid-row')).toHaveLength(3);
    state.funding = cycleOneCorrected();
    await client.invalidateQueries({ queryKey: ['account-funding'] });
    await waitFor(() => expect(screen.getAllByTestId('paid-row')).toHaveLength(5));
    expect(text(screen.getByTestId('paid-so-far'))).toBe('201,168.99 EGP');
    expect(text(screen.getAllByTestId('paid-how')[4])).toBe('invested');
  });

  it('reads in Arabic: invested, each one’s share of the cycle, as agreed — no key left, figures left-to-right', async () => {
    asCycleOneCorrected();
    wrap('ar', { lenders: ['Ahmad Eraiby'] });
    const card = await screen.findByTestId('funding-card');
    expect(card.textContent).not.toMatch(/(fundingCard|accounts|cycles)\.[a-zA-Z]/);
    expect(text(screen.getAllByTestId('paid-how')[3])).toBe('استثمر');
    expect(text(screen.getByTestId('repay-shares').querySelector('p'))).toBe('حصة كل مشارك من الدورة، بما فيها سداد Ahmad Eraiby:');
    expect(text(screen.getByTestId('funding-contributions').querySelector('h3'))).toContain('كما اتفق الشركاء');
    for (const m of screen.getByTestId('repay-shares').querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
  });
});

describe('“Contribute equal thirds” only when there is something for it to do (owner 2026-10-27)', () => {
  it('as agreed: no Contribute button; Enter amounts and Split equally stay, as secondary buttons', async () => {
    asCycleOneCorrected();
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    await screen.findByTestId('funding-contributions');
    expect(screen.queryByTestId('contribute-thirds')).toBeNull();
    for (const id of ['enter-amounts', 'split-equally']) {
      const b = screen.getByTestId(id) as HTMLButtonElement;
      expect(b.disabled).toBe(false);
      expect(b.className).not.toContain('bg-primary');
    }
  });

  it('not agreed, but every partner has already given his share: no Contribute button either', async () => {
    asCycleOne();
    state.funding.shares = { ...state.funding.shares, agreed: false, stillEgp: '0.00' };
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    await screen.findByTestId('funding-contributions');
    expect(screen.queryByTestId('contribute-thirds')).toBeNull();
  });

  it('still shown where it has work: shares still to give, and nothing to share yet (advances can be drawn in)', async () => {
    // Cycle 2: 120,000 still to give.
    wrap();
    expect(await screen.findByTestId('contribute-thirds')).toBeTruthy();
    cleanup();
    state.funding.shares = { basis: 'COST_TO_FUND', ofEgp: '0.00', partnersEgp: '0.00', stillEgp: '0.00', agreed: false };
    wrap();
    expect(await screen.findByTestId('contribute-thirds')).toBeTruthy();
  });

  it('the second visit: contributions entered and agreed after the card loaded — the button goes once it refreshes', async () => {
    asCycleOneCorrected();
    state.funding.shares = { ...state.funding.shares, agreed: false, stillEgp: '7305.14' };
    const { client } = wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(await screen.findByTestId('contribute-thirds')).toBeTruthy();
    state.funding = cycleOneCorrected();
    await client.invalidateQueries({ queryKey: ['account-funding'] });
    await waitFor(() => expect(screen.queryByTestId('contribute-thirds')).toBeNull());
  });
});

describe('equal shares stay the suggestion (owner 2026-10-27)', () => {
  it('on a repaid cycle whose contributions are not all in: equal thirds of what was repaid', async () => {
    asCycleOne();
    state.funding.shares = { basis: 'REPAID', ofEgp: '201168.99', partnersEgp: '201168.99', stillEgp: '67056.33', agreed: false };
    wrap('en', { lenders: ['Ahmad Eraiby'] });
    expect(text((await screen.findByTestId('funding-contributions')).querySelector('h3'))).toBe(
      'Contributions — equal thirds of what was repaid to Ahmad Eraiby, 201,168.99 EGP',
    );
  });
});

describe('the funding lock (§8, 2026-10-18)', () => {
  it('approved: every control in the card is off, each saying why, and the reason sits at the top', async () => {
    state.funding.fundingLock = 'SETTLEMENT_APPROVED';
    state.funding.status = 'SETTLEMENT';
    state.funding.closed = true;
    wrap();
    const reason = en.cycles.fundingLocked.replace('{reason}', en.codes.fundingLock.SETTLEMENT_APPROVED);
    expect(text(await screen.findByTestId('funding-locked'))).toBe(reason);
    const ids = ['edit-funding-target', 'record-advance', 'contribute-thirds', 'enter-amounts', 'split-equally', 'change-split', 'add-investor'];
    for (const id of ids) {
      const b = screen.getByTestId(id) as HTMLButtonElement;
      expect([id, b.disabled]).toEqual([id, true]);
      expect([id, b.getAttribute('title')]).toEqual([id, reason]);
    }
  });

  it('being settled but not yet approved: the accounts are closed to it, entering contributions by hand is not', async () => {
    state.funding.status = 'SETTLEMENT';
    state.funding.closed = true;
    wrap();
    const said = await screen.findByTestId('funding-locked');
    expect(text(said)).toContain('can no longer change');
    for (const id of ['record-advance', 'contribute-thirds', 'edit-funding-target']) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
    }
    for (const id of ['enter-amounts', 'split-equally', 'change-split', 'add-investor']) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(false);
    }
  });
});

describe('the forms it opens', () => {
  it('Contribute equal thirds: the total starts at what is still to give; a short partner stops it; a smaller total goes', async () => {
    wrap();
    fireEvent.click(await screen.findByTestId('contribute-thirds'));
    const dialog = await screen.findByTestId('contribute-dialog');
    const total = dialog.querySelector<HTMLInputElement>('#contribute-total')!;
    expect(total.value.replace(/,/g, '')).toBe('120000.00');
    const submit = within(dialog).getByRole('button', { name: /^Contribute/ });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getAllByTestId('contribute-short')).toHaveLength(2);
    typeInto(total, '0.02');
    // 0.02 among three: the last takes the odd piastres; nobody is short.
    expect(within(dialog).getAllByTestId('contribute-share').map(text)).toEqual(['0.00 EGP', '0.00 EGP', '0.02 EGP']);
    typeInto(total, '0');
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    // Fares has nothing this cycle can draw, so any real total stops at him.
    typeInto(total, '3');
    expect(within(dialog).getAllByTestId('contribute-short')).toHaveLength(1);
    state.funding.partners[2].availableEgp = '1.00';
    cleanup();
    wrap();
    fireEvent.click(await screen.findByTestId('contribute-thirds'));
    const again = await screen.findByTestId('contribute-dialog');
    typeInto(again.querySelector<HTMLInputElement>('#contribute-total')!, '3');
    fireEvent.click(within(again).getByRole('button', { name: /^Contribute/ }));
    await waitFor(() => expect(state.posts).toEqual([{ url: '/cycles/c-2/account-contributions', body: { totalEgp: 3 } }]));
  });

  it('a total he typed is never overwritten when the figures refresh underneath', async () => {
    const { client } = wrap();
    fireEvent.click(await screen.findByTestId('contribute-thirds'));
    const dialog = await screen.findByTestId('contribute-dialog');
    const total = dialog.querySelector<HTMLInputElement>('#contribute-total')!;
    typeInto(total, '300');
    state.funding = { ...state.funding, shares: { ...state.funding.shares, stillEgp: '900.00' } };
    await client.invalidateQueries({ queryKey: ['account-funding'] });
    await waitFor(() => expect(within(dialog).getAllByTestId('contribute-share').map(text)).toEqual(['100.00 EGP', '100.00 EGP', '100.00 EGP']));
    expect(total.value).toBe('300');
  });

  it('Enter amounts opens the amounts form on what is recorded; the second time, what was typed and cancelled is gone', async () => {
    cycleParticipants = [person('a', 'Abdallah', '6000'), person('s', 'Shady', '4000'), person('f', 'Fares')];
    wrap();
    fireEvent.click(await screen.findByTestId('enter-amounts'));
    let form = await screen.findByTestId('amounts-form');
    const amounts = () =>
      [...screen.getByTestId('amounts-form').querySelectorAll<HTMLInputElement>('input[data-field^="contribution-"]')].map((i) => i.value.replace(/,/g, ''));
    expect(amounts()).toEqual(['6000.00', '4000.00', '']);
    typeInto(form.querySelector<HTMLInputElement>('input[data-field="contribution-p-f"]')!, '999');
    fireEvent.click(within(form).getByRole('button', { name: en.common.cancel }));
    expect(screen.queryByTestId('amounts-form')).toBeNull();
    fireEvent.click(screen.getByTestId('enter-amounts'));
    form = await screen.findByTestId('amounts-form');
    expect(amounts()).toEqual(['6000.00', '4000.00', '']);
    expect(state.puts).toEqual([]);
  });

  it('Change split opens on what is agreed; Save waits for 100; the second time it starts from what is recorded', async () => {
    wrap();
    fireEvent.click(await screen.findByTestId('change-split'));
    let dialog = await screen.findByTestId('split-dialog');
    const field = (id: string) => screen.getByTestId('split-dialog').querySelector<HTMLInputElement>(`input[data-field="split-${id}"]`)!;
    const save = () => within(screen.getByTestId('split-dialog')).getByRole('button', { name: en.common.save }) as HTMLButtonElement;
    expect(['p-a', 'p-s', 'p-f'].map((id) => field(id).value)).toEqual(['', '', '']);
    typeInto(field('p-a'), '30');
    typeInto(field('p-s'), '30');
    // Two of three: settling would refuse a partial split, so Save waits.
    expect(save().disabled).toBe(true);
    typeInto(field('p-f'), '30');
    expect(text(within(dialog).getByTestId('split-total'))).toContain('90.00%');
    expect(save().disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.cancel }));
    expect(screen.queryByTestId('split-dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('change-split'));
    dialog = await screen.findByTestId('split-dialog');
    expect(['p-a', 'p-s', 'p-f'].map((id) => field(id).value)).toEqual(['', '', '']);
    typeInto(field('p-a'), '30');
    typeInto(field('p-s'), '30');
    typeInto(field('p-f'), '40');
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    // One request for the whole split, checked and saved together on the
    // server (2026-10-27) — never a participant's own PUT.
    await waitFor(() => expect(state.puts).toHaveLength(1));
    expect(state.puts).toEqual([
      {
        url: '/cycles/c-2/split',
        body: {
          split: [
            { participantId: 'p-a', customProfitPct: 30 },
            { participantId: 'p-s', customProfitPct: 30 },
            { participantId: 'p-f', customProfitPct: 40 },
          ],
        },
      },
    ]);
  });

  it('Change split refused by the server: its reason is said, the dialog stays open with what was typed', async () => {
    state.splitRefusal = { code: 'FUNDING_LOCKED_AFTER_SETTLEMENT', message: 'locked', params: { cycle: 'CYC-2026-0002', reason: 'SETTLEMENT_APPROVED' } };
    wrap();
    fireEvent.click(await screen.findByTestId('change-split'));
    const dialog = await screen.findByTestId('split-dialog');
    const field = (id: string) => dialog.querySelector<HTMLInputElement>(`input[data-field="split-${id}"]`)!;
    typeInto(field('p-a'), '50');
    typeInto(field('p-s'), '30');
    typeInto(field('p-f'), '20');
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.save }));
    await waitFor(() =>
      expect(within(dialog).getByTestId('shipment-refusal').textContent).toContain('The funding of CYC-2026-0002 can no longer change'),
    );
    expect(screen.getByTestId('split-dialog')).toBeTruthy();
    expect(['p-a', 'p-s', 'p-f'].map((id) => field(id).value)).toEqual(['50', '30', '20']);
    expect(state.puts.filter((p) => p.url.startsWith('/cycles/participants/'))).toEqual([]);
  });

  it('Enter with a split that is not 100 sends nothing; while one is sent a second Enter does nothing', async () => {
    wrap();
    fireEvent.click(await screen.findByTestId('change-split'));
    const dialog = await screen.findByTestId('split-dialog');
    const field = (id: string) => dialog.querySelector<HTMLInputElement>(`input[data-field="split-${id}"]`)!;
    const enter = () => fireEvent.submit(dialog.querySelector('form')!);
    for (const [a, b, c] of [
      ['50', '30', '20.01'],
      ['50', '30', '19.99'],
      ['60', '40', ''],
    ]) {
      typeInto(field('p-a'), a);
      typeInto(field('p-s'), b);
      typeInto(field('p-f'), c);
      enter();
    }
    expect(state.puts).toEqual([]);
    typeInto(field('p-s'), '30');
    typeInto(field('p-f'), '10');
    enter();
    enter();
    await waitFor(() => expect(screen.queryByTestId('split-dialog')).toBeNull());
    expect(state.puts).toHaveLength(1);
  });

  it('Contribute refused: said in the pop-up with the total as typed; Enter past what is there sends nothing', async () => {
    state.funding.partners = state.funding.partners.map((p) => ({ ...p, availableEgp: '100.00' }));
    wrap();
    fireEvent.click(await screen.findByTestId('contribute-thirds'));
    const dialog = await screen.findByTestId('contribute-dialog');
    const total = dialog.querySelector<HTMLInputElement>('#contribute-total')!;
    const enter = () => fireEvent.submit(dialog.querySelector('form')!);
    for (const value of ['300.03', '0', '']) {
      typeInto(total, value);
      enter();
    }
    expect(state.posts).toEqual([]);
    typeInto(total, '300');
    expect(within(dialog).getAllByTestId('contribute-after').map(text)).toEqual(Array(3).fill('Left after 0.00 EGP'));
    state.refuseNext = { path: '/account-contributions', code: 'ACCOUNT_BALANCE_TOO_LOW', params: { partner: 'Fares', balance: '1', amount: '2', short: '1' } };
    enter();
    enter();
    await waitFor(() => expect(within(dialog).getByTestId('shipment-refusal').textContent).toContain('Fares'));
    expect(state.posts).toHaveLength(1);
    expect(total.value).toBe('300');
  });

  it('Enter amounts refused half way: said in the pop-up, what was typed stays, and the next Save goes on', async () => {
    cycleParticipants = [person('a', 'Abdallah', '6000'), person('s', 'Shady', '4000'), person('f', 'Fares')];
    wrap();
    fireEvent.click(await screen.findByTestId('enter-amounts'));
    const form = await screen.findByTestId('amounts-form');
    const amount = (id: string) => form.querySelector<HTMLInputElement>(`input[data-field="contribution-${id}"]`)!;
    typeInto(amount('p-s'), '4500');
    typeInto(amount('p-f'), '500');
    state.refuseNext = { path: '/participants/p-f', code: 'FUNDING_LOCKED_AFTER_SETTLEMENT', params: { cycle: 'CYC-2026-0002', reason: 'SETTLEMENT_APPROVED' } };
    fireEvent.click(within(form).getByRole('button', { name: en.common.save }));
    await waitFor(() => expect(within(form).getByTestId('shipment-refusal').textContent).toContain('CYC-2026-0002'));
    expect(state.puts.map((p) => p.url)).toEqual(['/cycles/participants/p-s', '/cycles/participants/p-f']);
    expect([amount('p-s').value, amount('p-f').value]).toEqual(['4,500', '500']);
    fireEvent.click(within(form).getByRole('button', { name: en.common.save }));
    await waitFor(() => expect(screen.queryByTestId('amounts-form')).toBeNull());
  });

  it('Split by contribution clears an agreed split: each percentage written back as none', async () => {
    state.funding.profitSplit = { basis: 'CUSTOM_SPLIT', equal: false, problem: null };
    state.funding.participants = state.funding.participants.map((p, i) => ({ ...p, customProfitPct: ['30.00', '30.00', '40.00'][i], profitPct: ['30.00', '30.00', '40.00'][i] }));
    wrap();
    expect(text(await screen.findByTestId('profit-split-line'))).toBe('Agreed split (30 / 30 / 40)');
    fireEvent.click(screen.getByTestId('change-split'));
    const dialog = await screen.findByTestId('split-dialog');
    fireEvent.click(within(dialog).getByTestId('split-clear'));
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.save }));
    await waitFor(() => expect(state.puts).toHaveLength(1));
    expect(state.puts[0]).toEqual({
      url: '/cycles/c-2/split',
      body: { split: ['p-a', 'p-s', 'p-f'].map((participantId) => ({ participantId, customProfitPct: null })) },
    });
  });

  it('Add investor opens the participant form on the investor type; Cancel closes it', async () => {
    wrap();
    fireEvent.click(await screen.findByTestId('add-investor'));
    const form = await screen.findByTestId('add-participant-form');
    expect(document.querySelector<HTMLInputElement>('input[type="hidden"][name="participantType"]')!.value).toBe('TEMP_INVESTOR');
    fireEvent.click(within(form).getByRole('button', { name: en.common.cancel }));
    expect(screen.queryByTestId('add-participant-form')).toBeNull();
  });
});

/**
 * A new temporary investor from the `+` beside the person picker (§8, owner
 * 2026-10-26): the first investor met an empty list. The investor's own form
 * from the registry (CLAUDE.md §13) — a name alone — then the list refreshed
 * and him selected, the participant form underneath untouched.
 */
describe('a new investor from the + beside the person picker', () => {
  const personValue = () => document.querySelector<HTMLInputElement>('input[type="hidden"][name="userId"]')!.value;
  const plus = () => document.querySelector<HTMLButtonElement>('[data-quick-create="investor"]');
  async function openAddInvestor() {
    fireEvent.click(await screen.findByTestId('add-investor'));
    return screen.findByTestId('add-participant-form');
  }
  async function makeInvestor(name: string) {
    fireEvent.click(plus()!);
    const dialog = await waitFor(() => {
      const d = document.querySelector<HTMLElement>('[data-quick-create-dialog="investor"]');
      expect(d).toBeTruthy();
      return d!;
    });
    const input = dialog.querySelector<HTMLInputElement>('input[name="displayName"]')!;
    fireEvent.change(input, { target: { value: name } });
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.create }));
    return dialog;
  }

  it('creates him from a name alone, refreshes the list and selects him — the form underneath untouched', async () => {
    wrap();
    const form = await openAddInvestor();
    typeInto(form.querySelector<HTMLInputElement>('input[data-field="contributionAmount"]')!, '20000');
    const readsBefore = state.userReads;
    const dialog = await makeInvestor('Mohammed Setta');
    // The `+`'s button says its type: a bare one would submit the participant form.
    expect(plus()!.getAttribute('type')).toBe('button');
    // Portalled out of the participant form, never a form inside a form.
    expect(form.contains(dialog)).toBe(false);
    await waitFor(() => expect(personValue()).toBe('u-new-1'));
    expect(state.userReads).toBeGreaterThan(readsBefore);
    expect(state.posts.filter((p) => p.url === '/users/investors')).toEqual([
      { url: '/users/investors', body: { displayName: 'Mohammed Setta' } },
    ]);
    // Only a name went: no role, email or password from the browser.
    expect(Object.keys(state.posts[0].body as object)).toEqual(['displayName']);
    // Nothing joined the cycle behind his back.
    expect(state.posts.filter((p) => p.url.endsWith('/participants'))).toEqual([]);
    // What was typed before reaching for the + is still there.
    expect(form.querySelector<HTMLInputElement>('input[type="hidden"][name="contributionAmount"]')!.value).toBe('20000');
    // The picker shows him by name — selected, not a blank field.
    expect(text(form)).toContain('Mohammed Setta');
  });

  it('the second visit: Cancel after making one, and Add investor opens with nobody chosen', async () => {
    wrap();
    let form = await openAddInvestor();
    await makeInvestor('Mohammed Setta');
    await waitFor(() => expect(personValue()).toBe('u-new-1'));
    fireEvent.click(within(form).getByRole('button', { name: en.common.cancel }));
    expect(screen.queryByTestId('add-participant-form')).toBeNull();
    form = await openAddInvestor();
    expect(personValue()).toBe('');
    // He is in the list now, to be chosen — not chosen for you.
    expect(state.users.some((u) => u.partner.displayName === 'Mohammed Setta')).toBe(true);
  });

  it('cancelling the new-investor form makes nobody and changes no choice; opening it again starts empty', async () => {
    wrap();
    await openAddInvestor();
    fireEvent.click(plus()!);
    let dialog = await waitFor(() => document.querySelector<HTMLElement>('[data-quick-create-dialog="investor"]')!);
    fireEvent.change(dialog.querySelector<HTMLInputElement>('input[name="displayName"]')!, { target: { value: 'Half typed' } });
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.cancel }));
    await waitFor(() => expect(document.querySelector('[data-quick-create-dialog="investor"]')).toBeNull());
    expect(state.posts).toEqual([]);
    expect(personValue()).toBe('');
    fireEvent.click(plus()!);
    dialog = await waitFor(() => document.querySelector<HTMLElement>('[data-quick-create-dialog="investor"]')!);
    expect(dialog.querySelector<HTMLInputElement>('input[name="displayName"]')!.value).toBe('');
  });

  it('a name the server refuses (taken) is said in words; the dialog stays, nobody is selected', async () => {
    state.investorRefusal = { code: 'INVESTOR_NAME_TAKEN', message: 'taken', params: { name: 'Ahmad Eraiby' } };
    wrap();
    await openAddInvestor();
    await makeInvestor('ahmad eraiby');
    await waitFor(() => expect(document.body.textContent).toContain('Someone called Ahmad Eraiby already exists'));
    expect(document.querySelector('[data-quick-create-dialog="investor"]')).toBeTruthy();
    expect(personValue()).toBe('');
  });

  it('never a partner: the + is there for an investor only, gone when the type is Core partner', async () => {
    wrap();
    await openAddInvestor();
    expect(plus()).toBeTruthy();
    const typePicker = document.querySelector<HTMLInputElement>('input[type="hidden"][name="participantType"]')!;
    // The type picker's own control, by its visible label.
    const trigger = typePicker.parentElement!.querySelector<HTMLElement>('button, [role="combobox"]')!;
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByText(en.cycles.corePartner));
    await waitFor(() => expect(typePicker.value).toBe('CORE_PARTNER'));
    expect(plus()).toBeNull();
  });

  it('the name field is required and as long as the API allows, in English and Arabic', async () => {
    wrap();
    await openAddInvestor();
    fireEvent.click(plus()!);
    const dialog = await waitFor(() => document.querySelector<HTMLElement>('[data-quick-create-dialog="investor"]')!);
    const input = dialog.querySelector<HTMLInputElement>('input[name="displayName"]')!;
    expect(input.required).toBe(true);
    expect(input.maxLength).toBe(80);
    expect(text(dialog)).toContain(en.fundingCard.newInvestor);
    expect(ar.fundingCard.newInvestor).toBeTruthy();
    expect(ar.errors.INVESTOR_NAME_TAKEN).toContain('{name}');
  });
});

describe('while it loads, if it cannot, and in Arabic', () => {
  it('a skeleton in the card’s shape: the people’s cards, no figures', async () => {
    state.get = 'never';
    wrap();
    const skeleton = await screen.findByTestId('funding-card-skeleton');
    expect(screen.getByTestId('funding-card-loading')).toBeTruthy();
    expect(within(skeleton).getAllByTestId('skeleton-row')).toHaveLength(3);
    expect(screen.queryByTestId('funding-card')).toBeNull();
  });

  it('says it could not load, and loads again on Try again', async () => {
    state.get = 'fail';
    wrap();
    expect(text(await screen.findByTestId('funding-card-error'))).toContain(en.accounts.fundingLoadFailed);
    state.get = 'ok';
    fireEvent.click(within(screen.getByTestId('funding-card-error')).getByRole('button', { name: en.accounts.retry }));
    expect(await screen.findByTestId('funding-card')).toBeTruthy();
  });

  it('reads in Arabic with no key left untranslated, the figures kept left-to-right', async () => {
    wrap('ar');
    const card = await screen.findByTestId('funding-card');
    expect(card.textContent).not.toMatch(/(fundingCard|accounts|cycles)\.[a-zA-Z]/);
    expect(text(card.querySelector('[data-testid="funding-contributions"] h3'))).toContain('أثلاث متساوية');
    const pill = screen.getAllByTestId('share-status')[1];
    expect(text(pill)).toContain('ينقصه');
    expect(pill.querySelector('[data-slot="money"]')?.getAttribute('dir')).toBe('ltr');
  });
});

/**
 * CYC-2026-0002 on 2026-11-20 (owner: "we 4 share everything equally so 25%
 * contribution each" — "this must be shown"): three partners at 65,862.26,
 * Mohammed Youssef (temporary investor) at 59,200, split saved 25% each; the
 * cost to fund 256,786.78 once leg 2's handover freight is in.
 */
function cycleTwoEqual(): AccountFunding {
  const two = cycleTwo();
  const names = ['Abdallah', 'Shady', 'Fares'];
  const line = (id: string, name: string, type: string, share: string, contributed: string, diff: string, st: 'OVER' | 'SHORT' | 'EVEN') => ({
    participantId: `p-${id}`, participantType: type, name, shareEgp: share, contributedEgp: contributed, differenceEgp: diff, state: st,
  });
  return {
    ...two,
    target: null,
    toFundEgp: '256786.78',
    investorsEgp: '59200.00',
    partners: ['a', 's', 'f'].map((id, i) => ({
      ...partnerRow(id, names[i], '65862.26', '137.74', '137.74', '65862.26'),
      stillToGiveEgp: '0.00',
    })),
    shares: { basis: 'COST_TO_FUND', ofEgp: '256786.78', partnersEgp: '197586.78', stillEgp: '0.00', agreed: true },
    participants: [
      ...two.participants.map((p) => ({ ...p, contributionEgp: '65862.26', customProfitPct: '25.00', profitPct: '25.00' })),
      { participantId: 'p-y', participantType: 'TEMP_INVESTOR', name: 'Mohammed Youssef', contributionEgp: '59200.00', customProfitPct: '25.00', investorFeePct: '0.00', profitPct: '25.00' },
    ],
    profitSplit: { basis: 'CUSTOM_SPLIT', equal: false, problem: null },
    equalShares: {
      basis: 'COST_TO_FUND',
      ofEgp: '256786.78',
      lines: [
        line('a', 'Abdallah', 'CORE_PARTNER', '64196.69', '65862.26', '1665.57', 'OVER'),
        line('s', 'Shady', 'CORE_PARTNER', '64196.69', '65862.26', '1665.57', 'OVER'),
        line('f', 'Fares', 'CORE_PARTNER', '64196.69', '65862.26', '1665.57', 'OVER'),
        line('y', 'Mohammed Youssef', 'TEMP_INVESTOR', '64196.71', '59200.00', '-4996.71', 'SHORT'),
      ],
      freightToPay: { egp: '0.00', byCurrency: [] },
      settleUp: [
        settle('y', 'Mohammed Youssef', 'PARTICIPANT', '1665.57', 'a', 'Abdallah'),
        settle('y', 'Mohammed Youssef', 'PARTICIPANT', '1665.57', 's', 'Shady'),
        settle('y', 'Mohammed Youssef', 'PARTICIPANT', '1665.57', 'f', 'Fares'),
      ],
    },
  };
}

/** One line of the server's settle-up plan, as `equalShareSettleUp` gives it. */
function settle(
  from: string,
  fromName: string,
  toKind: 'PARTICIPANT' | 'FREIGHT' | 'COST' | 'TAKE_BACK',
  amountEgp: string,
  to: string | null = null,
  toName: string | null = null,
) {
  return {
    fromParticipantId: `p-${from}`,
    fromParticipantType: from === 'y' ? 'TEMP_INVESTOR' : 'CORE_PARTNER',
    fromName,
    toKind,
    toParticipantId: to ? `p-${to}` : null,
    toName,
    amountEgp,
  };
}

/**
 * Production's CYC-2026-0002 on 2026-11-27: 317,486.78 to fund with 3,000 AED
 * of handover freight still to pay at 15.2 (45,600) — everyone short, by
 * exactly that much between them.
 */
function cycleTwoFreightOwed(): AccountFunding {
  const f = cycleTwoEqual();
  const line = (l: NonNullable<AccountFunding['equalShares']>['lines'][number], share: string, contributed: string, diff: string) => ({
    ...l, shareEgp: share, contributedEgp: contributed, differenceEgp: diff, state: 'SHORT' as const,
  });
  const [a, s, fa, y] = f.equalShares!.lines;
  f.toFundEgp = '317486.78';
  f.equalShares = {
    basis: 'COST_TO_FUND',
    ofEgp: '317486.78',
    lines: [
      line(a, '79371.69', '65862.26', '-13509.43'),
      line(s, '79371.69', '65862.26', '-13509.43'),
      line(fa, '79371.69', '65862.26', '-13509.43'),
      line(y, '79371.71', '74300.00', '-5071.71'),
    ],
    freightToPay: { egp: '45600.00', byCurrency: [{ currency: 'AED', amount: '3000.00', amountEgp: '45600.00' }] },
    settleUp: [
      settle('a', 'Abdallah', 'FREIGHT', '13509.43'),
      settle('s', 'Shady', 'FREIGHT', '13509.43'),
      settle('f', 'Fares', 'FREIGHT', '13509.43'),
      settle('y', 'Mohammed Youssef', 'FREIGHT', '5071.71'),
    ],
  };
  return f;
}

/**
 * Production's CYC-2026-0002 on 2026-12-01 (the figures option A was drawn
 * with): 317,386.78 to fund, four shares of 79,346.69 (the last 79,346.71).
 * The three partners put in 65,862.26 each, Mohammed Youssef — a core partner
 * since 2026-12-01 — 89,400. 2,000 AED of freight still to pay at 15.20
 * (30,400). The server split the freight and what Youssef is over between the
 * three to the piastre: Fares carries the odd one each way.
 */
function cycleTwoDecember(): AccountFunding {
  const f = cycleTwoEqual();
  const line = (id: string, name: string, share: string, contributed: string, diff: string, st: 'OVER' | 'SHORT') => ({
    participantId: `p-${id}`, participantType: 'CORE_PARTNER', name, shareEgp: share, contributedEgp: contributed, differenceEgp: diff, state: st,
  });
  const core = <T extends { fromParticipantType: string }>(l: T): T => ({ ...l, fromParticipantType: 'CORE_PARTNER' });
  f.toFundEgp = '317386.78';
  f.equalShares = {
    basis: 'COST_TO_FUND',
    ofEgp: '317386.78',
    lines: [
      line('a', 'Abdallah', '79346.69', '65862.26', '-13484.43', 'SHORT'),
      line('s', 'Shady', '79346.69', '65862.26', '-13484.43', 'SHORT'),
      line('f', 'Fares', '79346.69', '65862.26', '-13484.43', 'SHORT'),
      line('y', 'Mohammed Youssef', '79346.71', '89400.00', '10053.29', 'OVER'),
    ],
    freightToPay: { egp: '30400.00', byCurrency: [{ currency: 'AED', amount: '2000.00', amountEgp: '30400.00' }] },
    settleUp: [
      settle('a', 'Abdallah', 'FREIGHT', '10133.33'),
      settle('s', 'Shady', 'FREIGHT', '10133.33'),
      settle('f', 'Fares', 'FREIGHT', '10133.34'),
      settle('a', 'Abdallah', 'PARTICIPANT', '3351.10', 'y', 'Mohammed Youssef'),
      settle('s', 'Shady', 'PARTICIPANT', '3351.10', 'y', 'Mohammed Youssef'),
      settle('f', 'Fares', 'PARTICIPANT', '3351.09', 'y', 'Mohammed Youssef'),
    ].map(core),
  };
  return f;
}

/**
 * A displayed amount back to a number: "13,484.43 EGP" → 13484.43. The line's
 * own amount is its last money: a freight line names what is owed in its own
 * currency first ("2,000.00 AED") and then its EGP amount.
 */
const amountOf = (el: Element) => {
  const all = el.querySelectorAll('[data-slot="money"]');
  return Number(text(all[all.length - 1]).replace(/[^\d.-]/g, ''));
};
const cssVar = (el: Element, name: string) => (el as HTMLElement).style.getPropertyValue(name);

describe('everyone shares equally: bars to the line, then each person’s payments (owner 2026-11-20; option A 2026-12-01)', () => {
  // Owner 2026-12-01: "this looks kinda wrong or confusing" — beside the equal shares the old box
  // listed unequal amounts each marked 25%. It is gone there; elsewhere it stays, the % named as profit.
  it('the "share of the cycle" box is not shown beside the equal shares, and is shown without them', async () => {
    totals = { ...totals, lenderFinancedEgp: '197586.78' };
    state.funding = cycleTwoEqual();
    wrap('en', { lenders: ['Mohamed Youssef'] });
    await screen.findByTestId('equal-shares');
    expect(screen.queryByTestId('repay-shares')).toBeNull();
    cleanup();
    state.funding = { ...cycleTwoEqual(), equalShares: null };
    wrap('en', { lenders: ['Mohamed Youssef'] });
    const box = await screen.findByTestId('repay-shares');
    expect(text(box)).toContain('25% of the profit');
    expect(text(box)).not.toMatch(/\(25%\)/);
  });

  it('production’s cycle 2: the heading names the shares and what they are of; one bar per person with his pill; the investor marked as one', async () => {
    state.funding = cycleTwoEqual();
    wrap();
    const section = await screen.findByTestId('equal-shares');
    expect(text(section.querySelector('h3'))).toBe('Everyone shares equally');
    expect(text(within(section).getByTestId('equal-basis'))).toBe('4 shares of 64,196.69 EGP · cost to fund 256,786.78 EGP');
    const rows = within(section).getAllByTestId('equal-row');
    expect(rows.map((r) => [r.dataset.state, text(within(r).getByTestId('equal-put-in')), text(within(r).getByTestId('equal-pill'))])).toEqual([
      ['OVER', 'Put in 65,862.26 EGP', '1,665.57 EGP over'],
      ['OVER', 'Put in 65,862.26 EGP', '1,665.57 EGP over'],
      ['OVER', 'Put in 65,862.26 EGP', '1,665.57 EGP over'],
      ['SHORT', 'Put in 59,200.00 EGP', '4,996.71 EGP short'],
    ]);
    const investorOf = (r: HTMLElement) => within(r.closest<HTMLElement>('[data-testid="paid-row"]')!).queryByTestId('equal-investor');
    // "Temporary investor" only under the one who is: never under a core partner.
    expect(rows.map((r) => investorOf(r) !== null)).toEqual([false, false, false, true]);
    fireEvent.click(within(section).getByTestId('shares-how'));
    expect(text(within(section).getByTestId('equal-legend'))).toBe(en.fundingCard.equal.legend);
    // The old rows are gone: no "not a share" line for him, no second set of partner shares.
    const contributions = screen.getByTestId('funding-contributions');
    expect(contributions.textContent).not.toContain(en.fundingCard.investorOwnMoney);
    expect(within(contributions).queryAllByTestId('share-row')).toHaveLength(0);
    expect(within(contributions).queryAllByTestId('investor-row')).toHaveLength(0);
    expect(text(contributions)).toContain(en.fundingCard.equal.hint.slice(0, 40));
  });

  it('the bars: red to what he put in, dashed up to the share when short, purple past it when over, the line at the share — on one scale, the largest figure', async () => {
    state.funding = cycleTwoEqual();
    wrap();
    const rows = within(await screen.findByTestId('equal-shares')).getAllByTestId('equal-row');
    // Scale: 65,862.26, what each partner put in. A partner's share 64,196.69 sits at 97.47%.
    const over = rows[0];
    expect(cssVar(within(over).getByTestId('bar-put-in'), '--w')).toBe('97.47%');
    expect(cssVar(within(over).getByTestId('bar-over'), '--at')).toBe('97.47%');
    expect(cssVar(within(over).getByTestId('bar-over'), '--w')).toBe('2.53%');
    expect(cssVar(within(over).getByTestId('bar-share'), '--at')).toBe('97.47%');
    expect(within(over).queryByTestId('bar-missing')).toBeNull();
    // Youssef short: red to 59,200 (89.88%), dashed 4,996.71 (7.59%) up to his line at 64,196.71 (97.47%).
    const short = rows[3];
    expect(cssVar(within(short).getByTestId('bar-put-in'), '--w')).toBe('89.88%');
    expect(cssVar(within(short).getByTestId('bar-missing'), '--at')).toBe('89.88%');
    expect(cssVar(within(short).getByTestId('bar-missing'), '--w')).toBe('7.59%');
    expect(cssVar(within(short).getByTestId('bar-share'), '--at')).toBe('97.47%');
    expect(within(short).queryByTestId('bar-over')).toBeNull();
    // The marker is where the red would end for someone even: missing ends exactly on it.
    const end = Number(cssVar(within(short).getByTestId('bar-missing'), '--at').slice(0, -1)) + Number(cssVar(within(short).getByTestId('bar-missing'), '--w').slice(0, -1));
    expect(end).toBeCloseTo(97.47, 1);
  });

  it('even: red to the line, nothing dashed or purple, the "even" pill — and the all-even line instead of payment cards', async () => {
    const even = cycleTwoEqual();
    even.equalShares!.lines = even.equalShares!.lines.map((l) => ({ ...l, contributedEgp: l.shareEgp, differenceEgp: '0.00', state: 'EVEN' as const }));
    even.equalShares!.settleUp = [];
    state.funding = even;
    wrap();
    const rows = within(await screen.findByTestId('equal-shares')).getAllByTestId('equal-row');
    for (const r of rows) {
      expect(text(within(r).getByTestId('equal-pill'))).toBe('even');
      expect(within(r).queryByTestId('bar-missing')).toBeNull();
      expect(within(r).queryByTestId('bar-over')).toBeNull();
      expect(cssVar(within(r).getByTestId('bar-put-in'), '--w')).toBe('100.00%');
      expect(cssVar(within(r).getByTestId('bar-share'), '--at')).toBe('100.00%');
    }
    expect(text(screen.getByTestId('equal-all-even'))).toBe(en.fundingCard.equal.allEven);
    expect(screen.queryAllByTestId('payer-card')).toHaveLength(0);
    expect(screen.queryAllByTestId('receiver-card')).toHaveLength(0);
    expect(screen.queryByText(en.fundingCard.equal.settleTitle)).toBeNull();
  });

  it('nothing to share yet (every share and contribution zero): bars at zero, never NaN', async () => {
    const zero = cycleTwoEqual();
    zero.equalShares!.ofEgp = '0.00';
    zero.equalShares!.lines = zero.equalShares!.lines.map((l) => ({ ...l, shareEgp: '0.00', contributedEgp: '0.00', differenceEgp: '0.00', state: 'EVEN' as const }));
    zero.equalShares!.settleUp = [];
    state.funding = zero;
    wrap();
    const section = await screen.findByTestId('equal-shares');
    for (const bar of within(section).getAllByTestId('bar-put-in')) expect(cssVar(bar, '--w')).toBe('0.00%');
    expect(section.innerHTML).not.toContain('NaN');
  });

  it('production’s cycle 2 on 2026-12-01: each partner’s card — the freight in its own currency, then to Youssef — totals his shortfall; Youssef’s card says what he gets, from whom, and where he ends', async () => {
    state.funding = cycleTwoDecember();
    wrap();
    const settleBox = await screen.findByTestId('equal-settle');
    expect(text(settleBox.querySelector('h3'))).toBe('Payments to make it equal');
    const payers = within(settleBox).getAllByTestId('payer-card');
    expect(payers.map((c) => text(c.querySelector('bdi')))).toEqual(['Abdallah pays', 'Shady pays', 'Fares pays']);
    expect(within(payers[2]).getAllByTestId('payer-line').map((l) => [l.dataset.kind, text(l)])).toEqual([
      ['FREIGHT', 'Freight still to pay · 2,000.00 AED10,133.34 EGP'],
      ['PARTICIPANT', 'To Mohammed Youssef3,351.09 EGP'],
    ]);
    // Every payer's lines add up, to the piastre, to the shortfall the server gave him.
    const funding = cycleTwoDecember();
    for (const card of payers) {
      const who = funding.equalShares!.lines.find((l) => l.participantId === card.dataset.participant)!;
      const sum = within(card).getAllByTestId('payer-line').reduce((s, l) => s + Math.round(amountOf(l) * 100), 0);
      expect(sum).toBe(Math.round(Math.abs(Number(who.differenceEgp)) * 100));
      expect(Math.round(amountOf(within(card).getByTestId('payer-total')) * 100)).toBe(sum);
    }
    // The payment lines are the server's, not a split worked out here: Fares carries the odd piastre each way.
    expect(within(payers[0]).getAllByTestId('payer-line').map(amountOf)).toEqual([10133.33, 3351.1]);
    const receivers = within(settleBox).getAllByTestId('receiver-card');
    expect(receivers).toHaveLength(1);
    expect(text(receivers[0].querySelector('bdi'))).toBe('Mohammed Youssef gets');
    expect(within(receivers[0]).getAllByTestId('receiver-line').map(text)).toEqual([
      'From Abdallah3,351.10 EGP',
      'From Shady3,351.10 EGP',
      'From Fares3,351.09 EGP',
    ]);
    expect(text(receivers[0])).toContain('Then even at79,346.71 EGP');
    // All four are core partners now: nobody is labelled an investor.
    expect(screen.queryAllByTestId('equal-investor')).toHaveLength(0);
  });

  it('an investor over with nobody short to pay him takes it back; a partner over takes it back to his account; into the cycle reads as its own line', async () => {
    const mixed = cycleTwoEqual();
    mixed.equalShares!.lines = [
      { ...mixed.equalShares!.lines[0], differenceEgp: '10.00', state: 'OVER' },
      { ...mixed.equalShares!.lines[1], differenceEgp: '-20.00', state: 'SHORT' },
      { ...mixed.equalShares!.lines[2], differenceEgp: '0.00', state: 'EVEN' },
      { ...mixed.equalShares!.lines[3], differenceEgp: '500.00', state: 'OVER' },
    ];
    mixed.equalShares!.settleUp = [
      settle('s', 'Shady', 'COST', '5.00'),
      settle('s', 'Shady', 'PARTICIPANT', '15.00', 'y', 'Mohammed Youssef'),
      settle('a', 'Abdallah', 'TAKE_BACK', '10.00'),
      settle('y', 'Mohammed Youssef', 'TAKE_BACK', '485.00'),
    ];
    state.funding = mixed;
    wrap();
    const settleBox = await screen.findByTestId('equal-settle');
    const payers = within(settleBox).getAllByTestId('payer-card');
    expect(payers).toHaveLength(1);
    expect(within(payers[0]).getAllByTestId('payer-line').map((l) => [l.dataset.kind, text(l)])).toEqual([
      ['COST', 'Into the cycle5.00 EGP'],
      ['PARTICIPANT', 'To Mohammed Youssef15.00 EGP'],
    ]);
    expect(text(within(payers[0]).getByTestId('payer-total'))).toBe('Total20.00 EGP');
    const receivers = within(settleBox).getAllByTestId('receiver-card');
    expect(receivers.map((c) => text(c.querySelector('bdi')))).toEqual(['Abdallah takes back', 'Mohammed Youssef gets']);
    expect(within(receivers[0]).getAllByTestId('receiver-line').map(text)).toEqual(['Back to their account10.00 EGP']);
    expect(within(receivers[1]).getAllByTestId('receiver-line').map((l) => [l.dataset.kind, text(l)])).toEqual([
      ['PARTICIPANT', 'From Shady15.00 EGP'],
      ['TAKE_BACK', 'Takes back485.00 EGP'],
    ]);
    // Every line of the plan is on a card exactly once.
    expect(within(settleBox).getAllByTestId(/^(payer|receiver)-line$/)).toHaveLength(5);
  });

  it('a second load with new figures redraws every bar and card — nothing kept from the first', async () => {
    state.funding = cycleTwoEqual();
    const { client } = wrap();
    await screen.findByTestId('equal-shares');
    expect(screen.queryAllByTestId('payer-card').map((c) => c.dataset.participant)).toEqual(['p-y']);
    state.funding = cycleTwoDecember();
    await client.invalidateQueries();
    await waitFor(() => expect(screen.getAllByTestId('payer-card').map((c) => c.dataset.participant)).toEqual(['p-a', 'p-s', 'p-f']));
    expect(screen.getAllByTestId('equal-pill').map(text)).toEqual([
      '13,484.43 EGP short',
      '13,484.43 EGP short',
      '13,484.43 EGP short',
      '10,053.29 EGP over',
    ]);
    expect(screen.queryAllByTestId('equal-investor')).toHaveLength(0);
  });

  it('production’s cycle 2 on 2026-11-27: everyone short by the 3,000 AED still to pay — four cards, each only the freight, nobody receives', async () => {
    state.funding = cycleTwoFreightOwed();
    wrap();
    const settleBox = await screen.findByTestId('equal-settle');
    const payers = within(settleBox).getAllByTestId('payer-card');
    expect(payers.map((c) => [c.dataset.participant, within(c).getAllByTestId('payer-line').map((l) => l.dataset.kind), text(within(c).getByTestId('payer-total'))])).toEqual([
      ['p-a', ['FREIGHT'], 'Total13,509.43 EGP'],
      ['p-s', ['FREIGHT'], 'Total13,509.43 EGP'],
      ['p-f', ['FREIGHT'], 'Total13,509.43 EGP'],
      ['p-y', ['FREIGHT'], 'Total5,071.71 EGP'],
    ]);
    expect(text(within(payers[0]).getByTestId('payer-line'))).toBe('Freight still to pay · 3,000.00 AED13,509.43 EGP');
    expect(within(settleBox).queryAllByTestId('receiver-card')).toHaveLength(0);
    expect(screen.queryAllByTestId('bar-over')).toHaveLength(0);
    expect(screen.getAllByTestId('bar-missing')).toHaveLength(4);
  });

  it('no equal split: the contributions table is as it was, with no equal-shares section', async () => {
    wrap();
    await screen.findByTestId('funding-card');
    expect(screen.queryByTestId('equal-shares')).toBeNull();
    expect(screen.getAllByTestId('share-row')).toHaveLength(3);
  });

  it('in Arabic the share count is a proper plural: حصتان for two, 4 حصص for four, 11 حصة for eleven — digits Latin', async () => {
    const basisFor = async (n: number) => {
      const f = cycleTwoEqual();
      const base = f.equalShares!.lines[0];
      f.equalShares!.lines = Array.from({ length: n }, (_, i) => ({ ...base, participantId: `p-${i}`, name: `P${i}` }));
      f.equalShares!.settleUp = [];
      state.funding = f;
      wrap('ar');
      const basis = text(await screen.findByTestId('equal-basis'));
      cleanup();
      return basis;
    };
    expect(await basisFor(2)).toMatch(/^حصتان من /);
    expect(await basisFor(4)).toMatch(/^4 حصص من /);
    expect(await basisFor(11)).toMatch(/^11 حصة من /);
    // English: "2 shares", "4 shares".
    const f = cycleTwoEqual();
    f.equalShares!.lines = f.equalShares!.lines.slice(0, 2);
    f.equalShares!.settleUp = [];
    state.funding = f;
    wrap();
    expect(text(await screen.findByTestId('equal-basis'))).toMatch(/^2 shares of /);
  });

  it('in Arabic: heading, pills, legend and cards are Arabic, figures left-to-right', async () => {
    state.funding = cycleTwoEqual();
    wrap('ar');
    const section = await screen.findByTestId('equal-shares');
    expect(section.textContent).not.toMatch(/(fundingCard|equal)\.[a-zA-Z]/);
    expect(text(section.querySelector('h3'))).toBe(ar.fundingCard.equal.title);
    expect(text(within(section).getByTestId('equal-basis'))).toContain('تكلفة التمويل');
    const pills = within(section).getAllByTestId('equal-pill');
    expect(text(pills[0])).toContain('زيادة');
    expect(text(pills[3])).toContain('ينقصه');
    expect(text(within(section).getByTestId('equal-investor'))).toBe(ar.fundingCard.equal.investor);
    fireEvent.click(within(section).getByTestId('shares-how'));
    expect(text(within(section).getByTestId('equal-legend'))).toBe(ar.fundingCard.equal.legend);
    expect(pills[3].querySelector('[data-slot="money"]')?.getAttribute('dir')).toBe('ltr');
    cleanup();

    state.funding = cycleTwoDecember();
    wrap('ar');
    const box = await screen.findByTestId('equal-settle');
    expect(box.textContent).not.toMatch(/(fundingCard|equal)\.[a-zA-Z]|Freight|pays|Total|gets/);
    expect(text(box.querySelector('h3'))).toBe(ar.fundingCard.equal.settleTitle);
    const payer = within(box).getAllByTestId('payer-card')[0];
    expect(text(payer.querySelector('bdi'))).toBe('يدفع Abdallah');
    expect(text(within(payer).getAllByTestId('payer-line')[0])).toContain('الشحن الباقي');
    expect(text(within(payer).getAllByTestId('payer-line')[0])).toContain('AED');
    expect(text(within(box).getByTestId('receiver-card').querySelector('bdi'))).toBe('يحصل Mohammed Youssef على');
    for (const m of box.querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
  });
});

/**
 * CYC-2026-0002 on 2026-12-02 (owner: "in running account they all got 137.74
 * like me, so why it looks confusing"). Each partner put 65,862.26 into capital.
 * Abdallah's 137.74 is untied (it came from the 10,000 owed back from cycle 1);
 * Shady's 137.74 and Fares's 144.74 are tied to this cycle. The card used to
 * count tied leftovers into "Put in" and ignore untied ones.
 */
function cycleTwoLeftovers(): AccountFunding {
  const f = cycleTwoEqual();
  f.putIn = {
    totalEgp: '197869.26',
    inTargetCurrency: null,
    byPartner: [
      putInRow('a', 'Abdallah', { total: '65862.26', fromAccount: '65862.26' }),
      putInRow('s', 'Shady', { total: '66000.00', fromAccount: '65862.26', undrawn: '137.74', advances: [advance('s1', '137.74')] }),
      putInRow('f', 'Fares', { total: '66007.00', fromAccount: '65862.26', undrawn: '144.74', advances: [advance('f1', '144.74')] }),
    ],
  };
  f.partners = f.partners.map((p) => (p.partnerUserId === 'u-a' ? { ...p, untiedEgp: '137.74' } : p));
  return f;
}

describe('one reading for every partner’s row (owner 2026-12-02)', () => {
  it('all three show 65,862.26 put in, each with a line for what is left in his account — tied or free', async () => {
    state.funding = cycleTwoLeftovers();
    wrap();
    const rows = (await screen.findAllByTestId('paid-row')).slice(0, 3);
    expect(rows.map((r) => text(within(r).getByTestId('paid-amount')))).toEqual(['65,862.26 EGP', '65,862.26 EGP', '65,862.26 EGP']);
    expect(rows.map((r) => text(within(r).getByTestId('paid-leftover')))).toEqual([
      '137.74 EGP left in their account · free for any cycle',
      '137.74 EGP left in their account · for this cycle',
      '144.74 EGP left in their account · for this cycle',
    ]);
    // No second column repeating the same figure.
    expect(screen.queryByTestId('paid-into-capital')).toBeNull();
  });

  it('the header and rows agree: the total is the capital plus the tied money, and the line says so', async () => {
    state.funding = cycleTwoLeftovers();
    wrap();
    expect(text(await screen.findByTestId('paid-so-far'))).toBe('197,869.26 EGP');
    // 197,586.78 (three rows) + 137.74 + 144.74 = 197,869.26; the free 137.74 is not in the total.
    expect(text(screen.getByTestId('paid-breakdown'))).toBe(
      'Into capital 197,586.78 EGP · 282.48 EGP more left in partners’ accounts for this cycle',
    );
  });

  it('a partner with nothing left has no leftover line, and a total with nothing tied has no breakdown', async () => {
    const f = cycleTwoLeftovers();
    f.putIn.byPartner = [putInRow('a', 'Abdallah', { total: '65862.26', fromAccount: '65862.26' })];
    f.putIn.totalEgp = '65862.26';
    f.partners = f.partners.map((p) => ({ ...p, untiedEgp: '0.00' }));
    state.funding = f;
    wrap();
    const [row] = await screen.findAllByTestId('paid-row');
    expect(within(row).queryByTestId('paid-leftover')).toBeNull();
    expect(screen.queryByTestId('paid-breakdown')).toBeNull();
  });

  it('a partner with both tied and free money gets both lines', async () => {
    const f = cycleTwoLeftovers();
    f.partners = f.partners.map((p) => (p.partnerUserId === 'u-s' ? { ...p, untiedEgp: '500.00' } : p));
    state.funding = f;
    wrap();
    const rows = await screen.findAllByTestId('paid-row');
    expect(text(within(rows[1]).getByTestId('paid-leftover-tied'))).toBe('137.74 EGP left in their account · for this cycle');
    expect(text(within(rows[1]).getByTestId('paid-leftover-free'))).toBe('500.00 EGP left in their account · free for any cycle');
  });

  it('in Arabic: the same three rows and lines, translated, figures left-to-right', async () => {
    state.funding = cycleTwoLeftovers();
    wrap('ar');
    const rows = (await screen.findAllByTestId('paid-row')).slice(0, 3);
    for (const r of rows) expect(text(within(r).getByTestId('paid-amount'))).toContain('65,862.26');
    const lines = rows.map((r) => within(r).getByTestId('paid-leftover'));
    expect(text(lines[0])).toContain('متاح لأي دورة');
    expect(text(lines[1])).toContain('لهذه الدورة');
    expect(text(lines[2])).toContain('لهذه الدورة');
    expect(text(lines[2])).toContain('144.74');
    expect(text(screen.getByTestId('paid-breakdown'))).toContain('في حسابات الشركاء لهذه الدورة');
    expect(screen.queryByTestId('paid-into-capital')).toBeNull();
    for (const line of lines) for (const m of line.querySelectorAll('[data-slot="money"]')) expect(m.getAttribute('dir')).toBe('ltr');
  });
});

const num = (v: string) => Number(v.replace(/,/g, ''));

describe('Even up across the cycles (owner 2026-12-28)', () => {
  const line = (id: string, name: string, addEgp: string, contributionEgp: string) => ({ participantId: `p-${id}`, partnerUserId: `u-${id}`, name, addEgp, contributionEgp });
  const counted = (still = '9000.00', others = 1) => ({
    partners: [],
    stillToPayEgp: still,
    leftOut: [],
    cycles: [
      {
        cycleId: 'c-2',
        code: 'CYC-2026-0002',
        stillToPayEgp: still,
        evenUp: [line('a', 'Abdallah', '1000.00', '66862.26'), line('s', 'Shady', '1000.00', '66862.26'), line('f', 'Fares', '7000.00', '72862.26')],
      },
      ...Array.from({ length: others }, (_, i) => ({ cycleId: `o-${i}`, code: `O-${i}`, stillToPayEgp: '0.00', evenUp: [] })),
    ],
  });
  beforeEach(() => {
    state.funding = cycleTwoEqual();
    state.puts = [];
    state.across = counted();
  });
  afterEach(() => {
    state.across = null;
  });
  const box = (id: string) => document.querySelector<HTMLInputElement>(`[data-field="contribution-p-${id}"]`)!;

  it('says who pays next instead of evening inside the cycle, and fills the amounts to change', async () => {
    wrap();
    const payers = await screen.findAllByTestId('across-payer');
    expect(payers.map(text)).toEqual([expect.stringMatching(/Abdallah.*1,000/), expect.stringMatching(/Shady.*1,000/), expect.stringMatching(/Fares.*7,000/)]);
    expect(screen.queryByTestId('equal-settle')).toBeNull();
    fireEvent.click(screen.getByTestId('even-up'));
    expect(screen.getByTestId('amounts-hint').textContent).toBe(en.equalAcross.evenUpHint);
    expect(num(box('f').value)).toBe(72862.26);
    expect(state.puts).toEqual([]);
  });

  it('a typed amount survives a refetch; Cancel forgets it, and Enter amounts opens on what is recorded', async () => {
    const { client } = wrap();
    fireEvent.click(await screen.findByTestId('even-up'));
    fireEvent.change(box('f'), { target: { value: '70000' } });
    state.across = counted('1.00');
    await client.invalidateQueries({ queryKey: ['partner-accounts'] });
    expect(num(box('f').value)).toBe(70000);
    fireEvent.click(screen.getByRole('button', { name: en.common.cancel }));
    await waitFor(() => expect(screen.queryByTestId('amounts-form')).toBeNull());
    fireEvent.click(screen.getByTestId('enter-amounts'));
    expect(num(box('f').value)).not.toBe(72862.26);
    expect(num(box('f').value)).not.toBe(70000);
    expect(screen.queryByTestId('amounts-hint')).toBeNull();
  });

  it('a cycle fully paid has no Even up, and says the next cost evens it', async () => {
    state.across = counted('0.00');
    wrap();
    expect((await screen.findByTestId('across-paid')).textContent).toBe(en.equalAcross.cyclePaid);
    expect(screen.queryByTestId('even-up')).toBeNull();
  });

  it('a cycle not counted, or the only one counted, keeps its own payments', async () => {
    state.across = counted('9000.00', 0);
    wrap();
    await screen.findByTestId('equal-settle');
    expect(screen.queryByTestId('even-up')).toBeNull();
  });
});
