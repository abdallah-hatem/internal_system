import { FontsAhead } from '@/components/layout/fonts';
import { ProductCard } from '@/components/shop/product-card';
import { ProductView } from '@/components/shop/product-view';
import { productSpecs } from '@/lib/product-specs';
import type { ShopProduct } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE, isNotFound } from '@/lib/api';
import { fontsAhead } from '@/lib/fonts';
import { pick, productName, siteUrl } from '@/lib/localise';
import { relatedProducts } from '@/lib/related';
import { productText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { productPicture } from '@/lib/share-picture';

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

function jsonLd(p: ShopProduct, locale: Locale) {
  const availability = { IN_STOCK: 'InStock', LOW_STOCK: 'LimitedAvailability', OUT_OF_STOCK: 'OutOfStock' }[p.stockBand];
  const url = `${siteUrl()}/${locale}/p/${p.slug}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: productName(locale, p),
    sku: p.sku,
    description: pick(locale, p.description ?? '', p.descriptionAr) || undefined,
    additionalProperty: productSpecs(p.content, locale).map(({label, value}) => ({ '@type': 'PropertyValue', name: label, value })),
    image: p.images.length ? p.images : undefined,
    category: p.category ? pick(locale, p.category.name, p.category.nameAr) : undefined,
    brand: { '@type': 'Brand', name: 'S&F' },
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'EGP',
      price: p.priceEgp,
      availability: `https://schema.org/${availability}`,
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const [p, config] = await Promise.all([load(slug), api.config({ revalidate: 60 })]);
  if (!p) notFound();
  const [others, t] = await Promise.all([relatedProducts(p), getTranslations('product')]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(p, locale)).replace(/</g, '\\u003c') }} />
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
