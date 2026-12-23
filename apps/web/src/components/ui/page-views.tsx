'use client';

import { createContext, useContext, useEffect, useRef, type ComponentType, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import type { IconComponent } from '@/components/ui/icons';
import { SideTabs, TabBar } from '@/components/ui/tab-bar';
import { PAGE_VIEWS, viewOf, viewPath, type ViewPage, type ViewSlug } from '@/lib/page-views';

/** The switch between the views and the panel it opens, for a view that places them itself. */
const ViewTabsContext = createContext<{ tabs: ReactNode; labelledBy: string } | null>(null);

/**
 * The page's switch, where the view wants it: under its own title rather than
 * above it (Suppliers, owner 2026-12-24). Nothing when the view is on its own.
 */
export function ViewTabs() {
  return useContext(ViewTabsContext)?.tabs ?? null;
}

/** What the switch opens: everything in the view below it. */
export function ViewPanel({ className, children }: { className?: string; children: ReactNode }) {
  const labelledBy = useContext(ViewTabsContext)?.labelledBy;
  return (
    <div className={className} {...(labelledBy && { role: 'tabpanel', 'aria-labelledby': labelledBy })}>
      {children}
    </div>
  );
}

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
  underTitle,
}: {
  page: P;
  views: Record<ViewSlug<P>, ComponentType>;
  /** Each view's icon, when the tabs are a menu down the side instead of a row. */
  side?: Record<ViewSlug<P>, IconComponent>;
  /** Each view draws the switch itself, with `ViewTabs`, under its title. */
  underTitle?: boolean;
}) {
  const t = useTranslations('nav');
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const view = viewOf(page, searchParams.get('view'));
  const View: ComponentType = views[view];
  const defs = PAGE_VIEWS[page];

  // A switch inside the view goes with the view it leaves. Whoever pressed it
  // with the keyboard is put back on it, or the arrow keys would work once.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    document.getElementById(`tab-${view}`)?.focus();
  }, [view]);

  const show = (next: ViewSlug<P>) => {
    if (next === view) return;
    refocus.current = Boolean(underTitle && document.activeElement?.closest('[role="tablist"]'));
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

  const tabs = (
    <TabBar
      label={t(defs[0].navKey)}
      value={view}
      onChange={show}
      tabs={defs.map((d) => ({ key: d.slug as ViewSlug<P>, label: t(d.navKey) }))}
      // Under a title on a phone it is the width of the list below it, in equal parts.
      className={underTitle ? 'max-sm:w-full max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1' : undefined}
    />
  );

  if (underTitle) {
    return (
      <ViewTabsContext.Provider value={{ tabs, labelledBy: `tab-${view}` }}>
        <View />
      </ViewTabsContext.Provider>
    );
  }

  return (
    <div className="space-y-6">
      <div data-cockpit="tabs">{tabs}</div>
      <div role="tabpanel" aria-labelledby={`tab-${view}`}>
        <View />
      </div>
    </div>
  );
}
