'use client';

import { useTranslations, useLocale } from 'next-intl';
import { Link, usePathname } from '../../i18n/navigation';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { useDrawnRole } from '../../lib/can';
import { ToastProvider, ToastBridge } from '../ui/toast';
import { NotificationBell } from './notification-bell';
import { AccountMenu } from './account-menu';
import {
  ArrowLeftRight,
  BadgePercent,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  CreditCard,
  Globe,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Route,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  Tag,
  Truck,
  Users,
  X,
  type IconComponent,
} from '@/components/ui/icons';

import { PhoneBar } from './phone-bar';
import { ThemeToggle } from './theme-toggle';
import { useTheme } from '../../lib/theme-context';
import { AssistantChat, AssistantChatBarButton } from '@/components/assistant/assistant-chat';
import { ENABLED_FEATURES } from '../../lib/features';
import {
  NAV_GROUPS,
  isActiveHref,
  navForRole,
  phoneBarItems,
  systemForRole,
  type NavItem,
} from './nav-model';
import { BRAND_NAME, BrandMark } from './brand-mark';
import { isStandalone } from '@/lib/push';
import { useShopNeedsActionCount } from '@/components/online-orders/use-shop-counts';


/** The icon for each nav key. What the menu holds, and who sees it, lives in
 *  `nav-model.ts`; only the drawing is decided here. */
const NAV_ICONS: Record<string, IconComponent> = {
  dashboard: LayoutDashboard,
  analytics: BarChart3,
  cycles: Route,
  purchases: ShoppingCart,
  shipments: Truck,
  // A distinct icon from Shipments: the two shared Truck and were hard to
  // tell apart at a glance.
  providers: Building2,
  products: Package,
  categories: Tag,
  inventory: Boxes,
  website: Globe,
  requests: Store,
  sales: BadgePercent,
  onlineOrders: ShoppingBag,
  customers: Users,
  payments: CreditCard,
  ledger: BookOpen,
  partners: Handshake,
  settlements: Scale,
  notifications: Bell,
  auditLogs: ShieldCheck,
  fxRates: ArrowLeftRight,
  settings: Settings,
};

/** A setting in the phone's menu sheet: language, light or dark. */
const PHONE_SETTING =
  'flex min-h-[50px] cursor-pointer items-center gap-2.5 rounded-[14px] border border-night-line bg-[var(--phone-dock)] px-3.5 text-start text-sm font-semibold text-night-soft active:bg-night-tile';

function NavLink({
  item,
  label,
  active,
  onNavigate,
  badge,
  badgeLabel,
}: {
  item: NavItem;
  label: string;
  active: boolean;
  onNavigate: () => void;
  /** A count waiting on the office (Online orders: proofs to check, calls to make). Nothing at zero. */
  badge?: number;
  badgeLabel?: string;
}) {
  const Icon = NAV_ICONS[item.key] ?? Package;
  return (
    // Link, not <a>. A plain anchor made every tab click a full document
    // navigation: the bundle re-parsed, React remounted, and the query cache
    // went with it — so every page refetched from scratch and the sidebar,
    // being a new DOM node each time, lost its scroll position.
    //
    // This Link comes from the i18n navigation module and adds the locale
    // itself, so the href must NOT carry it or it lands on /en/en/....
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`
        flex items-center gap-3 rounded-[6px] px-3 py-2.5 text-sm font-semibold
        max-md:min-h-[82px] max-md:min-w-0 max-md:flex-col max-md:items-start max-md:justify-between max-md:gap-1.5
        max-md:rounded-[14px] max-md:p-3 max-md:text-[13px] max-md:leading-tight relative
        ${active
          ? 'bg-[#D8222C] text-white shadow-xs'
          : 'text-[#CCD0D9] hover:bg-white/10 hover:text-white max-md:bg-night-tile'}
      `}
    >
      <Icon className={`h-[18px] w-[18px] flex-shrink-0 ${active ? 'text-white' : 'text-[#9BA3B4]'}`} />
      <span>{label}</span>
      {badge ? (
        <span
          data-testid={`nav-badge-${item.key}`}
          aria-label={badgeLabel}
          className={`ms-auto min-w-5 max-md:absolute max-md:end-2.5 max-md:top-2.5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 tabular-nums ${
            active ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground'
          }`}
        >
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

export function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations('nav');
  const locale = useLocale();
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  // On a phone the page's title slides under the sheet; the header then says
  // where you are. Read off the page's own h1, so it names a record too.
  const [scrolled, setScrolled] = useState({ path: '', text: '' });
  const mainRef = useRef<HTMLElement>(null);
  const onPageScroll = () => {
    const main = mainRef.current;
    if (!main) return;
    main.style.setProperty('--cluster-fade', String(Math.max(0, 1 - main.scrollTop / 170)));
    const h1 = main.scrollTop > 48 ? main.querySelector('h1') : null;
    // The dashboard's h1 is a greeting, too long for the header: it names itself.
    setScrolled({ path: pathname, text: h1?.dataset.shortTitle ?? h1?.textContent?.trim() ?? '' });
  };
  // One reading of the role for every surface, so the sidebar, the phone menu and the
  // phone bar cannot disagree about what this person may open.
  const drawnRole = useDrawnRole();
  const groups = navForRole(drawnRole, NAV_GROUPS, ENABLED_FEATURES);
  const systemItems = systemForRole(drawnRole);
  const barItems = phoneBarItems(drawnRole, NAV_GROUPS, ENABLED_FEATURES);
  // Another page's title is never carried onto this one.
  const scrolledTitle = scrolled.path === pathname ? scrolled.text : '';
  const isLoginPage = pathname.includes('/login');
  const shopNeedsAction = useShopNeedsActionCount(
    !isLoginPage && !isLoading && Boolean(user) && groups.some((g) => g.items.some((i) => i.key === 'onlineOrders')),
  );

  useEffect(() => {
    if (!isLoading && !user && !isLoginPage) {
      // Deliberately the plain Next router with an explicit prefix. The
      // locale-aware one infers the locale (from a cookie that may be stale or
      // absent) and sent signed-out Arabic users to the English login page.
      // Naming the path removes the inference entirely.
      //
      // replace, not push: the page they could not see should not sit in
      // history for the back button to return to.
      router.replace(`/${locale}/login`);
    }
  }, [user, isLoading, router, isLoginPage, locale]);

  // The installed app opens on the worker's splash, so it needs the worker whether or
  // not this person takes alerts. A browser tab has its own loading bar and gets none.
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !isStandalone()) return;
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, []);

  const switchLocale = (newLocale: string) => {
    // next-intl reads NEXT_LOCALE. Writing `locale` meant the choice was never
    // persisted: switching language only worked because of the hard navigation
    // below, and any later redirect fell back to the default locale.
    document.cookie = `NEXT_LOCALE=${newLocale};path=/;max-age=31536000;samesite=lax`;
    window.location.href = `/${newLocale}${pathname}`;
  };

  // Login page renders without chrome
  if (isLoginPage) {
    return (
      <ToastProvider>
        <ToastBridge />
        {children}
      </ToastProvider>
    );
  }

  // Signed out on a protected page: the redirect above is on its way. Draw
  // nothing meanwhile — not the chrome, not the page — so a tab brought back
  // by the back button after sign-out shows no one's screens.
  if (!isLoading && !user) return null;

  return (
    <ToastProvider>
      <ToastBridge />
      <div data-app-frame className="relative flex h-dvh overflow-hidden bg-background text-foreground" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      {sidebarOpen && (
        <div data-print-hide data-testid="drawer-scrim" className="fixed inset-x-0 bottom-0 top-0 md:top-16 bg-black/50 z-[45] lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Apex Obsidian Sidebar (--apex-sidebar) — never on paper (globals.css, print). */}
      <aside data-print-hide className={`
        fixed lg:static inset-y-0 ${locale === 'ar' ? 'right-0' : 'left-0'}
        w-[232px] bg-[var(--apex-sidebar)] text-white border-e border-white/10 z-50
        max-md:inset-x-0 max-md:top-auto max-md:w-full max-md:rounded-t-[24px] max-md:border-0 max-md:bg-[var(--phone-dock)]
        transform transition-transform duration-200 ease-in-out
        ${sidebarOpen
          ? 'translate-x-0 translate-y-0'
          : `max-md:translate-y-full ${locale === 'ar' ? 'md:translate-x-full lg:translate-x-0' : 'md:-translate-x-full lg:translate-x-0'}`}
      `}>
        <div className="flex items-center justify-between h-[69px] px-4 border-b border-white/10">
          <Link href="/dashboard" className="flex items-center gap-2 text-white">
            <BrandMark size={28} showWordmark />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={t('closeMenu')}
            className="lg:hidden -me-2 flex h-11 w-11 cursor-pointer items-center justify-center text-white/60 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="scrollbar-clean flex h-[calc(100dvh-69px)] flex-col overflow-y-auto overscroll-contain p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] max-md:grid max-md:h-auto max-md:max-h-[calc(88dvh-69px)] max-md:grid-cols-3 max-md:gap-2">
          {groups.map((group) => (
            <div key={group.key} className="mb-4 max-md:contents">
              <p className="max-md:sr-only px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-white/45">
                {t(`groups.${group.key}` as any)}
              </p>
              <div className="max-md:contents md:space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.key}
                    item={item}
                    label={t(item.key as any)}
                    active={isActiveHref(pathname, item.href)}
                    onNavigate={() => setSidebarOpen(false)}
                    badge={item.key === 'onlineOrders' ? shopNeedsAction : undefined}
                    badgeLabel={t('needsAction', { count: shopNeedsAction })}
                  />
                ))}
              </div>
            </div>
          ))}

          <div className="mt-auto border-t border-white/15 pt-3 max-md:contents">
            <div className="max-md:contents md:space-y-0.5">
              {systemItems.map((item) => (
                <NavLink
                  key={item.key}
                  item={item}
                  label={t(item.key as any)}
                  active={isActiveHref(pathname, item.href)}
                  onNavigate={() => setSidebarOpen(false)}
                />
              ))}
            </div>
            {/* The header has no room for these two on a phone. */}
            <div className="col-span-3 mt-1 grid grid-cols-2 gap-2 md:hidden">
              <button
                type="button"
                data-testid="drawer-language"
                onClick={() => switchLocale(locale === 'ar' ? 'en' : 'ar')}
                className={PHONE_SETTING}
              >
                <Globe aria-hidden="true" className="size-5 text-night-muted" />
                {locale === 'ar' ? 'English' : 'العربية'}
              </button>
              <button type="button" data-testid="drawer-theme" onClick={toggleTheme} className={PHONE_SETTING}>
                {theme === 'dark' ? (
                  <Sun aria-hidden="true" className="size-5 text-night-muted" />
                ) : (
                  <Moon aria-hidden="true" className="size-5 text-night-muted" />
                )}
                {theme === 'dark' ? t('lightMode') : t('darkMode')}
              </button>
            </div>
            <button
              type="button"
              data-testid="drawer-logout"
              disabled={signingOut}
              onClick={() => {
                if (signingOut) return;
                setSigningOut(true);
                void logout();
              }}
              className="lg:hidden col-span-3 mt-1 flex w-full cursor-pointer items-center gap-3 rounded-[6px] px-3 py-2.5 text-start text-sm font-semibold text-[#CCD0D9] hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-70"
            >
              <LogOut aria-hidden="true" className="h-[18px] w-[18px] flex-shrink-0 rtl:-scale-x-100" />
              <span>{t('logout')}</span>
            </button>
          </div>
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Apex Top bar (69px) */}
        <header data-print-hide data-cockpit="header" className="h-[69px] shrink-0 bg-card border-b border-border flex items-center justify-between px-4 lg:px-7 max-md:h-[calc(56px+env(safe-area-inset-top,0px))] max-md:border-0 max-md:ps-2 max-md:pe-3 max-md:pt-[env(safe-area-inset-top,0px)]">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            data-testid="open-menu"
            aria-label={t('openMenu')}
            className="flex lg:hidden h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-foreground md:-ms-2 md:h-10 md:w-10 md:border md:border-border md:bg-card md:text-muted-foreground md:hover:text-foreground"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link
            href="/dashboard"
            data-testid="topbar-brand"
            // Its own layer: iOS left a sliver of the slanted mark behind when the
            // page's title took its place.
            className={`flex items-center gap-2 text-foreground transform-gpu lg:hidden ${scrolledTitle ? 'max-md:hidden' : ''}`}
          >
            <BrandMark size={24} showWordmark />
          </Link>
          {scrolledTitle && (
            <span
              data-testid="phone-page-title"
              aria-hidden="true"
              className="apex-heading min-w-0 truncate text-xl font-extrabold text-foreground md:hidden"
            >
              {scrolledTitle}
            </span>
          )}

          <span className="hidden lg:inline-flex items-center gap-2 text-sm font-bold text-foreground">
            {locale === 'ar' ? 'مكتب الشركاء' : 'Partner office'}
          </span>

          {/* On a phone the bar also holds the chat's button: tighter gaps and
              no chevron on the language switch keep the row inside 390px. */}
          <div className="ms-auto flex items-center gap-1.5 sm:gap-2.5">
            {/* Language Switcher */}
            <div className="relative max-md:hidden">
              <button
                type="button"
                onClick={() => setLangOpen(!langOpen)}
                className="flex items-center gap-1.5 px-2 py-2 text-sm font-bold text-foreground hover:bg-muted rounded-[6px] sm:px-3"
              >
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span>{locale === 'ar' ? 'English' : 'العربية'}</span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
              </button>
              {langOpen && (
                <div className="absolute end-0 mt-1 w-36 bg-popover border border-border rounded-[6px] shadow-lg z-50">
                  <button
                    type="button"
                    onClick={() => { switchLocale('en'); setLangOpen(false); }}
                    className={`w-full text-start px-4 py-2 text-sm hover:bg-muted ${locale === 'en' ? 'text-primary font-bold' : 'text-foreground'}`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => { switchLocale('ar'); setLangOpen(false); }}
                    className={`w-full text-start px-4 py-2 text-sm hover:bg-muted ${locale === 'ar' ? 'text-primary font-bold' : 'text-foreground'}`}
                  >
                    العربية
                  </button>
                </div>
              )}
            </div>

            {/* The office chat's opener on a phone; from md up it floats. */}
            <AssistantChatBarButton />

            {/* Apex Light/Dark Theme Toggle */}
            <div className="max-md:hidden">
              <ThemeToggle />
            </div>

            <NotificationBell />

            <AccountMenu />
          </div>
        </header>

        {/* Page content. On a phone the page is a sheet with rounded shoulders
            over the header's dark (globals.css, "Phone layout"), padded by the
            dock's height so its last row can always be scrolled clear. From md
            up the padding clears the floating chat button. */}
        <main
          ref={mainRef}
          onScroll={onPageScroll}
          className="scrollbar-clean relative flex-1 overflow-y-auto md:px-6 md:pt-6 md:pb-20"
        >
          <div data-phone-page className="md:contents">
            {children}
          </div>
        </main>
      </div>

      {/* The office chat, on every page (owner 2026-10-25). */}
      <AssistantChat />

      <PhoneBar
        items={barItems}
        icons={NAV_ICONS}
        pathname={pathname}
        role={drawnRole}
      />
    </div>
    </ToastProvider>
  );
}
