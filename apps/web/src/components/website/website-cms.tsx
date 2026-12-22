'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ShopSettings } from '@/shared-contract/shop';
import { TabBar } from '@/components/ui/tab-bar';
import { Skeleton, SkeletonText, SkeletonRegion, repeat } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import type { ShopSettingsDraft } from '@/lib/shop-settings-form';
import { CatalogPublisher } from './catalog-publisher';
import { StoreCategories } from './store-categories';
import { SITE_FIELDS, SITE_SETTINGS_KEY, SiteSettingsForm, type SiteSettings } from './site-settings-form';
import { SHOP_SETTINGS_KEY, ShopSettingsForm } from './shop-settings-form';

const TABS = ['catalog', 'settings', 'shop'] as const;
type TabKey = (typeof TABS)[number];

function FormSkeleton({ shop = false }: { shop?: boolean }) {
  const panel = 'rounded-[10px] border border-border bg-card p-4 sm:p-6';
  return shop ? (
    <SkeletonRegion testId="website-form-skeleton" className="space-y-6">
      <div className={panel + ' space-y-4'}>
        <SkeletonText size="lg" className="w-44" />
        <SkeletonText className="w-3/4" />
        <div className="grid gap-4 lg:grid-cols-2">
          {repeat(2, (i) => (
            <div key={i} className="space-y-3 rounded-xl border border-border p-3">
              <SkeletonText className="w-24" />
              <Skeleton className="aspect-[2.1] w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-1/2" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      </div>
      {repeat(4, (i) => (
        <div key={i} className={panel + ' space-y-4'}>
          <SkeletonText size="lg" className="w-36" />
          {i === 0 ? <SkeletonText className="w-48" /> : (
            <div className="grid gap-4 md:grid-cols-2">
              {repeat(i === 1 ? 3 : 2, (j) => (
                <div key={j} className={j === 2 ? 'md:col-span-2' : ''}>
                  <SkeletonText className="w-28" /><Skeleton className="mt-1 h-10 w-full" />
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </SkeletonRegion>
  ) : (
    <SkeletonRegion testId="website-form-skeleton" className={panel + ' grid gap-6 md:grid-cols-2'}>
      {SITE_FIELDS.map((column, i) => (
        <div key={i} className="space-y-4">
          <SkeletonText size="lg" className="w-28" />
          {column.map((field) => (
            <div key={field.key}>
              <SkeletonText className="w-28" /><Skeleton className={field.long ? 'mt-1 h-24' : 'mt-1 h-10'} />
            </div>
          ))}
        </div>
      ))}
      <div className="flex justify-between border-t border-border pt-4 md:col-span-2">
        <SkeletonText className="w-32" /><Skeleton className="h-10 w-24" />
      </div>
    </SkeletonRegion>
  );
}

/**
 * The Website CMS (owner 2026-12-17: "this website is a b2c shop"): the products
 * the shop shows, its brand and hero, and its shop settings. The B2B showcase's
 * inquiries list and wholesale-price controls are no longer drawn; their API
 * stays until it is removed on its own.
 *
 * Both forms' drafts live here, above the tabs, so switching tab and coming
 * back finds the edits where they were (CLAUDE.md §0, the second visit).
 */
export function WebsiteCms() {
  const t = useTranslations('website');
  const tss = useTranslations('shopSettings');
  const apiError = useApiError();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const asked = searchParams.get('tab');
  const tab: TabKey = TABS.includes(asked as TabKey) ? (asked as TabKey) : 'catalog';
  const setTab = (next: TabKey) => {
    const qs = new URLSearchParams(searchParams.toString());
    if (next === 'catalog') qs.delete('tab');
    else qs.set('tab', next);
    const s = qs.toString();
    // Only the address changes, so there is no server to wait for (owner 2026-12-23).
    window.history.replaceState(null, '', s ? `${pathname}?${s}` : pathname);
  };

  const [siteDraft, setSiteDraft] = useState<SiteSettings | null>(null);
  const [shopDraft, setShopDraft] = useState<ShopSettingsDraft | null>(null);

  const site = useQuery({
    queryKey: SITE_SETTINGS_KEY,
    queryFn: async () => (await api.get('/website/settings')).data.data as SiteSettings,
    enabled: tab === 'settings',
  });
  const shop = useQuery({
    queryKey: SHOP_SETTINGS_KEY,
    queryFn: async () => (await api.get('/website/shop-settings')).data.data as ShopSettings,
    enabled: tab === 'shop',
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <TabBar
        label={t('tabsLabel')}
        value={tab}
        onChange={setTab}
        tabs={TABS.map((k) => ({ key: k, label: t(`tabs.${k}`) }))}
      />

      {tab === 'catalog' && (
        <div className="space-y-4">
          <StoreCategories />
          <CatalogPublisher />
        </div>
      )}

      {tab === 'settings' &&
        (site.data ? (
          <SiteSettingsForm saved={site.data} draft={siteDraft} onDraft={setSiteDraft} />
        ) : site.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {apiError(site.error, t('site.saveFailed'))}
          </p>
        ) : (
          <FormSkeleton />
        ))}

      {tab === 'shop' &&
        (shop.data ? (
          <ShopSettingsForm saved={shop.data} draft={shopDraft} onDraft={setShopDraft} />
        ) : shop.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {apiError(shop.error, tss('loadFailed'))}
          </p>
        ) : (
          <FormSkeleton shop />
        ))}
    </div>
  );
}
