import type { Prisma } from '@prisma/client';
import sharp from 'sharp';

import type { PrismaService } from '../../prisma/prisma.service';
import { shopCategorySchema } from '../../shared-contract/shop';
import { ShopCatalogueService } from './shop-catalogue.service';

/**
 * The picture on a category's card: the first photo of its first product in the
 * shop's own order (BUSINESS_LOGIC §24, owner 2026-12-25).
 */
interface Made {
  id: string;
  category: string;
  qty?: number;
  /** Kept for merchants, never sold online. */
  kept?: number;
  held?: number;
  featured?: boolean;
  order?: number;
  day?: number;
  published?: boolean;
  price?: number;
  photos?: string[];
  gallery?: string[];
}
const uuid = (s: string) =>
  `${s.charCodeAt(0).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const key = (photo: string) => `products/x/${photo}-original.webp`;

function shopWith(products: Made[], categories = ['Bags', 'Headsets']) {
  const calls: string[] = [];
  const answer =
    <T>(name: string, from: (args: never) => T) =>
    (args: never) => {
      calls.push(name);
      return Promise.resolve(from(args));
    };
  const price = (p: Made) =>
    (p.price ?? 100) > 0
      ? [
          {
            channel: 'B2C',
            currency: 'EGP',
            amount: String(p.price ?? 100),
            effectiveTo: null,
          },
        ]
      : [{ channel: 'B2C', currency: 'EGP', amount: '0', effectiveTo: null }];
  const row = (p: Made) => ({
    id: p.id,
    minStock: null,
    websiteFeatured: p.featured ?? false,
    websiteSortOrder: p.order ?? 0,
    createdAt: new Date(Date.UTC(2026, 0, p.day ?? 1)),
    websiteGalleryUrls: p.gallery ?? null,
    fileAssets: (p.photos ?? []).slice(0, 1).map((name) => ({
      objectKey: key(name),
      derivatives: [{ objectKey: key(name).replace('original', 'card') }],
    })),
  });
  const db = {
    product: {
      findMany: answer(
        'products',
        ({ where }: { where: Prisma.ProductWhereInput }) => {
          if (where.websiteKeepBack) {
            return products
              .filter((p) => p.kept)
              .map((p) => ({ id: p.id, websiteKeepBack: p.kept }));
          }
          // What the shop may list at all is the query's to say.
          expect(where.AND).toContainEqual(
            expect.objectContaining({ publishedOnWebsite: true }),
          );
          return products
            .filter((p) => p.published !== false)
            .map((p) => ({ id: p.id, prices: price(p) }));
        },
      ),
    },
    inventoryBatch: {
      findMany: answer('costs', () => []),
      groupBy: answer('stock', () =>
        products.map((p) => ({
          productId: p.id,
          _sum: { saleableQty: p.qty ?? 9 },
        })),
      ),
    },
    inventoryReservation: {
      findMany: answer('holds', () =>
        products
          .filter((p) => p.held)
          .map((p) => ({ qty: p.held, batch: { productId: p.id } })),
      ),
    },
    category: {
      findMany: answer(
        'categories',
        ({
          select,
        }: {
          select: { products: { where: { id: { in: string[] } } } };
        }) => {
          const listed = select.products.where.id.in;
          return categories
            .map((name) => ({
              id: uuid(name),
              slug: name.toLowerCase(),
              name,
              nameAr: null,
              products: products
                .filter((p) => p.category === name && listed.includes(p.id))
                .map(row),
            }))
            .filter((c) => c.products.length > 0);
        },
      ),
    },
  };
  const shop = new ShopCatalogueService(db as unknown as PrismaService);
  const get = jest.fn((k: string): Promise<Buffer> =>
    Promise.reject(new Error(`nothing at ${k}`)),
  );
  const warn = jest.fn();
  Object.assign(shop, { storage: { get }, logger: { warn } });
  return { shop, get, warn, calls };
}
const pictures = async (products: Made[]) => {
  const list = await shopWith(products).shop.categories('http://api/v1');
  for (const c of list) expect(() => shopCategorySchema.parse(c)).not.toThrow();
  return list.map(
    (c) => c.imageUrl && c.imageUrl.replace(/.*\/x\/|-card\.webp$/g, ''),
  );
};

describe("a category's picture", () => {
  it("is each category's own first product's first photo, at the size and address the product cards use", async () => {
    const { shop } = shopWith([
      { id: 'a', category: 'Bags', photos: ['bag', 'bag-back'] },
      { id: 'b', category: 'Headsets', photos: ['headset'], featured: true },
    ]);
    const list = await shop.categories('http://api/v1');
    expect(list.map((c) => [c.name, c.productCount, c.imageUrl])).toEqual([
      ['Bags', 1, 'http://api/v1/portal/images/products/x/bag-card.webp'],
      [
        'Headsets',
        1,
        'http://api/v1/portal/images/products/x/headset-card.webp',
      ],
    ]);
  });

  it('goes by the order the shop lists in: sold out last, then starred, then the partner’s order, then the oldest', async () => {
    const bag = (id: string, over: Partial<Made>): Made => ({
      id,
      category: 'Bags',
      photos: [id],
      ...over,
    });
    // A starred product that is sold out, or whose last units are held, gives way to a plain one.
    expect(
      await pictures([
        bag('star-gone', { featured: true, qty: 0 }),
        bag('star-held', { featured: true, qty: 2, held: 2 }),
        bag('star-kept', { featured: true, qty: 60, kept: 60 }),
        bag('plain', { day: 9 }),
      ]),
    ).toEqual(['plain']);
    expect(
      await pictures([
        bag('old', { day: 1 }),
        bag('star', { featured: true, day: 9 }),
      ]),
    ).toEqual(['star']);
    expect(
      await pictures([
        bag('later', { order: 2, day: 1 }),
        bag('sooner', { order: 1, day: 9 }),
      ]),
    ).toEqual(['sooner']);
    expect(
      await pictures([bag('new', { day: 9 }), bag('old', { day: 1 })]),
    ).toEqual(['old']);
    // Everything sold out: still a picture.
    expect(await pictures([bag('gone', { qty: 0 })])).toEqual(['gone']);
  });

  it('passes over a product with no photo, one that is not published and one with no price', async () => {
    expect(
      await pictures([
        { id: 'no-photo', category: 'Bags', featured: true },
        {
          id: 'hidden',
          category: 'Bags',
          featured: true,
          published: false,
          photos: ['hidden'],
        },
        {
          id: 'free',
          category: 'Bags',
          featured: true,
          price: 0,
          photos: ['free'],
        },
        { id: 'shown', category: 'Bags', photos: ['shown'] },
      ]),
    ).toEqual(['shown']);
  });

  it('is a gallery address when the product has no upload, and null when no product has any photo', async () => {
    const { shop, get } = shopWith([
      { id: 'a', category: 'Bags', gallery: ['https://pics.example/a.jpg'] },
      { id: 'b', category: 'Headsets' },
      { id: 'c', category: 'Headsets', gallery: [] },
    ]);
    expect(
      (await shop.categories('')).map((c) => [c.imageUrl, c.imageCutOut]),
    ).toEqual([
      ['https://pics.example/a.jpg', null],
      [null, null],
    ]);
    expect(get).not.toHaveBeenCalled();
  });

  it('asks the database the same number of times for one category as for twelve', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `C${i}`);
    const make = (name: string) => [
      { id: `${name}-1`, category: name, photos: [name] },
      { id: `${name}-2`, category: name },
    ];
    const one = shopWith(make('C0'), ['C0']);
    await one.shop.categories('');
    const many = shopWith(names.flatMap(make), names);
    expect(await many.shop.categories('')).toHaveLength(12);
    expect(many.calls).toEqual(one.calls);
    // The stock is one question (three reads: the shelf, the holds, what is kept for merchants), on top of the three there were.
    expect(one.calls.sort()).toEqual(
      ['categories', 'costs', 'holds', 'products', 'products', 'stock'].sort(),
    );
  });

  describe('where the product is in it', () => {
    const cut = () =>
      sharp({
        create: { width: 200, height: 200, channels: 4, background: '#0000' },
      })
        .composite([
          {
            input: {
              create: {
                width: 100,
                height: 40,
                channels: 3,
                background: '#111',
              },
            },
            left: 50,
            top: 80,
          },
        ])
        .webp()
        .toBuffer();
    const bag: Made = { id: 'a', category: 'Bags', photos: ['bag'] };

    it('is read from the smallest copy, once, however often the page is asked for', async () => {
      const { shop, get } = shopWith([bag]);
      get.mockImplementation(cut);
      const [first] = await shop.categories('');
      expect(first.imageCutOut).toEqual({
        // The block is at 50, 80 and is 100 by 40, with one dot more around it.
        x: 0.245,
        y: 0.395,
        width: 0.51,
        height: 0.21,
        ratio: 1,
      });
      expect((await shop.categories(''))[0].imageCutOut).toEqual(
        first.imageCutOut,
      );
      expect(get.mock.calls).toEqual([['products/x/bag-thumb.webp']]);
    });

    it('is null when the photo cannot be read, the category still comes, and it is asked again next time', async () => {
      const { shop, get, warn } = shopWith([bag]);
      const [c] = await shop.categories('http://api');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('bag-thumb.webp'),
      );
      expect(c.imageCutOut).toBeNull();
      expect(c.imageUrl).toContain('bag-card.webp');
      get.mockResolvedValueOnce(Buffer.from('not a picture'));
      expect((await shop.categories(''))[0].imageCutOut).toBeNull();
      get.mockImplementation(cut);
      expect((await shop.categories(''))[0].imageCutOut).not.toBeNull();
    });

    it('does not hold the page up when the photo store does not answer', async () => {
      jest.useFakeTimers();
      try {
        const { shop, get } = shopWith([bag]);
        get.mockImplementation(() => new Promise(() => undefined));
        const answer = shop.categories('');
        await jest.advanceTimersByTimeAsync(2000);
        expect((await answer)[0].imageCutOut).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
