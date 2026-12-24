import type { ShopProduct } from '@sf/shared';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { FontsAhead } from '@/components/layout/fonts';
import { SearchBox } from '@/components/layout/header-search';
import { Suspense } from 'react';
import { Lamp, Lamps } from '@/components/shop/lamps';
import { CategoryTile } from '@/components/shop/category-tile';
import { HomeBanners } from '@/components/shop/home-banners';
import { Hero } from '@/components/shop/hero';
import { ProductCard } from '@/components/shop/product-card';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { fontsAhead } from '@/lib/fonts';
import { pick } from '@/lib/localise';

export const revalidate = 120;

export default async function HomePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');
  const opts = { revalidate: CATALOGUE_REVALIDATE };
  const [config, categories, best] = await Promise.all([
    api.config({ revalidate: 60 }),
    api.categories(opts).catch(() => []),
    api.products({ sort: 'featured', pageSize: 6 }, opts).catch(() => null),
  ]);
  const banners = config.banners ?? [];
  const board: ShopProduct[] = best?.data ?? [];
  const title = pick(locale, config.heroTitleEn, config.heroTitleAr).trim() || t('h1');
  const lead = pick(locale, config.heroSubtitleEn, config.heroSubtitleAr).trim() || t('lead');

  return (
    <>
      <FontsAhead files={fontsAhead.home(locale)} />
      <div className="wrap only-ph home-search">
        <Suspense fallback={null}><SearchBox variant="hero" /></Suspense>
      </div>
      <Hero title={title} lead={lead} />
      <HomeBanners banners={banners} swipe />
      <div className="home-flow">
        <HomeBanners banners={banners.slice(0, 2)} first />
        {categories.length > 0 && (
          <section className="sec wrap" aria-labelledby="cats-h">
            <div className="sec-h">
              <h2 id="cats-h" className="disp">
                {t('categories')}
              </h2>
              <Link href="/products" className="only-ph">{t('seeAll')}<Forward /></Link>
            </div>
            <div className="cats">
              {categories.map((c) => (
                <CategoryTile key={c.id} category={c} />
              ))}
            </div>
          </section>
        )}
        <HomeBanners banners={banners.slice(2, 4)} />
        <section className="sec wrap home-best pt-0" aria-labelledby="best-h">
          <div className="sec-h">
            <h2 id="best-h" className="disp">
              {t('bestSellers')}
            </h2>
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
      <section className="sec wrap pt-0" aria-label={t('reasons')}>
        <Lamps label={t('reasons')}>
          <Lamp index={0} icon={<Icon name="truck" />} title={t('reasonDeliveryTitle')} body={t('reasonDeliveryBody')} />
          <Lamp index={1} icon={<Icon name="cash" />} title={t('reasonPayTitle')} body={t('reasonPayBody')} />
          <Lamp index={2} icon={<Icon name="seal" />} title={t('reasonOriginalTitle')} body={t('reasonOriginalBody')} />
          <Lamp index={3} icon={<Icon name="whatsapp" />} title={t('reasonWhatsappTitle')} body={t('reasonWhatsappBody')} />
        </Lamps>
      </section>
      <HomeBanners banners={banners.slice(6, 8)} />
    </>
  );
}
