import { z } from 'zod';

import { SHOP_MAX_LINES, SHOP_MAX_QTY_PER_LINE, shopProductSortSchema, type ShopPaymentMethod } from './shop';

/**
 * The store's own statistics (BUSINESS_LOGIC §25, owner 2026-12-27): what the store sends about a visit, and what the
 * office reads back. In a file of its own, so the store, which needs only its types, does not carry it to every phone.
 *
 * Nothing here can hold a name, a phone, an address or an order's number: a page, a button, a field and a refusal are
 * each one of a fixed list, and the API drops what is not on it.
 */

// ─── Limits ────────────────────────────────────────────────────────────────

/** A visit ends after this long without a touch. */
export const SHOP_VISIT_IDLE_MINUTES = 30;
export const SHOP_VISIT_MAX_EVENTS = 30;
export const SHOP_VISIT_MAX_BYTES = 16 * 1024;
/** An event older than this when it arrives is not counted. */
export const SHOP_VISIT_LATE_HOURS = 24;
/** One visit holds no more than this, whoever sends it. */
export const SHOP_VISIT_EVENT_CAP = 1000;
export const SHOP_VISIT_EVENT_DAYS = 180;
export const SHOP_VISIT_MONTHS = 13;

/** On `POST /public/shop/orders`: the visit the order was placed in, so the API can count it (§25). */
export const SHOP_VISIT_HEADER = 'x-shop-visit';

// ─── The fixed lists ───────────────────────────────────────────────────────

/** Every page, without what follows it in the address: `/order/SF-1234567` is `/order`. */
export const SHOP_STAT_PAGES = [
  '/', '/products', '/c', '/p', '/cart', '/checkout', '/order', '/confirm', '/track', '/account', '/about',
  '/delivery-returns', '/privacy', '/terms', '/guides', '/guide', '/not-found',
  // Until 2027-01-02 a guide and a page that is not there were both counted as this.
  'other',
] as const;
export type ShopStatPage = (typeof SHOP_STAT_PAGES)[number];

/** The store's guides by their titles. A test in the store holds this to the guides themselves (`content/guides.ts`). */
export const SHOP_STAT_GUIDES: readonly { slug: string; name: string; nameAr: string }[] = [
  { slug: 'choose-helmet-headset', name: 'How to choose a Bluetooth headset for your helmet', nameAr: 'كيف تختار سماعة بلوتوث لخوذتك' },
  { slug: 'compare-y20-y30-q58-max', name: 'Y20, Y20 MAX, Y30 or Q58 Max: which one is for you?', nameAr: 'Y20 أم Y20 MAX أم Y30 أم Q58 Max: أيها يناسبك؟' },
  { slug: 'fit-headset-in-helmet', name: 'How to fit a Bluetooth headset in your helmet', nameAr: 'طريقة تركيب سماعة البلوتوث في الخوذة' },
  { slug: 'water-resistance-ip-ratings', name: 'IPX6, IP56, IP67: what the numbers mean in the rain', nameAr: 'ماذا تعني IPX6 وIP56 وIP67 عند القيادة في المطر' },
  { slug: 'choose-motorcycle-leg-bag', name: 'Leg bags for riders: how to choose and wear one', nameAr: 'حقائب الساق لراكبي الدراجات: كيف تختارها وترتديها' },
];
export const shopStatGuide = (slug: string | null | undefined) => SHOP_STAT_GUIDES.find((g) => g.slug === slug);

/** A button by its own short name, never by the words on it. */
export const SHOP_STAT_BUTTONS = [
  'add_to_cart', 'buy_now', 'open_cart', 'go_to_checkout', 'continue', 'place_order',
  'open_product', 'open_category', 'all_products', 'home', 'banner', 'open_picture', 'delivery_returns',
  'track_order', 'find_order', 'account', 'sign_in_google', 'sign_in_apple', 'sign_out',
  'use_location', 'confirm_pin', 'copy_instapay', 'open_instapay', 'send_transfer', 'confirm_order', 'cancel_order',
  'whatsapp', 'phone', 'email', 'facebook', 'instagram', 'tiktok', 'youtube',
  'english', 'arabic', 'light', 'dark',
] as const;
export type ShopStatButton = (typeof SHOP_STAT_BUTTONS)[number];

/** A checkout field that was missing or wrong when the buyer pressed on. Its name only, never what was in it. */
export const SHOP_STAT_FIELDS = [
  'name', 'phone', 'governorate', 'city', 'line', 'pin', 'notes', 'email', 'paymentMethod', 'lines',
] as const;
export type ShopStatField = (typeof SHOP_STAT_FIELDS)[number];

/** A refusal by its code. One that is not here is counted as OTHER. */
export const SHOP_STAT_REFUSALS = [
  'SOLD_OUT', 'NOT_ENOUGH_STOCK', 'STOCK_TAKEN_MEANWHILE', 'PRODUCT_UNAVAILABLE', 'SHOP_QTY_LIMIT', 'PRICE_CHANGED',
  'SHOP_CLOSED', 'MAINTENANCE', 'GOVERNORATE_NOT_DELIVERED', 'COD_DISABLED', 'COD_LIMIT', 'INSTAPAY_UNAVAILABLE',
  'PHONE_INVALID', 'VALIDATION_FAILED', 'SHOP_SESSION_EXPIRED', 'IDEMPOTENCY_KEY_REUSED', 'SPAM', 'TOO_MANY_REQUESTS',
  'ORDER_NOT_AWAITING_PAYMENT', 'SHOP_ORDER_EXPIRED', 'PROOF_TYPE', 'PROOF_TOO_LARGE', 'PROOF_EMPTY',
  'NETWORK', 'OTHER',
] as const;
export type ShopStatRefusal = (typeof SHOP_STAT_REFUSALS)[number];

/** How far a visit got. A visit that reached one has passed those before it (§25). */
export const SHOP_VISIT_STEPS = ['opened', 'product', 'cart', 'checkout', 'details', 'ordered'] as const;
export type ShopVisitStep = (typeof SHOP_VISIT_STEPS)[number];
/** Where a visit that left without ordering stopped: something in the cart, checkout open, or details filled in. */
export const SHOP_LEFT_STEPS = ['cart', 'checkout', 'details'] as const;
export type ShopLeftStep = (typeof SHOP_LEFT_STEPS)[number];

export const SHOP_DEVICES = ['phone', 'tablet', 'computer'] as const;
export type ShopDevice = (typeof SHOP_DEVICES)[number];

// ─── Where a visit was ──────────────────────────────────────────────────────

export interface ShopStatCity {
  /** As it is stored and shown in English. */
  name: string;
  nameAr: string;
  lon: number;
  lat: number;
  /** What else Cloudflare may call it. */
  also: readonly string[];
}
/** Egypt's cities by one name each, with their place on the map. One that is not here keeps the name it came with. */
export const SHOP_STAT_CITIES: readonly ShopStatCity[] = [
  { name: 'Cairo', nameAr: 'القاهرة', lon: 31.24, lat: 30.05, also: ['Al Qahirah', 'New Cairo', 'New Cairo City', 'Nasr City', 'Heliopolis', 'Maadi'] },
  { name: 'Giza', nameAr: 'الجيزة', lon: 31.0, lat: 29.95, also: ['Al Jizah', 'El Giza', 'Gizeh'] },
  { name: '6th of October', nameAr: 'السادس من أكتوبر', lon: 30.93, lat: 29.94, also: ['6th of October City', 'Madinat Sittah Uktubar', 'Sittah Uktubar', '6 October City'] },
  { name: 'Alexandria', nameAr: 'الإسكندرية', lon: 29.92, lat: 31.2, also: ['Al Iskandariyah'] },
  { name: 'Mansoura', nameAr: 'المنصورة', lon: 31.38, lat: 31.04, also: ['Al Mansurah', 'El Mansoura'] },
  { name: 'Tanta', nameAr: 'طنطا', lon: 31.0, lat: 30.79, also: [] },
  { name: 'El Mahalla', nameAr: 'المحلة الكبرى', lon: 31.17, lat: 30.97, also: ['Al Mahallah al Kubra', 'El Mahalla El Kubra', 'Al Mahalla al Kubra', 'Mahalla'] },
  { name: 'Zagazig', nameAr: 'الزقازيق', lon: 31.5, lat: 30.59, also: ['Az Zaqaziq', 'El Zagazig'] },
  { name: '10th of Ramadan', nameAr: 'العاشر من رمضان', lon: 31.74, lat: 30.3, also: ['10th of Ramadan City', 'Al Ashir min Ramadan'] },
  { name: 'Ismailia', nameAr: 'الإسماعيلية', lon: 32.27, lat: 30.6, also: ['Al Ismailiyah', 'Al Isma iliyah'] },
  { name: 'Port Said', nameAr: 'بورسعيد', lon: 32.3, lat: 31.26, also: ['Bur Said', 'Bur Sa id', 'Port Saeed'] },
  { name: 'Suez', nameAr: 'السويس', lon: 32.53, lat: 29.97, also: ['As Suways', 'El Suweis'] },
  { name: 'Damietta', nameAr: 'دمياط', lon: 31.81, lat: 31.42, also: ['Dumyat', 'Damiat'] },
  { name: 'Damanhur', nameAr: 'دمنهور', lon: 30.47, lat: 31.04, also: ['Damanhour'] },
  { name: 'Kafr El Sheikh', nameAr: 'كفر الشيخ', lon: 30.94, lat: 31.11, also: ['Kafr ash Shaykh', 'Kafr el-Sheikh'] },
  { name: 'Shibin El Kom', nameAr: 'شبين الكوم', lon: 31.01, lat: 30.55, also: ['Shibin al Kawm', 'Shebin El Kom'] },
  { name: 'Banha', nameAr: 'بنها', lon: 31.18, lat: 30.46, also: ['Benha'] },
  { name: 'Shubra El Kheima', nameAr: 'شبرا الخيمة', lon: 31.24, lat: 30.13, also: ['Shubra al Khaymah', 'Shobra El Kheima'] },
  { name: 'Fayoum', nameAr: 'الفيوم', lon: 30.84, lat: 29.31, also: ['Al Fayyum', 'Faiyum', 'Al Fayoum'] },
  { name: 'Beni Suef', nameAr: 'بني سويف', lon: 31.1, lat: 29.07, also: ['Bani Suwayf', 'Beni Suweif'] },
  { name: 'Minya', nameAr: 'المنيا', lon: 30.75, lat: 28.1, also: ['Al Minya', 'El Minya'] },
  { name: 'Assiut', nameAr: 'أسيوط', lon: 31.18, lat: 27.18, also: ['Asyut', 'Assyut'] },
  { name: 'Sohag', nameAr: 'سوهاج', lon: 31.7, lat: 26.56, also: ['Suhaj', 'Sawhaj'] },
  { name: 'Qena', nameAr: 'قنا', lon: 32.72, lat: 26.16, also: ['Qina'] },
  { name: 'Luxor', nameAr: 'الأقصر', lon: 32.64, lat: 25.69, also: ['Al Uqsur', 'El Luxor'] },
  { name: 'Aswan', nameAr: 'أسوان', lon: 32.9, lat: 24.09, also: ['Assouan'] },
  { name: 'Hurghada', nameAr: 'الغردقة', lon: 33.83, lat: 27.25, also: ['Al Ghurdaqah', 'Al Ghardaqah'] },
  { name: 'Sharm El Sheikh', nameAr: 'شرم الشيخ', lon: 34.33, lat: 27.91, also: ['Sharm ash Shaykh', 'Sharm el-Sheikh'] },
  { name: 'Arish', nameAr: 'العريش', lon: 33.8, lat: 31.13, also: ['Al Arish', 'El Arish'] },
  { name: 'Marsa Matruh', nameAr: 'مرسى مطروح', lon: 27.24, lat: 31.35, also: ['Mersa Matruh', 'Matruh'] },
  { name: 'New Valley', nameAr: 'الوادي الجديد', lon: 30.55, lat: 25.44, also: ['Kharga', 'Al Kharijah', 'El Kharga'] },
];
const plain = (name: string) => name.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const byAnyName = new Map(SHOP_STAT_CITIES.flatMap((c) => [c.name, ...c.also].map((n) => [plain(n), c] as const)));
/** The city a name stands for, whatever its accents, spaces and capitals. */
export const shopStatCity = (name: string): ShopStatCity | undefined => byAnyName.get(plain(name));

// ─── What the store sends ──────────────────────────────────────────────────

const pageSchema = z.enum(SHOP_STAT_PAGES);
/** A product's or category's public address part. The API keeps it only when it is one of the shop's. */
const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);
const linesSchema = z
  .array(z.object({ product: z.string().uuid(), qty: z.number().int().min(1).max(SHOP_MAX_QTY_PER_LINE) }))
  .max(SHOP_MAX_LINES);

const base = {
  /** Made once by the store. The same one twice is one event. */
  id: z.string().uuid(),
  /** How long ago it happened, in milliseconds, when it was sent: never an hour read off the phone's own clock. */
  ago: z.number(),
  /** The page it happened on. */
  page: pageSchema.optional().catch(undefined),
};
const cartChange = { ...base, product: z.string().uuid(), qty: z.number().int().min(1).max(SHOP_MAX_QTY_PER_LINE), lines: linesSchema };

export const shopVisitEventSchema = z.discriminatedUnion('name', [
  z.object({ ...base, name: z.literal('page'), page: pageSchema, slug: slugSchema.optional().catch(undefined) }),
  /** The time a page was in front of them, sent as they leave it. */
  z.object({ ...base, name: z.literal('look'), page: pageSchema, slug: slugSchema.optional().catch(undefined), ms: z.number().min(0) }),
  z.object({ ...base, name: z.literal('button'), button: z.enum(SHOP_STAT_BUTTONS) }),
  z.object({ ...cartChange, name: z.literal('add') }),
  z.object({ ...cartChange, name: z.literal('quantity') }),
  z.object({ ...cartChange, name: z.literal('remove') }),
  z.object({ ...base, name: z.literal('search'), words: z.string().max(200), results: z.number().int().min(0).max(100_000) }),
  z.object({ ...base, name: z.literal('sort'), sort: shopProductSortSchema }),
  z.object({ ...base, name: z.literal('checkout'), lines: linesSchema }),
  /** Everything the delivery needs is filled in. That it is, never what it says. */
  z.object({ ...base, name: z.literal('details') }),
  z.object({ ...base, name: z.literal('wrong'), fields: z.array(z.enum(SHOP_STAT_FIELDS)).min(1).max(SHOP_STAT_FIELDS.length) }),
  z.object({ ...base, name: z.literal('refused'), code: z.enum(SHOP_STAT_REFUSALS).catch('OTHER') }),
  /** The picture of an InstaPay transfer went through. */
  z.object({ ...base, name: z.literal('transfer') }),
]);
export type ShopVisitEvent = z.infer<typeof shopVisitEventSchema>;

/** What is stored: the store's events, and `order`, which only the API writes. */
export type ShopVisitEventName = ShopVisitEvent['name'] | 'order';

const from = z.string().max(300).optional().catch(undefined);
/** POST /public/shop/visits. An event that is not on the lists is dropped alone; the rest of its call still counts. */
export const shopVisitBatchSchema = z.object({
  /** Random, kept on the device. */
  visitor: z.string().uuid(),
  /** Random, until SHOP_VISIT_IDLE_MINUTES without a touch. */
  visit: z.string().uuid(),
  language: z.enum(['ar', 'en']),
  theme: z.enum(['dark', 'light']),
  /** The screen is touched: an iPad says it is a Mac. */
  touch: z.boolean().optional().catch(undefined),
  from: z.object({ host: from, source: from, medium: from, campaign: from }).optional().catch(undefined),
  events: z.array(z.unknown()).min(1).max(SHOP_VISIT_MAX_EVENTS),
});
export type ShopVisitBatch = Omit<z.input<typeof shopVisitBatchSchema>, 'events'> & { events: z.input<typeof shopVisitEventSchema>[] };

// ─── What the office reads ─────────────────────────────────────────────────

export interface ShopStatsTotals {
  visitors: number;
  visits: number;
  /** Every order placed on the store, counted visit or not. */
  orders: number;
  /** Visits that ordered. */
  visitsOrdered: number;
  /** `visitsOrdered` for every 100 visits; null when there was no visit. */
  ordersPer100Visits: number | null;
  /** As the Online orders card counts them (§24): the goods of orders that became a sale. */
  salesEgp: string;
  salesCount: number;
}

export interface ShopStatsProductName {
  id: string;
  /** Null when the product was deleted since. */
  name: string | null;
  nameAr: string | null;
}

/** GET /shop/stats?from=&to= — visits that began on those Cairo days, both included, and all that happened in them. */
export interface ShopStats {
  from: string;
  to: string;
  /** The day the first visit still kept began; null when nothing was ever counted. */
  countingSince: string | null;
  /** Set when part of the period is older than the details are kept: pages, buttons and the like count from this day. */
  detailsFrom: string | null;
  now: ShopStatsTotals;
  /** The same length of time just before. A period not over yet is compared up to the same hour. */
  before: ShopStatsTotals;
  /** False when counting began after that earlier period did: its visits say nothing. */
  beforeCounted: boolean;
  /** `left`: this is as far as they got, and the visit is over. */
  steps: { step: ShopVisitStep; reached: number; left: number }[];
  /** Visits not over yet: a touch less than SHOP_VISIT_IDLE_MINUTES ago. Nobody of these has left. */
  here: number;
  left: { visits: number; cartsEgp: string };
  /** `guide`: which one, by its address, when the page is `/guide`. */
  pages: { page: ShopStatPage; guide: string | null; category: { slug: string; name: string | null; nameAr: string | null } | null; opened: number; visits: number; visitors: number; averageMs: number | null; left: number }[];
  products: { product: ShopStatsProductName; seen: number; added: number; ordered: number }[];
  buttons: { button: ShopStatButton; presses: number; visitors: number }[];
  sources: { source: string | null; visits: number; ordered: number }[];
  /** Two letters; null when it is not known. `carts`: put something in the cart, or got further. */
  countries: { country: string | null; visits: number; carts: number; ordered: number }[];
  /** In Egypt only; null when only the country is known. */
  cities: { city: string | null; visits: number; carts: number; ordered: number }[];
  campaigns: { source: string | null; medium: string | null; campaign: string; visits: number; ordered: number }[];
  devices: { device: ShopDevice; visits: number; ordered: number }[];
  browsers: { browser: string; visits: number; ordered: number }[];
  languages: { language: 'ar' | 'en'; visits: number; ordered: number }[];
  themes: { theme: 'dark' | 'light'; visits: number; ordered: number }[];
  /** All 24, Cairo time. */
  hours: { hour: number; visits: number }[];
  /** Those that found nothing first. */
  searches: { words: string; times: number; visitors: number; found: number }[];
  fields: { field: ShopStatField; times: number; visits: number }[];
  refusals: { code: ShopStatRefusal; times: number; visits: number }[];
}

export interface ShopStatsCartLine {
  product: ShopStatsProductName;
  qty: number;
  /** The shop's price when it was counted; null when it was not for sale then. */
  priceEgp: string | null;
}

/** The last thing that stood in their way. */
export type ShopStatsStop = { fields: ShopStatField[] } | { refusal: ShopStatRefusal };

export interface ShopStatsVisit {
  id: string;
  startedAt: string;
  lastAt: string;
  language: 'ar' | 'en';
  theme: 'dark' | 'light';
  device: ShopDevice;
  browser: string;
  country: string | null;
  city: string | null;
  source: string | null;
  campaign: string | null;
  firstPage: ShopStatPage | null;
  step: ShopVisitStep;
  cart: ShopStatsCartLine[];
  cartEgp: string;
  lastStop: ShopStatsStop | null;
  orders: number;
  orderTotalEgp: string | null;
  paymentMethod: ShopPaymentMethod | null;
  /** They came back in a later visit and ordered. */
  orderedLater: boolean;
}

/** GET /shop/stats/left?from=&to=&stopped=&page=&pageSize= — `counts` before `stopped` is applied. */
export interface ShopStatsLeftMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: Record<'all' | ShopLeftStep, number>;
}

/** GET /shop/stats/visits/:id — one visit, step by step. */
export interface ShopStatsVisitStory extends ShopStatsVisit {
  events: {
    at: string;
    name: ShopVisitEventName;
    page: ShopStatPage | null;
    product: ShopStatsProductName | null;
    category: { name: string | null; nameAr: string | null } | null;
    /** A guide, a button, a sort, a refusal, fields (comma between), or the way an order is paid. */
    target: string | null;
    words: string | null;
    /** Pieces of the product, results of a search, or pieces in the cart. */
    count: number | null;
    ms: number | null;
    valueEgp: string | null;
  }[];
}
