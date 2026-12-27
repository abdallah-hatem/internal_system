import { shopProductSortSchema, type ShopCategory, type ShopProductSort } from '@sf/shared';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { FontsAhead } from '@/components/layout/fonts';
import { SearchBox } from '@/components/layout/header-search';
import { JsonLd } from '@/components/seo/json-ld';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { fontsAhead } from '@/lib/fonts';
import { pick } from '@/lib/localise';
import { breadcrumbs, productList } from '@/lib/structured-data';
import { Chips } from './chips';
import { PagedResults } from './page-link';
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

type ListParams = { category?: ShopCategory; search: string; sort: ShopProductSort; page: number };

/** One page of the catalogue, as the page and what it says about itself both read it. */
export const catalogueList = ({ category, search, sort, page }: ListParams) =>
  api.products({ category: category?.slug, search, sort, page, pageSize: CATALOGUE_PAGE_SIZE }, { revalidate: CATALOGUE_REVALIDATE });

/** The filters as they stand in the address; what is not chosen, and page one, are not written. */
export function catalogueQuery({ search, sort, page }: Partial<Omit<ListParams, 'category'>>): Record<string, string> {
  return { ...(search && { search }), ...(sort && sort !== 'featured' && { sort }), ...(page && page > 1 && { page: String(page) }) };
}

/**
 * What a list tells a search engine about its address (§24): each page of it is a page of its own, a sort is the same page
 * in another order, and a search is the buyer's own. A page after the last goes to the last one, since lists get shorter.
 */
export async function catalogueAddress(basePath: string, locale: Locale, params: ListParams) {
  const list = await catalogueList(params);
  const last = Math.max(1, list.meta.totalPages);
  if (!params.search && params.page > last) {
    const query = new URLSearchParams(catalogueQuery({ ...params, page: last })).toString();
    redirect(`/${locale}${basePath}${query && `?${query}`}`);
  }
  return { products: list.data, path: params.search ? null : `${basePath}${params.page > 1 ? `?page=${params.page}` : ''}` };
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
  const perf = await getTranslations('performance');
  const nav = await getTranslations('nav');
  const locale = (await getLocale()) as Locale;
  const list = await catalogueList({ category, search, sort, page });
  const query = (over: { page?: number }) => catalogueQuery({ search, sort, ...over });
  const filtered = Boolean(search) || sort !== 'featured';
  const pastLast = list.meta.total > 0 && !list.data.length;

  const recovery = pastLast
    ? { pathname: basePath, query: query({}) }
    : filtered || page > 1 ? basePath : '/products';
  const recoveryLabel = pastLast || (page > 1 && !filtered) ? t('first') : filtered ? t('clear') : t('title');

  return (
    <div className="wrap pb-16 catalogue">
      {!search && <JsonLd things={[breadcrumbs(locale, [{ name: nav('home'), path: '' }, { name: title, path: basePath }]), ...productList(locale, title, list.data, (page - 1) * CATALOGUE_PAGE_SIZE + 1)]} />}
      <FontsAhead files={fontsAhead.list()} />
      {/* The buyer's own words keep their case and direction: only the frame around them is display type. */}
      <header className="perf-panel catalogue-head">
        <span className="only-ph perf-label"><Icon name="grid" />{nav('shop')}</span>
        <h1 className="disp page-h pt-4">{search ? t.rich('searchTitle', { q: search, query: (c) => <bdi className="query">{c}</bdi> }) : title}</h1>
        <div className="only-ph"><SearchBox variant="catalogue" /></div>
      </header>
      <div className="tools">
        <Chips label={t('categoryLabel')} chosen={category?.id}>
          <Link scroll={false} href={{ pathname: '/products', query: query({}) }} className="chip" aria-current={!category ? 'page' : undefined}>
            {t('allCategories')}
          </Link>
          {categories.map((c) => (
            <Link scroll={false} key={c.id} href={{ pathname: `/c/${c.slug}`, query: query({}) }} className="chip" aria-current={category?.id === c.id ? 'page' : undefined}>
              {pick(locale, c.name, c.nameAr)}
            </Link>
          ))}
          {filtered && list.data.length > 0 && (
            <Link scroll={false} href={basePath} className="chip only-desk">
              {t('clear')}
            </Link>
          )}
        </Chips>
        <div className="catalogue-bar">
          <div className="only-ph catalogue-count" aria-live="polite" {...(search && { 'data-found': list.meta.total, 'data-found-for': search })}>
            {perf('productCount', { count: list.meta.total })}
            {filtered && list.data.length > 0 && <Link scroll={false} href={basePath}>{t('clear')}</Link>}
          </div>
          <SortSelect value={sort} />
        </div>
      </div>
      <PagedResults count={list.data.length} key={JSON.stringify([basePath, search, sort])}>
        {list.data.length === 0 ? (
          <div className="card shop-empty" role="status">
            <Icon name={search ? 'search' : 'box'} />
            <h2>{pastLast ? t('page', { n: page }) : perf(search ? 'noMatches' : 'noProducts')}</h2>
            <p>{pastLast ? t('empty') : search ? perf('trySearch') : category ? perf('browseInstead') : t('empty')}</p>
            {(filtered || category || page > 1) && (
              <Link scroll={false} href={recovery} className="btn btn-ghost">
                {recoveryLabel}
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
        {!!list.data.length && <Pagination meta={list.meta} basePath={basePath} query={query} />}
      </PagedResults>
    </div>
  );
}
