import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Catalogue, readCatalogueParams } from '@/components/shop/catalogue';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { alternates } from '@/lib/seo';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('productsTitle'), alternates: alternates(locale, '/products') };
}

export default async function ProductsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('products');
  const { search, sort, page } = readCatalogueParams(await searchParams);
  const categories = await api.categories({ revalidate: CATALOGUE_REVALIDATE }).catch(() => []);
  return <Catalogue categories={categories} search={search} sort={sort} page={page} basePath="/products" title={t('title')} />;
}
