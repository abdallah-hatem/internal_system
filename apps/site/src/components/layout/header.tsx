import type { ShopCategory } from '@sf/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick } from '@/lib/localise';
import { Icon } from '@/components/ui/icons';
import { CartButton } from './cart-button';
import { HeaderNav } from './header-nav';
import { SearchBox } from './header-search';
import { LangSwitch } from './lang-switch';
import { MobileMenu, type NavItem } from './mobile-menu';
import { ThemeSwitch } from './theme-switch';

/** The shop's header. `minimal` (maintenance): the brand, language and theme only — nothing that leads to a closed page. */
export async function Header({ categories, brand, minimal = false }: { categories: ShopCategory[]; brand: string; minimal?: boolean }) {
  const t = await getTranslations('nav');
  const locale = (await getLocale()) as Locale;
  const cats: NavItem[] = categories
    .filter((c) => c.productCount > 0)
    .slice(0, 4)
    .map((c) => ({ href: `/c/${c.slug}`, label: pick(locale, c.name, c.nameAr) }));
  const nav: NavItem[] = [...cats, { href: '/track', label: t('track') }];
  const account = await getTranslations('account');
  const menu: NavItem[] = [{ href: '/account', label: account('title') }, { href: '/', label: t('home') }, { href: '/products', label: t('products') }, ...nav];
  return (
    <>
      <a href="#main" className="skip">
        {t('skip')}
      </a>
      <header className="hd">
        <div className="wrap hd-in">
          <Link href="/" className="brand" aria-label={brand}>
            <span className="brand-bars" aria-hidden="true" />
            <span className="brand-word" aria-hidden="true">
              {'S&F'}
            </span>
          </Link>
          {!minimal && <HeaderNav items={nav} />}
          <div className="hd-tools">
            {!minimal && (
              <Suspense fallback={null}>
                <SearchBox variant="header" />
              </Suspense>
            )}
            <Suspense fallback={<span className="lang">{t('otherLanguage')}</span>}>
              <LangSwitch />
            </Suspense>
            <ThemeSwitch />
            {!minimal && (
              <Link href="/account" className="ib only-desk" aria-label={account('title')} title={account('title')}>
                <Icon name="user" />
              </Link>
            )}
            {!minimal && <CartButton />}
            {!minimal && <MobileMenu items={menu} />}
          </div>
        </div>
      </header>
      <div className="redline" aria-hidden="true" />
    </>
  );
}
