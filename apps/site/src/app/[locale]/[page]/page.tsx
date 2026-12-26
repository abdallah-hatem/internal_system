import type { ShopPages } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ContactLinks } from '@/components/layout/contact';
import { JsonLd } from '@/components/seo/json-ld';
import { PageText } from '@/components/shop/page-text';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { pick } from '@/lib/localise';
import { infoText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { pageCard } from '@/lib/share-picture';
import { deliveryPolicy } from '@/lib/structured-data';

/** The shop's static pages, written in the office (shop settings → pages). */
const PAGES = {
  about: ['aboutEn', 'aboutAr'],
  'delivery-returns': ['deliveryReturnsEn', 'deliveryReturnsAr'],
  privacy: ['privacyEn', 'privacyAr'],
  terms: ['termsEn', 'termsAr'],
} as const satisfies Record<string, readonly [keyof ShopPages, keyof ShopPages]>;
type PageSlug = keyof typeof PAGES;

const isPage = (s: string): s is PageSlug => s in PAGES;

export const revalidate = 300;
export const dynamicParams = true;

type Props = { params: Promise<{ locale: Locale; page: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, page } = await params;
  if (!isPage(page)) notFound();
  const text = infoText(await getTranslations({ locale, namespace: 'search' }), page);
  return pageMeta({ locale, path: `/${page}`, text, picture: pageCard(page, locale, text.title) });
}

export default async function StaticPage({ params }: Props) {
  const { locale, page } = await params;
  if (!isPage(page)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations();
  const config = await api.config({ revalidate: 60 });
  const text = (slug: PageSlug) => pick(locale, config.pages[PAGES[slug][0]], config.pages[PAGES[slug][1]]).trim();
  const body = text(page);
  return (
    <article className="wrap pb-16">
      {page === 'delivery-returns' && <JsonLd things={deliveryPolicy(config)} />}
      <h1 className="disp page-h pt-4">{t(`pages.${page}`)}</h1>
      {body ? (
        <PageText body={body} linkReturns={page !== 'delivery-returns' && !!text('delivery-returns')} />
      ) : (
        <p className="lead mt-5">{t('pages.empty')}</p>
      )}
      <div className="card page-contact mt-8">
        <b>{t('pages.ask')}</b>
        <div><ContactLinks config={config} /></div>
      </div>
    </article>
  );
}
