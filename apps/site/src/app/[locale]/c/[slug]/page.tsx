import { Suspense } from 'react';
import { CatalogueSkeleton } from '@/components/shop/shop-skeletons';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { Catalogue, readCatalogueParams } from '@/components/shop/catalogue';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { pick } from '@/lib/localise';
import { alternates } from '@/lib/seo';

// It reads the address's search, sort and page, so it cannot be ready-made.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: Locale; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function find(slug: string) {
  const categories = await api.categories({ revalidate: CATALOGUE_REVALIDATE });
  return { categories, category: categories.find((c) => c.slug === decodeURIComponent(slug)) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const { category } = await find(slug).catch(() => ({ category: undefined }));
  if (!category) return {};
  return { title: pick(locale, category.name, category.nameAr), alternates: alternates(locale, `/c/${category.slug}`) };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const { categories, category } = await find(slug);
  if (!category) notFound();
  const { search, sort, page } = readCatalogueParams(await searchParams);
  return (
    <Suspense fallback={<CatalogueSkeleton />}>
      <Catalogue
        categories={categories}
        category={category}
        search={search}
        sort={sort}
        page={page}
        basePath={`/c/${category.slug}`}
        title={pick(locale, category.name, category.nameAr)}
      />
    </Suspense>
  );
}
