'use client';

import type { ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Locale } from '@/i18n/routing';
import { pick } from '@/lib/localise';
import { Money } from './money';
import { Icon } from '@/components/ui/icons';

export function ProductDetails({ overview, details, sku, fees, freeFrom }: {
  overview: string;
  details: string;
  sku: string;
  fees: ShopConfig['deliveryFees'];
  freeFrom: string | null;
}) {
  const t = useTranslations('performance');
  const locale = useLocale() as Locale;
  const [active, setActive] = useState('overview');
  return (
    <section className="only-ph product-details">
      <div className="info-tabs">
        {['overview', 'fit', 'delivery'].map((id) => (
          <button key={id} type="button" aria-pressed={active === id} onClick={() => setActive(id)}>{t(id)}</button>
        ))}
      </div>
      <div className="detail-body">
        {active === 'overview' && <p>{overview || details || t('ask')}</p>}
        {active === 'fit' && <>
          <p>{details || t('ask')}</p>
          <p className="part-code">{t('sku')} <bdi>{sku}</bdi></p>
        </>}
        {active === 'delivery' && <>
          <p>{t('fees')}</p>
          {freeFrom !== null && <p>{t('freeFrom')} <Money amount={freeFrom} /></p>}
          {!fees.length && <p>{t('noFees')}</p>}
          {fees.map(f => <div className="fee-row" key={f.governorate}><Icon name="pin" />{pick(locale, f.nameEn, f.nameAr)}<Money amount={f.feeEgp} /></div>)}
        </>}
      </div>
    </section>
  );
}
