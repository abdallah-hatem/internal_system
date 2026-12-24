'use client';

import type { ShopConfig, ShopProduct } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Locale } from '@/i18n/routing';
import { deliveryGroups } from '@/lib/delivery-groups';
import { pick } from '@/lib/localise';
import { fromPiastres } from '@/lib/money';
import { productSpecs } from '@/lib/product-specs';
import { Money } from './money';
import { Icon } from '@/components/ui/icons';

export function ProductDetails({ content, description, sku, fees, freeFrom }: {
  content: ShopProduct['content'];
  description: string;
  sku: string;
  fees: ShopConfig['deliveryFees'];
  freeFrom: string | null;
}) {
  const t = useTranslations('performance');
  const locale = useLocale() as Locale;
  const overview = pick(locale, content?.full || description, content?.fullAr);
  const fit = pick(locale, content?.fit ?? '', content?.fitAr);
  const box = pick(locale, content?.box ?? '', content?.boxAr);
  const features = (locale === 'ar' && content?.featuresAr.length ? content.featuresAr : content?.features) ?? [];
  const specs = productSpecs(content, locale);
  const tabs = ['overview', ...(specs.length ? ['specifications'] : []), ...(fit ? ['fit'] : []), ...(box ? ['boxContents'] : []), 'delivery'];
  const [selected, setSelected] = useState('overview');
  const active = tabs.includes(selected) ? selected : 'overview';
  return (
    <section className="product-details">
      <div className="info-tabs">
        {tabs.map(id => (
          <button key={id} type="button" aria-pressed={active === id} onClick={() => setSelected(id)}>{t(id)}</button>
        ))}
      </div>
      <div className="detail-body">
        {active === 'overview' && <>
          {overview ? <p dir="auto">{overview}</p> : !features.length && <p>{t('ask')}</p>}
          {!!features.length && <ul>{features.map((feature,i) => <li key={i}><Icon name="check" /><bdi>{feature}</bdi></li>)}</ul>}
        </>}
        {active === 'specifications' && <dl>{specs.map(({label,value},i) =>
          <div key={i}><dt><bdi>{label}</bdi></dt><dd><bdi>{value}</bdi></dd></div>
        )}</dl>}
        {active === 'fit' && <p dir="auto">{fit}</p>}
        {active === 'boxContents' && <p dir="auto">{box}</p>}
        {active === 'delivery' && <>
          <p>{t('fees')}</p>
          {freeFrom !== null && <p>{t('freeFrom')} <Money amount={freeFrom} /></p>}
          {!fees.length && <p>{t('noFees')}</p>}
          {deliveryGroups(fees).map(({ piastres, days, places }) => (
            <div className="fee-row" key={places[0]!.governorate}>
              <Icon name="pin" />
              <span>{places.map((f) => pick(locale, f.nameEn, f.nameAr)).join(locale === 'ar' ? '، ' : ', ')}<small>{t('days', days)}</small></span>
              <Money amount={fromPiastres(piastres)} />
            </div>
          ))}
        </>}
        <p className="part-code">{t('sku')} <bdi>{sku}</bdi></p>
      </div>
    </section>
  );
}
