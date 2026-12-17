import { getLocale, getTranslations } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick, whatsappLink } from '@/lib/localise';

export async function Footer({ address, addressAr, whatsapp }: { address: string; addressAr: string; whatsapp: string }) {
  const t = await getTranslations('footer');
  const locale = (await getLocale()) as Locale;
  const wa = whatsappLink(whatsapp, '');
  return (
    <footer className="ft">
      <div className="wrap ft-in">
        <span>{t('line', { address: pick(locale, address, addressAr) })}</span>
        <nav aria-label={t('pages')}>
          <Link href="/about">{t('about')}</Link>
          <Link href="/delivery-returns">{t('deliveryReturns')}</Link>
          <Link href="/terms">{t('terms')}</Link>
          <Link href="/privacy">{t('privacy')}</Link>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="gap-1.5">
              <Icon name="whatsapp" className="text-wa" />
              {t('contact')}
            </a>
          )}
        </nav>
      </div>
    </footer>
  );
}
