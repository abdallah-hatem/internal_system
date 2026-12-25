import { SHOP_DELIVERY_DAYS, type ShopConfig } from '@sf/shared';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { paymentMethods } from '@/lib/checkout-rules';
import { whatsappLink } from '@/lib/localise';
import './reasons.css';

type Config = Pick<
  ShopConfig,
  'whatsappNumber' | 'phoneNumber' | 'contactEmail' | 'deliveryFees' | 'instapay' | 'codEnabled' | 'codMaxTotalEgp'
>;

/**
 * Why buy from us: four equal tiles that touch, red and light grey like the finish flag (owner 2026-12-25, "Cards C").
 * They say only what the shop's settings say, and a tile with nothing true to say is left out: reasons.css shares the
 * room among those that stay. Only "Ask us" leads anywhere: WhatsApp, or with no number the page that lists the rest.
 */
export function Reasons({ config }: { config: Config }) {
  const t = useTranslations('home');
  const { cairo, elsewhere } = SHOP_DELIVERY_DAYS;
  const inCairo = config.deliveryFees.filter((f) => f.governorate === 'CAI').length;
  const everywhere = inCairo > 0 && config.deliveryFees.length > inCairo;
  const pays = paymentMethods(config, 0).map((m) => m.method);
  const br = () => <br />;
  const wa = whatsappLink(config.whatsappNumber, '');
  const ask = (
    <Words title={t('reasonAsk')} body={t(wa ? 'reasonAskWhatsapp' : 'reasonAskContact')}>
      <Icon name={wa ? 'whatsapp' : 'call'} />
      <Icon name="arrow" weight="bold" className="why-go flip" />
    </Words>
  );
  return (
    <ul className="why">
      <li>
        <Words title={t('reasonOriginal')} body={t('reasonOriginalBody')}>
          <Image className="why-pic" src="/images/headset-cutout.webp" alt="" width={640} height={499} unoptimized />
        </Words>
      </li>
      <li>
        <Words
          title={t('reasonDelivery')}
          body={
            everywhere
              ? t.rich('reasonDeliveryDays', {
                  min: cairo.min, max: cairo.max, min2: elsewhere.min, max2: elsewhere.max, br,
                  r: (days) => <bdi dir="ltr">{days}</bdi>,
                })
              : t('reasonDeliveryBody')
          }
        >
          <Icon name="truck" className="why-truck flip" />
        </Words>
      </li>
      {pays.length > 0 && (
        <li>
          {pays.length > 1 ? (
            <Words title={t.rich('reasonPay', { br })} body={t('reasonPayCodBody')}><Icon name="cash" className="why-two" /></Words>
          ) : pays[0] === 'COD' ? (
            <Words title={t('reasonPayCod')} body={t('reasonPayCodBody')}><Icon name="cash" /></Words>
          ) : (
            <Words title={t('reasonPayInstapay')} body={t('reasonPayInstapayBody')}><Icon name="phone" /></Words>
          )}
        </li>
      )}
      {wa ? (
        <li><a href={wa} target="_blank" rel="noopener noreferrer">{ask}</a></li>
      ) : config.phoneNumber.trim() || config.contactEmail?.trim() ? (
        <li><Link href="/about">{ask}</Link></li>
      ) : null}
    </ul>
  );
}

function Words({ title, body, children }: { title: ReactNode; body: ReactNode; children: ReactNode }) {
  return (
    <>
      {children}
      <b>{title}</b>{' '}
      <span>{body}</span>
    </>
  );
}
