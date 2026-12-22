'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Skeleton, SkeletonRegion, repeat } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { localName } from '@/lib/localized-name';
import { SwitchTrack } from './cms-field';

export type StoreCategory = {
  id: string;
  name: string;
  nameAr: string | null;
  shownInShop: boolean;
  /** Its products the shop really lists. */
  listedProducts: number;
};

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2';

/**
 * Which categories the shop offers (BUSINESS_LOGIC §24, owner 2026-12-22): each
 * comes by itself with its first listed product, unless it is switched off.
 */
export function StoreCategories() {
  const t = useTranslations('website.categories');
  const locale = useLocale();
  const qc = useQueryClient();
  const apiError = useApiError();
  const categories = useQuery({
    queryKey: ['website', 'categories'],
    queryFn: async () => (await api.get('/website/categories')).data.data as StoreCategory[],
  });
  const update = useMutation({
    mutationFn: ({ id, shownInShop }: { id: string; shownInShop: boolean }) =>
      api.patch(`/website/categories/${id}`, { shownInShop }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['website', 'categories'] }),
        qc.invalidateQueries({ queryKey: ['website', 'banner-targets'] }),
      ]);
      toast.success(t('saved'));
    },
    onError: (err) => toast.error(apiError(err, t('saveFailed'))),
  });
  if (categories.data?.length === 0) return null;

  const status = (c: StoreCategory) =>
    !c.shownInShop ? t('off') : c.listedProducts ? t('live', { count: c.listedProducts }) : t('waiting');

  return (
    <section aria-labelledby="store-categories" className="rounded-[10px] border border-border bg-card p-4">
      <h2 id="store-categories" className="text-base font-bold text-card-foreground">{t('title')}</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{t('hint')}</p>
      {categories.isLoading ? (
        <SkeletonRegion testId="store-categories-skeleton" className={GRID}>
          {repeat(6, (i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
        </SkeletonRegion>
      ) : categories.isError ? (
        <p role="alert" className="text-sm">
          {t('loadError')}
          <button type="button" className="ms-3 min-h-11 cursor-pointer font-bold text-primary" onClick={() => void categories.refetch()}>{t('retry')}</button>
        </p>
      ) : (
        <div className={GRID}>
          {(categories.data ?? []).map((c) => {
            const name = localName(c, locale);
            return (
              <button
                key={c.id}
                type="button"
                role="switch"
                aria-checked={c.shownInShop}
                aria-label={t('showOne', { name })}
                data-testid="store-category"
                disabled={update.isPending && update.variables.id === c.id}
                onClick={() => update.mutate({ id: c.id, shownInShop: !c.shownInShop })}
                className="flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-start hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-card-foreground" title={name}>{name}</span>
                  <span className={cn('block text-xs', !c.shownInShop ? 'text-muted-foreground' : c.listedProducts ? 'text-success' : 'text-warning')}>{status(c)}</span>
                </span>
                <SwitchTrack on={c.shownInShop} />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
