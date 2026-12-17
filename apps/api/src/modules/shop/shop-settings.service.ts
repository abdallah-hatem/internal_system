import { Injectable } from '@nestjs/common';
import type { SiteSettings } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { badRequest } from '../../common/api-error';
import {
  EGYPT_GOVERNORATES,
  SHOP_HOLD_MINUTES,
  deliveryFeeSchema,
  shopPagesSchema,
  shopSettingsSchema,
  type DeliveryFee,
  type ShopConfig,
  type ShopPages,
  type ShopSettings,
} from '../../shared-contract/shop';
import { parseOrRefuse } from './zod-refusal';

const SETTINGS_ID = 'default';
/**
 * The audit log's entity id is a uuid column and the singleton's id is
 * 'default', so the settings' history is filed under this fixed id.
 */
export const SHOP_SETTINGS_AUDIT_ID = '00000000-0000-4000-8000-000000005f00';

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
    const updated = await this.prisma.siteSettings.update({
      where: { id: SETTINGS_ID },
      data: {
        shopOrdersOpen: s.ordersOpen,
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
        updatedByUserId: actorId,
      },
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'UPDATE',
      entityType: 'ShopSettings',
      entityId: SHOP_SETTINGS_AUDIT_ID,
      beforeJson: toSettings(before),
      afterJson: toSettings(updated),
    });
    return toSettings(updated);
  }

  async publicConfig(): Promise<ShopConfig> {
    const row = await this.row();
    const s = toSettings(row);
    const names = new Map(EGYPT_GOVERNORATES.map((g) => [g.code, g]));
    return {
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
      addressEn: row.addressEn,
      addressAr: row.addressAr,
      maintenanceMode: row.maintenanceMode,
      ordersOpen: s.ordersOpen && !row.maintenanceMode,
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
    ordersOpen: row.shopOrdersOpen,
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
