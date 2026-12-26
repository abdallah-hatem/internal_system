import type { MetadataRoute } from 'next';
import { GUIDES } from '@/content/guides';
import { LOCALES } from '@/i18n/routing';
import { allProducts } from '@/lib/all-products';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { siteUrl } from '@/lib/localise';
import { languages } from '@/lib/seo';
import { xmlText } from '@/lib/xml';

/**
 * Made when it is asked for, never with the build: no API answers there, and the shop was then listed without a product
 * for an hour after every release. What it reads is kept for two minutes.
 */
export const dynamic = 'force-dynamic';

/**
 * Every page a search engine may show, in both languages, each naming its other-language twin (hreflang). When the API
 * does not answer this fails, so that a search engine keeps the list it has. Only a guide has a date of change: the shop
 * does not know when a product was last changed, and Google stops reading dates that are wrong.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [categories, products] = await Promise.all([api.categories({ revalidate: CATALOGUE_REVALIDATE }), allProducts()]);
  // Next writes addresses as they are, and one bare & would make the whole file unreadable.
  const entry = (path: string, images: string[] = [], lastModified?: string): MetadataRoute.Sitemap =>
    LOCALES.map((l) => ({
      url: xmlText(`${base}/${l}${path}`),
      alternates: { languages: Object.fromEntries(Object.entries(languages(path, base)).map(([k, v]) => [k, xmlText(v)])) },
      ...(images.length > 0 && { images: images.map(xmlText) }),
      ...(lastModified && { lastModified }),
    }));
  return [
    ...entry(''),
    ...entry('/products'),
    // One with nothing in it is not worth a reader's visit; it comes back with its first product.
    ...categories.filter((c) => c.productCount > 0).flatMap((c) => entry(`/c/${c.slug}`)),
    ...products.flatMap((p) => entry(`/p/${p.slug}`, p.images)),
    ...entry('/guides'),
    ...GUIDES.flatMap((g) => entry(`/guides/${g.slug}`, [], g.updated)),
    ...['/about', '/delivery-returns', '/privacy', '/terms', '/track'].flatMap((path) => entry(path)),
  ];
}
