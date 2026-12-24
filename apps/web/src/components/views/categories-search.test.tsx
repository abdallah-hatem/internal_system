import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import CategoriesPage from './categories-view';

/**
 * The Categories tab searches (BUSINESS_LOGIC §3, "Search in both languages"):
 * the shared list toolbar's box, sent to GET /categories as `search`, which
 * matches the English name and the Arabic name (Arabic folded: اطار finds
 * إطار) and keeps the path to a matching subcategory. The matching is the
 * API's; this pins that the tab offers the box and hands it what is typed, and
 * that an empty answer says "no match" with the way back, not "no categories".
 */

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParams: () => ({ locale: 'en' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/en/products',
  useSearchParams: () => new URLSearchParams('view=categories'),
}));
vi.mock('@/lib/can', () => ({ useCan: () => true }));

const list = vi.hoisted(() => ({
  rows: [] as unknown[],
  total: 0,
  search: '',
  filtered: false,
  isLoading: false,
  parentIds: undefined as undefined | string[],
  setSearch: vi.fn(),
  clear: vi.fn(),
  options: undefined as undefined | { path: string; queryKey: string },
}));
vi.mock('@/lib/server-list', () => ({
  useServerList: (options: { path: string; queryKey: string }) => {
    list.options = options;
    return {
      rows: list.rows,
      total: list.total,
      meta: { parentIds: list.parentIds },
      isLoading: list.isLoading,
      reloading: false,
      filtered: list.filtered,
      search: list.search,
      setSearch: list.setSearch,
      clear: list.clear,
      page: 1,
      totalPages: 1,
      pageSize: 9,
      setPage: vi.fn(),
    };
  },
}));

afterEach(() => {
  cleanup();
  Object.assign(list, { rows: [], total: 0, search: '', filtered: false, isLoading: false, parentIds: undefined, options: undefined });
  list.setSearch.mockReset();
  list.clear.mockReset();
});

function show(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
        <ToastProvider>
          <CategoriesPage />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const category = (id: string, name: string, nameAr: string | null) => ({
  id, name, nameAr, parentId: null, parent: null, children: [], _count: { products: 0, children: 0 }, depth: 0,
});

describe('Categories search (§3)', () => {
  it('offers a search box, in either language, and lists from GET /categories', () => {
    list.rows = [category('c1', 'Helmets', 'خوذ')];
    list.total = 1;
    show('en');
    expect(screen.getByRole('textbox', { name: en.categories.search })).toBeTruthy();
    cleanup();
    show('ar');
    expect(screen.getByRole('textbox', { name: ar.categories.search })).toBeTruthy();
    expect(list.options?.path).toBe('/categories');
  });

  it('hands the server what is typed — an English name, an Arabic one as it was typed', () => {
    list.rows = [category('c1', 'Helmets', 'خوذة')];
    list.total = 1;
    show('en');
    const box = screen.getByRole('textbox', { name: en.categories.search });
    fireEvent.change(box, { target: { value: 'helm' } });
    fireEvent.change(box, { target: { value: 'خوذه' } });
    // Not folded or trimmed here: the API folds (ة/ه, أ/ا), once, for every list.
    expect(list.setSearch.mock.calls.map((c) => c[0])).toEqual(['helm', 'خوذه']);
  });

  it('coming back to a search keeps it in the box', () => {
    list.search = 'خوذ';
    list.filtered = true;
    list.rows = [category('c1', 'Helmets', 'خوذ')];
    list.total = 1;
    show('ar');
    expect((screen.getByRole('textbox', { name: ar.categories.search }) as HTMLInputElement).value).toBe('خوذ');
  });

  it('nothing matching says so, and clears the search — not "no categories yet"', () => {
    list.search = 'zzz';
    list.filtered = true;
    show('en');
    expect(screen.getByText(en.common.noMatch)).toBeTruthy();
    expect(screen.queryByText(en.categories.emptyTitle)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: en.common.clearSearch })[0]);
    expect(list.clear).toHaveBeenCalled();
  });

  it('with no categories at all and no search, it is the empty list, not a failed search', () => {
    show('en');
    expect(screen.getByText(en.categories.emptyTitle)).toBeTruthy();
    expect(screen.queryByText(en.common.noMatch)).toBeNull();
  });
});

describe('Collapse all holds its place (CI 2026-12-24: at 390px the cards landed a row lower than their skeletons)', () => {
  const button = () => screen.queryByTestId('toggle-all') as HTMLButtonElement | null;

  it('is there while the categories load, but does nothing yet; then it works', () => {
    list.isLoading = true;
    show('en');
    expect(button()?.disabled).toBe(true);
    expect(button()?.textContent).toBe(en.categories.collapseAll);
    cleanup();
    Object.assign(list, { isLoading: false, parentIds: ['c1'], rows: [category('c1', 'Helmets', 'خوذ')], total: 1 });
    show('en');
    expect(button()?.disabled).toBe(false);
    fireEvent.click(button()!);
    expect(button()?.textContent).toBe(en.categories.expandAll);
  });

  it('is not there for a search, loading or loaded, nor with nothing to collapse', () => {
    Object.assign(list, { isLoading: true, search: 'خوذ', filtered: true });
    show('en');
    expect(button()).toBeNull();
    cleanup();
    Object.assign(list, { isLoading: false, search: '', filtered: false, parentIds: [] });
    show('en');
    expect(button()).toBeNull();
  });
});
