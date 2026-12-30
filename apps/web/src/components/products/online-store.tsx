'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ListPrice } from '@/lib/list-price';
import { formatNumber } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { MoneyInput } from '../ui/money-input';
import { Skeleton, SkeletonRegion } from '../ui/skeleton';
import { CMS_INPUT, CmsField, SwitchTrack } from '../website/cms-field';
import type { CmsProduct } from '../website/catalog-publisher';
import { ProfitPerPiece } from './average-cost';
import { DefaultPriceHint } from './default-price-hint';

/** The API's rule for an address (SLUG_INVALID): lowercase words joined by single hyphens, at most 80. */
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** The API's most (KEEP_BACK_INVALID). */
const MOST_KEPT = 100_000;

interface Draft {
  published: boolean;
  featured: boolean;
  price: string;
  old: string;
  kept: string;
  slug: string;
}
type Problem = 'needsPrice' | 'notLower' | 'keptInvalid' | 'slugInvalid';

const plain = (amount: string | null) => (amount ? String(Number(amount)) : '');

/**
 * A product's place in the online store (§24): the only screen that changes it (owner 2026-12-29). Only what was typed
 * is held here; the rest is read from the product, so nothing untouched is ever sent back older than it is.
 */
export function useOnlineStore({ productId, sku, enabled }: { productId?: string; sku?: string; enabled: boolean }) {
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const query = useQuery({
    queryKey: ['website', 'products', 'one', productId],
    queryFn: async () => {
      const rows = (await api.get('/website/products', { params: { search: sku } })).data.data as CmsProduct[];
      // A discontinued product is not the store's to show.
      return rows.find((p) => p.id === productId) ?? null;
    },
    enabled: enabled && !!productId && !!sku,
  });
  const row = query.data ?? null;
  const saved: Draft = {
    published: !!row?.publishedOnWebsite,
    featured: !!row?.websiteFeatured,
    price: plain(row?.storePriceEgp ?? null),
    old: plain(row?.oldPriceEgp ?? null),
    kept: String(row?.websiteKeepBack ?? 0),
    slug: row?.slug ?? '',
  };
  const typed = { ...saved, ...edits };
  const values: Draft = { ...typed, kept: typed.kept.trim(), slug: typed.slug.trim().toLowerCase() };
  const pricesChanged = values.price !== saved.price || values.old !== saved.old;
  const settingsChanged =
    values.published !== saved.published || values.featured !== saved.featured ||
    values.kept !== saved.kept || values.slug !== saved.slug;

  const problems: Partial<Record<'price' | 'old' | 'kept' | 'slug', Problem>> = {};
  // An offer the price has since caught up with was fine when written: it never blocks saving something else.
  if (pricesChanged) {
    if (!(Number(values.price) > 0)) problems.price = 'needsPrice';
    else if (values.old && Number(values.old) <= Number(values.price)) problems.old = 'notLower';
  }
  if (!/^\d+$/.test(values.kept) || Number(values.kept) > MOST_KEPT) problems.kept = 'keptInvalid';
  if (values.slug !== saved.slug && (!SLUG_RE.test(values.slug) || values.slug.length > 80)) problems.slug = 'slugInvalid';

  return {
    row, values: typed, problems,
    loading: query.isLoading,
    failed: query.isError,
    retry: () => void query.refetch(),
    set: (change: Partial<Draft>) => setEdits((e) => ({ ...e, ...change })),
    valid: !row || Object.keys(problems).length === 0,
    /** Prices first, so a product never goes into the store at the price it had before. */
    save: async () => {
      if (!row) return;
      if (pricesChanged) {
        await api.put(`/website/products/${row.id}/offer`, { oldPriceEgp: values.old || null, priceEgp: values.price });
      }
      if (settingsChanged) {
        await api.put(`/website/products/${row.id}`, {
          publishedOnWebsite: values.published,
          websiteFeatured: values.featured,
          websiteSortOrder: row.websiteSortOrder,
          websiteBadgeEn: row.websiteBadgeEn,
          websiteBadgeAr: row.websiteBadgeAr,
          websitePriceVisibility: row.websitePriceVisibility,
          websiteGalleryUrls: row.websiteGalleryUrls,
          ...(values.kept !== saved.kept ? { websiteKeepBack: Number(values.kept) } : {}),
          ...(values.slug !== saved.slug ? { slug: values.slug } : {}),
        });
      }
    },
  };
}

export type OnlineStore = ReturnType<typeof useOnlineStore>;

export function OnlineStoreSection({ store, price }: { store: OnlineStore; price?: ListPrice | null }) {
  const t = useTranslations('productEditor.store');
  const { row, values, problems, set } = store;
  if (store.loading) {
    return (
      <SkeletonRegion className={cn(CARD, 'grid gap-4 sm:grid-cols-2')}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
      </SkeletonRegion>
    );
  }
  if (store.failed) {
    return (
      <div role="alert" className={cn(CARD, 'text-sm')}>
        {t('loadError')}
        <button type="button" className="ms-3 cursor-pointer font-bold text-primary" onClick={store.retry}>{t('retry')}</button>
      </div>
    );
  }
  if (!row) return null;

  const problem = (field: keyof typeof problems) => {
    const key = problems[field];
    return key ? t(key, { max: formatNumber(MOST_KEPT) }) : null;
  };
  const overtaken = !!row.oldPriceEgp && !row.onOffer && !problems.old && Number(values.old) <= Number(values.price) && !!values.old;
  // What it leaves the store, worked out as it is typed.
  const kept = problems.kept ? 0 : Number(values.kept);
  const canSell = Math.max(0, row.onShelf - kept);
  const locked = row.publishedOnWebsite && !!row.slug;
  const field = (id: string, invalid: boolean, describedBy?: string) => ({
    id, 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy,
  });

  return (
    <section data-testid="online-store" aria-labelledby="online-store-title" className={CARD}>
      <h2 id="online-store-title" className="mb-4 text-base font-bold">{t('title')}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Toggle label={t('show')} on={values.published} onChange={(published) => set({ published })} />
        <Toggle label={t('featured')} on={values.featured} onChange={(featured) => set({ featured })} />
        <CmsField label={t('price')} error={problem('price')} hint={
          <>
            {values.price === plain(row.storePriceEgp) && <DefaultPriceHint price={price} className="block" />}
            <ProfitPerPiece cost={row.averageCost} price={values.price} />
          </>
        }>
          {({ id, invalid, describedBy }) => (
            <Unit unit="EGP">
              <MoneyInput
                {...field(id, invalid, describedBy)} value={values.price} maxLength={12} placeholder={t('ph.price')}
                onChange={(v) => set({ price: v })} className={cn(INPUT, 'pe-14')}
              />
            </Unit>
          )}
        </CmsField>
        <CmsField label={t('old')} error={problem('old')} hint={overtaken ? <span className="font-semibold text-warning">{t('overtaken')}</span> : t('oldHint')}>
          {({ id, invalid, describedBy }) => (
            <Unit unit="EGP">
              <MoneyInput
                {...field(id, invalid, describedBy)} value={values.old} maxLength={12} placeholder={t('ph.old')}
                onChange={(v) => set({ old: v })} className={cn(INPUT, 'pe-14')}
              />
            </Unit>
          )}
        </CmsField>
        <CmsField
          label={t('kept')} error={problem('kept')}
          hint={canSell > 0 || row.onShelf === 0
            ? t('left', { shelf: formatNumber(row.onShelf), n: formatNumber(canSell) })
            : t('noneLeft', { shelf: formatNumber(row.onShelf) })}
        >
          {({ id, invalid, describedBy }) => (
            <Unit unit={t('units')}>
              <input
                {...field(id, invalid, describedBy)} value={values.kept} inputMode="numeric" autoComplete="off"
                placeholder={t('ph.kept')}
                onFocus={(e) => e.target.select()} onChange={(e) => set({ kept: e.target.value })}
                className={cn(INPUT, 'pe-16')}
              />
            </Unit>
          )}
        </CmsField>
        <CmsField label={t('address')} error={problem('slug')} hint={t(locked ? 'addressLocked' : 'addressHint')}>
          {({ id, invalid, describedBy }) => (
            <input
              {...field(id, invalid, describedBy)} value={values.slug} readOnly={locked} dir="ltr" autoComplete="off" spellCheck={false}
              placeholder={t('ph.address')}
              onChange={(e) => set({ slug: e.target.value })}
              className={cn(INPUT, 'font-mono read-only:bg-muted read-only:text-muted-foreground')}
            />
          )}
        </CmsField>
      </div>
    </section>
  );
}

/** White, as the fields of the form under it. */
const INPUT = cn(CMS_INPUT, 'bg-card');
const CARD = 'scroll-mt-4 rounded-2xl border border-border bg-card p-4 sm:p-6';

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-muted"
    >
      {label}
      <SwitchTrack on={on} />
    </button>
  );
}

function Unit({ unit, children }: { unit: string; children: ReactNode }) {
  return (
    <div className="relative">
      {children}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}
