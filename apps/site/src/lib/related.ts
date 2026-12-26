import type { ShopProduct } from '@sf/shared';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';

/** Most of what is offered beside a product. */
const RELATED = 4;

const list = (category?: string) =>
  api
    .products({ sort: 'featured', pageSize: 12, ...(category && { category }) }, { revalidate: CATALOGUE_REVALIDATE })
    .then((r) => r.data)
    .catch(() => [] as ShopProduct[]);
const canBuy = (p: ShopProduct) => p.stockBand !== 'OUT_OF_STOCK';

/**
 * What else a buyer can order today (owner 2026-12-24: "Similar products on the
 * product page: need"): the same category first, then the rest of the shop.
 * Never a sold-out one, which would lead to another dead end. None is no reason
 * to fail the page.
 */
export async function relatedProducts(p: ShopProduct): Promise<ShopProduct[]> {
  const [same, all] = await Promise.all([p.category?.slug ? list(p.category.slug) : [], list()]);
  const seen = new Set([p.id]);
  return [...same, ...all].filter((x) => canBuy(x) && !seen.has(x.id) && seen.add(x.id)).slice(0, RELATED);
}

/** What a guide's reader can order today of the things it helps to choose; none when the shop has no such category. */
export const productsOf = async (category: string): Promise<ShopProduct[]> => (await list(category)).filter(canBuy).slice(0, RELATED);
