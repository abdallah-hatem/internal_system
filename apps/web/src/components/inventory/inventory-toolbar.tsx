'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { useServerList } from '@/lib/server-list';
import { FilterChoices, FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { Select } from '@/components/ui/select';
import { namedOption } from '@/components/entities/entity-forms';

/**
 * The line above the Inventory list: the search and its three filters (owner
 * 2026-12-01: "in inventory tab there are no filters at all, need to filter by
 * category, samples, available, low etc").
 *
 *   Category  — one category's products          ?category= (sent as categoryId)
 *   Stock     — Available / Low stock / Out      ?stock=available|low|out
 *   Samples   — products with units at shops     ?samples=with
 *
 * Each writes its parameter to the URL through the page's server list, which
 * sends it to the API; nothing is filtered here. "All" is the picker cleared.
 * `?stock=low` is also what the dashboard's Low stock tile opens.
 */
const STOCK_VALUES = ['available', 'low', 'out'];
const SAMPLES_VALUES = ['with'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The list's filters, URL name to API name. A value in the address that the
 * list does not offer (`?stock=maybe`, a hand-typed category) shows the
 * default and sends nothing, so the API is never asked for what it refuses.
 */
export const INVENTORY_FILTERS = {
  stock: { param: 'stock', toApi: (v: string) => (STOCK_VALUES.includes(v) ? v : null) },
  category: { param: 'categoryId', toApi: (v: string) => (UUID.test(v) ? v : null) },
  samples: { param: 'samples', toApi: (v: string) => (SAMPLES_VALUES.includes(v) ? v : null) },
};

export function InventoryToolbar({ list }: { list: ReturnType<typeof useServerList> }) {
  const t = useTranslations('inventory');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const locale = useLocale();

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? r.data),
  });
  const categoryList: { id: string; name: string; nameAr?: string | null }[] = Array.isArray(categories)
    ? categories.map((c: any) => ({ id: c.id, name: c.name ?? c.label ?? '', nameAr: c.nameAr ?? null })) // eslint-disable-line @typescript-eslint/no-explicit-any -- the categories answer is loosely typed, as on Products
    : [];

  return (
    <ListToolbar
      {...list.toolbar}
      search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
      filters={
        <>
          <FilterGroup label={tc('filterBy.category')} testId="inventory-category-filter">
            <Select
              className="w-full"
              value={list.get('category')}
              onChange={(id) => list.set('category', id || null)}
              clearable
              placeholder={tph('allCategories')}
              searchPlaceholder={tph('searchCategories')}
              options={categoryList.map((cat) => namedOption(cat, locale))}
            />
          </FilterGroup>
          <FilterGroup label={tc('filterBy.stock')}>
            <FilterChoices
              label={tc('filterBy.stock')}
              testId="inventory-stock-filter"
              value={list.get('stock')}
              onChange={(v) => list.set('stock', v)}
              options={[
                { value: '', label: tc('any') },
                { value: 'available', label: t('filterAvailable') },
                { value: 'low', label: t('filterLow') },
                { value: 'out', label: t('filterOut') },
              ]}
            />
          </FilterGroup>
          <FilterGroup label={tc('filterBy.samples')}>
            <FilterChoices
              label={tc('filterBy.samples')}
              testId="inventory-samples-filter"
              value={list.get('samples')}
              onChange={(v) => list.set('samples', v)}
              options={[
                { value: '', label: tc('any') },
                { value: 'with', label: t('filterSamplesWith') },
              ]}
            />
          </FilterGroup>
        </>
      }
    />
  );
}
