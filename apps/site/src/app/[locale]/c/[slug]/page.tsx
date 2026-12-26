import { Suspense } from 'react';
import { CatalogueSkeleton } from '@/components/shop/shop-skeletons';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { GuideHint } from '@/components/guides/guide-hint';
import { Catalogue, catalogueAddress, readCatalogueParams } from '@/components/shop/catalogue';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { pick } from '@/lib/localise';
import { categoryText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { categoryCard } from '@/lib/share-picture';

// It reads the address's search, sort and page, so it cannot be ready-made.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: Locale; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function find(slug: string) {
  const categories = await api.categories({ revalidate: CATALOGUE_REVALIDATE });
  return { categories, category: categories.find((c) => c.slug === decodeURIComponent(slug)) };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const { category } = await find(slug);
  // Said here too, before anything is sent: a page that has begun has already answered 200.
  if (!category) notFound();
  const list = readCatalogueParams(await searchParams);
  const [t, config, { products, path }] = await Promise.all([
    getTranslations({ locale, namespace: 'search' }),
    api.config({ revalidate: 60 }),
    catalogueAddress(`/c/${category.slug}`, locale, { category, ...list }),
  ]);
  const text = categoryText(t, locale, config, category, products, list.page);
  // One with nothing in it yet is for the buyer who follows a link, not for a search engine to show.
  return pageMeta({ locale, path: category.productCount > 0 ? path : null, text, picture: categoryCard(category, locale, text.title) });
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
      {/* With the products, so that it never stands under their empty places and is pushed down. */}
      <GuideHint category={category.slug} />
    </Suspense>
  );
}
