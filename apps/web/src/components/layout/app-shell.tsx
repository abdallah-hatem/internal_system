'use client';

import { useTranslations, useLocale } from 'next-intl';
import { Link, usePathname } from '../../i18n/navigation';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { useTheme } from '../../lib/theme-context';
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
  Factory,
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
  HandCoins,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  Tag,
  Truck,
  Users,
  X,
} from '@/components/ui/icons';

import { PhoneBar } from './phone-bar';
import { AssistantChat } from '@/components/assistant/assistant-chat';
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
import { useShopNeedsActionCount } from '@/components/online-orders/use-shop-counts';

type Icon = React.ComponentType<{ className?: string }>;

/** The icon for each nav key. What the menu holds, and who sees it, lives in
 *  `nav-model.ts`; only the drawing is decided here. */
const NAV_ICONS: Record<string, Icon> = {
  dashboard: LayoutDashboard,
  analytics: BarChart3,
  cycles: Route,
  purchases: ShoppingCart,
  suppliers: Factory,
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
  lenders: HandCoins,
  ledger: BookOpen,
  partners: Handshake,
  settlements: Scale,
  notifications: Bell,
  auditLogs: ShieldCheck,
  fxRates: ArrowLeftRight,
  settings: Settings,
};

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
        transition-colors duration-150
        ${active
          ? 'bg-[#D8222C] text-white shadow-xs'
          : 'text-[#CCD0D9] hover:bg-white/10 hover:text-white'}
      `}
    >
      <Icon className={`h-[18px] w-[18px] flex-shrink-0 ${active ? 'text-white' : 'text-[#9BA3B4]'}`} />
      <span>{label}</span>
      {badge ? (
        <span
          data-testid={`nav-badge-${item.key}`}
          aria-label={badgeLabel}
          className={`ms-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 tabular-nums ${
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
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [signingOut, setSigningOut] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  // One reading of the role for every surface, so the sidebar, "More" and the
  // phone bar cannot disagree about what this person may open.
  const drawnRole = useDrawnRole();
  const groups = navForRole(drawnRole, NAV_GROUPS, ENABLED_FEATURES);
  const systemItems = systemForRole(drawnRole);
  const barItems = phoneBarItems(drawnRole, NAV_GROUPS, ENABLED_FEATURES);
  const shopNeedsAction = useShopNeedsActionCount(groups.some((g) => g.items.some((i) => i.key === 'onlineOrders')));

  const isLoginPage = pathname.includes('/login');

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
        <div data-print-hide data-testid="drawer-scrim" className="fixed inset-x-0 bottom-0 top-16 bg-black/50 z-[45] lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Apex Obsidian Sidebar (#14161B) — never on paper (globals.css, print). */}
      <aside data-print-hide className={`
        fixed lg:static inset-y-0 ${locale === 'ar' ? 'right-0' : 'left-0'}
        w-[232px] bg-[#14161B] text-white border-e border-white/10 z-50
        transform transition-transform duration-200 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : locale === 'ar' ? 'translate-x-full lg:translate-x-0' : '-translate-x-full lg:translate-x-0'}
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

        <nav className="scrollbar-clean flex h-[calc(100dvh-69px)] flex-col overflow-y-auto overscroll-contain p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {groups.map((group) => (
            <div key={group.key} className="mb-4">
              <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-white/45">
                {t(`groups.${group.key}` as any)}
              </p>
              <div className="space-y-0.5">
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

          <div className="mt-auto border-t border-white/15 pt-3">
            <div className="space-y-0.5">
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
            <button
              type="button"
              data-testid="drawer-logout"
              disabled={signingOut}
              onClick={() => {
                if (signingOut) return;
                setSigningOut(true);
                void logout();
              }}
              className="lg:hidden mt-1 flex w-full cursor-pointer items-center gap-3 rounded-[6px] px-3 py-2.5 text-start text-sm font-semibold text-[#CCD0D9] hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-70"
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
        <header data-print-hide className="h-[69px] bg-card border-b border-border flex items-center justify-between px-4 lg:px-7">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label={t('openMenu')}
            className="hidden md:flex lg:hidden -ms-2 h-10 w-10 cursor-pointer items-center justify-center rounded-[6px] border border-border text-muted-foreground hover:text-foreground"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link
            href="/dashboard"
            data-testid="topbar-brand"
            className="flex items-center gap-2 text-foreground lg:hidden"
          >
            <BrandMark size={24} showWordmark />
          </Link>

          <span className="hidden lg:inline-flex items-center gap-2 text-sm font-bold text-foreground">
            {locale === 'ar' ? 'مكتب الشركاء' : 'Partner office'}
          </span>

          <div className="ms-auto flex items-center gap-2.5">
            {/* Language Switcher */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setLangOpen(!langOpen)}
                className="flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-foreground hover:bg-muted rounded-[6px]"
              >
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span>{locale === 'ar' ? 'English' : 'العربية'}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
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

            {/* Apex Light/Dark Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              className="flex h-[38px] w-[38px] cursor-pointer items-center justify-center rounded-[6px] border border-border bg-card text-foreground hover:bg-muted transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            <NotificationBell />

            <AccountMenu />
          </div>
        </header>

        {/* Page content */}
        {/* Below md the page is padded by the phone bar's height and the
            home-indicator inset, so the last row and a page's own buttons
            can always be scrolled clear of the bar. */}
        <main className="scrollbar-clean relative flex-1 overflow-y-auto px-4 pt-4 pb-[calc(8.5rem+var(--phone-bar-inset))] sm:px-6 sm:pt-6 md:pb-20">
          {children}
        </main>
      </div>

      {/* The office chat, on every page (owner 2026-10-25). */}
      <AssistantChat />

      <PhoneBar
        items={barItems}
        icons={NAV_ICONS}
        pathname={pathname}
        menuOpen={sidebarOpen}
        onMore={() => setSidebarOpen((open) => !open)}
      />
    </div>
    </ToastProvider>
  );
}
