import { mediaUrl } from '../files/r2';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { notFound } from '../../common/api-error';
import { availableByProduct } from '../../common/available-stock';
import { resolveStockBand } from '../website/website.service';
import {
  productContentSchema,
  shopProductQuerySchema,
  type ShopCategory,
  type ShopProduct,
} from '../../shared-contract/shop';
import { parseOrRefuse } from './zod-refusal';

/**
 * What a product needs to be on the shop (BUSINESS_LOGIC §24, 2026-12-17):
 * active, published, an address, and a current B2C price. The one definition —
 * the catalogue lists by it and placing an order refuses by it, so a product
 * the site shows is a product the site can sell, and the other way round.
 */
export const LISTABLE: Prisma.ProductWhereInput = {
  status: 'ACTIVE',
  publishedOnWebsite: true,
  slug: { not: null },
  prices: { some: { channel: 'B2C', effectiveTo: null, amount: { gt: 0 } } },
};

/**
 * A category the shop offers: switched on (it is unless a partner turned it
 * off) and holding something listed. The one definition of it.
 */
export const LISTED_CATEGORY: Prisma.CategoryWhereInput = {
  slug: { not: null },
  shownInShop: true,
  products: { some: LISTABLE },
};

/** The current B2C price: the open row, newest first. */
export const CURRENT_B2C_PRICE = {
  where: { channel: 'B2C', effectiveTo: null, amount: { gt: 0 } },
  orderBy: { effectiveFrom: 'desc' as const },
  take: 1,
  select: { amount: true },
};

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
  prices: CURRENT_B2C_PRICE,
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
    const rows = await this.prisma.category.findMany({
      where: LISTED_CATEGORY,
      orderBy: { name: 'asc' },
      select: {
        id: true,
        slug: true,
        name: true,
        nameAr: true,
        _count: { select: { products: { where: LISTABLE } } },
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
    const where: Prisma.ProductWhereInput = { AND: [LISTABLE] };
    const and = where.AND as Prisma.ProductWhereInput[];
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
    const rows = await this.prisma.product.findMany({
      where,
      include: PRODUCT_INCLUDE,
    });
    const price = (r: Row) => Number(r.prices[0]?.amount ?? 0);
    const sorters: Record<typeof q.sort, (a: Row, b: Row) => number> = {
      featured: (a, b) =>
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
      data: await this.present(page, imageBase),
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.ceil(total / q.pageSize),
      },
    };
  }

  async bySlug(slug: string, imageBase: string): Promise<ShopProduct> {
    const row = await this.prisma.product.findFirst({
      where: { AND: [LISTABLE, { slug }] },
      include: PRODUCT_INCLUDE,
    });
    if (!row) throw notFound('product');
    const [product] = await this.present([row], imageBase);
    // Keep the long copy off cards, search suggestions and carts.
    const content = productContentSchema.safeParse(row.content);
    return { ...product, content: content.success ? content.data : null };
  }

  private async present(rows: Row[], imageBase: string) {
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
      stockBand: resolveStockBand(
        Number(available.get(r.id) ?? 0),
        r.minStock ? Number(r.minStock) : null,
      ),
      priceEgp: r.prices[0].amount.toFixed(2),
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
