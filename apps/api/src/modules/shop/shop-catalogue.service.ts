import { mediaUrl } from '../files/r2';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { notFound } from '../../common/api-error';
import { availableByProduct } from '../../common/available-stock';
import { listPricesFor } from '../../common/default-price';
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

/**
 * The public catalogue. Never a cost, a batch, a cycle or a count: the stock
 * is a band, worked out from what can be sold now (`availableByProduct`, which
 * already takes live holds — a shop order's included — off the shelf).
 */
@Injectable()
export class ShopCatalogueService {
  constructor(private prisma: PrismaService) {}

  async categories(): Promise<ShopCategory[]> {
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
        _count: { select: { products: { where: listed } } },
      },
    });
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug!,
      name: c.name,
      nameAr: c.nameAr,
      productCount: c._count.products,
      imageUrl: null,
    }));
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
    const soldOut = new Set<string>();
    if (q.sort === 'featured') {
      const available = await availableByProduct(
        this.prisma,
        rows.map((r) => r.id),
      );
      for (const r of rows) {
        if (bandOf(r, available) === 'OUT_OF_STOCK') soldOut.add(r.id);
      }
    }
    const sorters: Record<typeof q.sort, (a: Row, b: Row) => number> = {
      featured: (a, b) =>
        Number(soldOut.has(a.id)) - Number(soldOut.has(b.id)) ||
        Number(b.websiteFeatured) - Number(a.websiteFeatured) ||
        a.websiteSortOrder - b.websiteSortOrder ||
        a.createdAt.getTime() - b.createdAt.getTime(),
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
    const available = await availableByProduct(
      this.prisma,
      rows.map((r) => r.id),
    );
    return rows.map((r): ShopProduct => ({
      id: r.id,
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
      images: [
        ...r.fileAssets.map((a) => {
          const key = a.derivatives[0]?.objectKey ?? a.objectKey;
          return mediaUrl(key, `${imageBase}/portal/images/${key}`);
        }),
        ...(Array.isArray(r.websiteGalleryUrls)
          ? (r.websiteGalleryUrls as string[])
          : []),
      ],
      createdAt: r.createdAt.toISOString(),
    }));
  }
}

function bandOf(
  r: Pick<Row, 'id' | 'minStock'>,
  available: Awaited<ReturnType<typeof availableByProduct>>,
) {
  return resolveStockBand(
    Number(available.get(r.id) ?? 0),
    r.minStock ? Number(r.minStock) : null,
  );
}
