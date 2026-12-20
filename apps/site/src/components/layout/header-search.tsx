'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Icon } from '@/components/ui/icons';
import { useRouter } from '@/i18n/navigation';

/** Search box: the header's on a desktop, the hero's big one on a phone. Both go to the catalogue. */
export function SearchBox({ variant }: { variant: 'header' | 'hero' | 'catalogue' }) {
  const t = useTranslations('nav');
  const router = useRouter();
  const params = useSearchParams();
  const paramSearch = variant !== 'hero' ? (params.get('search') ?? '') : '';

  return (
    <form
      role="search"
      className={variant === 'header' ? 'hd-search' : 'h-srch'}
      onSubmit={(e) => {
        e.preventDefault();
        const q = String(new FormData(e.currentTarget).get('search') ?? '').trim();
        router.push(q ? { pathname: '/products', query: { search: q } } : '/products');
      }}
    >
      <button type="submit" className="srch-btn" aria-label={t('search')}>
        <Icon name="search" weight="bold" />
      </button>
      <label className="sr-only" htmlFor={`search-${variant}`}>
        {t('search')}
      </label>
      <input
        key={variant !== 'hero' ? paramSearch : 'hero'}
        id={`search-${variant}`}
        name="search"
        type="search"
        enterKeyHint="search"
        maxLength={80}
        defaultValue={paramSearch}
        placeholder={t('searchPlaceholder')}
        autoComplete="off"
      />
    </form>
  );
}
