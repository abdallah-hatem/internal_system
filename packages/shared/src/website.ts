import { z } from 'zod';

/**
 * Shared contract for the B2B Public Website CMS (controlled from apps/web,
 * served by apps/api, rendered by apps/site).
 */

export const priceVisibilityOverrideSchema = z.enum(['INHERIT', 'SHOW', 'HIDE']);
export type PriceVisibilityOverride = z.infer<typeof priceVisibilityOverrideSchema>;

export const websiteInquiryStatusSchema = z.enum([
  'NEW',
  'CONTACTED',
  'CONVERTED',
  'ARCHIVED',
]);
export type WebsiteInquiryStatus = z.infer<typeof websiteInquiryStatusSchema>;

export const siteSettingsSchema = z.object({
  brandNameEn: z.string().min(1).max(80),
  brandNameAr: z.string().min(1).max(80),
  taglineEn: z.string().max(160).default(''),
  taglineAr: z.string().max(160).default(''),
  heroTitleEn: z.string().min(1).max(160),
  heroTitleAr: z.string().min(1).max(160),
  heroSubtitleEn: z.string().max(400).default(''),
  heroSubtitleAr: z.string().max(400).default(''),
  heroImageUrl: z.string().url().nullable().default(null),
  whatsappNumber: z.string().min(8).max(20),
  phoneNumber: z.string().max(24).default(''),
  contactEmail: z.string().max(254).default(''),
  facebookUrl: z.string().max(300).default(''),
  instagramUrl: z.string().max(300).default(''),
  tiktokUrl: z.string().max(300).default(''),
  youtubeUrl: z.string().max(300).default(''),
  addressEn: z.string().max(240).default(''),
  addressAr: z.string().max(240).default(''),
  showPricesGlobally: z.boolean().default(true),
  maintenanceMode: z.boolean().default(false),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export const updateProductWebsiteSchema = z.object({
  publishedOnWebsite: z.boolean(),
  featured: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  websiteBadgeEn: z.string().max(40).nullable().default(null),
  websiteBadgeAr: z.string().max(40).nullable().default(null),
  showPriceOverride: priceVisibilityOverrideSchema.default('INHERIT'),
  galleryUrls: z.array(z.string().url()).max(10).default([]),
});
export type UpdateProductWebsite = z.infer<typeof updateProductWebsiteSchema>;

export const publicStockBandSchema = z.enum(['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK']);
export type PublicStockBand = z.infer<typeof publicStockBandSchema>;

export const publicProductSchema = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable(),
  categoryNameAr: z.string().nullable(),
  featured: z.boolean(),
  sortOrder: z.number().int(),
  badgeEn: z.string().nullable(),
  badgeAr: z.string().nullable(),
  stockBand: publicStockBandSchema,
  /** Null when hidden by global setting or product override. Never exposes landed cost. */
  wholesalePriceEgp: z.string().nullable(),
  galleryUrls: z.array(z.string().url()),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;

export const createWebsiteInquirySchema = z.object({
  shopName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(24),
  city: z.string().trim().max(80).optional(),
  productId: z.string().uuid().optional(),
  message: z.string().trim().min(2).max(1500),
});
export type CreateWebsiteInquiry = z.infer<typeof createWebsiteInquirySchema>;
