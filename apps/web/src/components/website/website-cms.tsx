'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ShopSettings } from '@/shared-contract/shop';
import { TabBar } from '@/components/ui/tab-bar';
import { Skeleton, SkeletonText, SkeletonRegion } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import type { ShopSettingsDraft } from '@/lib/shop-settings-form';
import { CatalogPublisher } from './catalog-publisher';
import { StoreCategories } from './store-categories';
import { SITE_FIELDS, SITE_SECTIONS, SITE_SETTINGS_KEY, SiteSettingsForm, type SiteSettings } from './site-settings-form';
import { SHOP_SECTIONS, SHOP_SETTINGS_KEY, ShopSettingsForm } from './shop-settings-form';

const TABS = ['catalog', 'settings', 'shop'] as const;
type TabKey = (typeof TABS)[number];

/** Either form before its settings arrive, traced: the list of sections, the first one open, and the Save bar. */
function FormSkeleton({ shop = false }: { shop?: boolean }) {
  return (
    <SkeletonRegion testId="website-form-skeleton" className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
      <Skeleton className="h-[38px] w-full rounded-lg lg:hidden" />
      <div className="hidden space-y-1 rounded-xl border border-border bg-card p-2 lg:block lg:w-60 lg:shrink-0">
        {(shop ? SHOP_SECTIONS : SITE_SECTIONS).map((key) => (
          <div key={key} className="flex h-12 items-center gap-3 px-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <SkeletonText className="w-28" />
          </div>
        ))}
      </div>
      <div className="min-w-0 flex-1 space-y-4">
        <div className="space-y-4 rounded-[10px] border border-border bg-card p-4 sm:p-6">
          <SkeletonText size="lg" className="w-40" />
          {shop ? (
            <SkeletonText className="w-56 max-w-full" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {SITE_FIELDS.brand.map((f) => (
                <div key={f.key}>
                  <SkeletonText className="w-28" /><Skeleton className="mt-1 h-10 w-full" />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end rounded-[10px] border border-border bg-card px-4 py-3">
          <Skeleton className="h-10 w-36" />
        </div>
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
  // The section open in each form, kept while the other tab is up; the open one is in the address too.
  const [sections, setSections] = useState<Partial<Record<TabKey, string>>>(() => ({ [tab]: searchParams.get('section') ?? undefined }));
  const goTo = (next: TabKey, section: string | undefined) => {
    // As the bar has it now: a search sent by this very click is not in `searchParams` yet.
    const qs = new URLSearchParams(window.location.search);
    if (next === 'catalog') qs.delete('tab');
    else qs.set('tab', next);
    if (section) qs.set('section', section);
    else qs.delete('section');
    const s = qs.toString();
    // Only the address changes, so there is no server to wait for (owner 2026-12-23).
    window.history.replaceState(null, '', s ? `${pathname}?${s}` : pathname);
  };
  const setTab = (next: TabKey) => goTo(next, sections[next]);
  const setSection = (of: TabKey) => (section: string) => {
    setSections((now) => ({ ...now, [of]: section }));
    // A save refused after the reader left for another tab must not pull them back.
    if (new URLSearchParams(window.location.search).get('tab') === of) goTo(of, section);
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
          <SiteSettingsForm saved={site.data} draft={siteDraft} onDraft={setSiteDraft} section={sections.settings} onSection={setSection('settings')} />
        ) : site.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {apiError(site.error, t('site.saveFailed'))}
          </p>
        ) : (
          <FormSkeleton />
        ))}

      {tab === 'shop' &&
        (shop.data ? (
          <ShopSettingsForm saved={shop.data} draft={shopDraft} onDraft={setShopDraft} section={sections.shop} onSection={setSection('shop')} />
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
