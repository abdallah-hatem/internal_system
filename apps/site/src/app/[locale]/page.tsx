import type { ShopProduct } from '@sf/shared';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Lamp, Lamps } from '@/components/shop/lamps';
import { CategoryTile } from '@/components/shop/category-tile';
import { Hero } from '@/components/shop/hero';
import { ProductCard } from '@/components/shop/product-card';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { pick } from '@/lib/localise';

export const revalidate = 120;

export default async function HomePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');
  const opts = { revalidate: CATALOGUE_REVALIDATE };
  const [config, categories, best, featured] = await Promise.all([
    api.config({ revalidate: 60 }),
    api.categories(opts).catch(() => []),
    api.products({ sort: 'featured', pageSize: 6 }, opts).catch(() => null),
    api.products({ featured: true, pageSize: 1 }, opts).catch(() => null),
  ]);
  const board: ShopProduct[] = best?.data ?? [];
  const hero = featured?.data[0] ?? board[0] ?? null;
  const title = pick(locale, config.heroTitleEn, config.heroTitleAr).trim() || t('h1');
  const lead = pick(locale, config.heroSubtitleEn, config.heroSubtitleAr).trim() || t('lead');

  return (
    <>
      <Hero product={hero} title={title} lead={lead} governorates={config.deliveryFees.length} />
      {categories.length > 0 && (
        <section className="sec wrap" aria-labelledby="cats-h">
          <div className="sec-h">
            <h2 id="cats-h" className="disp">
              {t('categories')}
            </h2>
          </div>
          <div className="cats">
            {categories.map((c) => (
              <CategoryTile key={c.id} category={c} />
            ))}
          </div>
        </section>
      )}
      <section className="sec wrap pt-0" aria-labelledby="best-h">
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
      <section className="sec wrap pt-0" aria-label={t('reasons')}>
        <Lamps label={t('reasons')}>
          <Lamp index={0} icon={<Icon name="truck" />} title={t('reasonDeliveryTitle')} body={t('reasonDeliveryBody')} />
          <Lamp index={1} icon={<Icon name="cash" />} title={t('reasonPayTitle')} body={t('reasonPayBody')} />
          <Lamp index={2} icon={<Icon name="seal" />} title={t('reasonOriginalTitle')} body={t('reasonOriginalBody')} />
          <Lamp index={3} icon={<Icon name="whatsapp" />} title={t('reasonWhatsappTitle')} body={t('reasonWhatsappBody')} />
        </Lamps>
      </section>
    </>
  );
}
