import { z } from 'zod';

/**
 * The B2C shop contract — apps/api serves it, apps/site (the public shop) and
 * apps/web (the office's Online orders and shop settings) read it.
 *
 * Rules behind it: docs/specs/2026-12-17-b2c-shop-plan.md and BUSINESS_LOGIC §12
 * ("The public shop"). Money travels as decimal strings ("1500.00"), never as
 * floats; every total is worked out by the API, never by a client.
 */

// ─── Places ────────────────────────────────────────────────────────────────

/** Egypt's 27 governorates. The code is what is stored; the names are shown. */
export const EGYPT_GOVERNORATES = [
  { code: 'CAI', en: 'Cairo', ar: 'القاهرة' },
  { code: 'GIZ', en: 'Giza', ar: 'الجيزة' },
  { code: 'ALX', en: 'Alexandria', ar: 'الإسكندرية' },
  { code: 'QAL', en: 'Qalyubia', ar: 'القليوبية' },
  { code: 'SHR', en: 'Sharqia', ar: 'الشرقية' },
  { code: 'DAK', en: 'Dakahlia', ar: 'الدقهلية' },
  { code: 'GHR', en: 'Gharbia', ar: 'الغربية' },
  { code: 'MNF', en: 'Monufia', ar: 'المنوفية' },
  { code: 'BEH', en: 'Beheira', ar: 'البحيرة' },
  { code: 'KFS', en: 'Kafr El Sheikh', ar: 'كفر الشيخ' },
  { code: 'DAM', en: 'Damietta', ar: 'دمياط' },
  { code: 'PTS', en: 'Port Said', ar: 'بورسعيد' },
  { code: 'ISM', en: 'Ismailia', ar: 'الإسماعيلية' },
  { code: 'SUZ', en: 'Suez', ar: 'السويس' },
  { code: 'FYM', en: 'Faiyum', ar: 'الفيوم' },
  { code: 'BNS', en: 'Beni Suef', ar: 'بني سويف' },
  { code: 'MNA', en: 'Minya', ar: 'المنيا' },
  { code: 'AST', en: 'Asyut', ar: 'أسيوط' },
  { code: 'SHG', en: 'Sohag', ar: 'سوهاج' },
  { code: 'QNA', en: 'Qena', ar: 'قنا' },
  { code: 'LXR', en: 'Luxor', ar: 'الأقصر' },
  { code: 'ASN', en: 'Aswan', ar: 'أسوان' },
  { code: 'RSE', en: 'Red Sea', ar: 'البحر الأحمر' },
  { code: 'WAD', en: 'New Valley', ar: 'الوادي الجديد' },
  { code: 'MTR', en: 'Matrouh', ar: 'مطروح' },
  { code: 'NSI', en: 'North Sinai', ar: 'شمال سيناء' },
  { code: 'SSI', en: 'South Sinai', ar: 'جنوب سيناء' },
] as const;

export type GovernorateCode = (typeof EGYPT_GOVERNORATES)[number]['code'];

/** How many days a delivery takes, from the day the order is confirmed (owner 2026-12-24). */
export const SHOP_DELIVERY_DAYS = { cairo: { min: 1, max: 3 }, elsewhere: { min: 3, max: 7 } } as const;
export function shopDeliveryDays(governorate: string) {
  return governorate === 'CAI' ? SHOP_DELIVERY_DAYS.cairo : SHOP_DELIVERY_DAYS.elsewhere;
}
const governorateCodes = EGYPT_GOVERNORATES.map((g) => g.code) as [GovernorateCode, ...GovernorateCode[]];
export const governorateCodeSchema = z.enum(governorateCodes);

/** An Egyptian mobile: 010 / 011 / 012 / 015 and eight digits. Spaces and a +20 / 0020 prefix are accepted and removed. */
export const EG_MOBILE_RE = /^01[0125]\d{8}$/;
export function normaliseEgMobile(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, '').replace(/^(\+20|0020)/, '0');
  return digits.startsWith('1') && digits.length === 10 ? `0${digits}` : digits;
}
export const egMobileSchema = z
  .string()
  .trim()
  .transform(normaliseEgMobile)
  .refine((v) => EG_MOBILE_RE.test(v), { message: 'PHONE_INVALID' });

/** Arabic (٠-٩) or Persian (۰-۹) digits: refused with a word, never converted (owner 2026-12-24). */
export function hasArabicDigits(raw: string): boolean {
  return /[\u0660-\u0669\u06f0-\u06f9]/.test(raw);
}

/**
 * What a phone field holds after a keystroke or a paste, at checkout and in the office.
 *
 * - A pasted "+20 101 234 5678" / "0020…" / "20…" becomes "01012345678".
 * - Only digits are kept; a 12th digit is never entered — the change is
 *   refused and the previous value stays (never trimmed, or the last digit
 *   silently falls off).
 * - A number that cannot become an Egyptian mobile (a prefix other than 01) is
 *   refused as soon as its second digit is typed.
 */
export function nextPhoneValue(previous: string, raw: string): string {
  let v = raw.trim().replace(/^(\+20|0020)/, '0').replace(/\D/g, '');
  if (v.startsWith('20') && v.length === 12) v = `0${v.slice(2)}`;
  // Beside the "+20" prefix people often type the number without its 0.
  const full = v.startsWith('1') ? `0${v}` : v;
  if (full.length > 11) return previous;
  if (full.length >= 1 && full[0] !== '0') return previous;
  if (full.length >= 2 && full[1] !== '1') return previous;
  if (full.length >= 3 && !'0125'.includes(full[2]!)) return previous;
  return full.length === 11 ? full : v;
}

/** An order number: `SF-` and seven digits. */
export const SHOP_ORDER_NUMBER_RE = /^SF-\d{7}$/;
/** People leave out the SF or the dash: "3432333" and "sf3432333" are SF-3432333. Anything else is only trimmed and upper-cased. */
export function normaliseShopOrderNumber(raw: string): string {
  const v = raw.trim().toUpperCase();
  const digits = /^(?:SF)?[\s-]*(\d{7})$/.exec(v)?.[1];
  return digits ? `SF-${digits}` : v;
}

// ─── Money ─────────────────────────────────────────────────────────────────

/** A non-negative amount in EGP as a decimal string with two places, e.g. "1500.00". */
export const moneyStringSchema = z.string().regex(/^\d+(\.\d{1,2})?$/);

/** How many of one product a single order may hold. The public API never reveals a stock count. */
export const SHOP_MAX_QTY_PER_LINE = 10;
export const SHOP_MAX_LINES = 20;
/**
 * Minutes a placed order holds its units (owner 2026-12-17: "hold should be 20 mins only"). InstaPay with no proof by
 * then expires; a cash order's units go back but the order waits for the buyer's yes, and confirming takes the stock again.
 * The buyer is never told items are held for them — only the deadline to pay.
 */
export const SHOP_HOLD_MINUTES = 20;
/**
 * Days after the time to pay ran out in which the InstaPay picture is still taken, as a late payment (§24, GUESS
 * 2026-12-24). Money that was sent is never turned away because the page was closed; past this the buyer writes to us.
 */
export const SHOP_LATE_PROOF_DAYS = 7;

// ─── Catalogue ─────────────────────────────────────────────────────────────

export const shopStockBandSchema = z.enum(['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK']);
export type ShopStockBand = z.infer<typeof shopStockBandSchema>;

export const shopCategorySchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  productCount: z.number().int(),
  /** The photo of its first product in the shop's own order, or of the next one that has a photo; null when none has. */
  imageUrl: z.string().url().nullable(),
  /** Where the product is in that photo, as parts of it (0 to 1), and the photo's width over its height. Null when the photo has a background. */
  imageCutOut: z
    .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number(), ratio: z.number() })
    .nullable(),
});
export type ShopCategory = z.infer<typeof shopCategorySchema>;

/** Ordered rows. Only populated facts are saved. The first three are highlights. */
export const productContentSchema = z.object({
  full: z.string().trim().max(5000),
  fullAr: z.string().trim().max(5000),
  features: z.array(z.string().trim().min(1).max(240)).max(12),
  featuresAr: z.array(z.string().trim().min(1).max(240)).max(12),
  fit: z.string().trim().max(2000),
  fitAr: z.string().trim().max(2000),
  box: z.string().trim().max(1500),
  boxAr: z.string().trim().max(1500),
  specs: z.array(z.object({
    label: z.string().trim().min(1).max(64),
    labelAr: z.string().trim().max(64),
    value: z.string().trim().min(1).max(160),
    valueAr: z.string().trim().max(160),
  }).strict()).max(32).refine(rows =>
    new Set(rows.map(row => row.label.toLowerCase())).size === rows.length,
    'Repeated specification'),
}).strict();
export type ProductContent = z.infer<typeof productContentSchema>;

export const shopProductSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  sku: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  content: productContentSchema.nullable().optional(),
  category: z
    .object({ id: z.string().uuid(), slug: z.string(), name: z.string(), nameAr: z.string().nullable() })
    .nullable(),
  featured: z.boolean(),
  badgeEn: z.string().nullable(),
  badgeAr: z.string().nullable(),
  stockBand: shopStockBandSchema,
  /** The current B2C (retail) price. A product without one is never listed. */
  priceEgp: moneyStringSchema,
  /** On offer: the price before it, always above `priceEgp`. Null or missing: no offer. */
  oldPriceEgp: moneyStringSchema.nullable().optional(),
  /** Main photo first. May be empty: the site draws a placeholder. */
  images: z.array(z.string().url()),
  createdAt: z.string(),
});
export type ShopProduct = z.infer<typeof shopProductSchema>;

// Explicit allowlist for the browser-only listing preview. Never send the office record.
export type ShopProductDraft = Pick<ShopProduct,
  'id' | 'slug' | 'sku' | 'name' | 'nameAr' | 'description' | 'descriptionAr' |
  'content' | 'category' | 'badgeEn' | 'badgeAr' | 'images' | 'oldPriceEgp'
> & { priceEgp?: string };

export const shopProductSortSchema = z.enum(['featured', 'newest', 'price_asc', 'price_desc']);
export type ShopProductSort = z.infer<typeof shopProductSortSchema>;

/** The home page's Best sellers: the starred first, then what sold most (owner 2026-12-27). Not a sort the buyer is offered. */
export const SHOP_BEST_SELLERS = 'best_sellers';

export const shopProductQuerySchema = z.object({
  category: z.string().optional(),
  search: z.string().trim().max(80).optional(),
  featured: z.coerce.boolean().optional(),
  sort: z.enum([...shopProductSortSchema.options, SHOP_BEST_SELLERS]).default('featured'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
});
export type ShopProductQuery = z.infer<typeof shopProductQuerySchema>;

// ─── Shop settings (office CMS → public config) ────────────────────────────

export const deliveryFeeSchema = z.object({
  governorate: governorateCodeSchema,
  feeEgp: moneyStringSchema,
  /** Off: the governorate is not delivered to and cannot be chosen at checkout. */
  enabled: z.boolean(),
});
export type DeliveryFee = z.infer<typeof deliveryFeeSchema>;

export const shopPagesSchema = z.object({
  aboutEn: z.string().max(8000),
  aboutAr: z.string().max(8000),
  deliveryReturnsEn: z.string().max(8000),
  deliveryReturnsAr: z.string().max(8000),
  privacyEn: z.string().max(8000),
  privacyAr: z.string().max(8000),
  termsEn: z.string().max(8000),
  termsAr: z.string().max(8000),
});
export type ShopPages = z.infer<typeof shopPagesSchema>;

export const deliveryPinSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type DeliveryPin = z.infer<typeof deliveryPinSchema>;

export const shopBannerSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['product', 'category']),
  targetId: z.string().uuid(),
  imageId: z.string().uuid(),
  titleEn: z.string().trim().max(36),
  titleAr: z.string().trim().max(36),
  tone: z.enum(['dark', 'red']),
  visible: z.boolean(),
});
export type ShopBanner = z.infer<typeof shopBannerSchema>;
export const shopBannersSchema = z.array(shopBannerSchema).max(8)
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length);

export const shopSettingsSchema = z.object({
  banners: shopBannersSchema.optional(),
  /** Off: the site shows products but refuses new orders (SHOP_CLOSED). */
  ordersOpen: z.boolean(),
  /**
   * The day the site counts down to while it is closed, YYYY-MM-DD in Cairo. It opens nothing: only `ordersOpen` does.
   * Left out: stays as it is. Turning `ordersOpen` on clears it.
   */
  opensOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  instapayAddress: z.string().trim().max(80),
  instapayAccountName: z.string().trim().max(80),
  instapayPhone: z.string().trim().max(24),
  instapayLink: z.string().url().nullable(),
  instapayQrUrl: z.string().url().nullable(),
  codEnabled: z.boolean(),
  /** A cash-on-delivery order above this total is refused (COD_LIMIT). Null: no cap. */
  codMaxTotalEgp: moneyStringSchema.nullable(),
  /** Delivery is free when the goods' subtotal reaches this. Null: never free. */
  freeDeliveryFromEgp: moneyStringSchema.nullable(),
  deliveryFees: z.array(deliveryFeeSchema),
  pages: shopPagesSchema,
});
export type ShopSettings = z.infer<typeof shopSettingsSchema>;

/** GET /public/shop/config — brand and hero come from the existing website settings. */
export const shopConfigSchema = z.object({
  banners: z.array(shopBannerSchema.extend({
    /** Empty when its category lists nothing yet: the banner opens all products. */
    slug: z.string(),
    priceEgp: moneyStringSchema.nullable(),
  })).optional(),
  brandNameEn: z.string(),
  brandNameAr: z.string(),
  taglineEn: z.string(),
  taglineAr: z.string(),
  heroTitleEn: z.string(),
  heroTitleAr: z.string(),
  heroSubtitleEn: z.string(),
  heroSubtitleAr: z.string(),
  whatsappNumber: z.string(),
  phoneNumber: z.string(),
  /** Empty until the office sets one, and then not shown. */
  contactEmail: z.string().optional(),
  /** The store's own pages, in the order they are shown; only the ones that are set. */
  social: z.array(z.object({ network: z.enum(['facebook', 'instagram', 'tiktok', 'youtube']), url: z.string().url() })).optional(),
  addressEn: z.string(),
  addressAr: z.string(),
  maintenanceMode: z.boolean(),
  ordersOpen: z.boolean(),
  /** The instant that day begins in Cairo, while the shop is closed for it; null otherwise. Passing it opens nothing. */
  opensAt: z.string().datetime().nullable().optional(),
  /** Null when no InstaPay address is set: the site then offers cash on delivery only. */
  instapay: z
    .object({
      address: z.string(),
      accountName: z.string(),
      phone: z.string(),
      link: z.string().url().nullable(),
      qrUrl: z.string().url().nullable(),
    })
    .nullable(),
  codEnabled: z.boolean(),
  codMaxTotalEgp: moneyStringSchema.nullable(),
  freeDeliveryFromEgp: moneyStringSchema.nullable(),
  /** Enabled governorates only, with names. */
  deliveryFees: z.array(
    z.object({ governorate: governorateCodeSchema, nameEn: z.string(), nameAr: z.string(), feeEgp: moneyStringSchema }),
  ),
  /** SHOP_HOLD_MINUTES: how long an InstaPay order has to send its proof. */
  holdMinutes: z.number().int(),
  pages: shopPagesSchema,
});
export type ShopConfig = z.infer<typeof shopConfigSchema>;

// ─── Orders ────────────────────────────────────────────────────────────────

export const shopPaymentMethodSchema = z.enum(['INSTAPAY', 'COD']);
export type ShopPaymentMethod = z.infer<typeof shopPaymentMethodSchema>;

/**
 * INSTAPAY: AWAITING_PAYMENT → PAYMENT_SUBMITTED → PAID → SHIPPED → DELIVERED
 *           (PAYMENT_SUBMITTED → AWAITING_PAYMENT when the office does not find the money)
 * COD:      AWAITING_CONFIRMATION → CONFIRMED → SHIPPED → DELIVERED, or SHIPPED → RETURNED (refused at the door)
 * Either:   CANCELLED (by the office, with a reason; a cash order also by its buyer, or by the clock after SHOP_CONFIRM_DAYS)
 *           DELIVERED → RETURNED once all of it came back; part of it back stays DELIVERED (2026-12-27). An InstaPay
 *           order the courier brings back or loses goes SHIPPED → RETURNED the same way: its money is with us.
 * InstaPay: EXPIRED (no proof before the hold ran out). A cash order never does: its hold lapses and it waits
 *           for a yes.
 *           EXPIRED → PAYMENT_SUBMITTED when the picture arrives within SHOP_LATE_PROOF_DAYS (`paidLate`), and back to
 *           EXPIRED when the office does not find that money (2026-12-24).
 */
export const shopOrderStatusSchema = z.enum([
  'AWAITING_PAYMENT',
  'PAYMENT_SUBMITTED',
  'AWAITING_CONFIRMATION',
  'PAID',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'RETURNED',
  'CANCELLED',
  'EXPIRED',
]);
export type ShopOrderStatus = z.infer<typeof shopOrderStatusSchema>;

export const createShopOrderSchema = z.object({
  /** Made once by the checkout page. Placing again with the same key returns the same order. */
  idempotencyKey: z.string().uuid(),
  locale: z.enum(['ar', 'en']),
  buyer: z.object({
    name: z.string().trim().min(2).max(80),
    phone: egMobileSchema,
    email: z.string().trim().email().max(120).optional().or(z.literal('').transform(() => undefined)),
  }),
  address: z.object({
    pin: deliveryPinSchema.optional(),
    governorate: governorateCodeSchema,
    city: z.string().trim().min(2).max(80),
    line: z.string().trim().min(5).max(240),
    notes: z.string().trim().max(300).optional(),
  }),
  paymentMethod: shopPaymentMethodSchema,
  lines: z
    .array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(SHOP_MAX_QTY_PER_LINE) }))
    .min(1)
    .max(SHOP_MAX_LINES),
  /**
   * The total the buyer saw, delivery included. Never the price charged: when the API's own total differs, up or down,
   * nothing is written and the order is refused PRICE_CHANGED with the new figures. The shop always sends it; optional
   * for a page opened before it existed (2026-12-24).
   */
  seenTotalEgp: moneyStringSchema.optional(),
  /** Honeypot: a real buyer never fills it. Anything here is refused as spam. */
  website: z.string().max(0).optional(),
});
export type CreateShopOrder = z.infer<typeof createShopOrderSchema>;

/** What someone signed in keeps in their account for the next order (2026-12-31): the delivery part of one, by its rules. */
export const shopSavedDetailsSchema = z.object({
  buyer: createShopOrderSchema.shape.buyer.pick({ name: true, phone: true }),
  address: createShopOrderSchema.shape.address,
});
export type ShopSavedDetails = z.infer<typeof shopSavedDetailsSchema>;

/** What a PRICE_CHANGED refusal carries: the order's figures as they are now. */
export const shopPriceChangedSchema = z.object({
  subtotalEgp: moneyStringSchema,
  deliveryFeeEgp: moneyStringSchema,
  totalEgp: moneyStringSchema,
});
export type ShopPriceChanged = z.infer<typeof shopPriceChangedSchema>;

export const shopOrderLineSchema = z.object({
  productId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  image: z.string().url().nullable(),
  qty: z.number().int(),
  unitPriceEgp: moneyStringSchema,
  lineTotalEgp: moneyStringSchema,
});

/** What the buyer sees: GET /public/shop/orders/:number?phone= — never cost, stock or office notes. */
export const publicShopOrderSchema = z.object({
  number: z.string(),
  status: shopOrderStatusSchema,
  paymentMethod: shopPaymentMethodSchema,
  createdAt: z.string(),
  /** While AWAITING_PAYMENT: the deadline to send the proof. Null otherwise (a cash order has no deadline to show). */
  holdExpiresAt: z.string().nullable(),
  /** The API's clock as it answered: what is left to pay is counted from it, never from a phone set to the wrong hour. */
  readAt: z.string(),
  /** The transfer's picture arrived after the time to pay ran out. */
  paidLate: z.boolean(),
  /** While EXPIRED: until when the picture of a transfer is still taken. Null when it is not taken any more. */
  lateProofUntil: z.string().nullable(),
  buyerName: z.string(),
  governorate: governorateCodeSchema,
  city: z.string(),
  lines: z.array(shopOrderLineSchema),
  subtotalEgp: moneyStringSchema,
  deliveryFeeEgp: moneyStringSchema,
  totalEgp: moneyStringSchema,
  /** The office's reason the last time it did not find the payment, or cancelled. */
  reason: z.string().nullable(),
  /**
   * While CANCELLED, for InstaPay: what the buyer is told about money. `REFUNDED`: they had paid, and the total was sent
   * back. `SENT_BACK`: a transfer that was still being checked was sent back. `IF_SENT`: if they transferred, they write
   * to us and it is sent back. Null for cash on delivery and every other status.
   */
  cancelMoney: z.enum(['REFUNDED', 'SENT_BACK', 'IF_SENT']).nullable(),
  /** Refused at the door (RETURNED), and the courier took the delivery fee: the buyer is told that is all they paid. */
  refusedFeePaid: z.boolean().optional(),
  /**
   * While RETURNED, how it ended (2026-12-27). `REFUSED`: a cash order not accepted at the door. `LOST`: the courier lost
   * all of it on the way. `RETURNED`: it was brought back, after it was delivered or (paid by InstaPay) at the door.
   */
  returnedAs: z.enum(['REFUSED', 'LOST', 'RETURNED']).nullable().optional(),
  /**
   * What came back of it so far and the money sent back for it, the delivery fee included when it was given back. Read
   * from the sale's returns, so one recorded by hand on the Sales page counts too. Null while nothing came back, and on
   * an order that ended before it shipped.
   */
  cameBack: z
    .object({
      lines: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.number() })),
      sentBackEgp: moneyStringSchema,
      feeSentBack: z.boolean(),
    })
    .nullable()
    .optional(),
  proofsSent: z.number().int(),
  timeline: z.array(z.object({ status: shopOrderStatusSchema, at: z.string() })),
});
export type PublicShopOrder = z.infer<typeof publicShopOrderSchema>;

/** POST /public/shop/orders/:number/payment-proof is multipart: file (image or PDF, ≤ 5 MB), phone, reference? */
export const SHOP_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const SHOP_PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'] as const;
export const shopPaymentProofFieldsSchema = z.object({
  phone: egMobileSchema,
  reference: z.string().trim().max(40).optional(),
});

// ─── Confirming a cash order from the WhatsApp message (§24, owner 2026-12-25) ───

/** The secret part of the private link, after its `#`. */
export const SHOP_CONFIRM_KEY_RE = /^[A-Za-z0-9]{16}$/;
/** With no answer this long after the message, the office reads "No reply" (GUESS 2026-12-25). */
export const SHOP_CONFIRM_REPLY_HOURS = 3;
/** A cash order nobody confirmed this long after it was placed is cancelled by the clock (GUESS 2026-12-27). */
export const SHOP_CONFIRM_DAYS = 7;
/** How many orders one phone may have waiting for its buyer at a time, to pay or to confirm (GUESS 2026-12-27). */
export const SHOP_MAX_WAITING = 3;
/** Parcels a phone turned away at the door within so many months, from which it may not choose cash (GUESS 2026-12-27). */
export const SHOP_NO_CASH_REFUSALS = 2;
export const SHOP_NO_CASH_MONTHS = 12;

/** POST /public/shop/orders/:number/confirmation/open. Changes nothing: WhatsApp's own preview opens links. */
export const shopConfirmOpenSchema = z.object({ key: z.string().regex(SHOP_CONFIRM_KEY_RE) });
/** POST /public/shop/orders/:number/confirmation. An address corrected stays in its governorate, so the fee does not change. */
export const shopConfirmAnswerSchema = shopConfirmOpenSchema.extend({
  answer: z.enum(['CONFIRM', 'CANCEL']),
  address: createShopOrderSchema.shape.address.pick({ city: true, line: true, notes: true }).optional(),
});
export type ShopConfirmAnswer = z.infer<typeof shopConfirmAnswerSchema>;

/** The order as it stands now. Its phone and address only while it waits for the answer. */
export const shopConfirmViewSchema = z.object({
  order: publicShopOrderSchema,
  delivery: z.object({ phone: z.string(), line: z.string(), notes: z.string().nullable() }).nullable(),
  /** What this answer asked for and did not get, because we had moved the order on first: they must write to us. */
  missed: z.enum(['CANCEL', 'ADDRESS']).nullable(),
});
export type ShopConfirmView = z.infer<typeof shopConfirmViewSchema>;

// ─── Office ────────────────────────────────────────────────────────────────

/** How a unit came back: to the shelf, damaged, or lost. The last two are never sold again and their cost stays spent. */
export const shopReturnConditionSchema = z.enum(['GOOD', 'DAMAGED', 'LOST']);
export type ShopReturnCondition = z.infer<typeof shopReturnConditionSchema>;

/**
 * The statuses whose phone and address the office may still correct (§24, owner 2026-12-27): all of them before the
 * parcel leaves. The governorate is not among what is corrected, because its delivery costs another amount.
 */
export const SHOP_DETAILS_OPEN: readonly ShopOrderStatus[] = [
  'AWAITING_PAYMENT',
  'PAYMENT_SUBMITTED',
  'PAID',
  'AWAITING_CONFIRMATION',
  'CONFIRMED',
];
/** What a correction replaced: only the details that changed. */
export const shopChangedDetailsSchema = z.object({
  name: z.string().optional(),
  phone: z.string().optional(),
  city: z.string().optional(),
  line: z.string().optional(),
  /** Null: there were none. */
  notes: z.string().nullable().optional(),
});
export type ShopChangedDetails = z.infer<typeof shopChangedDetailsSchema>;

/**
 * How a buyer came to the shop (§24, 2026-12-31). ACCOUNT: signed in, before the office kept with what. Never told to a buyer.
 */
export const SHOP_CUSTOMER_KINDS = ['GOOGLE', 'APPLE', 'GUEST', 'ACCOUNT'] as const;
export const shopCustomerKindSchema = z.enum(SHOP_CUSTOMER_KINDS);
export type ShopCustomerKind = z.infer<typeof shopCustomerKindSchema>;

/** One person of the store, as the office lists them. Everything but `id`, `kind` and the counts may be unknown. */
export const shopCustomerSchema = z.object({
  /** What opens them: the sign-in's own id, or for a guest the id of their last order. */
  id: z.string(),
  kind: shopCustomerKindSchema,
  /** Signed in once, and ordered without signing in with the same phone. */
  alsoGuest: z.boolean(),
  /** From their last order, else what Google sent. */
  name: z.string().nullable(),
  /** What Google or Apple sent. */
  signInEmail: z.string().nullable(),
  /** Typed on their last order. */
  orderEmail: z.string().nullable(),
  phone: z.string().nullable(),
  orders: z.number().int(),
  /** The goods they bought and kept, without delivery: only orders that are a sale now. */
  spentEgp: moneyStringSchema,
  lastOrderAt: z.string().nullable(),
  firstAt: z.string(),
  lastAt: z.string(),
});
export type ShopCustomer = z.infer<typeof shopCustomerSchema>;

export const shopCustomerDetailSchema = shopCustomerSchema.extend({
  /** Where their last order went. */
  address: z
    .object({ governorate: z.string(), city: z.string(), line: z.string(), notes: z.string().nullable() })
    .nullable(),
  /** Their page in Customers, once an order of theirs became a sale. */
  customerId: z.string().uuid().nullable(),
  /** Newest first, at most SHOP_CUSTOMER_ORDERS of them. */
  history: z.array(
    z.object({
      id: z.string().uuid(),
      number: z.string(),
      at: z.string(),
      status: shopOrderStatusSchema,
      /** How a RETURNED one ended, as on its own page. */
      returnedAs: publicShopOrderSchema.shape.returnedAs,
      totalEgp: moneyStringSchema,
      asGuest: z.boolean(),
    }),
  ),
});
export type ShopCustomerDetail = z.infer<typeof shopCustomerDetailSchema>;
export const SHOP_CUSTOMER_ORDERS = 50;

export const officeShopOrderSchema = publicShopOrderSchema.extend({
  /** Google, Apple or a guest (2026-12-31). */
  buyerKind: shopCustomerKindSchema.optional(),
  /**
   * While AWAITING_PAYMENT / AWAITING_CONFIRMATION: when the hold ends (or ended). A cash order past it is still
   * awaiting the buyer's yes, but nothing is held for it any more — confirming takes the stock again (§24, GUESS 2026-12-17).
   */
  holdExpiresAt: z.string().nullable(),
  id: z.string().uuid(),
  version: z.number().int(),
  buyerPhone: z.string(),
  buyerEmail: z.string().nullable(),
  deliveryPin: deliveryPinSchema.nullable().optional(),
  addressLine: z.string(),
  addressNotes: z.string().nullable(),
  customerId: z.string().uuid().nullable(),
  /** Set once the order became a sale (payment received, or COD confirmed). */
  saleOrderId: z.string().uuid().nullable(),
  saleOrderNo: z.string().nullable(),
  /** Its units are set aside now. False on a late payment whose units were sold meanwhile. */
  unitsHeld: z.boolean(),
  /**
   * Cash on delivery, from the sale until it is delivered: the cash to take at the door, which is what the sale still
   * owes for its goods plus the delivery fee. Less than `totalEgp` once part was returned. Null otherwise, and when
   * `cashRefusal` says why there is none to take.
   */
  cashDueEgp: moneyStringSchema.nullable(),
  /** The refusal "Delivered" would meet: every unit already came back, or money was recorded on the sale by hand. */
  cashRefusal: z.enum(['SHOP_SALE_RETURNED', 'SHOP_SALE_ALREADY_PAID']).nullable(),
  /**
   * What "Return" and "Refused at the door" ask about: every unit still out, counting returns recorded by hand, and the
   * delivery fee while it is with us and can be given back. `whole`: it is still with the courier, so all of it comes
   * back at once. Null when neither can be pressed.
   */
  returnable: z
    .object({
      whole: z.boolean(),
      lines: z.array(
        z.object({
          saleItemId: z.string().uuid(),
          name: z.string(),
          nameAr: z.string().nullable(),
          out: z.number(),
        }),
      ),
      feeEgp: moneyStringSchema.nullable(),
    })
    .nullable()
    .optional(),
  /** Every return on its sale, oldest first, whichever page recorded it. */
  returns: z
    .array(
      z.object({
        id: z.string().uuid(),
        reference: z.string(),
        at: z.string(),
        lines: z.array(
          z.object({
            name: z.string(),
            nameAr: z.string().nullable(),
            qty: z.number(),
            condition: shopReturnConditionSchema,
          }),
        ),
        /** Money sent back for the goods; "0.00" when it only lowered what the sale owed. */
        sentBackEgp: moneyStringSchema,
      }),
    )
    .optional(),
  /** Cash on delivery: when a partner last sent the message asking the buyer to confirm, and who. Null until one is sent. */
  confirmAskedAt: z.string().nullable(),
  confirmAskedBy: z.string().nullable(),
  /**
   * On one order read alone, while AWAITING_CONFIRMATION: that message, with the buyer's private link in it, and the
   * WhatsApp address that opens it. Null in a list, and when the shop's own address is not set.
   */
  confirmAsk: z.object({ text: z.string(), url: z.string().url() }).nullable(),
  /** What else was ordered with this phone, this order left out (§24, 2026-12-27). Never told to a buyer. */
  phonePast: z
    .object({
      delivered: z.number().int(),
      /** Turned away at the door, and it was not our doing. */
      refused: z.number().int(),
      /** Turned away because it was faulty or our mistake, or lost by the courier: never held against the buyer. */
      excused: z.number().int(),
      returned: z.number().int(),
      cancelled: z.number().int(),
      /** InstaPay, never paid. */
      expired: z.number().int(),
      /** Not over yet. */
      open: z.number().int(),
      /** Checkout refuses it cash on delivery now (SHOP_NO_CASH_REFUSALS). */
      noCash: z.boolean(),
    })
    .optional(),
  proofs: z.array(
    z.object({ id: z.string().uuid(), url: z.string(), reference: z.string().nullable(), sentAt: z.string() }),
  ),
  history: z.array(
    z.object({
      status: shopOrderStatusSchema,
      at: z.string(),
      by: z.string().nullable(),
      /** The clock did it, not the buyer: a cash order nobody confirmed for SHOP_CONFIRM_DAYS. */
      byClock: z.boolean().optional(),
      note: z.string().nullable(),
      /**
       * What the partner answered about money. On a cancellation: whether the transfer being checked had arrived.
       * Refused at the door: whether the buyer paid the delivery fee. On a return: that the fee was given back too.
       */
      money: z
        .enum(['SENT_BACK', 'NOT_ARRIVED', 'FEE_PAID', 'FEE_NOT_OWED', 'FEE_NOT_PAID', 'FEE_GIVEN_BACK'])
        .nullable(),
      /** The one of `returns` this step recorded. On a DELIVERED step it means part of the order came back. */
      returnId: z.string().uuid().nullable().optional(),
      /** Set when a partner corrected the buyer's details here: what each of them was before. The status did not move. */
      changedFrom: shopChangedDetailsSchema.nullable().optional(),
    }),
  ),
});
export type OfficeShopOrder = z.infer<typeof officeShopOrderSchema>;

/** Every office action returns the order and the message to send the buyer — a WhatsApp link prefilled in their language. */
export const officeShopActionResultSchema = z.object({
  order: officeShopOrderSchema,
  whatsappText: z.string(),
  whatsappUrl: z.string().url(),
  emailSent: z.boolean(),
});
export type OfficeShopActionResult = z.infer<typeof officeShopActionResultSchema>;

/**
 * GET /shop/orders/summary — today's online sales, for the Online orders card. Today is the Cairo calendar day; an
 * order counts once it became a sale today (payment received, or COD confirmed) and has not been cancelled or returned
 * since. GUESS 2026-12-17: the goods only — the delivery fee is other income beside the sale, not a sale (§24).
 */
export const shopTodaySummarySchema = z.object({ todaySalesEgp: z.string(), todaySalesCount: z.number().int() });
export type ShopTodaySummary = z.infer<typeof shopTodaySummarySchema>;

export const shopReasonSchema = z.object({ version: z.number().int(), reason: z.string().trim().min(2).max(300) });
export const shopVersionSchema = z.object({ version: z.number().int() });
/**
 * POST /shop/orders/:id/details: the buyer's name, phone and address, corrected before it ships, by checkout's own
 * rules. Every detail is sent, changed or not.
 */
export const shopDetailsSchema = shopVersionSchema.extend({
  name: createShopOrderSchema.shape.buyer.shape.name,
  phone: createShopOrderSchema.shape.buyer.shape.phone,
  city: createShopOrderSchema.shape.address.shape.city,
  line: createShopOrderSchema.shape.address.shape.line,
  notes: createShopOrderSchema.shape.address.shape.notes,
});
export type ShopDetails = Omit<z.infer<typeof shopDetailsSchema>, 'version'>;
export const officeShopDetailsResultSchema = z.object({
  order: officeShopOrderSchema,
  /**
   * What happened to the customer its sale is on, when they had the old name or phone: corrected with the order, or
   * left as they are because they have more than this order (`HAS_MORE`) or another customer has the new number
   * (`NUMBER_TAKEN`). The sale never moves. Null when there was nothing to correct.
   */
  customer: z
    .object({
      outcome: z.enum(['CORRECTED', 'HAS_MORE', 'NUMBER_TAKEN']),
      id: z.string().uuid(),
      name: z.string(),
      phone: z.string().nullable(),
    })
    .nullable(),
});
export type OfficeShopDetailsResult = z.infer<typeof officeShopDetailsResultSchema>;
/**
 * POST /shop/orders/:id/deliver. For cash on delivery `cashEgp` is the amount the partner was shown (`cashDueEgp`). A
 * return recorded on the sale meanwhile changes it, and then the press is refused (SHOP_CASH_CHANGED) rather than
 * recording a figure nobody saw. Left out, it stands for the order's total.
 */
export const shopDeliverSchema = shopVersionSchema.extend({ cashEgp: moneyStringSchema.optional() });
/** Units that came back, by line and condition: a line of three may be two good and one damaged. */
export const shopReturnLinesSchema = z
  .array(
    z.object({
      saleItemId: z.string().uuid(),
      qty: z.number().int().min(1).max(1_000_000),
      condition: shopReturnConditionSchema,
    }),
  )
  .max(200);
export type ShopReturnLine = z.infer<typeof shopReturnLinesSchema>[number];
/**
 * POST /shop/orders/:id/returned: refused at the door. The buyer owes the delivery fee unless the item was faulty or the
 * mistake was ours (§24, owner 2026-12-26), so `fee` says what happened at the door: the courier took it, it was not
 * owed, or they would not pay. Without it the press is refused (SHOP_FEE_ANSWER_REQUIRED), unless delivery was free or
 * the courier lost the parcel. With free delivery `NOT_OWED` is still kept: a refusal that was our doing is never held
 * against the phone.
 *
 * `lines`: the condition of every unit still out. Left out they are good, except when the fee was not owed: something was
 * wrong with it then, so the condition is asked for (SHOP_CONDITION_REQUIRED).
 */
export const shopReturnedSchema = shopReasonSchema.extend({
  fee: z.enum(['PAID', 'NOT_OWED', 'NOT_PAID']).optional(),
  lines: shopReturnLinesSchema.optional(),
});
export type ShopRefusedFee = NonNullable<z.infer<typeof shopReturnedSchema>['fee']>;
/**
 * POST /shop/orders/:id/cancel. Once money was received (PAID), cancelling is a refund: the partner sends it back by
 * InstaPay and says so with `refunded: true`, and the API records it (the existing return, refunded in cash). Without
 * it the cancel is refused (REFUND_REQUIRED), so the sale never shows paid money that was sent back.
 *
 * An InstaPay order with a picture and no sale yet: `moneyArrived` says whether the transfer reached us
 * (SHOP_MONEY_ANSWER_REQUIRED without it). If it did, `refunded: true` is needed as above. Nothing was recorded received,
 * so nothing is recorded refunded: the answer is kept in the order's history and the buyer is told.
 */
export const shopCancelSchema = shopReasonSchema.extend({
  refunded: z.boolean().optional(),
  moneyArrived: z.boolean().optional(),
});

/**
 * POST /shop/orders/:id/return-quote: the money to send back for these units, worked out by the API. The page shows it
 * and never works it out itself.
 */
export const shopReturnQuoteSchema = z.object({
  /** Empty only when nothing is out any more: then it closes an order whose units were all returned by hand. */
  lines: shopReturnLinesSchema,
  giveFeeBack: z.boolean(),
});
export const shopReturnQuoteResultSchema = z.object({
  goodsEgp: moneyStringSchema,
  feeEgp: moneyStringSchema,
  totalEgp: moneyStringSchema,
});
export type ShopReturnQuote = z.infer<typeof shopReturnQuoteResultSchema>;
/**
 * POST /shop/orders/:id/return (2026-12-27): a delivered order, or an InstaPay one the courier brings back or lost. The
 * partner sends `totalEgp` of the quote back first and says so with `refunded: true` (SHOP_RETURN_SEND_MONEY without it).
 * If the amount changed meanwhile the press is refused (SHOP_REFUND_CHANGED) and nothing is recorded.
 */
export const shopReturnSchema = shopReasonSchema.extend({
  ...shopReturnQuoteSchema.shape,
  refunded: z.boolean().optional(),
  refundEgp: moneyStringSchema,
});
