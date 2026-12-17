import type { MetadataRoute } from 'next';
import type { ShopCategory, ShopProduct } from '@sf/shared';
import { LOCALES } from '@/i18n/routing';
import { api } from '@/lib/api';
import { siteUrl } from '@/lib/localise';

export const revalidate = 3600;

/** Every listable product and category, in both languages, each naming its other-language twin (hreflang). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  let products: ShopProduct[] = [];
  let categories: ShopCategory[] = [];
  try {
    categories = await api.categories({ revalidate: 3600 });
    for (let page = 1; page <= 50; page++) {
      const res = await api.products({ page, pageSize: 48, sort: 'newest' }, { revalidate: 3600 });
      products = products.concat(res.data);
      if (page >= res.meta.totalPages) break;
    }
  } catch {
    // The API is down: the static pages are still listed.
  }
  const entry = (path: string, lastModified?: string): MetadataRoute.Sitemap =>
    LOCALES.map((l) => ({
      url: `${base}/${l}${path}`,
      lastModified,
      alternates: { languages: Object.fromEntries(LOCALES.map((o) => [o, `${base}/${o}${path}`])) },
    }));
  return [
    ...entry(''),
    ...entry('/products'),
    ...categories.flatMap((c) => entry(`/c/${c.slug}`)),
    ...products.flatMap((p) => entry(`/p/${p.slug}`, p.createdAt)),
    ...['/about', '/delivery-returns', '/privacy', '/terms', '/track'].flatMap((p) => entry(p)),
  ];
}
