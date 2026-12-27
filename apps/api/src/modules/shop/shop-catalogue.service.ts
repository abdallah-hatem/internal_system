import { type CutOut, cutOutOf } from '../files/cut-out';
import { mediaUrl } from '../files/r2';
import { storageForEnvironment, type StorageAdapter } from '../files/storage';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { notFound } from '../../common/api-error';
import { shopStock } from '../../common/available-stock';
import { listPricesFor } from '../../common/default-price';
import { netUnitsSold, SOLD_LINE_WHERE } from '../../common/units-sold';
import { resolveStockBand } from '../website/website.service';
import {
  productContentSchema,
  shopProductQuerySchema,
  type ShopCategory,
  type ShopProduct,
} from '../../shared-contract/shop';
import { parseOrRefuse } from './zod-refusal';

/** Active, published, with an address: on the shop as soon as it has a price. */
const PUBLISHED: Prisma.ProductWhereInput = {
  status: 'ACTIVE',
  publishedOnWebsite: true,
  slug: { not: null },
};

type Db = Pick<Prisma.TransactionClient, 'product' | 'inventoryBatch'>;

/**
 * What the shop sells and for how much (BUSINESS_LOGIC §24). The one
 * definition: the catalogue lists by it, checkout refuses and charges by it.
 *
 * The price is the office's retail price, else the default, landed + 20%
 * (owner 2026-12-23; `common/default-price.ts`). A product with neither was
 * never costed, and one set at 0 is not for sale: neither is listed. The price
 * leaves here as a figure only, never saying it is a default: that would hand
 * the public the landed cost.
 */
export async function shopPrices(
  db: Db,
  narrow: Prisma.ProductWhereInput = {},
): Promise<Map<string, string>> {
  const products = await db.product.findMany({
    where: { AND: [PUBLISHED, narrow] },
    select: {
      id: true,
      prices: {
        where: { channel: 'B2C', effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
        select: {
          channel: true,
          currency: true,
          amount: true,
          effectiveTo: true,
        },
      },
    },
  });
  const listed = new Map<string, string>();
  for (const [id, { B2C }] of await listPricesFor(db, products)) {
    if (B2C && Number(B2C.amount) > 0) listed.set(id, B2C.amount);
  }
  return listed;
}

/**
 * The price before the offer, as the store shows it (§24, owner 2026-12-27), or
 * null. Only while it is above the price: a price raised since to it or past it
 * ends the offer by itself, so the store never claims a saving there is not.
 */
export function offerFrom(
  oldPrice: Prisma.Decimal | null | undefined,
  priceEgp: string | null | undefined,
): string | null {
  return oldPrice && priceEgp && oldPrice.gt(priceEgp)
    ? oldPrice.toFixed(2)
    : null;
}

/** The listed products, as a filter. */
export const among = (prices: Map<string, unknown>) => ({
  id: { in: [...prices.keys()] },
});

const PRODUCT_INCLUDE = {
  category: {
    select: {
      id: true,
      slug: true,
      name: true,
      nameAr: true,
      shownInShop: true,
    },
  },
  fileAssets: {
    where: { variant: 'ORIGINAL' as const },
    orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
    select: {
      objectKey: true,
      derivatives: {
        where: { variant: 'CARD' as const },
        select: { objectKey: true },
      },
    },
  },
} satisfies Prisma.ProductInclude;

type Row = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

/** What a category's picture is chosen by: its products' place in the shop's order, and the first photo of each. */
const PICTURE_SELECT = {
  id: true,
  minStock: true,
  websiteFeatured: true,
  websiteSortOrder: true,
  createdAt: true,
  websiteGalleryUrls: true,
  fileAssets: { ...PRODUCT_INCLUDE.fileAssets, take: 1 },
} satisfies Prisma.ProductSelect;

/** How long a category waits to learn where the product is in its photo. Without the answer the photo is shown framed. */
const PHOTO_WAIT_MS = 2000;

/**
 * The public catalogue. Never a cost, a batch, a cycle or a count: the stock
 * is a band, worked out from what can be sold now (`shopStock`, which
 * takes live holds and what is kept for merchants off the shelf).
 */
@Injectable()
export class ShopCatalogueService {
  private readonly logger = new Logger(ShopCatalogueService.name);
  private storage: StorageAdapter = storageForEnvironment();
  /** By file: a stored photo never changes, a new one is a new file. */
  private cutOuts = new Map<string, CutOut | null>();

  constructor(private prisma: PrismaService) {}

  /**
   * The categories with something listed, each with the photo of its first
   * product in the shop's own order (owner 2026-12-25). The stock is asked
   * once for all of them, never once each.
   */
  async categories(imageBase: string): Promise<ShopCategory[]> {
    const listed = among(await shopPrices(this.prisma));
    const rows = await this.prisma.category.findMany({
      // Switched on (it is unless a partner turned it off) and holding something listed.
      where: {
        slug: { not: null },
        shownInShop: true,
        products: { some: listed },
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        slug: true,
        name: true,
        nameAr: true,
        products: { where: listed, select: PICTURE_SELECT },
      },
    });
    const inOrder = shopOrder(
      await this.soldOut(rows.flatMap((c) => c.products)),
    );
    return Promise.all(
      rows.map(async (c) => {
        const first = [...c.products]
          .sort(inOrder)
          .find((p) => photosOf(p, imageBase).length > 0);
        return {
          id: c.id,
          slug: c.slug!,
          name: c.name,
          nameAr: c.nameAr,
          productCount: c.products.length,
          imageUrl: first ? photosOf(first, imageBase)[0] : null,
          imageCutOut: await this.cutOut(first?.fileAssets[0]),
        };
      }),
    );
  }

  /** Of these, the ones that cannot be bought now. */
  private async soldOut(
    rows: Pick<Row, 'id' | 'minStock'>[],
  ): Promise<Set<string>> {
    const available = await shopStock(
      this.prisma,
      rows.map((r) => r.id),
    );
    return new Set(
      rows
        .filter((r) => bandOf(r, available) === 'OUT_OF_STOCK')
        .map((r) => r.id),
    );
  }

  /** Units sold less what came back, to shops and riders alike: the count Analytics ranks by (`units-sold.ts`). Never sent out. */
  private async unitsSold(rows: { id: string }[]) {
    const lines = await this.prisma.saleItem.findMany({
      where: { productId: { in: rows.map((r) => r.id) }, ...SOLD_LINE_WHERE },
      select: {
        productId: true,
        quantity: true,
        returnItems: { select: { qty: true } },
      },
    });
    const sold = new Map<string, number>();
    for (const line of lines) {
      const before = sold.get(line.productId) ?? 0;
      sold.set(line.productId, before + netUnitsSold([line]).toNumber());
    }
    return sold;
  }

  /** Read from the smallest copy of the photo, once. A photo that cannot be read is shown framed, never a failed page. */
  private async cutOut(photo?: { objectKey: string }): Promise<CutOut | null> {
    if (!photo) return null;
    const key = photo.objectKey.replace(/-original\.webp$/, '-thumb.webp');
    const known = this.cutOuts.get(key);
    if (known !== undefined) return known;
    let timer: NodeJS.Timeout | undefined;
    try {
      const found = await Promise.race([
        this.storage.get(key).then(cutOutOf),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('took too long')),
            PHOTO_WAIT_MS,
          );
        }),
      ]);
      this.cutOuts.set(key, found);
      return found;
    } catch (e) {
      this.logger.warn(`Category photo ${key}: ${(e as Error).message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * One page of products. Sorted in memory: a price sort orders by a related
   * row Prisma cannot order by, and the published catalogue is hundreds of
   * products, not millions.
   */
  async list(query: unknown, imageBase: string) {
    const q = parseOrRefuse(shopProductQuerySchema, query);
    const and: Prisma.ProductWhereInput[] = [];
    if (q.category) and.push({ category: { slug: q.category } });
    if (q.featured) and.push({ websiteFeatured: true });
    if (q.search) {
      and.push({
        OR: [
          { name: { contains: q.search, mode: 'insensitive' } },
          { nameAr: { contains: q.search, mode: 'insensitive' } },
          { sku: { contains: q.search, mode: 'insensitive' } },
        ],
      });
    }
    const prices = await shopPrices(this.prisma, { AND: and });
    const rows = await this.prisma.product.findMany({
      where: among(prices),
      include: PRODUCT_INCLUDE,
    });
    const price = (r: Row) => Number(prices.get(r.id));
    // What can be bought comes before what is sold out (owner 2026-12-24), in
    // the shop's own order only: a chosen sort is what it says.
    const soldOut =
      q.sort === 'featured' || q.sort === 'best_sellers'
        ? await this.soldOut(rows)
        : new Set<string>();
    const sold =
      q.sort === 'best_sellers'
        ? await this.unitsSold(rows)
        : new Map<string, number>();
    const sorters: Record<typeof q.sort, (a: Row, b: Row) => number> = {
      featured: shopOrder(soldOut),
      best_sellers: bestSellers(soldOut, sold),
      newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      price_asc: (a, b) => price(a) - price(b),
      price_desc: (a, b) => price(b) - price(a),
    };
    rows.sort((a, b) => sorters[q.sort](a, b) || a.id.localeCompare(b.id));
    const total = rows.length;
    const page = rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    return {
      data: await this.present(page, prices, imageBase),
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.ceil(total / q.pageSize),
      },
    };
  }

  async bySlug(slug: string, imageBase: string): Promise<ShopProduct> {
    const prices = await shopPrices(this.prisma, { slug });
    const row = await this.prisma.product.findFirst({
      where: among(prices),
      include: PRODUCT_INCLUDE,
    });
    if (!row) throw notFound('product');
    const [product] = await this.present([row], prices, imageBase);
    // Keep the long copy off cards, search suggestions and carts.
    const content = productContentSchema.safeParse(row.content);
    return { ...product, content: content.success ? content.data : null };
  }

  private async present(
    rows: Row[],
    prices: Map<string, string>,
    imageBase: string,
  ) {
    const available = await shopStock(
      this.prisma,
      rows.map((r) => r.id),
    );
    return rows.map((r): ShopProduct => ({
      id: r.id,
      // Nothing to buy, nothing on offer (GUESS, §24).
      oldPriceEgp:
        bandOf(r, available) === 'OUT_OF_STOCK'
          ? null
          : offerFrom(r.websiteOldPrice, prices.get(r.id)),
      slug: r.slug!,
      sku: r.sku,
      name: r.name,
      nameAr: r.nameAr,
      description: r.description,
      descriptionAr: r.descriptionAr,
      // A category kept off the shop has no page, so its product names none.
      category: r.category?.shownInShop
        ? {
            id: r.category.id,
            slug: r.category.slug ?? '',
            name: r.category.name,
            nameAr: r.category.nameAr,
          }
        : null,
      featured: r.websiteFeatured,
      badgeEn: r.websiteBadgeEn,
      badgeAr: r.websiteBadgeAr,
      stockBand: bandOf(r, available),
      priceEgp: prices.get(r.id)!,
      images: photosOf(r, imageBase),
      createdAt: r.createdAt.toISOString(),
    }));
  }
}

function bandOf(
  r: Pick<Row, 'id' | 'minStock'>,
  available: Awaited<ReturnType<typeof shopStock>>,
) {
  return resolveStockBand(
    Number(available.get(r.id) ?? 0),
    r.minStock ? Number(r.minStock) : null,
  );
}

/** The home page's Best sellers (owner 2026-12-27, "make it follow stars first"): the starred, in stock or not, then what can be bought, each by units sold. */
function bestSellers(soldOut: Set<string>, sold: Map<string, number>) {
  const rest = shopOrder(soldOut);
  const units = (id: string) => sold.get(id) ?? 0;
  return (a: Row, b: Row) =>
    Number(b.websiteFeatured) - Number(a.websiteFeatured) ||
    Number(soldOut.has(a.id)) - Number(soldOut.has(b.id)) ||
    units(b.id) - units(a.id) ||
    rest(a, b);
}

/** The shop's own order: what can be bought, then the starred, then the partner's order, then the oldest. */
function shopOrder(soldOut: Set<string>) {
  type Placed = Pick<
    Row,
    'id' | 'websiteFeatured' | 'websiteSortOrder' | 'createdAt'
  >;
  return (a: Placed, b: Placed) =>
    Number(soldOut.has(a.id)) - Number(soldOut.has(b.id)) ||
    Number(b.websiteFeatured) - Number(a.websiteFeatured) ||
    a.websiteSortOrder - b.websiteSortOrder ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id.localeCompare(b.id);
}

/** A product's photos as the shop shows them: the uploads at card size, then the gallery's addresses. */
function photosOf(
  r: Pick<Row, 'fileAssets' | 'websiteGalleryUrls'>,
  imageBase: string,
): string[] {
  return [
    ...r.fileAssets.map((a) => {
      const key = a.derivatives[0]?.objectKey ?? a.objectKey;
      return mediaUrl(key, `${imageBase}/portal/images/${key}`);
    }),
    ...(Array.isArray(r.websiteGalleryUrls)
      ? (r.websiteGalleryUrls as string[])
      : []),
  ];
}
