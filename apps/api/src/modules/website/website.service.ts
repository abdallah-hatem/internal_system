import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SITE_SETTINGS_AUDIT_ID } from './site-settings-audit';
import { NotificationsService } from '../notifications/notifications.service';
import { badRequest, notFound } from '../../common/api-error';
import { availableByProduct, shopStock } from '../../common/available-stock';
import { isUuid } from '../../common/uuid';
import {
  changePrice,
  listPricesFor,
  pricesAndCostsFor,
  scaled,
} from '../../common/default-price';
import { comingOrdersFor, firstComing } from '../../common/coming-orders';
import { among, offerFrom, shopPrices } from '../shop/shop-catalogue.service';
import { isUniqueViolation } from '../../prisma/unique-violation';

const PRICE_VISIBILITIES = new Set(['INHERIT', 'SHOW', 'HIDE']);
const INQUIRY_STATUSES = new Set(['NEW', 'CONTACTED', 'CONVERTED', 'ARCHIVED']);
const DEFAULT_SETTINGS_ID = 'default';

export type PublicStockBand = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export function resolvePublicPrice(
  b2bPrice: Prisma.Decimal | number | string | null | undefined,
  showPricesGlobally: boolean,
  override: string,
): string | null {
  const visible =
    override === 'SHOW'
      ? true
      : override === 'HIDE'
        ? false
        : showPricesGlobally;
  if (!visible || b2bPrice === null || b2bPrice === undefined) return null;
  const n = Number(b2bPrice);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n.toFixed(2);
}

/** The most units kept from the store; the column's CHECK says the same. */
const KEEP_BACK_MAX = 100_000;

/** An amount a partner typed: above zero, at most two decimals. */
const OFFER_PRICE_RE = /^\d{1,8}(\.\d{1,2})?$/;

/** Two decimals, as the price columns hold them. */
function cleanOfferPrice(v: unknown): string {
  if (typeof v !== 'string' || !OFFER_PRICE_RE.test(v) || Number(v) <= 0) {
    throw badRequest(
      'OFFER_PRICE_INVALID',
      'A price must be above zero, with at most two decimals.',
    );
  }
  return Number(v).toFixed(2);
}

export function resolveStockBand(
  availableUnits: number,
  minStock: number | null,
): PublicStockBand {
  if (availableUnits <= 0) return 'OUT_OF_STOCK';
  const threshold = minStock && minStock > 0 ? minStock : 5;
  return availableUnits <= threshold ? 'LOW_STOCK' : 'IN_STOCK';
}

function cleanString(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

/** A shop address: lowercase words joined by single hyphens, at most 80 characters. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function cleanSlug(v: unknown): string {
  const slug = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!SLUG_RE.test(slug) || slug.length > 80) {
    throw badRequest(
      'SLUG_INVALID',
      'An address is lowercase letters and digits joined by single hyphens, at most 80 characters.',
    );
  }
  return slug;
}

/** Each network's own addresses. A link to anywhere else is a mistake, or worse. */
const SOCIAL_HOSTS = {
  facebook: ['facebook.com', 'fb.com'],
  instagram: ['instagram.com'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
} as const;

/** The store's page on one network, https and on that network; empty clears it. */
function cleanSocialUrl(
  v: unknown,
  network: keyof typeof SOCIAL_HOSTS,
): string {
  const typed = cleanString(v, 300);
  if (!typed) return '';
  try {
    const u = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`,
    );
    const host = u.hostname.replace(/^(www|m)\./, '');
    if (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      !u.username &&
      SOCIAL_HOSTS[network].some((h) => h === host) &&
      u.pathname.length > 1
    ) {
      u.protocol = 'https:';
      return u.toString();
    }
  } catch {
    // Not an address at all: refused below.
  }
  throw badRequest(
    'SOCIAL_LINK_INVALID',
    `That is not the address of a page on ${network}.`,
    { network },
  );
}

function cleanContactEmail(v: unknown): string {
  const email = cleanString(v, 254);
  if (email && !z.string().email().safeParse(email).success) {
    throw badRequest(
      'CONTACT_EMAIL_INVALID',
      'The store email is not an email address.',
    );
  }
  return email;
}

function cleanOptionalUrl(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') {
    throw badRequest('VALIDATION_FAILED', 'URL must be a string', {
      field: 'url',
    });
  }
  const trimmed = v.trim();
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('bad protocol');
    }
    return trimmed;
  } catch {
    throw badRequest('VALIDATION_FAILED', 'Invalid URL format', {
      field: 'url',
    });
  }
}

@Injectable()
export class WebsiteService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
  ) {}

  async getSettings() {
    const existing = await this.prisma.siteSettings.findUnique({
      where: { id: DEFAULT_SETTINGS_ID },
    });
    if (existing) return { data: existing };
    const created = await this.prisma.siteSettings.create({
      data: { id: DEFAULT_SETTINGS_ID },
    });
    return { data: created };
  }

  async updateSettings(body: Record<string, unknown>, actorId: string) {
    const brandNameEn = cleanString(body.brandNameEn, 80);
    const brandNameAr = cleanString(body.brandNameAr, 80);
    const heroTitleEn = cleanString(body.heroTitleEn, 160);
    const heroTitleAr = cleanString(body.heroTitleAr, 160);
    const whatsappNumber = cleanString(body.whatsappNumber, 20).replace(
      /[^\d+]/g,
      '',
    );

    if (!brandNameEn || !brandNameAr || !heroTitleEn || !heroTitleAr) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Brand name and hero title are required in both English and Arabic.',
      );
    }
    if (whatsappNumber.replace(/\D/g, '').length < 8) {
      throw badRequest(
        'VALIDATION_FAILED',
        'A valid WhatsApp number (at least 8 digits) is required.',
      );
    }

    const data = {
      brandNameEn,
      brandNameAr,
      taglineEn: cleanString(body.taglineEn, 160),
      taglineAr: cleanString(body.taglineAr, 160),
      heroTitleEn,
      heroTitleAr,
      heroSubtitleEn: cleanString(body.heroSubtitleEn, 400),
      heroSubtitleAr: cleanString(body.heroSubtitleAr, 400),
      heroImageUrl: cleanOptionalUrl(body.heroImageUrl),
      whatsappNumber,
      phoneNumber: cleanString(body.phoneNumber, 24),
      // Not sent by an office page opened before this existed: left as they are.
      ...(body.contactEmail !== undefined && {
        contactEmail: cleanContactEmail(body.contactEmail),
      }),
      ...(body.facebookUrl !== undefined && {
        facebookUrl: cleanSocialUrl(body.facebookUrl, 'facebook'),
      }),
      ...(body.instagramUrl !== undefined && {
        instagramUrl: cleanSocialUrl(body.instagramUrl, 'instagram'),
      }),
      ...(body.tiktokUrl !== undefined && {
        tiktokUrl: cleanSocialUrl(body.tiktokUrl, 'tiktok'),
      }),
      ...(body.youtubeUrl !== undefined && {
        youtubeUrl: cleanSocialUrl(body.youtubeUrl, 'youtube'),
      }),
      addressEn: cleanString(body.addressEn, 240),
      addressAr: cleanString(body.addressAr, 240),
      showPricesGlobally: Boolean(body.showPricesGlobally),
      maintenanceMode: Boolean(body.maintenanceMode),
      updatedByUserId: actorId,
    };

    // One transaction: the save and its audit row stand or fall together, so
    // a failed audit write can never leave a saved row behind a 500.
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.siteSettings.upsert({
        where: { id: DEFAULT_SETTINGS_ID },
        create: { id: DEFAULT_SETTINGS_ID, ...data },
        update: data,
      });
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'UPDATE',
          entityType: 'SiteSettings',
          // The row's own id is 'default', which the uuid column refuses.
          entityId: SITE_SETTINGS_AUDIT_ID,
          afterJson: row,
        },
        tx,
      );
      return row;
    });

    return { data: updated };
  }

  async listProductsForCms(
    query: {
      search?: string;
      published?: string;
      featured?: string;
      stock?: string;
    } = {},
  ) {
    const where: Prisma.ProductWhereInput = { status: 'ACTIVE' };
    if (query.published === 'true') where.publishedOnWebsite = true;
    if (query.published === 'false') where.publishedOnWebsite = false;
    if (query.featured === 'true') where.websiteFeatured = true;
    if (query.featured === 'false') where.websiteFeatured = false;
    const term = query.search?.trim();
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { sku: { contains: term, mode: 'insensitive' } },
        { nameAr: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [settingsRes, products, listed] = await Promise.all([
      this.getSettings(),
      this.prisma.product.findMany({
        where,
        orderBy: [
          { publishedOnWebsite: 'desc' },
          { websiteFeatured: 'desc' },
          { websiteSortOrder: 'asc' },
          { createdAt: 'asc' },
        ],
        include: {
          category: { select: { id: true, name: true, nameAr: true } },
          fileAssets: {
            where: { variant: 'ORIGINAL' },
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
            take: 1,
            select: {
              objectKey: true,
              derivatives: {
                where: { variant: 'CARD' },
                select: { objectKey: true },
              },
            },
          },
          prices: {
            where: { channel: 'B2B' },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
            select: { amount: true },
          },
        },
      }),
      shopPrices(this.prisma),
    ]);
    // The store's own count, so this page and the store never disagree.
    const ids = products.map((p) => p.id);
    const [canSell, onShelf, coming, open] = await Promise.all([
      shopStock(this.prisma, ids),
      availableByProduct(this.prisma, ids),
      comingOrdersFor(this.prisma, ids),
      this.prisma.productPrice.findMany({
        where: { productId: { in: ids }, channel: 'B2C', effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
      }),
    ]);
    // The store's price, for the ones not published yet too.
    const priced = await pricesAndCostsFor(
      this.prisma,
      ids.map((id) => ({
        id,
        prices: open.filter((row) => row.productId === id),
      })),
    );

    const showGlobally = settingsRes.data.showPricesGlobally;
    const rows = products.map((p) => {
      const available = Number(canSell.get(p.id) ?? 0);
      const photo = p.fileAssets[0];
      const b2b = p.prices[0]?.amount ?? null;
      const storePrice = priced.get(p.id)?.listPrices.B2C?.amount;
      return {
        id: p.id,
        sku: p.sku,
        slug: p.slug,
        name: p.name,
        nameAr: p.nameAr,
        categoryId: p.categoryId,
        categoryName: p.category?.name ?? null,
        categoryNameAr: p.category?.nameAr ?? null,
        primaryImageKey:
          photo?.derivatives[0]?.objectKey ?? photo?.objectKey ?? null,
        publishedOnWebsite: p.publishedOnWebsite,
        // Published and still not on the shop: it has no price to sell at.
        inShop: listed.has(p.id),
        websiteFeatured: p.websiteFeatured,
        websiteSortOrder: p.websiteSortOrder,
        websiteKeepBack: p.websiteKeepBack,
        storePriceEgp: storePrice ?? null,
        averageCost: priced.get(p.id)?.averageCost ?? null,
        coming: firstComing(coming.get(p.id)),
        oldPriceEgp: p.websiteOldPrice?.toFixed(2) ?? null,
        // An old price the price has caught up with is not an offer any more.
        onOffer: offerFrom(p.websiteOldPrice, storePrice) !== null,
        onShelf: Number(onShelf.get(p.id) ?? 0),
        storeCanSell: available,
        websiteBadgeEn: p.websiteBadgeEn,
        websiteBadgeAr: p.websiteBadgeAr,
        websitePriceVisibility: p.websitePriceVisibility,
        websiteGalleryUrls: Array.isArray(p.websiteGalleryUrls)
          ? (p.websiteGalleryUrls as string[])
          : [],
        b2bPriceEgp: b2b ? Number(b2b).toFixed(2) : null,
        effectivePublicPriceEgp: resolvePublicPrice(
          b2b,
          showGlobally,
          p.websitePriceVisibility,
        ),
        stockBand: resolveStockBand(
          available,
          p.minStock ? Number(p.minStock) : null,
        ),
      };
    });

    // By the tag each card shows, worked out above, one or several with a comma
    // between; an unknown word filters nothing.
    const bands: PublicStockBand[] = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK'];
    const asked = String(query.stock ?? '').split(',');
    const wanted = bands.filter((b) => asked.includes(b));
    return {
      data: wanted.length
        ? rows.filter((r) => wanted.includes(r.stockBand))
        : rows,
    };
  }

  /** Every category, what it has on sale, and whether the shop may offer it (§24, 2026-12-22). */
  async listCategoriesForCms() {
    const listed = among(await shopPrices(this.prisma));
    const rows = await this.prisma.category.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        nameAr: true,
        shownInShop: true,
        _count: { select: { products: { where: listed } } },
      },
    });
    return rows.map(({ _count, ...c }) => ({
      ...c,
      listedProducts: _count.products,
    }));
  }

  async updateCategoryShop(
    id: string,
    body: Record<string, unknown>,
    actorId: string,
  ) {
    if (!isUuid(id)) throw notFound('category');
    if (typeof body?.shownInShop !== 'boolean') {
      throw badRequest(
        'VALIDATION_FAILED',
        'shownInShop must be true or false.',
      );
    }
    const before = await this.prisma.category.findUnique({
      where: { id },
      select: { shownInShop: true },
    });
    if (!before) throw notFound('category');
    const { shownInShop } = body;
    if (before.shownInShop !== shownInShop) {
      await this.prisma.category.update({
        where: { id },
        data: { shownInShop },
      });
      await this.audit.log({
        actorUserId: actorId,
        action: 'UPDATE',
        entityType: 'Category',
        entityId: id,
        beforeJson: before,
        afterJson: { shownInShop },
      });
    }
    return { id, shownInShop };
  }

  async updateProductWebsite(
    productId: string,
    body: Record<string, unknown>,
    actorId: string,
  ) {
    if (!isUuid(productId)) throw notFound('product');
    const existing = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, status: true, slug: true, publishedOnWebsite: true },
    });
    if (!existing) throw notFound('product');

    const visibility =
      typeof body.websitePriceVisibility === 'string'
        ? body.websitePriceVisibility
        : 'INHERIT';
    if (!PRICE_VISIBILITIES.has(visibility)) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Price visibility must be INHERIT, SHOW, or HIDE.',
      );
    }

    const sortOrder =
      body.websiteSortOrder === undefined ? 0 : Number(body.websiteSortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Sort order must be a whole number between 0 and 9999.',
      );
    }

    // Only when sent: a page opened before this existed must not clear it.
    const keepBack = body.websiteKeepBack;
    if (
      keepBack !== undefined &&
      (typeof keepBack !== 'number' ||
        !Number.isInteger(keepBack) ||
        keepBack < 0 ||
        keepBack > KEEP_BACK_MAX)
    ) {
      throw badRequest(
        'KEEP_BACK_INVALID',
        `The units kept for merchants must be a whole number from 0 to ${KEEP_BACK_MAX}.`,
        { max: KEEP_BACK_MAX },
      );
    }

    const rawGallery = Array.isArray(body.websiteGalleryUrls)
      ? body.websiteGalleryUrls
      : [];
    if (rawGallery.length > 10) {
      throw badRequest(
        'VALIDATION_FAILED',
        'At most 10 gallery images are allowed.',
      );
    }
    const galleryUrls = rawGallery
      .map((u) => cleanOptionalUrl(u))
      .filter((u): u is string => Boolean(u));

    // The shop's address for it (§24). Only when sent: left out, it stays.
    const slug = body.slug === undefined ? undefined : cleanSlug(body.slug);
    // In the store its address is for good: a shared link and Google both know it, and nothing forwards the old one.
    if (
      slug &&
      existing.slug &&
      slug !== existing.slug &&
      existing.publishedOnWebsite
    ) {
      throw badRequest(
        'SLUG_LOCKED',
        'This product is in the store, so its address stays as it is.',
      );
    }
    if (slug) {
      const taken = await this.prisma.product.findFirst({
        where: { slug, id: { not: productId } },
        select: { id: true },
      });
      if (taken) {
        throw badRequest(
          'SLUG_TAKEN',
          `Another product already uses the address "${slug}".`,
          { slug },
        );
      }
    }

    const updated = await this.prisma.product
      .update({
        where: { id: productId },
        data: {
          publishedOnWebsite: Boolean(body.publishedOnWebsite),
          websiteFeatured: Boolean(body.websiteFeatured),
          websiteSortOrder: sortOrder,
          websiteBadgeEn: cleanString(body.websiteBadgeEn, 40) || null,
          websiteBadgeAr: cleanString(body.websiteBadgeAr, 40) || null,
          websitePriceVisibility: visibility,
          websiteGalleryUrls: galleryUrls,
          ...(slug ? { slug } : {}),
          ...(keepBack === undefined ? {} : { websiteKeepBack: keepBack }),
        },
        select: {
          id: true,
          sku: true,
          slug: true,
          name: true,
          publishedOnWebsite: true,
          websiteFeatured: true,
          websiteSortOrder: true,
          websiteKeepBack: true,
          websiteBadgeEn: true,
          websiteBadgeAr: true,
          websitePriceVisibility: true,
          websiteGalleryUrls: true,
        },
      })
      .catch((e: unknown) => {
        // Two partners giving two products the same address at once.
        if (slug && isUniqueViolation(e)) {
          throw badRequest(
            'SLUG_TAKEN',
            `Another product already uses the address "${slug}".`,
            { slug },
          );
        }
        throw e;
      });

    await this.audit.log({
      actorUserId: actorId,
      action: 'UPDATE',
      entityType: 'Product',
      entityId: productId,
      afterJson: updated,
    });

    return { data: updated };
  }

  /**
   * An offer (§24, owner 2026-12-27): the price now and the one before it, saved
   * together so the store never shows half of it. No old price ends the offer;
   * the price stays at what was sent.
   */
  async setOffer(
    productId: string,
    body: Record<string, unknown>,
    actorId: string,
  ) {
    if (!isUuid(productId)) throw notFound('product');
    const price = cleanOfferPrice(body?.priceEgp);
    const old =
      body.oldPriceEgp === null ? null : cleanOfferPrice(body.oldPriceEgp);
    if (old && scaled(old, 2) <= scaled(price, 2)) {
      throw badRequest(
        'OFFER_NOT_LOWER',
        'The old price must be higher than the new one.',
      );
    }
    const data = await this.prisma.$transaction(async (tx) => {
      // Locks the product: two partners saving at once never leave two open prices.
      const [before] = await tx.$queryRaw<
        { website_old_price: Prisma.Decimal | null }[]
      >`SELECT website_old_price FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
      if (!before) throw notFound('product');
      const current = await tx.productPrice.findFirst({
        where: { productId, channel: 'B2C', effectiveTo: null },
        orderBy: { effectiveFrom: 'desc' },
      });
      const listed = (
        await listPricesFor(tx, [
          { id: productId, prices: current ? [current] : [] },
        ])
      ).get(productId)?.B2C;
      const same = listed?.amount === price;
      // A default price moves with the cost: under an offer it is set, so the offer stays as it was written.
      if (!same || (old && listed?.source === 'DEFAULT')) {
        const row = await changePrice(tx, {
          productId,
          channel: 'B2C',
          currency: 'EGP',
          amount: price,
          createdBy: actorId,
        });
        await this.audit.log(
          {
            actorUserId: actorId,
            action: 'PRICE_CHANGE',
            entityType: 'Product',
            entityId: productId,
            afterJson: row,
          },
          tx,
        );
      }
      await tx.product.update({
        where: { id: productId },
        data: { websiteOldPrice: old },
      });
      const saved = {
        oldPriceEgp: old,
        priceEgp: price,
      };
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'UPDATE',
          entityType: 'Product',
          entityId: productId,
          beforeJson: {
            websiteOldPrice: before.website_old_price?.toFixed(2) ?? null,
          },
          afterJson: { websiteOldPrice: saved.oldPriceEgp },
        },
        tx,
      );
      return { id: productId, ...saved };
    });
    return { data };
  }

  async listPublicCategories() {
    const categories = await this.prisma.category.findMany({
      where: {
        products: {
          some: { status: 'ACTIVE', publishedOnWebsite: true },
        },
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        nameAr: true,
        _count: {
          select: {
            products: { where: { status: 'ACTIVE', publishedOnWebsite: true } },
          },
        },
      },
    });
    return {
      data: categories.map((c) => ({
        id: c.id,
        name: c.name,
        nameAr: c.nameAr,
        productCount: c._count.products,
      })),
    };
  }

  async listPublicProducts(query: {
    categoryId?: string;
    search?: string;
    featured?: string;
    page?: string;
    pageSize?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(48, Math.max(1, Number(query.pageSize) || 24));
    const where: Prisma.ProductWhereInput = {
      status: 'ACTIVE',
      publishedOnWebsite: true,
    };
    if (query.categoryId) {
      if (!isUuid(query.categoryId)) {
        return { data: [], meta: { page, pageSize, total: 0, totalPages: 0 } };
      }
      where.categoryId = query.categoryId;
    }
    if (query.featured === 'true') where.websiteFeatured = true;
    const term = query.search?.trim();
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { sku: { contains: term, mode: 'insensitive' } },
        { nameAr: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [settingsRes, total, products] = await Promise.all([
      this.getSettings(),
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy: [
          { websiteFeatured: 'desc' },
          { websiteSortOrder: 'asc' },
          { createdAt: 'asc' },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          category: { select: { id: true, name: true, nameAr: true } },
          prices: {
            where: { channel: 'B2B' },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
            select: { amount: true },
          },
          inventoryBatches: {
            where: { remainingQty: { gt: 0 } },
            select: { remainingQty: true, reservedQty: true },
          },
        },
      }),
    ]);

    const showGlobally = settingsRes.data.showPricesGlobally;
    const data = products.map((p) => {
      const available = p.inventoryBatches.reduce(
        (sum, b) =>
          sum + Math.max(0, Number(b.remainingQty) - Number(b.reservedQty)),
        0,
      );
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        nameAr: p.nameAr,
        description: p.description,
        descriptionAr: p.descriptionAr,
        categoryId: p.categoryId,
        categoryName: p.category?.name ?? null,
        categoryNameAr: p.category?.nameAr ?? null,
        featured: p.websiteFeatured,
        sortOrder: p.websiteSortOrder,
        badgeEn: p.websiteBadgeEn,
        badgeAr: p.websiteBadgeAr,
        stockBand: resolveStockBand(
          available,
          p.minStock ? Number(p.minStock) : null,
        ),
        wholesalePriceEgp: resolvePublicPrice(
          p.prices[0]?.amount ?? null,
          showGlobally,
          p.websitePriceVisibility,
        ),
        galleryUrls: Array.isArray(p.websiteGalleryUrls)
          ? (p.websiteGalleryUrls as string[])
          : [],
      };
    });

    return {
      data,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async getPublicProduct(id: string) {
    if (!isUuid(id)) throw notFound('product');
    const [settingsRes, p] = await Promise.all([
      this.getSettings(),
      this.prisma.product.findFirst({
        where: { id, status: 'ACTIVE', publishedOnWebsite: true },
        include: {
          category: { select: { id: true, name: true, nameAr: true } },
          prices: {
            where: { channel: 'B2B' },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
            select: { amount: true },
          },
          inventoryBatches: {
            where: { remainingQty: { gt: 0 } },
            select: { remainingQty: true, reservedQty: true },
          },
        },
      }),
    ]);
    if (!p) throw notFound('product');
    const available = p.inventoryBatches.reduce(
      (sum, b) =>
        sum + Math.max(0, Number(b.remainingQty) - Number(b.reservedQty)),
      0,
    );
    return {
      data: {
        id: p.id,
        sku: p.sku,
        name: p.name,
        nameAr: p.nameAr,
        description: p.description,
        descriptionAr: p.descriptionAr,
        categoryId: p.categoryId,
        categoryName: p.category?.name ?? null,
        categoryNameAr: p.category?.nameAr ?? null,
        featured: p.websiteFeatured,
        sortOrder: p.websiteSortOrder,
        badgeEn: p.websiteBadgeEn,
        badgeAr: p.websiteBadgeAr,
        stockBand: resolveStockBand(
          available,
          p.minStock ? Number(p.minStock) : null,
        ),
        wholesalePriceEgp: resolvePublicPrice(
          p.prices[0]?.amount ?? null,
          settingsRes.data.showPricesGlobally,
          p.websitePriceVisibility,
        ),
        galleryUrls: Array.isArray(p.websiteGalleryUrls)
          ? (p.websiteGalleryUrls as string[])
          : [],
      },
    };
  }

  async submitInquiry(body: Record<string, unknown>) {
    const shopName = cleanString(body.shopName, 120);
    const contactName = cleanString(body.contactName, 120);
    const phone = cleanString(body.phone, 24);
    const city = cleanString(body.city, 80) || null;
    const message = cleanString(body.message, 1500);
    const productId =
      typeof body.productId === 'string' && body.productId.trim()
        ? body.productId.trim()
        : null;

    if (
      shopName.length < 2 ||
      contactName.length < 2 ||
      phone.length < 8 ||
      message.length < 2
    ) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Shop name, contact name, phone (8+ chars), and message are required.',
      );
    }

    if (productId) {
      if (!isUuid(productId)) throw notFound('product');
      const exists = await this.prisma.product.findFirst({
        where: { id: productId, status: 'ACTIVE', publishedOnWebsite: true },
        select: { id: true },
      });
      if (!exists) throw notFound('product');
    }

    const inquiry = await this.prisma.websiteInquiry.create({
      data: { shopName, contactName, phone, city, productId, message },
      select: { id: true, createdAt: true },
    });

    const partners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      select: { id: true },
    });
    if (partners.length > 0) {
      await this.notifications
        .createForMultipleUsers(
          partners.map((u) => u.id),
          {
            eventType: 'WEBSITE_INQUIRY_RECEIVED',
            code: 'WEBSITE_INQUIRY_RECEIVED',
            params: { shopName, contactName, phone },
            payload: { inquiryId: inquiry.id },
          },
        )
        .catch(() => undefined);
    }

    return { data: inquiry };
  }

  async listInquiries(query: { status?: string; search?: string } = {}) {
    const where: Prisma.WebsiteInquiryWhereInput = {};
    if (query.status && INQUIRY_STATUSES.has(query.status)) {
      where.status = query.status;
    }
    const term = query.search?.trim();
    if (term) {
      where.OR = [
        { shopName: { contains: term, mode: 'insensitive' } },
        { contactName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term, mode: 'insensitive' } },
      ];
    }

    const inquiries = await this.prisma.websiteInquiry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        product: { select: { id: true, sku: true, name: true, nameAr: true } },
      },
    });
    return { data: inquiries };
  }

  async updateInquiry(
    id: string,
    body: Record<string, unknown>,
    actorId: string,
  ) {
    if (!isUuid(id)) throw notFound('inquiry');
    const existing = await this.prisma.websiteInquiry.findUnique({
      where: { id },
    });
    if (!existing) throw notFound('inquiry');

    const status =
      typeof body.status === 'string' ? body.status : existing.status;
    if (!INQUIRY_STATUSES.has(status)) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Status must be NEW, CONTACTED, CONVERTED, or ARCHIVED.',
      );
    }

    const note =
      body.note === undefined
        ? existing.note
        : cleanString(body.note, 500) || null;

    const updated = await this.prisma.websiteInquiry.update({
      where: { id },
      data: { status, note },
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'UPDATE',
      entityType: 'WebsiteInquiry',
      entityId: id,
      afterJson: updated,
    });

    return { data: updated };
  }
}
