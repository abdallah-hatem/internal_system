import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CheckoutForm } from '@/components/shop/checkout-form';
import { TripMeter } from '@/components/shop/trip-meter';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';

type Props = { params: Promise<{ locale: Locale }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('checkoutTitle'), robots: { index: false } };
}

export default async function CheckoutPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('checkout');
  // Fresh every time: whether orders are open and which methods exist must not come from a cached page.
  const config = await api.config();
  return (
    <div className="wrap">
      <TripMeter label={t('progress')} steps={[t('stepCart'), t('stepPay'), t('stepReceive')]} current={0} />
      <h1 className="disp page-h">{t('title')}</h1>
      <CheckoutForm config={config} />
    </div>
  );
}
