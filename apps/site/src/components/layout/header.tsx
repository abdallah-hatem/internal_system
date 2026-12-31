import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Link } from '@/i18n/navigation';
import { Icon } from '@/components/ui/icons';
import { WORDMARK } from '@/lib/drawn-words';
import { HeaderNav } from './header-nav';
import { SearchBox, SearchBoxAhead } from './header-search';
import { LangSwitch } from './lang-switch';
import { MobileMenu } from './mobile-menu';
import { ThemeSwitch } from './theme-switch';

/** The shop's header. `minimal` (maintenance): the brand, language and theme only — nothing that leads to a closed page. */
export async function Header({ whatsapp = '', brand, minimal = false }: { whatsapp?: string; brand: string; minimal?: boolean }) {
  const t = await getTranslations('nav');
  const account = await getTranslations('account');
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
              {WORDMARK}
            </span>
          </Link>
          {!minimal && <HeaderNav whatsapp={whatsapp} />}
          <div className="hd-tools">
            {!minimal && (
              <Suspense fallback={<SearchBoxAhead variant="header" />}>
                <SearchBox variant="header" />
              </Suspense>
            )}
            <LangSwitch />
            <ThemeSwitch />
            {!minimal && (
              <Link href="/account" className="ib only-desk" aria-label={account('title')} title={account('title')}>
                <Icon name="user" />
              </Link>
            )}
            {!minimal && <MobileMenu />}
          </div>
        </div>
      </header>
      <div className="redline" aria-hidden="true" />
    </>
  );
}
