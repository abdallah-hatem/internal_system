import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { FilterChoices, FilterGroup, ListToolbar, listSort, SearchField } from './list-toolbar';

afterEach(cleanup);

/** A list wired the way the pages are: a search, one filter, one order. */
function List({ total, busy, start = '' }: { total?: number; busy?: boolean; start?: string }) {
  const [search, setSearch] = useState(start);
  const [status, setStatus] = useState<'ALL' | 'PAID'>('ALL');
  const [sort, setSort] = useState('');
  const on = status !== 'ALL';
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <ListToolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Search products...' }}
        total={total}
        busy={busy}
        activeFilters={on ? 1 : 0}
        onClear={search || on || sort ? () => { setSearch(''); setStatus('ALL'); setSort(''); } : undefined}
        onClearFilters={on ? () => setStatus('ALL') : undefined}
        filters={
          <FilterGroup label="Status">
            <FilterChoices
              label="Status"
              testId="status-filter"
              value={status}
              onChange={setStatus}
              options={[{ value: 'ALL', label: 'All' }, { value: 'PAID', label: 'Paid' }]}
            />
          </FilterGroup>
        }
        sort={listSort({ sort, setSort: (v) => setSort(v ?? '') }, { newest: 'Newest first', owed: 'Owes most' })}
      />
      <output data-testid="state">{`${search}|${status}|${sort}`}</output>
    </NextIntlClientProvider>
  );
}
const state = () => screen.getByTestId('state').textContent;
const filters = () => screen.getByTestId('list-filters');

const PHYSICAL = /(^|\s)(?:[a-z]+:)*(?:pl|pr|ml|mr|left|right|text-left|text-right|border-l|border-r|rounded-l|rounded-r)-/;

/** A window as wide as a phone (390px) or not: what `useIsPhone` reads. */
function screenIsPhone(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('a shorter search placeholder on a phone (owner 2026-10-28: the ledger\'s was cut off at 390px)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const field = () => (
    <SearchField value="" onChange={() => {}} placeholder="Search the ledger by reason, category or amount" phonePlaceholder="Reason, category or amount" />
  );

  it('a phone shows the short one; the box is still named by the full one', () => {
    screenIsPhone(true);
    render(field());
    const box = screen.getByRole('textbox', { name: 'Search the ledger by reason, category or amount' });
    expect(box.getAttribute('placeholder')).toBe('Reason, category or amount');
  });

  it('a wider screen keeps the full one', () => {
    screenIsPhone(false);
    render(field());
    expect(screen.getByRole('textbox').getAttribute('placeholder')).toBe('Search the ledger by reason, category or amount');
  });

  it('a list with no short one shows its own on a phone too', () => {
    screenIsPhone(true);
    render(<SearchField value="" onChange={() => {}} placeholder="Search the list" />);
    expect(screen.getByRole('textbox').getAttribute('placeholder')).toBe('Search the list');
  });

  it('the ledger has a short one in both languages, shorter than its full one', () => {
    for (const file of ['en.json', 'ar.json']) {
      const { ledger } = JSON.parse(readFileSync(join(__dirname, '../../i18n/locales', file), 'utf8'));
      expect([file, typeof ledger.searchPhone]).toEqual([file, 'string']);
      expect(ledger.searchPhone.length).toBeLessThan(ledger.search.length);
      expect(ledger.searchPhone.length).toBeLessThanOrEqual(28);
    }
    const page = readFileSync(join(__dirname, '../../app/[locale]/ledger/page.tsx'), 'utf8');
    expect(page).toMatch(/phonePlaceholder: t\('searchPhone'\)/);
  });
});

describe('ListToolbar', () => {
  it('draws one search box, typed into, reported to the page', () => {
    render(<List />);
    const box = screen.getByPlaceholderText('Search products...') as HTMLInputElement;
    expect(box.type).toBe('text');
    // Named for a screen reader by its placeholder.
    expect(screen.getByRole('textbox', { name: 'Search products...' })).toBe(box);
    fireEvent.change(box, { target: { value: 'brake' } });
    expect(box.value).toBe('brake');
    expect(state()).toBe('brake|ALL|');
  });

  it('keeps the filters away until asked; a choice applies at once and the box stays open for the next', () => {
    render(<List total={12} />);
    expect(screen.queryByTestId('status-filter')).toBeNull();
    expect(filters().textContent).toBe('Filters');
    fireEvent.click(filters());
    const paid = screen.getByRole('button', { name: 'Paid' });
    expect(paid.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(paid);
    expect(state()).toBe('|PAID|');
    expect(paid.getAttribute('aria-pressed')).toBe('true');
    expect(filters().textContent).toBe('Filters1');
    fireEvent.click(screen.getByTestId('filters-show'));
    expect(screen.queryByTestId('status-filter')).toBeNull();
    expect(state()).toBe('|PAID|');
  });

  it('never promises the last choice\'s number while the new one is counted', () => {
    const { rerender } = render(<List total={12} />);
    fireEvent.click(filters());
    expect(screen.getByTestId('filters-show').textContent).toBe('Show 12');
    rerender(<List total={12} busy />);
    expect(screen.getByTestId('filters-show').textContent).toBe('Show results');
    rerender(<List total={0} />);
    expect(screen.getByTestId('filters-show').textContent).toBe('No results');
    rerender(<List total={1250} />);
    expect(screen.getByTestId('filters-show').textContent).toBe('Show 1,250');
  });

  it('Clear in the filters keeps the search; Clear all takes everything, the order too', () => {
    render(<List total={3} start="brake" />);
    fireEvent.click(filters());
    expect(screen.queryByTestId('filters-clear')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Paid' }));
    fireEvent.click(screen.getByTestId('filters-clear'));
    expect(state()).toBe('brake|ALL|');
    fireEvent.click(screen.getByTestId('filters-show'));
    fireEvent.click(screen.getByTestId('list-sort'));
    fireEvent.click(screen.getByTestId('sort-owed'));
    expect(state()).toBe('brake|ALL|owed');
    fireEvent.click(screen.getByTestId('clear-all-filters'));
    expect(state()).toBe('|ALL|');
    expect(screen.queryByTestId('clear-all-filters')).toBeNull();
  });

  it('after only the order was changed, Clear all is there and works (owner 2026-12-22)', () => {
    render(<List total={3} />);
    expect(screen.queryByTestId('clear-all-filters')).toBeNull();
    fireEvent.click(screen.getByTestId('list-sort'));
    fireEvent.click(screen.getByTestId('sort-owed'));
    fireEvent.click(screen.getByTestId('clear-all-filters'));
    expect(state()).toBe('|ALL|');
  });

  it('a list with nothing to filter or sort by has the search alone', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ListToolbar search={{ value: '', onChange: () => {}, placeholder: 'Search' }} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('list-count')).toBeNull();
  });

  it('holds the results line\'s place while the first answer is on its way, saying nothing yet', () => {
    const { rerender } = render(<List busy />);
    const line = screen.getByTestId('list-count');
    expect(line.textContent).toBe('');
    rerender(<List total={12} />);
    expect(screen.getByTestId('list-count')).toBe(line);
    expect(line.textContent).toBe('12 results');
  });

  it('on a phone both open as the sheet, named, and closed by its X', () => {
    screenIsPhone(true);
    render(<List total={3} />);
    fireEvent.click(filters());
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Paid' }));
    fireEvent.click(screen.getByTestId('filters-show'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('list-sort'));
    expect(screen.getByRole('dialog', { name: 'Sort by' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('sort-owed'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state()).toBe('|PAID|owed');
    vi.unstubAllGlobals();
  });

  it('counts in Arabic words', () => {
    const say = (total: number) => {
      cleanup();
      render(
        <NextIntlClientProvider locale="ar" messages={ar}>
          <ListToolbar search={{ value: '', onChange: () => {}, placeholder: 'بحث' }} total={total} />
        </NextIntlClientProvider>,
      );
      return screen.getByTestId('list-count').textContent;
    };
    expect([0, 1, 2, 5, 12].map(say)).toEqual(['لا نتائج', 'نتيجة واحدة', 'نتيجتان', '5 نتائج', '12 نتيجة']);
  });

  it('shows what goes under the row below it, not beside it', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ListToolbar
          search={{ value: '', onChange: () => {}, placeholder: 'Search' }}
          after={<p role="alert">Pick an earlier start</p>}
        />
      </NextIntlClientProvider>,
    );
    const alert = screen.getByRole('alert');
    expect(alert.closest('[data-slot="list-toolbar"]')).toBeNull();
  });

  it('uses logical sides only, so the glass sits at the start in Arabic', () => {
    const { container } = render(
      <div dir="rtl">
        <SearchField value="" onChange={() => {}} placeholder="بحث" />
      </div>,
    );
    const icon = container.querySelector('svg')!;
    const input = container.querySelector('input')!;
    expect(icon.getAttribute('class')).toMatch(/(^|\s)start-3(\s|$)/);
    expect(input.className).toMatch(/(^|\s)ps-10(\s|$)/);
    for (const el of container.querySelectorAll('*')) {
      expect(el.getAttribute('class') ?? '', el.tagName).not.toMatch(PHYSICAL);
    }
  });

  it('never submits a form it sits in', () => {
    render(<List total={3} start="x" />);
    fireEvent.click(filters());
    for (const b of document.querySelectorAll('button')) expect(b.getAttribute('type')).toBe('button');
  });
});

describe('listSort', () => {
  const labels = { newest: 'Newest first', owed: 'Owes most' };
  it('the order the list opens in leaves the address; an order nobody offers shows as that one', () => {
    const setSort = vi.fn();
    const sort = listSort({ sort: 'owed', setSort }, labels);
    expect(sort.value).toBe('owed');
    sort.onChange('newest');
    expect(setSort).toHaveBeenLastCalledWith(null);
    sort.onChange('owed');
    expect(setSort).toHaveBeenLastCalledWith('owed');
    expect(listSort({ sort: '', setSort }, labels).value).toBe('newest');
  });
});

// ─── The sweep ──────────────────────────────────────────────────────────
// Every office list draws its search through ListToolbar. A page that writes
// its own `<input … setSearch …>` again, or its own glass icon, or its own
// status pills, is the drift this file exists to stop.

function listSources(): string[] {
  const src = join(process.cwd(), 'src');
  const files: string[] = [];
  const walk = (dir: string, keep: (name: string) => boolean) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, keep);
      else if (keep(name)) files.push(path);
    }
  };
  walk(join(src, 'app', '[locale]'), (n) => n === 'page.tsx');
  walk(join(src, 'components'), (n) => n.endsWith('.tsx') && !n.endsWith('.test.tsx') && !n.includes('list-toolbar'));
  return files;
}

describe('every list uses the shared toolbar', () => {
  const files = listSources().map((f) => ({ f, source: readFileSync(f, 'utf8') }));

  it('finds the lists it is meant to check', () => {
    // A list searches in its own state, or — since 2026-10-25 — on the server
    // through `useServerList`.
    const searching = /const \[search, setSearch\]|= useServerList[<(]/;
    expect(files.filter(({ source }) => searching.test(source)).length).toBeGreaterThanOrEqual(14);
  });

  it('no file hand-draws a search input', () => {
    const offenders = files
      .filter(({ source }) =>
        [...source.matchAll(/<input\b[\s\S]*?\/>/g)].some((m) => /setSearch\(|placeholder=\{t\('search'\)\}/.test(m[0])),
      )
      .map(({ f }) => f);
    expect(offenders).toEqual([]);
  });

  it('no file draws its own search glass', () => {
    const offenders = files.filter(({ source }) => /<Search\s+className="[^"]*\babsolute\b/.test(source)).map(({ f }) => f);
    expect(offenders).toEqual([]);
  });

  it('every file holding a search state renders it through ListToolbar', () => {
    const offenders = files
      .filter(({ source }) => /const \[search, setSearch\]/.test(source) && !/<ListToolbar\b/.test(source))
      .map(({ f }) => f);
    expect(offenders).toEqual([]);
  });

  it('no list draws its own status pills', () => {
    const offenders = files.filter(({ source }) => /aria-pressed=\{\w*[Ff]ilter\b/.test(source)).map(({ f }) => f);
    expect(offenders).toEqual([]);
  });

  it('no list sets its filters out beside the search, or draws its own Clear all (owner 2026-12-24)', () => {
    const offenders = files
      .filter(({ source }) => /<ListToolbar\b/.test(source))
      .filter(({ source }) => /<ListToolbar(?:(?!<\/ListToolbar>)[\s\S])*<Select\b(?:(?!<ListToolbar)[\s\S])*<\/ListToolbar>/.test(source) || /-clear-all"/.test(source) || /<DateRangeFilter(?! inFilters)/.test(source.replace(/\s+/g, ' ')))
      .map(({ f }) => f);
    expect(offenders).toEqual([]);
  });
});
