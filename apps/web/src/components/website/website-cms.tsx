'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ShopSettings } from '@/shared-contract/shop';
import { TabBar } from '@/components/ui/tab-bar';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import type { ShopSettingsDraft } from '@/lib/shop-settings-form';
import { CatalogPublisher } from './catalog-publisher';
import { SITE_SETTINGS_KEY, SiteSettingsForm, type SiteSettings } from './site-settings-form';
import { SHOP_SETTINGS_KEY, ShopSettingsForm } from './shop-settings-form';

const TABS = ['catalog', 'settings', 'shop'] as const;
type TabKey = (typeof TABS)[number];

function FormSkeleton() {
  return (
    <div data-testid="website-form-skeleton" className="space-y-4 rounded-[10px] border border-border bg-card p-6">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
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
  const router = useRouter();
  const pathname = usePathname();
  const asked = searchParams.get('tab');
  const tab: TabKey = TABS.includes(asked as TabKey) ? (asked as TabKey) : 'catalog';
  const setTab = (next: TabKey) => {
    const qs = new URLSearchParams(searchParams.toString());
    if (next === 'catalog') qs.delete('tab');
    else qs.set('tab', next);
    const s = qs.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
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

      {tab === 'catalog' && <CatalogPublisher />}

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
          <FormSkeleton />
        ))}
    </div>
  );
}
