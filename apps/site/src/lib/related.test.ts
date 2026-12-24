import type { ShopProduct } from '@sf/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { relatedProducts } from '@/lib/related';

const p = (id: string, stockBand: ShopProduct['stockBand'] = 'IN_STOCK', category = 'headsets') =>
  ({ id, slug: id, stockBand, category: { slug: category } }) as unknown as ShopProduct;
const serve = (same: ShopProduct[], all: ShopProduct[]) =>
  vi.spyOn(api, 'products').mockImplementation(async (q) => ({ data: (q as { category?: string }).category ? same : all }) as never);
const ids = async (x: ShopProduct) => (await relatedProducts(x)).map((r) => r.id);

describe('what else can be ordered, beside a product', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('its own category first, then the rest, never itself and never one twice', async () => {
    serve([p('me'), p('a')], [p('me'), p('bag', 'IN_STOCK', 'bags'), p('a'), p('b')]);
    expect(await ids(p('me'))).toEqual(['a', 'bag', 'b']);
  });
  it('never a sold-out product: that is another dead end', async () => {
    serve([p('gone', 'OUT_OF_STOCK'), p('few', 'LOW_STOCK')], [p('gone2', 'OUT_OF_STOCK')]);
    expect(await ids(p('me', 'OUT_OF_STOCK'))).toEqual(['few']);
  });
  it('four at the most', async () => {
    serve(['a', 'b', 'c', 'd', 'e'].map((x) => p(x)), []);
    expect(await ids(p('me'))).toHaveLength(4);
  });
  it('a product with no category, and a list that fails, never break the page', async () => {
    serve([], [p('a')]);
    expect(await ids({ ...p('me'), category: null })).toEqual(['a']);
    vi.spyOn(api, 'products').mockRejectedValue(new Error('down'));
    expect(await ids(p('me'))).toEqual([]);
  });
});
