'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { whatsappLink } from '@/lib/localise';

export function HeaderNav({ whatsapp }: { whatsapp: string }) {
  const t = useTranslations();
  const section = usePathname().split('/')[1];
  const contact = whatsappLink(whatsapp, '');
  return (
    <nav className="hd-nav" aria-label={t('nav.navigation')}>
      <Link href="/products" aria-current={['products', 'c', 'p', 'product-preview'].includes(section) ? 'page' : undefined}>
        {t('nav.shop')}
      </Link>
      <Link href="/delivery-returns" aria-current={section === 'delivery-returns' ? 'page' : undefined}>
        {t('footer.deliveryReturns')}
      </Link>
      <Link href="/track" aria-current={['track', 'order'].includes(section) ? 'page' : undefined}>
        {t('nav.track')}
      </Link>
      {contact && <a href={contact} target="_blank" rel="noopener noreferrer">{t('nav.contact')}</a>}
    </nav>
  );
}
