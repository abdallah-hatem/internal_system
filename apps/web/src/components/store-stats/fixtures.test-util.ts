import type { ShopStats, ShopStatsProductName, ShopStatsVisit, ShopStatsVisitStory } from '@/shared-contract/shop-stats';

/** Made-up statistics for the tests and pictures of this page. No real shop, product or buyer is in them. */

const product = (n: number, name: string | null, nameAr: string | null): ShopStatsProductName => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, nameAr });
export const HELMET = product(1, 'LS2 FF800 Storm II full face helmet, matt black', 'خوذة LS2 FF800 ستورم 2 كاملة، أسود مطفي');
export const HEADSET = product(2, 'B35 Bluetooth headset for helmets', 'سماعة بلوتوث B35 للخوذة');
export const MIRROR = product(3, 'Folding side mirrors, pair', 'مرايات جانبية قابلة للطي، زوج');
export const GLOVES = product(4, 'Summer gloves with knuckle guard', null);
export const DELETED = product(5, null, null);

export const emptyStats: ShopStats = {
  from: '2026-12-21',
  to: '2026-12-27',
  countingSince: null,
  detailsFrom: null,
  now: { visitors: 0, visits: 0, orders: 0, visitsOrdered: 0, ordersPer100Visits: null, salesEgp: '0.00', salesCount: 0 },
  before: { visitors: 0, visits: 0, orders: 0, visitsOrdered: 0, ordersPer100Visits: null, salesEgp: '0.00', salesCount: 0 },
  beforeCounted: false,
  steps: (['opened', 'product', 'cart', 'checkout', 'details', 'ordered'] as const).map((step) => ({ step, reached: 0, left: 0 })),
  here: 0,
  left: { visits: 0, cartsEgp: '0.00' },
  pages: [],
  products: [],
  buttons: [],
  sources: [],
  countries: [],
  cities: [],
  campaigns: [],
  devices: [],
  browsers: [],
  languages: [],
  themes: [],
  hours: Array.from({ length: 24 }, (_, hour) => ({ hour, visits: 0 })),
  searches: [],
  fields: [],
  refusals: [],
};

const page = (name: ShopStats['pages'][number]['page'], opened: number, visits: number, visitors: number, averageMs: number | null, left: number, category: ShopStats['pages'][number]['category'] = null) => ({ page: name, guide: null, category, opened, visits, visitors, averageMs, left });

export const fullStats: ShopStats = {
  ...emptyStats,
  countingSince: '2026-11-02',
  now: { visitors: 171, visits: 214, orders: 8, visitsOrdered: 7, ordersPer100Visits: 3.3, salesEgp: '14250.00', salesCount: 6 },
  before: { visitors: 138, visits: 180, orders: 9, visitsOrdered: 8, ordersPer100Visits: 4.4, salesEgp: '11900.00', salesCount: 7 },
  beforeCounted: true,
  steps: [
    { step: 'opened', reached: 214, left: 64 },
    { step: 'product', reached: 148, left: 107 },
    { step: 'cart', reached: 41, left: 19 },
    { step: 'checkout', reached: 22, left: 9 },
    { step: 'details', reached: 13, left: 6 },
    { step: 'ordered', reached: 7, left: 0 },
  ],
  here: 2,
  left: { visits: 34, cartsEgp: '48730.00' },
  pages: [
    page('/', 201, 156, 131, 21_000, 38),
    page('/p', 260, 148, 119, 94_000, 71),
    page('/c', 74, 61, 55, 33_000, 18, { slug: 'helmets', name: 'Helmets', nameAr: 'خوذ' }),
    page('/products', 66, 52, 47, 41_000, 22),
    page('/cart', 58, 39, 36, 48_000, 17),
    page('/checkout', 31, 22, 21, 187_000, 15),
    page('/c', 22, 19, 19, 27_000, 6, { slug: 'intercoms', name: 'Intercoms', nameAr: 'سماعات' }),
    page('/delivery-returns', 14, 12, 12, 52_000, 3),
    page('/order', 11, 7, 7, 65_000, 5),
    page('/track', 4, 4, 4, 9_000, 2),
    { ...page('/guide', 3, 3, 3, 70_000, 1), guide: 'choose-helmet-headset' },
    page('/guides', 2, 2, 2, 8_000, 0),
    page('/not-found', 1, 1, 1, 1_000, 1),
    page('other', 1, 1, 1, null, 1),
  ],
  products: [
    { product: HELMET, seen: 82, added: 17, ordered: 3 },
    { product: HEADSET, seen: 64, added: 15, ordered: 3 },
    { product: MIRROR, seen: 31, added: 8, ordered: 1 },
    { product: GLOVES, seen: 12, added: 1, ordered: 0 },
    { product: DELETED, seen: 3, added: 0, ordered: 0 },
  ],
  buttons: [
    { button: 'open_product', presses: 244, visitors: 112 },
    { button: 'open_picture', presses: 96, visitors: 51 },
    { button: 'add_to_cart', presses: 47, visitors: 34 },
    { button: 'open_cart', presses: 44, visitors: 33 },
    { button: 'go_to_checkout', presses: 21, visitors: 18 },
    { button: 'whatsapp', presses: 13, visitors: 11 },
    { button: 'place_order', presses: 12, visitors: 9 },
    { button: 'buy_now', presses: 9, visitors: 8 },
    { button: 'arabic', presses: 6, visitors: 6 },
    { button: 'light', presses: 2, visitors: 2 },
  ],
  sources: [
    { source: 'facebook.com', visits: 97, ordered: 3 },
    { source: null, visits: 58, ordered: 3 },
    { source: 'instagram.com', visits: 31, ordered: 0 },
    { source: 'google.com', visits: 26, ordered: 1 },
    { source: 'riders-forum.example', visits: 2, ordered: 0 },
  ],
  countries: [
    { country: 'EG', visits: 190, carts: 39, ordered: 7 },
    { country: 'SA', visits: 4, carts: 1, ordered: 0 },
    { country: null, visits: 20, carts: 1, ordered: 0 },
  ],
  cities: [
    { city: 'Cairo', visits: 84, carts: 18, ordered: 4 },
    { city: 'Giza', visits: 32, carts: 7, ordered: 1 },
    { city: 'Alexandria', visits: 29, carts: 6, ordered: 2 },
    { city: 'Mansoura', visits: 14, carts: 3, ordered: 0 },
    { city: 'Tanta', visits: 10, carts: 2, ordered: 0 },
    { city: 'Hurghada', visits: 6, carts: 2, ordered: 0 },
    { city: 'Bilbeis', visits: 3, carts: 0, ordered: 0 },
    { city: null, visits: 12, carts: 1, ordered: 0 },
  ],
  campaigns: [{ source: 'facebook.com', medium: 'ad', campaign: 'winter helmets', visits: 44, ordered: 2 }],
  devices: [
    { device: 'phone', visits: 187, ordered: 6 },
    { device: 'computer', visits: 24, ordered: 1 },
    { device: 'tablet', visits: 3, ordered: 0 },
  ],
  browsers: [
    { browser: 'Chrome', visits: 121, ordered: 5 },
    { browser: 'Safari', visits: 62, ordered: 2 },
    { browser: 'Facebook', visits: 31, ordered: 0 },
  ],
  languages: [
    { language: 'ar', visits: 169, ordered: 6 },
    { language: 'en', visits: 45, ordered: 1 },
  ],
  themes: [
    { theme: 'dark', visits: 180, ordered: 6 },
    { theme: 'light', visits: 34, ordered: 1 },
  ],
  hours: [6, 3, 1, 0, 0, 0, 1, 2, 4, 6, 8, 9, 11, 10, 12, 11, 13, 14, 16, 19, 23, 21, 15, 9].map((visits, hour) => ({ hour, visits })),
  searches: [
    { words: 'chain oil', times: 9, visitors: 8, found: 0 },
    { words: 'جوانتي شتوي', times: 5, visitors: 5, found: 0 },
    { words: 'ls2', times: 14, visitors: 12, found: 6 },
    { words: 'سماعة', times: 11, visitors: 9, found: 2 },
  ],
  fields: [
    { field: 'phone', times: 8, visits: 6 },
    { field: 'pin', times: 5, visits: 5 },
    { field: 'line', times: 3, visits: 3 },
  ],
  refusals: [
    { code: 'NOT_ENOUGH_STOCK', times: 3, visits: 2 },
    { code: 'GOVERNORATE_NOT_DELIVERED', times: 1, visits: 1 },
  ],
};

export const makeVisit = (over: Partial<ShopStatsVisit> = {}): ShopStatsVisit => ({
  id: '10000000-0000-4000-8000-000000000001',
  startedAt: '2026-12-26T19:14:05.000Z',
  lastAt: '2026-12-26T19:21:40.000Z',
  language: 'ar',
  theme: 'dark',
  device: 'phone',
  browser: 'Chrome',
  country: 'EG',
  city: 'Cairo',
  source: 'facebook.com',
  campaign: 'winter helmets',
  firstPage: '/p',
  step: 'details',
  cart: [
    { product: HELMET, qty: 1, priceEgp: '3450.00' },
    { product: HEADSET, qty: 2, priceEgp: '1100.00' },
  ],
  cartEgp: '5650.00',
  lastStop: { refusal: 'NOT_ENOUGH_STOCK' },
  orders: 0,
  orderTotalEgp: null,
  paymentMethod: null,
  orderedLater: false,
  ...over,
});

const none = { page: null, product: null, category: null, target: null, words: null, count: null, ms: null, valueEgp: null };
const at = (seconds: number) => new Date(Date.parse('2026-12-26T19:14:05.000Z') + seconds * 1000).toISOString();

export const makeStory = (over: Partial<ShopStatsVisitStory> = {}): ShopStatsVisitStory => ({
  ...makeVisit(),
  events: [
    { ...none, at: at(0), name: 'page', page: '/p', product: HELMET },
    { ...none, at: at(48), name: 'button', page: '/p', target: 'add_to_cart' },
    { ...none, at: at(48), name: 'add', page: '/p', product: HELMET, count: 1 },
    { ...none, at: at(80), name: 'look', page: '/p', product: HELMET, ms: 80_000 },
    { ...none, at: at(80), name: 'page', page: '/products' },
    { ...none, at: at(95), name: 'search', page: '/products', words: 'سماعة', count: 2 },
    { ...none, at: at(130), name: 'look', page: '/products', ms: 49_000 },
    { ...none, at: at(131), name: 'page', page: '/p', product: HEADSET },
    { ...none, at: at(150), name: 'add', page: '/p', product: HEADSET, count: 1 },
    { ...none, at: at(170), name: 'page', page: '/cart' },
    { ...none, at: at(176), name: 'quantity', page: '/cart', product: HEADSET, count: 2 },
    { ...none, at: at(190), name: 'page', page: '/checkout' },
    { ...none, at: at(191), name: 'checkout', page: '/checkout', count: 3, valueEgp: '5650.00' },
    { ...none, at: at(260), name: 'wrong', page: '/checkout', target: 'phone,pin' },
    { ...none, at: at(330), name: 'details', page: '/checkout' },
    { ...none, at: at(400), name: 'refused', page: '/checkout', target: 'NOT_ENOUGH_STOCK' },
  ],
  ...over,
});

/** A page of the list: people who stopped in different places, for different reasons. */
export const leftVisits: ShopStatsVisit[] = [
  makeVisit(),
  makeVisit({ id: '10000000-0000-4000-8000-000000000002', startedAt: '2026-12-26T16:02:00.000Z', step: 'checkout', source: null, campaign: null, cart: [{ product: MIRROR, qty: 1, priceEgp: '620.00' }], cartEgp: '620.00', lastStop: { fields: ['phone', 'pin', 'line'] } }),
  makeVisit({ id: '10000000-0000-4000-8000-000000000003', startedAt: '2026-12-25T21:40:00.000Z', step: 'cart', device: 'computer', source: 'google.com', campaign: null, cart: [{ product: HELMET, qty: 1, priceEgp: '3450.00' }, { product: HEADSET, qty: 1, priceEgp: '1100.00' }, { product: MIRROR, qty: 1, priceEgp: '620.00' }, { product: DELETED, qty: 1, priceEgp: null }], cartEgp: '5170.00', lastStop: null, orderedLater: true }),
  makeVisit({ id: '10000000-0000-4000-8000-000000000004', startedAt: '2026-12-25T10:11:00.000Z', step: 'cart', device: 'tablet', source: 'riders-forum.example', campaign: null, cart: [], cartEgp: '0.00', lastStop: null }),
];
export const leftMeta = { page: 1, pageSize: 10, total: 34, totalPages: 4, counts: { all: 34, cart: 19, checkout: 9, details: 6 } };
