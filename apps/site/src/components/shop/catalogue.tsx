import { shopProductSortSchema, type ShopCategory, type ShopProductSort } from '@sf/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import { SearchBox } from '@/components/layout/header-search';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { pick } from '@/lib/localise';
import { Pagination } from './pagination';
import { ProductCard } from './product-card';
import { SortSelect } from './sort-select';

export const CATALOGUE_PAGE_SIZE = 12;

export interface CatalogueParams {
  search?: string;
  sort?: string;
  page?: string;
}

export function readCatalogueParams(sp: Record<string, string | string[] | undefined>): { search: string; sort: ShopProductSort; page: number } {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const sort = shopProductSortSchema.safeParse(one(sp.sort));
  const page = Math.max(1, Math.floor(Number(one(sp.page)) || 1));
  return { search: one(sp.search).trim().slice(0, 80), sort: sort.success ? sort.data : 'featured', page };
}

/** The catalogue grid: category chips, sort, the products of one page, and the page bar. Filters live in the URL. */
export async function Catalogue({
  categories,
  category,
  search,
  sort,
  page,
  basePath,
  title,
}: {
  categories: ShopCategory[];
  category?: ShopCategory;
  search: string;
  sort: ShopProductSort;
  page: number;
  basePath: string;
  title: string;
}) {
  const t = await getTranslations('products');
  const locale = (await getLocale()) as Locale;
  const list = await api.products({ category: category?.slug, search, sort, page, pageSize: CATALOGUE_PAGE_SIZE }, { revalidate: CATALOGUE_REVALIDATE });
  const query = (over: Record<string, string | number | undefined>) => {
    const q: Record<string, string> = {};
    const merged = { search: search || undefined, sort: sort === 'featured' ? undefined : sort, ...over };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '' && !(k === 'page' && String(v) === '1')) q[k] = String(v);
    return q;
  };
  const filtered = Boolean(search) || sort !== 'featured';

  return (
    <div className="wrap pb-16">
      {/* The buyer's own words keep their case and direction: only the frame around them is display type. */}
      <h1 className="disp page-h pt-4">{search ? t.rich('searchTitle', { q: search, query: (c) => <bdi className="query">{c}</bdi> }) : title}</h1>
      <div className="only-ph"><SearchBox variant="catalogue" /></div>
      <div className="tools">
        <nav className="chips scrollbar-clean" aria-label={t('categoryLabel')}>
          <Link scroll={false} href={{ pathname: '/products', query: query({}) }} className="chip" aria-current={!category ? 'page' : undefined}>
            {t('allCategories')}
          </Link>
          {categories.map((c) => (
            <Link key={c.id} href={{ pathname: `/c/${c.slug}`, query: query({}) }} className="chip" aria-current={category?.id === c.id ? 'page' : undefined}>
              {pick(locale, c.name, c.nameAr)}
            </Link>
          ))}
          {search && list.data.length > 0 && (
            <Link scroll={false} href={basePath} className="chip">
              {t('clear')}
            </Link>
          )}
        </nav>
        <SortSelect value={sort} />
      </div>
      {list.data.length === 0 ? (
        <div className="card flex flex-col items-start gap-3">
          <p className="lead">{search ? t('emptySearch', { q: search }) : t('empty')}</p>
          {filtered && (
            <Link scroll={false} href={basePath} className="btn btn-ghost">
              {t('clear')}
            </Link>
          )}
        </div>
      ) : (
        <div className="board four">
          {list.data.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
      <Pagination meta={list.meta} basePath={basePath} query={query} />
    </div>
  );
}
