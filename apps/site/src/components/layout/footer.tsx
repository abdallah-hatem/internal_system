import type { ShopConfig } from '@sf/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick } from '@/lib/localise';
import { ContactLinks, SocialLinks, type ContactDetails } from './contact';

export async function Footer({ config }: { config: ContactDetails & Pick<ShopConfig, 'addressEn' | 'addressAr'> }) {
  const t = await getTranslations('footer');
  const locale = (await getLocale()) as Locale;
  return (
    <footer className="ft">
      <div className="wrap ft-in">
        <div className="ft-id">
          <span>{t('line', { address: pick(locale, config.addressEn, config.addressAr) })}</span>
          <SocialLinks social={config.social} />
        </div>
        <nav aria-label={t('pages')}>
          <Link href="/about">{t('about')}</Link>
          <Link href="/delivery-returns">{t('deliveryReturns')}</Link>
          <Link href="/terms">{t('terms')}</Link>
          <Link href="/privacy">{t('privacy')}</Link>
        </nav>
        <div className="ft-contact">
          <ContactLinks config={config} />
        </div>
      </div>
    </footer>
  );
}
