import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { OrderView } from '@/components/shop/order-view';
import { FontsAhead } from '@/components/layout/fonts';
import { fontsAhead } from '@/lib/fonts';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';

type Props = { params: Promise<{ locale: Locale; number: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, number } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('orderTitle', { number: decodeURIComponent(number) }), robots: { index: false, follow: false } };
}

export default async function OrderPage({ params }: Props) {
  const { locale, number } = await params;
  setRequestLocale(locale);
  const config = await api.config();
  return (
    <div className="wrap order-wrap">
      <FontsAhead files={fontsAhead.title(locale)} />
      <OrderView number={decodeURIComponent(number)} config={{ instapay: config.instapay, deliveryFees: config.deliveryFees, whatsappNumber: config.whatsappNumber, phoneNumber: config.phoneNumber, contactEmail: config.contactEmail }} />
    </div>
  );
}
