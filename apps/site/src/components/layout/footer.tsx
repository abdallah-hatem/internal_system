import type { ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { Logo } from '@/components/ui/logo';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { paymentMethods } from '@/lib/checkout-rules';
import { pick, whatsappLink } from '@/lib/localise';
import { SocialLinks, telHref, type ContactDetails } from './contact';
import './footer.css';

type Config = ContactDetails & Pick<ShopConfig, 'addressEn' | 'addressAr' | 'instapay' | 'codEnabled' | 'codMaxTotalEgp'>;

/** A road running to the horizon, on a grid of 100 by 100 that is stretched to the footer. The lines keep their thickness. */
const ROAD = [
  ...Array.from({ length: 21 }, (_, i) => i - 10).map((k) => `M${(50 + k * 4.545).toFixed(1)} 0L${(50 + k * 23.64).toFixed(1)} 100`),
  ...[0, 7, 18, 36, 64].map((y) => `M0 ${y}H100`),
].join('');

const PAGES = [
  ['/products', 'nav.shop'],
  ['/track', 'nav.track'],
  ['/delivery-returns', 'footer.deliveryReturns'],
  ['/guides', 'guides.title'],
  ['/about', 'footer.about'],
  ['/terms', 'footer.terms'],
  ['/privacy', 'footer.privacy'],
] as const;

/** The logo on the road, then who we are, how to reach us, the pages and the ways to pay (owner 2026-12-25, "footer A"). */
export function Footer({ config }: { config: Config }) {
  const t = useTranslations();
  const address = pick(useLocale() as Locale, config.addressEn, config.addressAr).trim();
  const wa = whatsappLink(config.whatsappNumber, '');
  const phone = config.phoneNumber.trim();
  const mail = config.contactEmail?.trim();
  const social = Boolean(config.social?.length);
  const pays = paymentMethods(config, 0);
  return (
    <footer className="ft">
      <div className="ft-stage">
        <svg className="ft-road" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={ROAD} />
        </svg>
        <Logo />
      </div>
      <div className="wrap ft-in">
        <div className="ft-us">
          <p>{t('footer.line')}</p>
          {address && <p className="ft-address">{address}</p>}
        </div>
        {(wa || phone || mail || social) && (
          <div className="ft-talk">
            {(wa || phone) && (
              <div className="ft-call">
                {wa && (
                  <a className="ft-wa" href={wa} target="_blank" rel="noopener noreferrer">
                    <Icon name="whatsapp" weight="fill" />
                    {t('footer.whatsapp')}
                  </a>
                )}
                {phone && (
                  <a href={telHref(phone)}>
                    <Icon name="call" />
                    <span>
                      {t('footer.callUs')} <bdi dir="ltr">{phone}</bdi>
                    </span>
                  </a>
                )}
              </div>
            )}
            {(mail || social) && (
              <div className="ft-write">
                {mail && (
                  <a className="ft-mail" href={`mailto:${mail}`} aria-label={t('footer.email', { email: mail })}>
                    <Icon name="mail" />
                    <bdi dir="ltr">{mail}</bdi>
                  </a>
                )}
                <SocialLinks social={config.social} />
              </div>
            )}
          </div>
        )}
        <nav aria-label={t('footer.pages')}>
          {PAGES.map(([href, label]) => (
            <Link key={href} href={href}>
              {t(label)}
            </Link>
          ))}
        </nav>
        {pays.length > 0 && (
          <ul className="ft-pay" aria-label={t('footer.payment')}>
            {pays.map(({ method }) => (
              <li key={method}>
                <Icon name={method === 'COD' ? 'cash' : 'phone'} />
                {t(`checkout.${method}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </footer>
  );
}
