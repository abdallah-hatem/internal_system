'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { useShownPath } from '@/lib/tapped';
import { CartButton } from './cart-button';

/** The same cart link stays in the header on desktop and joins the phone tabs below 900px. */
export function MobileMenu() {
  const t = useTranslations('nav');
  const path = useShownPath();
  const tab = path.split('/')[1];
  const active = (routes: string[]) => routes.includes(tab) ? 'page' : undefined;
  // `prefetch` fetches these whole, ready for the tap: they are ready-made pages, the same for
  // everyone. Shop and Account are made for each visit, so only their outline is fetched ahead.
  return (
    <nav className="app-tabs" aria-label={t('navigation')}>
      <Link href="/" prefetch aria-current={active([''])}><Icon name="home" />{t('home')}</Link>
      <Link href="/products" aria-current={active(['products','p','c'])}><Icon name="grid" />{t('shop')}</Link>
      <CartButton current={active(['cart','checkout'])} />
      <Link href="/track" prefetch aria-current={active(['track','order'])}><Icon name="box" />{t('orders')}</Link>
      <Link href="/account" aria-current={active(['account'])}><Icon name="user" />{t('profile')}</Link>
    </nav>
  );
}
