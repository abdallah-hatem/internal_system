import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { useServerList } from '@/lib/server-list';
import { INVENTORY_FILTERS, InventoryToolbar } from './inventory-toolbar';

/**
 * The Inventory tab's filters (owner 2026-12-01): Category, Stock and Samples.
 * Each writes its URL parameter and the request to /inventory carries it; a
 * page opened with the parameters shows them chosen; nothing is filtered in
 * the browser.
 */

const nav = vi.hoisted(() => {
  let query = '';
  const subs = new Set<() => void>();
  return {
    get query() {
      return query;
    },
    set(q: string) {
      query = q;
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
});
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore(nav.subscribe, () => nav.query, () => nav.query)),
  usePathname: () => '/en/inventory',
  useRouter: () => ({
    push: vi.fn(),
    replace: (href: string) => nav.set(href.split('?')[1] ?? ''),
  }),
}));

const CAT_BRAKES = '11111111-1111-4111-8111-111111111111';
const CAT_OIL = '22222222-2222-4222-8222-222222222222';

const gets: { url: string; params: Record<string, unknown> }[] = [];
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, unknown> }) => {
      gets.push({ url, params: opts?.params ?? {} });
      if (url === '/categories') {
        return Promise.resolve({
          data: {
            data: [
              { id: CAT_BRAKES, name: 'Brakes', nameAr: 'فرامل' },
              { id: CAT_OIL, name: 'Oils', nameAr: 'زيوت' },
            ],
          },
        });
      }
      if (url === '/inventory') {
        return Promise.resolve({ data: { data: [], meta: { total: 0, totalPages: 0, page: 1, pageSize: 20 } } });
      }
      return Promise.reject(new Error(`unexpected GET ${url}`));
    },
  },
}));

/** What the Inventory page does with the toolbar: one server list, the same filters. */
function Host() {
  const list = useServerList({
    queryKey: 'inventory',
    path: '/inventory',
    filters: INVENTORY_FILTERS,
  });
  return <InventoryToolbar list={list} />;
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

function renderIn(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const trigger = (id: string) => document.getElementById(id) as HTMLElement;
const inventoryGets = () => gets.filter((g) => g.url === '/inventory');
const lastInventoryParams = () => inventoryGets().at(-1)!.params;

async function pick(id: string, label: string) {
  fireEvent.click(trigger(id));
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent?.includes(label));
  if (!option) throw new Error(`no option ${label}`);
  fireEvent.click(option);
}

beforeEach(() => {
  vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, url) => {
    nav.set(String(url).split('?')[1] ?? '');
  });
  nav.set('');
  gets.length = 0;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the Inventory filters', () => {
  it('open on All: nothing in the address, nothing sent', async () => {
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    expect(nav.query).toBe('');
    expect(lastInventoryParams()).not.toHaveProperty('stock');
    expect(lastInventoryParams()).not.toHaveProperty('categoryId');
    expect(lastInventoryParams()).not.toHaveProperty('samples');
    expect(trigger('inventory-stock-filter').textContent).toContain('All stock');
    expect(trigger('inventory-samples-filter').textContent).toContain('All samples');
    expect(trigger('inventory-category-filter').textContent).toContain('All categories');
  });

  it('Category writes ?category= and the request carries categoryId', async () => {
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    await pick('inventory-category-filter', 'Oils');
    await waitFor(() => expect(lastInventoryParams().categoryId).toBe(CAT_OIL));
    expect(new URLSearchParams(nav.query).get('category')).toBe(CAT_OIL);
  });

  it.each([
    ['Available to sell', 'available'],
    ['Low stock', 'low'],
    ['None available to sell', 'out'],
  ])('Stock: %s writes ?stock=%s and the request carries it', async (label, value) => {
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    await pick('inventory-stock-filter', label);
    await waitFor(() => expect(lastInventoryParams().stock).toBe(value));
    expect(new URLSearchParams(nav.query).get('stock')).toBe(value);
  });

  it('Samples writes ?samples=with and the request carries it', async () => {
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    await pick('inventory-samples-filter', 'With samples at shops');
    await waitFor(() => expect(lastInventoryParams().samples).toBe('with'));
    expect(new URLSearchParams(nav.query).get('samples')).toBe('with');
  });

  it('filters stack, and a change of filter goes back to page 1', async () => {
    nav.set('page=3');
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    await pick('inventory-stock-filter', 'Low stock');
    await pick('inventory-samples-filter', 'With samples at shops');
    await waitFor(() => expect(lastInventoryParams()).toMatchObject({ stock: 'low', samples: 'with', page: 1 }));
    expect(new URLSearchParams(nav.query).get('page')).toBeNull();
  });

  it('a page opened with the parameters shows them chosen and asks for them', async () => {
    nav.set(`category=${CAT_BRAKES}&stock=out&samples=with`);
    renderIn();
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    expect(lastInventoryParams()).toMatchObject({ categoryId: CAT_BRAKES, stock: 'out', samples: 'with' });
    expect(trigger('inventory-stock-filter').textContent).toContain('None available to sell');
    expect(trigger('inventory-samples-filter').textContent).toContain('With samples at shops');
    await waitFor(() => expect(trigger('inventory-category-filter').textContent).toContain('Brakes'));
  });

  it('the dashboard tile’s link (?stock=low) shows Low stock chosen', async () => {
    nav.set('stock=low');
    renderIn();
    await waitFor(() => expect(trigger('inventory-stock-filter').textContent).toContain('Low stock'));
    expect(lastInventoryParams().stock).toBe('low');
  });

  it.each([['stock=maybe'], ['samples=x'], ['category=not-an-id'], ['stock=LOW']])(
    'a value nobody offers (?%s) shows the default and sends nothing',
    async (qs) => {
      nav.set(qs);
      renderIn();
      await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
      const sent = lastInventoryParams();
      expect(sent).not.toHaveProperty('stock');
      expect(sent).not.toHaveProperty('samples');
      expect(sent).not.toHaveProperty('categoryId');
      expect(trigger('inventory-stock-filter').textContent).toContain('All stock');
      expect(trigger('inventory-samples-filter').textContent).toContain('All samples');
      expect(trigger('inventory-category-filter').textContent).toContain('All categories');
    },
  );

  it('clearing a filter takes it off the address and the request', async () => {
    nav.set('stock=low');
    renderIn();
    await waitFor(() => expect(trigger('inventory-stock-filter').textContent).toContain('Low stock'));
    // The picker's clear control: the x the shared Select shows once something is chosen (it acts on pointer-down).
    fireEvent.pointerDown(screen.getByLabelText('Clear'));
    await waitFor(() => expect(lastInventoryParams()).not.toHaveProperty('stock'));
    expect(nav.query).toBe('');
  });

  it('in Arabic the filters say so, and the choice still writes the same value', async () => {
    renderIn('ar');
    await waitFor(() => expect(inventoryGets().length).toBeGreaterThan(0));
    expect(trigger('inventory-stock-filter').textContent).toContain(ar.inventory.filterStockAll);
    await pick('inventory-stock-filter', ar.inventory.filterLow);
    await waitFor(() => expect(lastInventoryParams().stock).toBe('low'));
  });
});
