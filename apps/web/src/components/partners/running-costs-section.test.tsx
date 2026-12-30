import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddress } from '@/test/address';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { RunningCostsSection, periodRange } from './running-costs-section';

/**
 * The Partners page's Running costs section (BUSINESS_LOGIC §8, owner
 * 2026-12-22): a cost with no cycle is the core partners'. What was spent, what
 * payouts took, what waits, each partner's part — and, as history, what cycles
 * settled before then bore. The figures are the API's; this lays them out and
 * asks for the period chosen.
 */

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => window.location.pathname,
  useSearchParams: () => useAddress(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const get = vi.fn();
let reply: unknown;
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, string> }) => {
      get(url, opts?.params);
      return Promise.resolve({ data: { data: reply } });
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

const SUMMARY = {
  from: '2026-10-01',
  to: '2026-12-31',
  spentEgp: '30100.00',
  chargedEgp: '20066.66',
  waitingEgp: '10033.34',
  waitingAllTimeEgp: '13033.34',
  sharedEgp: '0.00',
  byCategory: [
    { category: 'rent', spentEgp: '30000.00' },
    { category: 'utilities', spentEgp: '100.00' },
  ],
  partners: [
    { userId: 'u-a', name: 'Partner A', shareEgp: '10033.33', chargedEgp: '10033.33', waitingEgp: '0.00', takesResidual: false, active: true },
    { userId: 'u-o', name: 'Partner B', shareEgp: '10033.33', chargedEgp: '10033.33', waitingEgp: '0.00', takesResidual: false, active: true },
    { userId: 'u-m', name: 'Partner C', shareEgp: '10033.34', chargedEgp: '0.00', waitingEgp: '10033.34', takesResidual: true, active: true },
  ],
  cycles: [] as { cycleId: string; code: string; sharedEgp: string }[],
};

function renderIn(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <RunningCostsSection />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  reply = SUMMARY;
  // 23:30 UTC on 30 Sep is 02:30 on 1 Oct in Cairo: already the new quarter.
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-30T23:30:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('periodRange — days in Cairo', () => {
  it('this quarter, last quarter, this month, this year', () => {
    expect(periodRange('quarter', '2026-10-01')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodRange('lastQuarter', '2026-10-01')).toEqual({ from: '2026-07-01', to: '2026-09-30' });
    expect(periodRange('lastQuarter', '2026-02-14')).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(periodRange('month', '2026-02-14')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('year', '2026-02-14')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
});

describe('the Running costs section', () => {
  it('asks for this quarter by default — Cairo’s quarter, not the machine’s', async () => {
    renderIn();
    await screen.findByTestId('running-costs-spent');
    expect(get).toHaveBeenCalledWith('/settlements/running-costs', {
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('spent, taken, waiting; by category; each partner’s share', async () => {
    renderIn();
    expect((await screen.findByTestId('running-costs-spent')).textContent).toContain('30,100.00');
    expect(screen.getByTestId('running-costs-taken').textContent).toContain('20,066.66');
    expect(screen.getByTestId('running-costs-waiting').textContent).toContain('10,033.34');
    const categories = within(screen.getByTestId('running-costs-categories'));
    expect(categories.getByText(en.codes.ledgerCategory.rent)).toBeTruthy();
    const rows = within(screen.getByTestId('running-costs-partners')).getAllByRole('row');
    // A header and one row per core partner.
    expect(rows).toHaveLength(4);
    expect(rows[3].textContent).toContain('Partner C');
    expect(rows[3].textContent).toContain('10,033.34');
    // On a phone the same figures are a card per partner, each labelled; the table is for wider screens.
    const cards = screen.getByTestId('running-costs-partner-cards');
    expect(cards.className).toContain('sm:hidden');
    expect(within(cards).getAllByRole('listitem')).toHaveLength(3);
    expect(within(cards).getAllByRole('listitem')[2].querySelectorAll('dt')).toHaveLength(3);
    // The shared table's frame (components/ui/data-table.tsx) around its scroller.
    expect(screen.getByTestId('running-costs-partners').parentElement!.parentElement!.className).toContain('hidden');
  });

  it('a partner who left still shows, his share still waiting, marked as no longer a partner', async () => {
    reply = {
      ...SUMMARY,
      partners: [
        ...SUMMARY.partners.slice(0, 2),
        { ...SUMMARY.partners[2], active: false, takesResidual: false },
      ],
    };
    renderIn();
    const rows = within(await screen.findByTestId('running-costs-partners')).getAllByRole('row');
    expect(rows[3].textContent).toContain('Partner C');
    expect(rows[3].textContent).toContain(en.partners.leftPartner);
    expect(rows[3].textContent).toContain('10,033.34');
    expect(rows[1].textContent).not.toContain(en.partners.leftPartner);
  });

  it('says who takes the odd piastre, by name — never silently', async () => {
    renderIn();
    expect((await screen.findByTestId('running-costs-residual')).textContent).toBe(
      en.partners.residualNote.replace('{name}', 'Partner C'),
    );
  });

  it('cycles settled before the change keep what they bore: shown once as history, each opening its cycle', async () => {
    renderIn();
    await screen.findByTestId('running-costs-spent');
    expect(screen.queryByTestId('running-costs-cycles')).toBeNull();
    cleanup();
    reply = { ...SUMMARY, sharedEgp: '100.00', cycles: [{ cycleId: 'c-1', code: 'CYC-2026-0007', sharedEgp: '100.00' }] };
    renderIn();
    const cycles = await screen.findByTestId('running-costs-cycles');
    expect(cycles.textContent).toContain('100.00');
    const link = within(cycles).getByRole('link');
    expect([link.textContent, link.getAttribute('href')]).toEqual(['CYC-2026-0007', '/cycles/c-1/details']);
  });

  it('choosing another period asks for that period', async () => {
    renderIn();
    await screen.findByTestId('running-costs-spent');
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: en.partners.periodLastQuarter }));
    await waitFor(() =>
      expect(get).toHaveBeenLastCalledWith('/settlements/running-costs', {
        from: '2026-07-01',
        to: '2026-09-30',
      }),
    );
    // And stays chosen: it is in the address (owner 2026-12-30).
    expect(window.location.search).toBe('?period=lastQuarter');
  });

  it('opens on the period its address names; one there is not is this quarter', async () => {
    window.history.replaceState(null, '', '/en/partners?period=lastQuarter');
    renderIn();
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/settlements/running-costs', { from: '2026-07-01', to: '2026-09-30' }));
    cleanup();
    window.history.replaceState(null, '', '/en/partners?period=century');
    renderIn();
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/settlements/running-costs', { from: '2026-10-01', to: '2026-12-31' }));
  });

  it('nothing spent in the period: says so, and still how much waits overall', async () => {
    reply = { ...SUMMARY, spentEgp: '0.00', chargedEgp: '0.00', waitingEgp: '0.00', byCategory: [], partners: [] };
    renderIn();
    expect(await screen.findByText(en.partners.noRunningCosts)).toBeTruthy();
    expect(screen.getByTestId('running-costs-all-waiting').textContent).toContain('13,033.34');
  });

  it('nothing waiting anywhere: no all-time waiting sentence', async () => {
    reply = { ...SUMMARY, waitingEgp: '0.00', waitingAllTimeEgp: '0.00' };
    renderIn();
    await screen.findByTestId('running-costs-taken');
    expect(screen.queryByTestId('running-costs-all-waiting')).toBeNull();
  });

  it('the explanation says the core partners bear it, from their payouts — no cycle, no investor', async () => {
    renderIn();
    await screen.findByTestId('running-costs-taken');
    expect(screen.getByTestId('running-costs').textContent).toContain(en.partners.runningCostsIntro);
    expect(en.partners.runningCostsIntro).toMatch(/not to any cycle/);
    expect(en.partners.runningCostsIntro).toMatch(/core partners share each one equally/);
    expect(en.partners.runningCostsIntro).toMatch(/Investors do not pay/);
    expect(ar.partners.runningCostsIntro).toContain('الشركاء الأساسيون');
    expect(ar.partners.runningCostsIntro).toContain('ولا يتحمل المستثمرون');
  });

  it('in Arabic, every heading is Arabic — no English left over', async () => {
    reply = {
      ...SUMMARY,
      partners: SUMMARY.partners.map((x) => ({ ...x, name: 'شريك', active: x.userId !== 'u-a' })),
      cycles: [{ cycleId: 'c-1', code: 'CYC-2026-0007', sharedEgp: '100.00' }],
    };
    renderIn('ar');
    await screen.findByTestId('running-costs-spent');
    const section = screen.getByTestId('running-costs');
    const text = section.textContent ?? '';
    expect(text).toContain(ar.partners.runningCostsTitle);
    for (const k of ['taken', 'waiting', 'share', 'leftPartner'] as const) expect(text).toContain(ar.partners[k]);
    // Only the cycle codes and the currency are Latin.
    const latin = text.replace(/CYC-\d{4}-\d{4}/g, '').match(/[A-Za-z]{2,}/g)?.filter((w) => w !== 'EGP') ?? [];
    expect(latin).toEqual([]);
    // The amount inside the Arabic sentence stays one left-to-right run (§11).
    expect(screen.getByTestId('running-costs-all-waiting').textContent).toMatch(/⁦[^⁩]*13,033\.34[^⁩]*⁩/);
  });
});

describe('every word for the partners’ running costs (2026-12-22), in both languages', () => {
  type Tree = { [k: string]: string | Tree };
  const at = (tree: Tree, path: string) => path.split('.').reduce<Tree | string | undefined>((n, k) => (n as Tree)?.[k], tree);
  const params = (s: string) => [...s.matchAll(/\{(\w+)[,}]|<(\w+)>/g)].map((m) => m[1] ?? m[2]).sort();
  const KEYS = [
    'partners.runningCostsIntro',
    'partners.runningCostsHint',
    'partners.taken',
    'partners.waiting',
    'partners.share',
    'partners.residualNote',
    'partners.leftPartner',
    'partners.onSettledCycles',
    'partners.waitingAllTime',
    'settlementsPage.costShared',
    'settlementsPage.footnote',
    'settlementsPage.runningCostsProjected',
    'takeMoney.runningCostsKept',
    'errors.PROFIT_DRAW_OVER_AVAILABLE',
    'ledger.noCycleExpenseHint',
    'errors.RUNNING_COST_SETTLED',
    'errors.SETTLEMENT_STALE_COSTS',
    'errors.RUNNING_COST_CHARGED',
  ];

  it('each is in English and Arabic, not empty, with the same placeholders', () => {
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

  it('the refusals carry the params the API sends, and say what the API says', () => {
    expect(params(en.errors.RUNNING_COST_SETTLED)).toEqual(['cycles']);
    expect(params(en.errors.SETTLEMENT_STALE_COSTS)).toEqual([]);
    expect(en.errors.RUNNING_COST_SETTLED).toBe(
      "This running cost is part of {cycles}'s settlement. Reverse that settlement first, then this entry.",
    );
    // Widened when moving leftovers began carrying costs (ab7d17f7): the API
    // throws this code for shared running costs and for carried costs alike,
    // and the client wording covers both.
    expect(en.errors.SETTLEMENT_STALE_COSTS).toBe(
      'Costs shared or carried to this cycle changed after this settlement was calculated. Calculate it again.',
    );
  });

  it('nothing still says a cycle, or an investor, bears a cost with no cycle', () => {
    for (const key of ['partners.runningCostsIntro', 'partners.runningCostsHint', 'settlementsPage.footnote', 'ledger.noCycleExpenseHint']) {
      expect(at(en as unknown as Tree, key), key).not.toMatch(/cycles running|investors too|by share/);
      expect(at(ar as unknown as Tree, key), key).not.toMatch(/الدورات الجارية|والمستثمرون أيضًا/);
    }
    for (const messages of [en, ar] as unknown as Tree[]) {
      for (const key of ['sharedToCycles', 'waitingForCycle', 'chargedBefore', 'noCyclesShared']) {
        expect(at(messages, `partners.${key}`), key).toBeUndefined();
      }
    }
  });
});
