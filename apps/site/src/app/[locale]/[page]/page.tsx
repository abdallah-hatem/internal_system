import type { ShopPages } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ContactLinks } from '@/components/layout/contact';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { pick } from '@/lib/localise';
import { pageBlocks } from '@/lib/page-blocks';
import { alternates } from '@/lib/seo';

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
  if (!isPage(page)) return {};
  const t = await getTranslations({ locale, namespace: 'pages' });
  return { title: t(page), alternates: alternates(locale, `/${page}`) };
}

export default async function StaticPage({ params }: Props) {
  const { locale, page } = await params;
  if (!isPage(page)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations();
  const config = await api.config({ revalidate: 60 });
  const [en, ar] = PAGES[page];
  const body = pick(locale, config.pages[en], config.pages[ar]).trim();
  return (
    <article className="wrap pb-16">
      <h1 className="disp page-h pt-4">{t(`pages.${page}`)}</h1>
      {body ? (
        <div className="prose mt-5">
          {pageBlocks(body).map((b, i) => (
            <section key={i}>
              {b.heading && <h2>{b.heading}</h2>}
              {b.parts.map((part, n) => ('text' in part ? <p key={n}>{part.text}</p> : <ul key={n}>{part.items.map((item, m) => <li key={m}>{item}</li>)}</ul>))}
            </section>
          ))}
        </div>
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
