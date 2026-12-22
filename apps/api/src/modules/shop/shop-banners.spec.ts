import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { ShopSettingsService } from './shop-settings.service';

/** Home banners (BUSINESS_LOGIC §24, owner 2026-12-22). */
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const banner = (n: number, kind: string, over = {}) => ({
  id: id(n),
  kind,
  targetId: id(n),
  imageId: id(n),
  titleEn: `B${n}`,
  titleAr: '',
  tone: 'dark',
  visible: true,
  ...over,
});
const service = (shopBanners: unknown[], products: object[], cats: object[]) =>
  new ShopSettingsService(
    {
      siteSettings: {
        findUnique: () =>
          Promise.resolve({
            shopBanners,
            shopDeliveryFees: [],
            shopPages: {},
            shopCodMaxTotalEgp: null,
            shopFreeDeliveryFromEgp: null,
          }),
      },
      product: { findMany: () => Promise.resolve(products) },
      category: { findMany: () => Promise.resolve(cats) },
    } as unknown as PrismaService,
    {} as AuditService,
  );
const category = (n: number, listed: number, shownInShop = true) => ({
  id: id(n),
  name: `C${n}`,
  nameAr: null,
  slug: `c-${n}`,
  shownInShop,
  _count: { products: listed },
});

describe('home banners', () => {
  it('a category with nothing on sale, or kept off the shop, keeps its banner, with no page of its own to open', async () => {
    const s = service(
      [banner(1, 'category'), banner(2, 'category'), banner(3, 'category')],
      [],
      [category(1, 3), category(2, 0), category(3, 5, false)],
    );
    const { banners } = await s.publicConfig();
    expect(banners!.map((b) => [b.titleEn, b.slug])).toEqual([
      ['B1', 'c-1'],
      ['B2', ''],
      ['B3', ''],
    ]);
  });

  it('a product that is not on sale, a deleted category and a hidden banner do not show', async () => {
    const s = service(
      [
        banner(1, 'product'),
        banner(2, 'category'),
        banner(3, 'category', { visible: false }),
      ],
      [],
      [category(3, 1)],
    );
    expect((await s.publicConfig()).banners).toEqual([]);
  });
});
