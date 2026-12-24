import type { ShopConfig } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { whatsappLink } from '@/lib/localise';

export type ContactDetails = Pick<ShopConfig, 'whatsappNumber' | 'phoneNumber' | 'contactEmail' | 'social'>;

/** "+20 11…" or "011…", as the phone's own dialler takes it. */
export const telHref = (number: string) => `tel:${number.replace(/[^\d+]/g, '')}`;

/** Every way to reach the shop that the office has set, one link each (§24). */
export function ContactLinks({ config }: { config: ContactDetails }) {
  const t = useTranslations('footer');
  const wa = whatsappLink(config.whatsappNumber, '');
  return (
    <>
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer">
          <Icon name="whatsapp" className="text-wa" />
          {t('contact')}
        </a>
      )}
      {config.phoneNumber.trim() && (
        <a href={telHref(config.phoneNumber)} aria-label={t('call', { phone: config.phoneNumber })}>
          <Icon name="call" />
          <bdi dir="ltr">{config.phoneNumber}</bdi>
        </a>
      )}
      {config.contactEmail && (
        <a href={`mailto:${config.contactEmail}`} aria-label={t('email', { email: config.contactEmail })}>
          <Icon name="mail" />
          <bdi dir="ltr">{config.contactEmail}</bdi>
        </a>
      )}
    </>
  );
}

/** The store's own pages, only the ones the office has set. */
export function SocialLinks({ social = [] }: Pick<ContactDetails, 'social'>) {
  const t = useTranslations('footer');
  if (!social.length) return null;
  return (
    <ul className="social" aria-label={t('social')}>
      {social.map(({ network, url }) => (
        <li key={network}>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t(network)}>
            <Icon name={network} weight="fill" />
          </a>
        </li>
      ))}
    </ul>
  );
}
