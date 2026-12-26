import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GuideLinks } from '@/components/guides/guide-links';
import { FontsAhead } from '@/components/layout/fonts';
import { JsonLd } from '@/components/seo/json-ld';
import { PageText } from '@/components/shop/page-text';
import { ProductCard } from '@/components/shop/product-card';
import { Forward } from '@/components/ui/icons';
import { GUIDES } from '@/content/guides';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { formatDay } from '@/lib/dates';
import { fontsAhead } from '@/lib/fonts';
import { productsOf } from '@/lib/related';
import { guideText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { guideCard } from '@/lib/share-picture';
import { article, breadcrumbs } from '@/lib/structured-data';

export const revalidate = 120;

type Props = { params: Promise<{ locale: Locale; slug: string }> };

const find = (slug: string) => GUIDES.find((g) => g.slug === slug) ?? notFound();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const guide = find(slug);
  return pageMeta({ locale, path: `/guides/${slug}`, text: guideText(locale, guide), picture: guideCard(slug, locale, guide.title[locale]) });
}

/** One guide: its text, what the shop has of the things it is about, and the other guides. */
export default async function GuidePage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const guide = find(slug);
  const title = guide.title[locale];
  const [t, products] = await Promise.all([getTranslations(), guide.category ? productsOf(guide.category) : []]);
  const trail = [{ name: t('nav.home'), path: '' }, { name: t('guides.title'), path: '/guides' }, { name: title, path: `/guides/${slug}` }];
  return (
    <div className="wrap pb-16">
      <JsonLd things={[article(locale, guide, guideCard(slug, locale, title).url), breadcrumbs(locale, trail)]} />
      {products.length > 0 && <FontsAhead files={fontsAhead.list()} />}
      <nav className="crumbs" aria-label={t('nav.breadcrumbs')}>
        <Link href="/">{t('nav.home')}</Link>
        <Forward />
        <Link href="/guides">{t('guides.title')}</Link>
      </nav>
      <article>
        <h1 className="disp page-h">{title}</h1>
        <p className="guide-day"><time dateTime={guide.updated}>{t('guides.updated', { date: formatDay(guide.updated, locale) })}</time></p>
        <PageText body={guide.body[locale]} linkReturns={false} />
      </article>
      {products.length > 0 && (
        <section className="guide-end" aria-labelledby="guide-products">
          <div className="sec-h">
            <h2 id="guide-products">{t('guides.products')}</h2>
            <Link href={`/c/${guide.category}`}>{t('guides.seeAll')}<Forward /></Link>
          </div>
          <div className="board four">
            {products.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}
      <section className="guide-end" aria-labelledby="guide-others">
        <div className="sec-h"><h2 id="guide-others">{t('guides.others')}</h2></div>
        <GuideLinks guides={GUIDES.filter((g) => g.slug !== slug)} locale={locale} as="h3" />
      </section>
    </div>
  );
}
