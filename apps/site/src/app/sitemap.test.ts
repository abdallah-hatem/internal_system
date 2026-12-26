import type { ShopProduct } from '@sf/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES } from '../../mock/data.ts';
import { GUIDES } from '@/content/guides';
import { screws, y30 } from '@/test/fixtures';
import { api, ApiError } from '@/lib/api';
import { siteUrl } from '@/lib/localise';
import sitemap, * as route from './sitemap';

vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: { categories: vi.fn(), products: vi.fn() } }));

const categories = vi.mocked(api.categories);
const products = vi.mocked(api.products);
const base = siteUrl();
const pageOf = (data: ShopProduct[], page = 1, totalPages = 1) => ({ data, meta: { page, pageSize: 48, total: data.length, totalPages } }) as Awaited<ReturnType<typeof api.products>>;
const many = (from: number, n: number) => Array.from({ length: n }, (_, i): ShopProduct => ({ ...y30, id: `id-${from + i}`, slug: `p-${from + i}` }));

beforeEach(() => {
  categories.mockReset().mockResolvedValue(CATEGORIES);
  products.mockReset().mockResolvedValue(pageOf([y30, screws]));
});

describe('the site map', () => {
  it('is never made with the build, when no API answers', () => {
    expect(route.dynamic).toBe('force-dynamic');
    expect('revalidate' in route).toBe(false);
  });

  it('lists every page in both languages, each naming both and the Arabic one for everybody else', async () => {
    const rows = await sitemap();
    const paths = rows.map((r) => r.url.slice(base.length));
    expect(paths).toEqual(expect.arrayContaining(['/ar', '/en', '/ar/products', '/en/c/bags', '/ar/p/y30-headset', '/en/p/universal-screws-177', '/ar/terms', '/en/track']));
    expect(new Set(paths).size).toBe(paths.length);
    for (const r of rows) {
      const path = r.url.slice(base.length).replace(/^\/(ar|en)/, '');
      expect(r.alternates!.languages).toEqual({ ar: `${base}/ar${path}`, en: `${base}/en${path}`, 'x-default': `${base}/ar${path}` });
    }
  });

  it('never lists a page that is not to be found', async () => {
    const paths = (await sitemap()).map((r) => r.url);
    expect(paths.filter((u) => /cart|checkout|order|confirm|account|preview/.test(u))).toEqual([]);
  });

  it('names no date of change but a guide its own: the shop does not know another', async () => {
    const rows = await sitemap();
    expect(rows.filter((r) => r.changeFrequency || r.priority)).toEqual([]);
    const dated = rows.filter((r) => r.lastModified).map((r) => [r.url.slice(base.length), r.lastModified]);
    expect(dated).toEqual(GUIDES.flatMap((g) => ['ar', 'en'].map((l) => [`/${l}/guides/${g.slug}`, g.updated])));
  });

  it('carries the photos, with what would break the file escaped', async () => {
    products.mockResolvedValue(pageOf([{ ...y30, images: ['https://m.example/a.webp?x=1&y=2', 'https://m.example/b.webp'] }, screws]));
    const rows = await sitemap();
    expect(rows.find((r) => r.url.endsWith('/ar/p/y30-headset'))!.images).toEqual(['https://m.example/a.webp?x=1&amp;y=2', 'https://m.example/b.webp']);
    expect(rows.find((r) => r.url.endsWith(screws.slug))!.images).toBeUndefined();
  });

  it('reads every page of the products, and lists one that moved between two pages once', async () => {
    const pages = [many(0, 48), many(47, 48), many(95, 3)];
    products.mockImplementation(async (q) => pageOf(pages[(q.page ?? 1) - 1]!, q.page, 3));
    const slugs = (await sitemap()).filter((r) => r.url.includes('/ar/p/')).map((r) => r.url.split('/p/')[1]);
    expect(slugs).toEqual(Array.from({ length: 98 }, (_, i) => `p-${i}`));
  });

  it('leaves out a category with nothing in it, and a shop with no products still lists its own pages', async () => {
    categories.mockResolvedValue([{ ...CATEGORIES[0]!, productCount: 0 }, CATEGORIES[1]!]);
    products.mockResolvedValue(pageOf([], 1, 0));
    const paths = (await sitemap()).map((r) => r.url.slice(base.length));
    expect(paths.filter((p) => p.startsWith('/ar/c/'))).toEqual(['/ar/c/bags']);
    expect(paths).toContain('/ar/products');
  });

  it.each(['the categories', 'the products', 'a later page of the products'])('fails when %s do not answer, rather than show a shop without them', async (what) => {
    const down = new ApiError('NETWORK', 'down', 0);
    if (what === 'the categories') categories.mockRejectedValue(down);
    else if (what === 'the products') products.mockRejectedValue(down);
    else products.mockImplementation(async (q) => { if (q.page === 2) throw down; return pageOf(many(0, 48), 1, 2); });
    await expect(sitemap()).rejects.toThrow('down');
  });
});
