import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ConfirmView } from '@/components/shop/confirm-view';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';

type Props = { params: Promise<{ locale: Locale; number: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'confirm' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

/** Where the link in our WhatsApp message leads (§24, owner 2026-12-25). */
export default async function ConfirmPage({ params }: Props) {
  const { locale, number } = await params;
  setRequestLocale(locale);
  const config = await api.config();
  return (
    <div className="wrap">
      <ConfirmView number={decodeURIComponent(number)} config={{ instapay: config.instapay, deliveryFees: config.deliveryFees, whatsappNumber: config.whatsappNumber, phoneNumber: config.phoneNumber, contactEmail: config.contactEmail }} />
    </div>
  );
}
