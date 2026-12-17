'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { Icon } from '@/components/ui/icons';

/** Search box: the header's on a desktop, the hero's big one on a phone. Both go to the catalogue. */
export function SearchBox({ variant }: { variant: 'header' | 'hero' }) {
  const t = useTranslations('nav');
  const router = useRouter();
  const params = useSearchParams();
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
      <Icon name="search" weight="bold" />
      <label className="sr-only" htmlFor={`search-${variant}`}>
        {t('search')}
      </label>
      <input
        id={`search-${variant}`}
        name="search"
        type="search"
        enterKeyHint="search"
        maxLength={80}
        defaultValue={variant === 'header' ? (params.get('search') ?? '') : ''}
        placeholder={t('searchPlaceholder')}
        autoComplete="off"
      />
    </form>
  );
}
