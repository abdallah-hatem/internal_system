import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { TrackForm } from '@/components/shop/track-form';
import type { Locale } from '@/i18n/routing';
import { alternates } from '@/lib/seo';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('trackTitle'), alternates: alternates(locale, '/track') };
}

export default async function TrackPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('track');
  return (
    <div className="wrap pb-16">
      <h1 className="disp page-h pt-4">{t('title')}</h1>
      <p className="lead mb-5">{t('intro')}</p>
      <TrackForm />
    </div>
  );
}
