import { randomUUID } from 'node:crypto';
import { isUuid } from '../../common/uuid';
import { processImage } from '../files/image-pipeline';
import { storageForEnvironment } from '../files/storage';
import { among, shopPrices } from './shop-catalogue.service';
import { Injectable } from '@nestjs/common';
import type { SiteSettings } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SITE_SETTINGS_AUDIT_ID } from '../website/site-settings-audit';
import { badRequest, notFound } from '../../common/api-error';
import {
  assertDay,
  businessToday,
  startOfBusinessDay,
} from '../../common/dates';
import {
  EGYPT_GOVERNORATES,
  SHOP_HOLD_MINUTES,
  deliveryFeeSchema,
  shopPagesSchema,
  shopBannersSchema,
  type ShopBanner,
  shopSettingsSchema,
  type DeliveryFee,
  type ShopConfig,
  type ShopPages,
  type ShopSettings,
} from '../../shared-contract/shop';
import { parseOrRefuse } from './zod-refusal';

const SETTINGS_ID = 'default';

const EMPTY_PAGES: ShopPages = {
  aboutEn: '',
  aboutAr: '',
  deliveryReturnsEn: '',
  deliveryReturnsAr: '',
  privacyEn: '',
  privacyAr: '',
  termsEn: '',
  termsAr: '',
};

const money = (v: { toFixed(n: number): string } | null) =>
  v === null ? null : v.toFixed(2);

/**
 * The shop's settings (BUSINESS_LOGIC §24): InstaPay, cash on delivery, the fee
 * per governorate, free delivery and the static pages. They sit on the
 * `site_settings` singleton beside the brand and hero the site already reads,
 * so the CMS has one row to edit and the public config one row to read.
 */
@Injectable()
export class ShopSettingsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async row(): Promise<SiteSettings> {
    const found = await this.prisma.siteSettings.findUnique({
      where: { id: SETTINGS_ID },
    });
    if (found) return found;
    return this.prisma.siteSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID },
      update: {},
    });
  }

  async read(): Promise<ShopSettings> {
    return toSettings(await this.row());
  }

  async update(body: unknown, actorId: string): Promise<ShopSettings> {
    const s = parseOrRefuse(shopSettingsSchema, body);

    const seen = new Set<string>();
    for (const fee of s.deliveryFees) {
      if (seen.has(fee.governorate)) {
        throw badRequest(
          'DELIVERY_FEE_TWICE',
          `${fee.governorate} has two delivery fees; keep one.`,
          { governorate: fee.governorate },
        );
      }
      seen.add(fee.governorate);
    }
    // A cap of zero would refuse every cash order while reading as "a cap is
    // set" — switching cash on delivery off is what says that.
    if (s.codMaxTotalEgp !== null && Number(s.codMaxTotalEgp) <= 0) {
      throw badRequest(
        'COD_LIMIT_INVALID',
        'The cash-on-delivery limit must be above zero. Turn cash on delivery off instead.',
      );
    }

    const before = await this.row();
    if (s.opensOn) {
      assertDay(s.opensOn);
      // One already stored may have passed: the shop then waits for the office to open it, and its other settings still save.
      if (s.opensOn < businessToday() && s.opensOn !== opensOnOf(before)) {
        throw badRequest(
          'SHOP_OPENS_PAST',
          `The opening day (${s.opensOn}) has already passed.`,
          { day: s.opensOn },
        );
      }
    }
    const updated = await this.prisma.siteSettings.update({
      where: { id: SETTINGS_ID },
      data: {
        shopOrdersOpen: s.ordersOpen,
        // Open: the day has done its work, and must not come back the next time the shop closes.
        shopOpensOn: s.ordersOpen
          ? null
          : s.opensOn && new Date(`${s.opensOn}T00:00:00Z`),
        shopInstapayAddress: s.instapayAddress,
        shopInstapayAccountName: s.instapayAccountName,
        shopInstapayPhone: s.instapayPhone,
        shopInstapayLink: s.instapayLink,
        shopInstapayQrUrl: s.instapayQrUrl,
        shopCodEnabled: s.codEnabled,
        shopCodMaxTotalEgp: s.codMaxTotalEgp,
        shopFreeDeliveryFromEgp: s.freeDeliveryFromEgp,
        shopDeliveryFees: s.deliveryFees,
        shopPages: s.pages,
        shopBanners: s.banners,
        updatedByUserId: actorId,
      },
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'UPDATE',
      entityType: 'ShopSettings',
      entityId: SITE_SETTINGS_AUDIT_ID,
      beforeJson: toSettings(before),
      afterJson: toSettings(updated),
    });
    return toSettings(updated);
  }

  async uploadBanner(file?: Buffer) {
    if (!file) throw badRequest('IMAGE_REQUIRED', 'Choose an image.');
    const [image] = await processImage(file);
    const imageId = randomUUID();
    await storageForEnvironment().put(`banners/${imageId}.webp`, image.bytes);
    return { imageId };
  }

  async bannerImage(id: string) {
    if (isUuid(id)) {
      try {
        return await storageForEnvironment().get(`banners/${id}.webp`);
      } catch {
        // Missing artwork should not break the store.
      }
    }
    throw notFound('Banner image');
  }

  async bannerTargets(ids?: string[]) {
    // All of them: a category counts its products whatever was asked for.
    const prices = await shopPrices(this.prisma);
    const [products, categories] = await Promise.all([
      this.prisma.product.findMany({
        where: { AND: [among(prices), ids ? { id: { in: ids } } : {}] },
        select: {
          id: true,
          name: true,
          nameAr: true,
          slug: true,
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.category.findMany({
        where: { slug: { not: null }, ...(ids && { id: { in: ids } }) },
        select: {
          id: true,
          name: true,
          nameAr: true,
          slug: true,
          shownInShop: true,
          _count: { select: { products: { where: among(prices) } } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);
    return [
      ...products.map((p) => ({
        ...p,
        kind: 'product',
        listed: true,
        priceEgp: prices.get(p.id)!,
      })),
      ...categories.map(({ _count, shownInShop, ...c }) => ({
        ...c,
        kind: 'category',
        // Its page exists only while it is switched on with something on sale.
        listed: shownInShop && _count.products > 0,
        priceEgp: null,
      })),
    ];
  }

  private async resolveBanners(rows: ShopBanner[]) {
    const active = rows.filter((row) => row.visible);
    if (!active.length) return [];
    const targets = await this.bannerTargets(active.map((row) => row.targetId));
    return active.flatMap((row) => {
      const target = targets.find(
        (t) => t.kind === row.kind && t.id === row.targetId,
      );
      if (!target?.slug) return [];
      return [
        {
          ...row,
          // Empty: nothing to open yet, so the shop links to all products (§24).
          slug: target.listed ? target.slug : '',
          priceEgp: target.priceEgp,
          titleEn: row.titleEn || target.name,
          titleAr: row.titleAr || target.nameAr || row.titleEn || target.name,
        },
      ];
    });
  }

  async publicConfig(): Promise<ShopConfig> {
    const row = await this.row();
    const s = toSettings(row);
    const names = new Map(EGYPT_GOVERNORATES.map((g) => [g.code, g]));
    return {
      banners: await this.resolveBanners(s.banners ?? []),
      brandNameEn: row.brandNameEn,
      brandNameAr: row.brandNameAr,
      taglineEn: row.taglineEn,
      taglineAr: row.taglineAr,
      heroTitleEn: row.heroTitleEn,
      heroTitleAr: row.heroTitleAr,
      heroSubtitleEn: row.heroSubtitleEn,
      heroSubtitleAr: row.heroSubtitleAr,
      whatsappNumber: row.whatsappNumber,
      phoneNumber: row.phoneNumber,
      contactEmail: row.contactEmail,
      social: (
        [
          ['facebook', row.facebookUrl],
          ['instagram', row.instagramUrl],
          ['tiktok', row.tiktokUrl],
          ['youtube', row.youtubeUrl],
        ] as const
      ).flatMap(([network, url]) => (url ? [{ network, url }] : [])),
      addressEn: row.addressEn,
      addressAr: row.addressAr,
      maintenanceMode: row.maintenanceMode,
      ordersOpen: s.ordersOpen && !row.maintenanceMode,
      opensAt:
        s.opensOn && !s.ordersOpen && !row.maintenanceMode
          ? startOfBusinessDay(s.opensOn).toISOString()
          : null,
      instapay: instapayOf(s),
      codEnabled: s.codEnabled,
      codMaxTotalEgp: s.codMaxTotalEgp,
      freeDeliveryFromEgp: s.freeDeliveryFromEgp,
      deliveryFees: s.deliveryFees
        .filter((f) => f.enabled)
        .map((f) => ({
          governorate: f.governorate,
          nameEn: names.get(f.governorate)!.en,
          nameAr: names.get(f.governorate)!.ar,
          feeEgp: f.feeEgp,
        })),
      holdMinutes: SHOP_HOLD_MINUTES,
      pages: s.pages,
    };
  }
}

/** A date column comes back as UTC midnight of the day itself. */
const opensOnOf = (row: SiteSettings) =>
  row.shopOpensOn?.toISOString().slice(0, 10) ?? null;

/** InstaPay is offered only once an address is set. */
export function instapayOf(s: ShopSettings) {
  return s.instapayAddress
    ? {
        address: s.instapayAddress,
        accountName: s.instapayAccountName,
        phone: s.instapayPhone,
        link: s.instapayLink,
        qrUrl: s.instapayQrUrl,
      }
    : null;
}

/** The row as the contract says it. Stored JSON that does not parse reads as empty, never as a 500. */
export function toSettings(row: SiteSettings): ShopSettings {
  const fees: DeliveryFee[] = (
    Array.isArray(row.shopDeliveryFees) ? row.shopDeliveryFees : []
  ).flatMap((f) => {
    const parsed = deliveryFeeSchema.safeParse(f);
    return parsed.success ? [parsed.data] : [];
  });
  const stored =
    row.shopPages && typeof row.shopPages === 'object' ? row.shopPages : {};
  const pages = shopPagesSchema.safeParse({ ...EMPTY_PAGES, ...stored });
  return {
    banners: shopBannersSchema.catch([]).parse(row.shopBanners),
    ordersOpen: row.shopOrdersOpen,
    opensOn: opensOnOf(row),
    instapayAddress: row.shopInstapayAddress,
    instapayAccountName: row.shopInstapayAccountName,
    instapayPhone: row.shopInstapayPhone,
    instapayLink: row.shopInstapayLink,
    instapayQrUrl: row.shopInstapayQrUrl,
    codEnabled: row.shopCodEnabled,
    codMaxTotalEgp: money(row.shopCodMaxTotalEgp),
    freeDeliveryFromEgp: money(row.shopFreeDeliveryFromEgp),
    deliveryFees: fees,
    pages: pages.success ? pages.data : EMPTY_PAGES,
  };
}
