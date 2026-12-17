'use client';

import type { ShopProductSort } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/i18n/navigation';
import { Select } from '@/components/ui/select';

const SORTS: ShopProductSort[] = ['featured', 'newest', 'price_asc', 'price_desc'];

export function SortSelect({ value }: { value: ShopProductSort }) {
  const t = useTranslations('products');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="sort" className="text-sm font-bold whitespace-nowrap text-mut">
        {t('sortLabel')}
      </label>
      <Select
        id="sort"
        className="min-w-[190px]"
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams(params.toString());
          q.delete('page');
          if (e.target.value === 'featured') q.delete('sort');
          else q.set('sort', e.target.value);
          const s = q.toString();
          router.push(s ? `${pathname}?${s}` : pathname, { scroll: false });
        }}
        options={SORTS.map((s) => ({ value: s, label: t(`sort_${s}`) }))}
      />
    </div>
  );
}
