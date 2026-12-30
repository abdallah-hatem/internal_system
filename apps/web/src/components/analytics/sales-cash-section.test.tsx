import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';

/**
 * Analytics' Sales cash (owner 2026-11-06: "where to see the current cash from
 * sales, and what left to collect, why is it not shown in analytics?"): all
 * time, Collected and Still to collect, each with its profit pill, each
 * leading where the dashboard's tile leads. Rendered inside the real
 * Analytics page, so it is checked where a person finds it.
 */

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/en/analytics',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/analytics',
}));

const state = vi.hoisted(() => ({
  kpis: {} as Record<string, unknown> | null,
  periods: [] as string[],
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url.startsWith('/analytics/dashboard')) {
        state.periods.push(url);
        return state.kpis === null ? new Promise(() => {}) : Promise.resolve({ data: { data: state.kpis } });
      }
      // Profit and loss is another section's business; left loading here.
      if (url.startsWith('/analytics/profit-and-loss')) return new Promise(() => {});
      return Promise.resolve({ data: { data: [] } });
    },
  },
}));

import AnalyticsPage from '@/app/[locale]/analytics/page';
import { PHONE_PILL_FONT, StatTile, StatTileSkeleton } from '@/components/dashboard/stat-tile';
import { Banknote } from '@/components/ui/icons';

const KPIS = {
  cashFromSalesEgp: 126400,
  receivables: 94325,
  profitOnCollectedEgp: 25501.79,
  profitToCollectEgp: 20369.95,
  // Unlike the figures above, so a tile reading the wrong field shows it.
  cashOnHand: 111,
  collected: 222,
  netProfit: 333,
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  state.kpis = { ...KPIS };
  state.periods = [];
});
afterEach(cleanup);

function renderPage(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <AnalyticsPage />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const section = () => screen.findByTestId('analytics-sales-cash');

describe('Analytics — Sales cash, all time', () => {
  it('headed Sales cash, saying All time', async () => {
    renderPage();
    const el = await section();
    const heading = within(el).getByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Sales cashAll time');
    expect(within(el).getByTestId('analytics-sales-cash-period').textContent).toBe('All time');
  });

  it('Collected: the cash from sales, with its profit pill, leading to Payments', async () => {
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    // The pill's (i) is a button, so the link is laid over the tile, not round it.
    const link = within(tile).getByTestId('stat-tile-link');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/payments');
    expect(within(tile).getByTestId('stat-label').textContent).toMatch(/^Collected/);
    expect(within(tile).getByTestId('stat-figure').textContent).toContain('126,400.00');
    const pill = within(tile).getByTestId('stat-badge');
    expect(pill.textContent).toBe('+25,502 profit');
    expect(pill.getAttribute('data-tone')).toBe('success');
    // Money in, as the dashboard's Cash from sales (pit board, owner 2026-12-17).
    expect(tile.getAttribute('data-tone')).toBe('money');
  });

  it('Still to collect: what customers owe, with the profit to come, leading to customers by balance', async () => {
    renderPage();
    const tile = await screen.findByTestId('sales-cash-to-collect');
    expect(within(tile).getByTestId('stat-tile-link').getAttribute('href')).toBe('/customers?sort=balance');
    expect(within(tile).getByTestId('stat-label').textContent).toMatch(/^Still to collect/);
    expect(within(tile).getByTestId('stat-figure').textContent).toContain('94,325.00');
    const pill = within(tile).getByTestId('stat-badge');
    expect(pill.textContent).toBe('+20,370 profit to come');
    expect(pill.getAttribute('data-tone')).toBe('success');
    // Owed to us, as the dashboard's To collect.
    expect(tile.getAttribute('data-tone')).toBe('owed');
  });

  it('more refunded than paid in: Collected reads as a loss, not money in', async () => {
    state.kpis = { ...KPIS, cashFromSalesEgp: -300 };
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    expect(tile.getAttribute('data-tone')).toBe('loss');
    expect(within(tile).getByTestId('stat-figure').textContent).toContain('-300.00');
  });

  it('not tied to the period: one request for the all-time figures, no period in it', async () => {
    renderPage();
    await screen.findByTestId('sales-cash-collected');
    expect(state.periods.every((u) => u === '/analytics/dashboard')).toBe(true);
  });

  // UI re-check S1 (2026-11-06): "+5,011,430 profit to come" held on one line
  // ran past a 320/375 half-width tile and was clipped ("…profit to com"), in
  // Arabic out of the tile's left edge. jsdom has no layout, so this pins what
  // lets it fit: the pill has its own line under the figure, may shrink to the
  // tile and wrap its words, its figure stays whole, and nothing round it clips.
  it.each(['en', 'ar'] as const)('a 7-digit pill to come wraps inside its tile, never clipped (%s)', async (locale) => {
    state.kpis = { ...KPIS, profitToCollectEgp: 5011430.2 };
    renderPage(locale);
    const tile = await screen.findByTestId('sales-cash-to-collect');
    const row = within(tile).getByTestId('stat-pill-line');
    const pill = within(row).getByTestId('stat-badge');
    expect(pill.textContent).toBe(locale === 'en' ? '+5,011,430 profit to come' : '+5,011,430 ربح قادم');
    const classes = pill.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['min-w-0', 'max-w-full']));
    expect(classes).not.toEqual(expect.arrayContaining(['whitespace-nowrap']));
    expect(classes).not.toEqual(expect.arrayContaining(['shrink-0']));
    for (let el: HTMLElement | null = pill; el && el !== tile.parentElement; el = el.parentElement) {
      expect(el.className).not.toMatch(/overflow-hidden|\btruncate\b|whitespace-nowrap/);
    }
    // The figure itself never breaks across lines.
    const figure = pill.querySelector('bdi')!;
    expect(figure.textContent).toBe('+5,011,430');
    expect(figure.className.split(/\s+/)).toContain('whitespace-nowrap');
  });

  it('a loss still to come shows red; a zero profit shows no pill', async () => {
    state.kpis = { ...KPIS, profitOnCollectedEgp: 0, profitToCollectEgp: -480.2 };
    renderPage();
    const collected = await screen.findByTestId('sales-cash-collected');
    expect(within(collected).queryByTestId('stat-badge')).toBeNull();
    const pill = within(screen.getByTestId('sales-cash-to-collect')).getByTestId('stat-badge');
    expect(pill.textContent).toBe('-480 loss to come');
    expect(pill.getAttribute('data-tone')).toBe('danger');
  });

  it('reads in Arabic', async () => {
    renderPage('ar');
    const el = await section();
    expect(el.textContent).toContain(ar.analytics.salesCash.title);
    expect(el.textContent).toContain(ar.analytics.salesCash.allTime);
    const collected = await screen.findByTestId('sales-cash-collected');
    expect(within(collected).getByTestId('stat-label').textContent).toContain('المُحصَّل');
    expect(within(collected).getByTestId('stat-badge').textContent).toBe('+25,502 ربح');
    const toCollect = screen.getByTestId('sales-cash-to-collect');
    expect(within(toCollect).getByTestId('stat-label').textContent).toContain('المتبقي للتحصيل');
    expect(within(toCollect).getByTestId('stat-badge').textContent).toBe('+20,370 ربح قادم');
  });

  it('the skeleton keeps the heading and traces two tiles, each with a worded pill', async () => {
    state.kpis = null;
    renderPage();
    const el = await section();
    expect(within(el).getByRole('heading', { level: 2 }).textContent).toContain('Sales cash');
    const rows = within(el).getAllByTestId('skeleton-row');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector('[data-testid="skeleton-badge"]')!.className.split(/\s+/)).toContain('w-20');
      // The icon and label line, then the figure and the pill's line (no last line).
      const body = row.querySelector('[data-testid="skeleton-body"]')!;
      expect([...body.children].map((c) => c.getAttribute('data-testid') ?? 'line')).toEqual([
        'skeleton-icon', 'skeleton-label', 'line', 'skeleton-pill-line',
      ]);
    }
    // The same grid the tiles land in.
    expect(rows[0].parentElement!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['grid', 'grid-cols-2', 'gap-3', 'sm:gap-4']),
    );
  });

  it('…and the tiles have the shape the skeleton traced', async () => {
    renderPage();
    const tiles = [await screen.findByTestId('sales-cash-collected'), screen.getByTestId('sales-cash-to-collect')];
    for (const tile of tiles) {
      expect([...within(tile).getByTestId('stat-body').children].map((c) => c.getAttribute('data-testid'))).toEqual([
        'tile-icon', 'stat-label', 'stat-figure', 'stat-pill-line',
      ]);
    }
    expect(screen.getByTestId('analytics-sales-cash-grid').className).toBe('grid grid-cols-2 gap-3 sm:gap-4');
  });
});

describe('a worded pill on any tile, and its skeleton', () => {
  it('a muted count keeps reading left to right; a worded pill follows the page', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <StatTile label="A" value={1} icon={Banknote} tone="stock" href={null} badge={{ label: '42', srLabel: '42 units' }} />
        <StatTile
          label="B"
          value={1}
          icon={Banknote}
          tone="money"
          href={null}
          badge={{ label: <span>+1 profit</span>, srLabel: 'p', tone: 'success' }}
        />
      </NextIntlClientProvider>,
    );
    const [count, worded] = screen.getAllByTestId('stat-badge');
    expect(count.getAttribute('dir')).toBe('ltr');
    expect(count.getAttribute('data-tone')).toBe('muted');
    expect(worded.getAttribute('dir')).toBeNull();
  });

  it('a skeleton badge: narrow for a count, wide for words', () => {
    render(
      <>
        <StatTileSkeleton badge />
        <StatTileSkeleton badge="wide" />
      </>,
    );
    const [narrow, wide] = screen.getAllByTestId('skeleton-badge');
    expect(narrow.className.split(/\s+/)).toContain('w-7');
    expect(wide.className.split(/\s+/)).toContain('w-20');
  });
});

// Owner 2026-11-06: keep the pills "as is", with a small (i) beside each that
// says exactly what the figure is. A tap opens it (a phone has no hover), and
// tapping it must not open the tile's list: the tile is a link, so the (i)
// cannot sit inside the <a> (a button in a link is invalid and navigates).
describe('the (i) beside a profit pill', () => {
  const info = (tile: HTMLElement) => within(tile).queryByTestId('stat-badge-info');

  it('sits right after the pill, on the pill’s own line under the figure', async () => {
    renderPage();
    for (const id of ['sales-cash-collected', 'sales-cash-to-collect']) {
      const tile = await screen.findByTestId(id);
      const button = info(tile)!;
      expect(button).not.toBeNull();
      expect(button.previousElementSibling!.getAttribute('data-testid')).toBe('stat-badge');
      expect(within(tile).getByTestId('stat-pill-line').contains(button)).toBe(true);
      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('type')).toBe('button');
      expect(button.getAttribute('aria-label')).toBe('What does this mean?');
    }
  });

  it('no pill, no (i)', async () => {
    state.kpis = { ...KPIS, profitOnCollectedEgp: 0.2 };
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    expect(within(tile).queryByTestId('stat-badge')).toBeNull();
    expect(info(tile)).toBeNull();
    expect(within(tile).queryByTestId('stat-pill-line')).toBeNull();
    expect(within(tile).queryByRole('button')).toBeNull();
  });

  it('is not inside the tile’s link, and the whole tile still opens its list', async () => {
    renderPage();
    for (const [id, href, name] of [
      ['sales-cash-collected', '/payments', /^Collected/],
      ['sales-cash-to-collect', '/customers?sort=balance', /^Still to collect/],
    ] as const) {
      const tile = await screen.findByTestId(id);
      const buttons = within(tile).getAllByRole('button');
      expect(buttons).toHaveLength(1);
      for (const button of buttons) expect(button.closest('a')).toBeNull();
      // One link, laid over the whole tile, named as the tile was.
      const link = within(tile).getByRole('link', { name });
      expect(link).toBe(within(tile).getByTestId('stat-tile-link'));
      expect(link.getAttribute('href')).toBe(href);
      expect(link.parentElement).toBe(tile);
      expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(['absolute', 'inset-0']));
      expect(tile.className.split(/\s+/)).toContain('relative');
      // First in the tile, so Tab reaches the tile before its (i).
      expect(tile.firstElementChild).toBe(link);
    }
  });

  it('tapping it opens what the cash collected’s profit is, and does not follow the tile’s link', async () => {
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    const followed = vi.fn();
    tile.querySelectorAll('a').forEach((a) => a.addEventListener('click', followed));
    const before = window.location.href;
    fireEvent.click(info(tile)!);
    const panel = await screen.findByTestId('stat-badge-info-panel');
    expect(panel.textContent).toContain('Profit collected');
    expect(panel.textContent).toContain(
      'What customers paid, minus what the goods cost you (price + shipping). Expenses are not taken off here.',
    );
    expect(followed).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
  });

  it('Still to collect’s says what is still to come', async () => {
    renderPage();
    const tile = await screen.findByTestId('sales-cash-to-collect');
    fireEvent.click(info(tile)!);
    const panel = await screen.findByTestId('stat-badge-info-panel');
    expect(panel.textContent).toContain('Profit still to come');
    expect(panel.textContent).toContain(
      'The profit in what customers still owe. You get it when they pay.',
    );
    expect(panel.textContent).not.toContain('Cash refunds');
  });

  it('a loss keeps the explanation and says loss', async () => {
    state.kpis = { ...KPIS, profitOnCollectedEgp: -900, profitToCollectEgp: -480.2 };
    renderPage();
    fireEvent.click(info(await screen.findByTestId('sales-cash-collected'))!);
    const collected = await screen.findByTestId('stat-badge-info-panel');
    expect(collected.textContent).toMatch(/^Loss collected/);
    expect(collected.textContent).toContain('Expenses are not taken off here.');
    cleanup();
    renderPage();
    fireEvent.click(info(await screen.findByTestId('sales-cash-to-collect'))!);
    expect((await screen.findByTestId('stat-badge-info-panel')).textContent).toMatch(/^Loss still to come/);
  });

  it('Escape closes it, and it opens again the second time', async () => {
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    fireEvent.click(info(tile)!);
    const panel = await screen.findByTestId('stat-badge-info-panel');
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('stat-badge-info-panel')).toBeNull());
    fireEvent.click(info(tile)!);
    expect((await screen.findByTestId('stat-badge-info-panel')).textContent).toContain('Profit collected');
  });

  it('reads in Arabic', async () => {
    renderPage('ar');
    const collected = await screen.findByTestId('sales-cash-collected');
    expect(info(collected)!.getAttribute('aria-label')).toBe('يعني إيه ده؟');
    fireEvent.click(info(collected)!);
    const panel = await screen.findByTestId('stat-badge-info-panel');
    expect(panel.textContent).toContain('الربح اللي اتحصّل');
    expect(panel.textContent).toContain('المصاريف مش مخصومة هنا');
    cleanup();
    renderPage('ar');
    fireEvent.click(info(await screen.findByTestId('sales-cash-to-collect'))!);
    const toCome = await screen.findByTestId('stat-badge-info-panel');
    expect(toCome.textContent).toContain('ربح لسه جاي');
    expect(toCome.textContent).toContain('هيوصلك لما يدفعوا');
  });

  it('the skeleton traces the (i) after each wide pill, on the pill’s line', async () => {
    state.kpis = null;
    renderPage();
    const rows = within(await section()).getAllByTestId('skeleton-row');
    for (const row of rows) {
      const button = row.querySelector('[data-testid="skeleton-badge-info"]')!;
      expect(button.previousElementSibling!.getAttribute('data-testid')).toBe('skeleton-badge');
      expect(row.querySelector('[data-testid="skeleton-pill-line"]')!.contains(button)).toBe(true);
    }
  });

  // CI 2026-11-07, TC-SKEL-01 at 390: the pill sat beside the icon and wrapped
  // under it only when it did not fit, so the tile was 22px taller than its
  // skeleton for some figures. jsdom has no layout; what it can pin is that the
  // tile and the skeleton lay the pill's line out the same way — under the
  // figure, the pill then its (i) — whatever the figure's length.
  it.each([25, 319280, 5011430])('tile and skeleton both put the pill on its own line under the figure (+%s)', async (profit) => {
    state.kpis = { ...KPIS, profitOnCollectedEgp: profit, profitToCollectEgp: profit };
    renderPage();
    const tile = await screen.findByTestId('sales-cash-collected');
    const tileLine = within(tile).getByTestId('stat-pill-line');
    const tileBody = [...within(tile).getByTestId('stat-body').children].map((c) => c.getAttribute('data-testid'));
    expect(tileBody).toEqual(['tile-icon', 'stat-label', 'stat-figure', 'stat-pill-line']);
    const tileLineClass = tileLine.className;
    const pill = within(tileLine).getByTestId('stat-badge');
    const words = pill.textContent!;
    const fit = pill.getAttribute('data-fit-chars');
    cleanup();
    render(<StatTileSkeleton badge="wide" />);
    const skelLine = screen.getByTestId('skeleton-pill-line');
    expect(skelLine.className).toBe(tileLineClass);
    expect(skelLine.parentElement!.lastElementChild).toBe(skelLine);
    // The pill keeps to its line by stepping its type down as far as its words need (never under 9px).
    expect(fit).toBe(String(words.length));
    expect(PHONE_PILL_FONT(words)).toBe(`max(9px, min(11px, calc((100cqi - 32px) / ${(words.length * 0.55).toFixed(2)})))`);
    expect(PHONE_PILL_FONT(undefined)).toBeUndefined();
  });

  it('a count pill (Stock’s units) gets no (i), and its tile stays one link', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <StatTile label="Stock" value={1} icon={Banknote} tone="stock" href="/inventory" testId="t" badge={{ label: '42', srLabel: '42 units' }} />
      </NextIntlClientProvider>,
    );
    const tile = screen.getByTestId('t');
    expect(tile.tagName).toBe('A');
    expect(within(tile).queryByRole('button')).toBeNull();
  });
});

describe('customers’ money inside Collected (§7c, owner 2026-12-30)', () => {
  const page = (locale: 'en' | 'ar' = 'en') =>
    render(
      <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AnalyticsPage />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );

  it('says how much of it is not the partners’ to share yet', async () => {
    state.kpis = { ...KPIS, customersMoneyEgp: 100000 };
    page();
    expect((await screen.findByTestId('sales-cash-customers-money')).textContent).toContain('100,000.00 EGP');
    cleanup();
    page('ar');
    expect((await screen.findByTestId('sales-cash-customers-money')).textContent).toMatch(/[\u0600-\u06FF]/);
  });

  it.each([0, undefined, null])('none (%s): nothing is said', async (customersMoneyEgp) => {
    state.kpis = { ...KPIS, customersMoneyEgp };
    page();
    await screen.findByTestId('sales-cash-collected');
    expect(screen.queryByTestId('sales-cash-customers-money')).toBeNull();
  });
});
