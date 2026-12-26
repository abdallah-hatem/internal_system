import { FontsAhead } from '@/components/layout/fonts';
import { ProductCard } from '@/components/shop/product-card';
import { ProductView } from '@/components/shop/product-view';
import { JsonLd } from '@/components/seo/json-ld';
import type { ShopProduct } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE, isNotFound } from '@/lib/api';
import { fontsAhead } from '@/lib/fonts';
import { relatedProducts } from '@/lib/related';
import { productText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { productPicture } from '@/lib/share-picture';
import { breadcrumbs, product, productTrail } from '@/lib/structured-data';

export const revalidate = 120;

type Props = { params: Promise<{ locale: Locale; slug: string }> };

async function load(slug: string): Promise<ShopProduct | null> {
  try {
    return await api.product(decodeURIComponent(slug), { revalidate: CATALOGUE_REVALIDATE });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const [t, config, p] = await Promise.all([getTranslations({ locale, namespace: 'search' }), api.config({ revalidate: 60 }), load(slug)]);
  if (!p) notFound();
  return pageMeta({ locale, path: `/p/${p.slug}`, text: productText(t, locale, config, p), picture: await productPicture(p, locale) });
}

export default async function ProductPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const [p, config] = await Promise.all([load(slug), api.config({ revalidate: 60 })]);
  if (!p) notFound();
  const [others, t] = await Promise.all([relatedProducts(p), getTranslations('product')]);
  return (
    <>
      <JsonLd things={[product(locale, p, config), breadcrumbs(locale, productTrail(t('home'), locale, p))]} />
      <FontsAhead files={fontsAhead.product(locale)} />
      <ProductView product={p} config={config} />
      {others.length > 0 && (
        <section className="sec wrap related" aria-labelledby="related-h">
          <div className="sec-h">
            <h2 id="related-h">{t('related')}</h2>
          </div>
          <div className="board four">
            {others.map((x) => <ProductCard key={x.id} product={x} />)}
          </div>
        </section>
      )}
    </>
  );
}
