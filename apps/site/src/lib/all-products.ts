import type { ShopProduct } from '@sf/shared';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';

/** The most the API gives in one page, and far more pages than the shop will fill. */
const PAGE_SIZE = 48;
const MOST_PAGES = 200;

/**
 * Every product the shop lists, for what a search engine reads (the site map, the product file). All of them or an
 * error: a list missing half its products tells Google that the shop stopped selling them.
 */
export async function allProducts(): Promise<ShopProduct[]> {
  const found = new Map<string, ShopProduct>();
  for (let page = 1; page <= MOST_PAGES; page++) {
    const res = await api.products({ page, pageSize: PAGE_SIZE, sort: 'newest' }, { revalidate: CATALOGUE_REVALIDATE });
    // A product added between two pages pushes the last one of a page onto the next: it is listed once.
    for (const p of res.data) found.set(p.id, p);
    if (page >= res.meta.totalPages) break;
  }
  return [...found.values()];
}
