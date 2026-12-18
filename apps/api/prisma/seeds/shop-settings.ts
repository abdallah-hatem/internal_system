import type { PrismaClient } from '@prisma/client';

import { EGYPT_GOVERNORATES } from '../../src/shared-contract/shop';

/**
 * The public shop's settings (BUSINESS_LOGIC §24), at every seed level.
 *
 * Idempotent, and it never overwrites what the owner typed: each part is
 * filled only while it is still empty. The InstaPay details are PLACEHOLDERS —
 * the owner has not given his address yet (plan §9, OPEN) — and say so, so
 * nobody mistakes them for real ones. The fees are the plan's GUESS: Cairo and
 * Giza 75, every other governorate 100, all delivered to.
 */
export const PLACEHOLDER_INSTAPAY = {
  address: 'placeholder@instapay',
  accountName: 'PLACEHOLDER — set the real InstaPay name in the CMS',
  phone: '01000000000',
};

export function guessedDeliveryFees() {
  return EGYPT_GOVERNORATES.map((g) => ({
    governorate: g.code,
    feeEgp: g.code === 'CAI' || g.code === 'GIZ' ? '75.00' : '100.00',
    enabled: true,
  }));
}

export const SHOP_PAGES = {
  aboutEn:
    'S&F imports motorcycle accessories and parts directly from China and the UAE and sells them to riders across Egypt. Every product is an original import, checked when it arrives.',
  aboutAr:
    'تستورد S&F إكسسوارات وقطع غيار الدراجات النارية مباشرةً من الصين والإمارات، وتبيعها لراكبي الدراجات النارية في جميع أنحاء مصر. كل منتج مستورد أصلي، ونفحصه عند وصوله.',
  deliveryReturnsEn:
    'We deliver to every governorate we list at checkout; the fee is shown before you place the order. Pay by InstaPay before we ship, or in cash when it arrives. You can return an item within 14 days of delivery if it is unused and in its original packaging.',
  deliveryReturnsAr:
    'نوصّل الطلبات إلى جميع المحافظات الظاهرة عند إتمام الطلب، وتظهر رسوم التوصيل قبل تأكيده. ادفع عبر إنستاباي قبل الشحن، أو نقدًا عند الاستلام. يمكنك إرجاع المنتج خلال 14 يومًا من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.',
  privacyEn:
    'We use your name, phone, email and address only to deliver your order and to tell you about it. We do not sell or share them, and the site sets no tracking cookies.',
  privacyAr:
    'نستخدم اسمك ورقم هاتفك وبريدك الإلكتروني وعنوانك فقط لتوصيل طلبك وإبلاغك بحالته. لا نبيع بياناتك ولا نشاركها، والموقع لا يستخدم ملفات تتبع.',
  termsEn:
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. Send the InstaPay transfer within 20 minutes of placing the order, or it is cancelled; a cash order is confirmed by phone before it ships.',
  termsAr:
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وُجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب إنستاباي خلال 20 دقيقة من تأكيده وإلا يُلغى الطلب، أما طلب الدفع عند الاستلام فنؤكده معك هاتفيًا قبل الشحن.',
};

/**
 * The brand, tagline and hero for riders. `was` lists every default the field
 * has had, oldest first: the B2B showcase's (replaced 2026-12-17) and the
 * Egyptian colloquial one (replaced 2026-12-18 — the owner wants the store in
 * Modern Standard Arabic). The schema's defaults say `now` (migrations
 * 20261217220000_shop_b2c_copy and 20261218100000_shop_msa_copy); here a field
 * is moved only while it still holds one of those exact defaults, so text the
 * owner typed is never overwritten.
 */
export const SHOP_COPY: Record<
  | 'brandNameEn'
  | 'brandNameAr'
  | 'taglineEn'
  | 'taglineAr'
  | 'heroTitleEn'
  | 'heroTitleAr',
  { was: readonly string[]; now: string }
> = {
  brandNameEn: { was: ['S&F Moto Wholesale'], now: 'S&F Moto' },
  brandNameAr: { was: ['S&F لتجارة قطع الغيار بالجملة'], now: 'S&F موتو' },
  taglineEn: {
    was: ['Direct China & UAE Import · B2B Wholesale'],
    now: 'Motorcycle accessories · Delivered across Egypt',
  },
  taglineAr: {
    was: [
      'استيراد مباشر من الصين والإمارات · جملة فقط',
      'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر',
    ],
    now: 'إكسسوارات الدراجات النارية · توصيل لجميع محافظات مصر',
  },
  heroTitleEn: {
    was: ['Motorcycle Gear Built to Move Off Your Shelves.'],
    now: 'Gear up for the road.',
  },
  heroTitleAr: {
    was: [
      'إكسسوارات وسماعات موتوسيكلات بجودة استيراد مباشر لمحلك.',
      'جهّز موتوسيكلك للطريق.',
    ],
    now: 'جهّز دراجتك النارية للطريق.',
  },
};

/**
 * Every earlier seeded text of a static page, which the seed replaces with
 * SHOP_PAGES' wording; a page the owner edited in the CMS stays as it is.
 *
 * - The terms as first seeded said "held for 24 hours". The hold is 20 minutes
 *   now (owner 2026-12-17) and the buyer is never told anything is held for
 *   them (migration 20261217230000_shop_hold_20_minutes).
 * - The Arabic pages before 2026-12-18 said موتوسيكل and InstaPay in Latin
 *   letters; the store is in Modern Standard Arabic now (migration
 *   20261218100000_shop_msa_copy).
 */
export const PAGES_EARLIER: Partial<
  Record<keyof typeof SHOP_PAGES, readonly string[]>
> = {
  termsEn: [
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. An InstaPay order is held for 24 hours while we wait for the transfer; a cash order is confirmed by phone before it ships.',
  ],
  termsAr: [
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. طلب InstaPay محجوز لمدة 24 ساعة في انتظار التحويل، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب InstaPay خلال 20 دقيقة من تأكيده وإلا يُلغى، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
  ],
  aboutAr: [
    'S&F تستورد إكسسوارات وقطع غيار الموتوسيكلات مباشرة من الصين والإمارات وتبيعها لراكبي الموتوسيكلات في كل مصر. كل منتج استيراد أصلي ويتم فحصه عند وصوله.',
  ],
  deliveryReturnsAr: [
    'نوصل لكل المحافظات الظاهرة عند إتمام الطلب، ورسوم التوصيل تظهر قبل تأكيد الطلب. ادفع عن طريق InstaPay قبل الشحن أو نقداً عند الاستلام. يمكنك إرجاع المنتج خلال 14 يوماً من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.',
  ],
};

export async function seedShopSettings(prisma: PrismaClient) {
  const row = await prisma.siteSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });
  const pages =
    row.shopPages && typeof row.shopPages === 'object'
      ? (row.shopPages as Record<string, string>)
      : {};
  const filledPages = Object.fromEntries(
    Object.entries(SHOP_PAGES).map(([k, v]) => [
      k,
      !pages[k] ||
      PAGES_EARLIER[k as keyof typeof SHOP_PAGES]?.includes(pages[k])
        ? v
        : pages[k],
    ]),
  );
  const fees = Array.isArray(row.shopDeliveryFees) ? row.shopDeliveryFees : [];
  const copy = Object.fromEntries(
    Object.entries(SHOP_COPY)
      .filter(([k, { was }]) => was.includes(row[k as keyof typeof SHOP_COPY]))
      .map(([k, { now }]) => [k, now]),
  );
  await prisma.siteSettings.update({
    where: { id: 'default' },
    data: {
      ...copy,
      ...(row.shopInstapayAddress
        ? {}
        : {
            shopInstapayAddress: PLACEHOLDER_INSTAPAY.address,
            shopInstapayAccountName: PLACEHOLDER_INSTAPAY.accountName,
            shopInstapayPhone: PLACEHOLDER_INSTAPAY.phone,
          }),
      ...(fees.length ? {} : { shopDeliveryFees: guessedDeliveryFees() }),
      shopPages: filledPages,
    },
  });
}
