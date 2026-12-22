'use client';

import type { ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import type { IconComponent } from '@/components/ui/icons';
import { SideTabs, TabBar } from '@/components/ui/tab-bar';
import { PAGE_VIEWS, viewOf, viewPath, type ViewPage, type ViewSlug } from '@/lib/page-views';

/**
 * A page made of several views as tabs (lib/page-views.ts). The open tab lives
 * in the URL, so a refresh or the back button returns to it. Switching drops
 * the other view's parameters — a purchase's `?open=` means nothing on the
 * shipments tab — and does not move the page (`scroll: false`).
 *
 * Reads `useSearchParams`, so the page wraps it in a Suspense boundary or
 * `next build` fails on that page.
 */
export function PageViews<P extends ViewPage>({
  page,
  views,
  side,
}: {
  page: P;
  views: Record<ViewSlug<P>, ComponentType>;
  /** Each view's icon, when the tabs are a menu down the side instead of a row. */
  side?: Record<ViewSlug<P>, IconComponent>;
}) {
  const t = useTranslations('nav');
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const view = viewOf(page, searchParams.get('view'));
  const View: ComponentType = views[view];
  const defs = PAGE_VIEWS[page];

  const show = (next: ViewSlug<P>) => {
    if (next === view) return;
    // pathname carries the locale; viewPath's own page prefix is swapped for it.
    const query = viewPath(next).split('?')[1];
    // The views are all in this page already: only the address changes, so there is
    // no server to wait for (owner 2026-12-23). Next reads it back as the view.
    window.history.pushState(null, '', query ? `${pathname}?${query}` : pathname);
  };

  if (side) {
    return (
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
        <div data-cockpit="tabs" className="min-w-0 lg:sticky lg:top-0 lg:w-60 lg:shrink-0">
          <SideTabs
            label={t(defs[0].navKey)}
            value={view}
            onChange={show}
            tabs={defs.map((d) => {
              const key = d.slug as ViewSlug<P>;
              return { key, label: t(d.navKey), icon: side[key] };
            })}
          />
        </div>
        <div role="tabpanel" aria-labelledby={`tab-${view}`} className="min-w-0 flex-1">
          <View />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div data-cockpit="tabs">
      <TabBar
        label={t(defs[0].navKey)}
        value={view}
        onChange={show}
        tabs={defs.map((d) => ({ key: d.slug as ViewSlug<P>, label: t(d.navKey) }))}
      />
      </div>
      <div role="tabpanel" aria-labelledby={`tab-${view}`}>
        <View />
      </div>
    </div>
  );
}
