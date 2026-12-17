import type { ShopPages } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { pick, whatsappLink } from '@/lib/localise';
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
  const wa = whatsappLink(config.whatsappNumber, '');
  return (
    <article className="wrap pb-16">
      <h1 className="disp page-h pt-4">{t(`pages.${page}`)}</h1>
      {body ? (
        <div className="prose mt-5">{body}</div>
      ) : (
        <div className="card mt-5 flex flex-col items-start gap-3">
          <p className="lead">{t('pages.empty')}</p>
          {wa && (
            <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" className="text-wa" />
              {t('footer.contact')}
            </a>
          )}
        </div>
      )}
    </article>
  );
}
