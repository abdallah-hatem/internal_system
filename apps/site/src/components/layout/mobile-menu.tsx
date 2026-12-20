'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { Link, usePathname } from '@/i18n/navigation';
import { CartButton } from './cart-button';

export interface NavItem {
  href: string;
  label: string;
}

/** The same cart link stays in the header on desktop and joins the phone tabs below 900px. */
export function MobileMenu() {
  const t = useTranslations('nav');
  const path = usePathname();
  const tab = path.split('/')[1];
  const active = (routes: string[]) => routes.includes(tab) ? 'page' : undefined;
  return (
    <nav className="app-tabs" aria-label={t('navigation')}>
      <Link href="/" aria-current={active([''])}><Icon name="home" />{t('home')}</Link>
      <Link href="/products" aria-current={active(['products','p','c'])}><Icon name="grid" />{t('shop')}</Link>
      <CartButton current={active(['cart','checkout'])} />
      <Link href="/track" aria-current={active(['track','order'])}><Icon name="box" />{t('orders')}</Link>
      <Link href="/account" aria-current={active(['account'])}><Icon name="user" />{t('profile')}</Link>
    </nav>
  );
}
