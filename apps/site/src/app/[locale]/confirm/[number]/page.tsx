import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ConfirmView } from '@/components/shop/confirm-view';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';

type Props = { params: Promise<{ locale: Locale; number: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const [t, meta] = await Promise.all([getTranslations({ locale, namespace: 'confirm' }), getTranslations({ locale, namespace: 'meta' })]);
  const title = t('title');
  const description = t('previewBody');
  return {
    title,
    description,
    robots: { index: false, follow: false },
    // No address of its own is named: the one the shop's pages pass down is the home page, and a preview that opened it
    // would lose the order and its key.
    alternates: { canonical: null },
    openGraph: { siteName: meta('siteName'), title, description, type: 'website', images: [{ url: `/images/confirm-${locale}.jpg`, width: 1200, height: 630, alt: t('confirm') }] },
  };
}

/**
 * Where the link in our WhatsApp message leads (§24, owner 2026-12-25). WhatsApp draws the link as a card from what
 * `generateMetadata` says: a picture of the button to press (scripts/confirm-card.mjs), and nothing about the order.
 */
export default async function ConfirmPage({ params }: Props) {
  const { locale, number } = await params;
  setRequestLocale(locale);
  const config = await api.config();
  return (
    <div className="wrap order-wrap">
      <ConfirmView number={decodeURIComponent(number)} config={{ instapay: config.instapay, deliveryFees: config.deliveryFees, whatsappNumber: config.whatsappNumber, phoneNumber: config.phoneNumber, contactEmail: config.contactEmail }} />
    </div>
  );
}
