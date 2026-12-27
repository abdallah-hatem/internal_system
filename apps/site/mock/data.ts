import type { ShopCategory, ShopConfig, ShopProduct } from '@sf/shared';

/**
 * Dev/test data for the mock API (mock/server.ts). Shaped by the contract
 * types and checked against the contract's zod schemas in data.test.ts, so a
 * contract change that the mock misses fails the tests. Real product names
 * and prices, as in the office's catalogue.
 */

export const CATEGORIES: ShopCategory[] = [
  { id: '7d1c8a52-6c0e-4a5b-9f0b-0a1e2b3c4d01', slug: 'headsets', name: 'Headsets', nameAr: 'السماعات', productCount: 3, imageUrl: null, imageCutOut: null },
  { id: '7d1c8a52-6c0e-4a5b-9f0b-0a1e2b3c4d02', slug: 'bags', name: 'Bags', nameAr: 'الحقائب', productCount: 2, imageUrl: null, imageCutOut: null },
  { id: '7d1c8a52-6c0e-4a5b-9f0b-0a1e2b3c4d03', slug: 'screws-tools', name: 'Screws & tools', nameAr: 'المسامير والأدوات', productCount: 1, imageUrl: null, imageCutOut: null },
];

const cat = (slug: string) => {
  const c = CATEGORIES.find((x) => x.slug === slug)!;
  return { id: c.id, slug: c.slug, name: c.name, nameAr: c.nameAr };
};

export const PRODUCTS: ShopProduct[] = [
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e01', slug: 'q58-max-headset', sku: 'HS-Q58', name: 'Q58 Max Headset', nameAr: 'سماعة Q58 Max',
    description: 'Helmet intercom for up to 6 riders, waterproof, with music and calls from your phone.',
    descriptionAr: 'إنتركم للخوذة يربط حتى 6 راكبين، مقاوم للماء، ويشغّل الموسيقى والمكالمات من هاتفك.',
    category: cat('headsets'), featured: true, badgeEn: 'Most popular', badgeAr: 'الأكثر طلبًا', stockBand: 'LOW_STOCK', priceEgp: '3400.00', images: [], createdAt: '2026-11-02T10:00:00.000Z',
  },
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e02', slug: 'y30-headset', sku: 'HS-Y30', name: 'Y30 Headset', nameAr: 'سماعة Y30',
    description: 'Helmet intercom, Bluetooth 5.3, 1,000 m range.\nFits any helmet with the clip or the adhesive mount; big buttons you can press with gloves on.',
    descriptionAr: 'إنتركم للخوذة، بلوتوث 5.3، ومدى يصل إلى 1,000 متر.\nيُركَّب على أي خوذة بالمشبك أو اللاصق، وأزراره كبيرة يسهل ضغطها بالقفاز.',
    category: cat('headsets'), featured: true, badgeEn: null, badgeAr: null, stockBand: 'IN_STOCK', priceEgp: '1500.00', images: [], createdAt: '2026-10-20T10:00:00.000Z',
  },
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e03', slug: 'tactical-knight-leg-bag', sku: 'BG-TK-LEG', name: 'Tactical Knight motorcycle bag (leg bag)', nameAr: 'حقيبة فخذ Tactical Knight',
    description: 'Thigh bag in waterproof Oxford fabric.', descriptionAr: 'حقيبة فخذ من قماش أكسفورد المقاوم للماء.',
    category: cat('bags'), featured: true, badgeEn: null, badgeAr: null, stockBand: 'IN_STOCK', priceEgp: '1250.00', images: [], createdAt: '2026-10-12T10:00:00.000Z',
  },
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e04', slug: 'su8-headset', sku: 'HS-SU8', name: 'SU8 headset', nameAr: 'سماعة SU8',
    description: 'Stereo sound, noise-cancelling mic.', descriptionAr: 'صوت ستيريو، وميكروفون بعزل الضوضاء.',
    category: cat('headsets'), featured: false, badgeEn: null, badgeAr: null, stockBand: 'IN_STOCK', priceEgp: '2350.00', oldPriceEgp: '2900.00', images: [], createdAt: '2026-11-10T10:00:00.000Z',
  },
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e05', slug: 'universal-screws-177', sku: 'TL-SCR-177', name: 'Universal motorcycle screws 177 pcs', nameAr: 'طقم مسامير للدراجات النارية 177 قطعة',
    description: 'Every common size in one organiser box.', descriptionAr: 'مقاسات شاملة في علبة منظمة.',
    category: cat('screws-tools'), featured: false, badgeEn: null, badgeAr: null, stockBand: 'LOW_STOCK', priceEgp: '650.00', images: [], createdAt: '2026-09-30T10:00:00.000Z',
  },
  {
    id: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e06', slug: 'hard-waist-bag', sku: 'BG-HARD-WST', name: 'Hard motorcycle bag (waist bag)', nameAr: 'حقيبة خصر صلبة',
    description: 'Hard shell for phone and wallet.', descriptionAr: 'غطاء صلب يحمي الهاتف والمحفظة.',
    category: cat('bags'), featured: false, badgeEn: null, badgeAr: null, stockBand: 'OUT_OF_STOCK', priceEgp: '950.00', images: [], createdAt: '2026-09-15T10:00:00.000Z',
  },
];

const fee = (code: ShopConfig['deliveryFees'][number]['governorate'], en: string, ar: string, feeEgp: string) => ({ governorate: code, nameEn: en, nameAr: ar, feeEgp });

export const CONFIG: ShopConfig = {
  brandNameEn: 'S&F',
  brandNameAr: 'S&F',
  taglineEn: 'Motorcycle accessories',
  taglineAr: 'إكسسوارات الدراجات النارية',
  heroTitleEn: '',
  heroTitleAr: '',
  heroSubtitleEn: '',
  heroSubtitleAr: '',
  whatsappNumber: '+20 100 000 0000',
  phoneNumber: '+20 100 000 0000',
  contactEmail: 'shop@example.com',
  social: [
    { network: 'facebook', url: 'https://www.facebook.com/example' },
    { network: 'instagram', url: 'https://www.instagram.com/example' },
  ],
  addressEn: 'Cairo, Egypt.',
  addressAr: 'القاهرة، مصر.',
  maintenanceMode: false,
  ordersOpen: true,
  instapay: { address: 'sf.moto@instapay', accountName: 'S AND F MOTO', phone: '01000000000', link: null, qrUrl: null },
  codEnabled: true,
  codMaxTotalEgp: '5000.00',
  freeDeliveryFromEgp: '3000.00',
  deliveryFees: [
    fee('CAI', 'Cairo', 'القاهرة', '75.00'),
    fee('GIZ', 'Giza', 'الجيزة', '75.00'),
    fee('ALX', 'Alexandria', 'الإسكندرية', '90.00'),
    fee('QAL', 'Qalyubia', 'القليوبية', '85.00'),
    fee('DAK', 'Dakahlia', 'الدقهلية', '100.00'),
    fee('ASN', 'Aswan', 'أسوان', '140.00'),
  ],
  holdMinutes: 20,
  pages: {
    aboutEn: 'S&F imports motorcycle accessories ourselves: helmet intercoms, bags and tools.\n\nWe started in Cairo and deliver across Egypt.',
    aboutAr: 'تستورد S&F إكسسوارات الدراجات النارية بنفسها: سماعات إنتركم وحقائب وأدوات.\n\nبدأنا من القاهرة، ونوصّل إلى جميع أنحاء مصر.',
    deliveryReturnsEn: 'Delivery takes 2–5 working days depending on the governorate.\n\nTry the item while you are with the courier. Every product has a one-month warranty against manufacturing defects.',
    deliveryReturnsAr: 'يستغرق التوصيل من 2 إلى 5 أيام عمل حسب المحافظة.\n\nجرّب المنتج قبل مغادرة مندوب التوصيل. على كل منتج ضمان لمدة شهر ضد عيوب الصناعة.',
    privacyEn: 'We use your name, mobile and address only to deliver your order and tell you about it.',
    privacyAr: 'نستخدم اسمك ورقم هاتفك وعنوانك فقط لتوصيل طلبك وإبلاغك بحالته.',
    termsEn: '',
    termsAr: '',
  },
};
