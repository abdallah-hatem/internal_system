import type { ShopProduct } from '@sf/shared';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { FontsAhead } from '@/components/layout/fonts';
import { JsonLd } from '@/components/seo/json-ld';
import { SearchBox } from '@/components/layout/header-search';
import { Suspense } from 'react';
import { CategoryCards } from '@/components/shop/category-card';
import { HomeBanners } from '@/components/shop/home-banners';
import { Hero } from '@/components/shop/hero';
import { ProductCard } from '@/components/shop/product-card';
import { Reasons } from '@/components/shop/reasons';
import { Forward } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { fontsAhead } from '@/lib/fonts';
import { pick } from '@/lib/localise';
import { homeText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { pageCard } from '@/lib/share-picture';
import { shopAndSite } from '@/lib/structured-data';

export const revalidate = 120;

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const [t, config, categories] = await Promise.all([
    getTranslations({ locale, namespace: 'search' }),
    api.config({ revalidate: 60 }),
    api.categories({ revalidate: CATALOGUE_REVALIDATE }).catch(() => []),
  ]);
  const text = homeText(t, locale, config, categories);
  return pageMeta({ locale, path: '', text, picture: pageCard('home', locale, text.title) });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');
  const opts = { revalidate: CATALOGUE_REVALIDATE };
  const [config, categories, best] = await Promise.all([
    api.config({ revalidate: 60 }),
    api.categories(opts).catch(() => []),
    api.products({ sort: 'best_sellers', pageSize: 6 }, opts).catch(() => null),
  ]);
  const banners = config.banners ?? [];
  const board: ShopProduct[] = best?.data ?? [];
  const title = pick(locale, config.heroTitleEn, config.heroTitleAr).trim() || t('h1');
  const lead = pick(locale, config.heroSubtitleEn, config.heroSubtitleAr).trim() || t('lead');

  return (
    <>
      <JsonLd things={shopAndSite(config)} />
      <FontsAhead files={fontsAhead.home(locale)} />
      <div className="wrap only-ph home-search">
        {/* The box reads the address, so it comes with the scripts: its place is kept, or all below it would jump down. */}
        <Suspense fallback={<div className="h-srch" aria-hidden="true" />}><SearchBox variant="hero" /></Suspense>
      </div>
      <Hero title={title} lead={lead} />
      <HomeBanners banners={banners} swipe />
      <div className="home-flow">
        <HomeBanners banners={banners.slice(0, 2)} first />
        {categories.length > 0 && (
          <section className="sec wrap" aria-labelledby="cats-h">
            <div className="sec-h">
              <h2 id="cats-h">{t('categories')}</h2>
              <Link href="/products" className="only-ph">{t('seeAll')}<Forward /></Link>
            </div>
            <CategoryCards categories={categories} />
          </section>
        )}
        <HomeBanners banners={banners.slice(2, 4)} />
        <section className="sec wrap home-best pt-0" aria-labelledby="best-h">
          <div className="sec-h">
            <h2 id="best-h">{t('bestSellers')}</h2>
            <Link href="/products">
              {t('seeAll')}
              <Forward />
            </Link>
          </div>
          {board.length === 0 ? (
            <p className="lead">{t('empty')}</p>
          ) : (
            <div className="board">
              {board.map((p, i) => (
                <ProductCard key={p.id} product={p} position={i + 1} />
              ))}
            </div>
          )}
        </section>
      </div>
      <HomeBanners banners={banners.slice(4, 6)} />
      <section className="wrap why-sec" aria-label={t('reasons')}>
        <Reasons config={config} />
      </section>
      <HomeBanners banners={banners.slice(6, 8)} />
    </>
  );
}
