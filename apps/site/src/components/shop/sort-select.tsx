'use client';

import type { ShopProductSort } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useCatalogueSearch } from '@/components/layout/header-search';
import { Select } from '@/components/ui/select';

const SORTS: ShopProductSort[] = ['featured', 'newest', 'price_asc', 'price_desc'];

export function SortSelect({ value }: { value: ShopProductSort }) {
  const t = useTranslations('products');
  const { value: search, navigate } = useCatalogueSearch();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="sort" className="text-sm font-bold whitespace-nowrap text-mut">
        {t('sortLabel')}
      </label>
      <Select
        id="sort"
        className="catalogue-sort"
        value={value}
        onValueChange={(sort) => navigate(search, sort)}
        options={SORTS.map((s) => ({ value: s, label: t(`sort_${s}`) }))}
      />
    </div>
  );
}
