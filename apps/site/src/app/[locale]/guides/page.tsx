import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GuideLinks } from '@/components/guides/guide-links';
import { JsonLd } from '@/components/seo/json-ld';
import { GUIDES } from '@/content/guides';
import type { Locale } from '@/i18n/routing';
import { infoText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { pageCard } from '@/lib/share-picture';
import { breadcrumbs } from '@/lib/structured-data';

export const revalidate = 300;

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const text = infoText(await getTranslations({ locale, namespace: 'search' }), 'guides');
  return pageMeta({ locale, path: '/guides', text, picture: pageCard('guides', locale, text.title) });
}

/** The shop's guides (§24, owner 2026-12-27). */
export default async function GuidesPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  return (
    <div className="wrap pb-16">
      <JsonLd things={[breadcrumbs(locale, [{ name: t('nav.home'), path: '' }, { name: t('guides.title'), path: '/guides' }])]} />
      <h1 className="disp page-h pt-4">{t('guides.title')}</h1>
      <p className="lead mt-3 mb-6">{t('guides.lead')}</p>
      <GuideLinks guides={GUIDES} locale={locale} as="h2" />
    </div>
  );
}
