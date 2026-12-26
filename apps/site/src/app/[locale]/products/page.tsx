import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Catalogue, catalogueAddress, readCatalogueParams } from '@/components/shop/catalogue';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { productsText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { pageCard } from '@/lib/share-picture';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale } = await params;
  const list = readCatalogueParams(await searchParams);
  const [t, config, categories, { products, path }] = await Promise.all([
    getTranslations({ locale, namespace: 'search' }),
    api.config({ revalidate: 60 }),
    api.categories({ revalidate: CATALOGUE_REVALIDATE }).catch(() => []),
    catalogueAddress('/products', locale, list),
  ]);
  const text = productsText(t, locale, config, categories, products, list.page);
  return pageMeta({ locale, path, text, picture: pageCard('products', locale, text.title) });
}

export default async function ProductsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('products');
  const { search, sort, page } = readCatalogueParams(await searchParams);
  const categories = await api.categories({ revalidate: CATALOGUE_REVALIDATE }).catch(() => []);
  return <Catalogue categories={categories} search={search} sort={sort} page={page} basePath="/products" title={t('title')} />;
}
