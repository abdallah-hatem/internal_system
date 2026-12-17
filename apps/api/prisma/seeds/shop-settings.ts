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
    'S&F تستورد إكسسوارات وقطع غيار الموتوسيكلات مباشرة من الصين والإمارات وتبيعها لراكبي الموتوسيكلات في كل مصر. كل منتج استيراد أصلي ويتم فحصه عند وصوله.',
  deliveryReturnsEn:
    'We deliver to every governorate we list at checkout; the fee is shown before you place the order. Pay by InstaPay before we ship, or in cash when it arrives. You can return an item within 14 days of delivery if it is unused and in its original packaging.',
  deliveryReturnsAr:
    'نوصل لكل المحافظات الظاهرة عند إتمام الطلب، ورسوم التوصيل تظهر قبل تأكيد الطلب. ادفع عن طريق InstaPay قبل الشحن أو نقداً عند الاستلام. يمكنك إرجاع المنتج خلال 14 يوماً من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.',
  privacyEn:
    'We use your name, phone, email and address only to deliver your order and to tell you about it. We do not sell or share them, and the site sets no tracking cookies.',
  privacyAr:
    'نستخدم اسمك ورقم هاتفك وبريدك الإلكتروني وعنوانك فقط لتوصيل طلبك وإبلاغك بحالته. لا نبيع بياناتك ولا نشاركها، والموقع لا يستخدم ملفات تتبع.',
  termsEn:
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. Send the InstaPay transfer within 20 minutes of placing the order, or it is cancelled; a cash order is confirmed by phone before it ships.',
  termsAr:
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب InstaPay خلال 20 دقيقة من تأكيده وإلا يُلغى، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
};

/**
 * The brand, tagline and hero for riders (§24, 2026-12-17), replacing the B2B
 * showcase's defaults. The schema's defaults say the same (migration
 * 20261217220000_shop_b2c_copy); here each field is moved only while it still
 * holds the exact old default, so text the owner typed is never overwritten.
 */
export const SHOP_COPY = {
  brandNameEn: { was: 'S&F Moto Wholesale', now: 'S&F Moto' },
  brandNameAr: { was: 'S&F لتجارة قطع الغيار بالجملة', now: 'S&F موتو' },
  taglineEn: {
    was: 'Direct China & UAE Import · B2B Wholesale',
    now: 'Motorcycle accessories · Delivered across Egypt',
  },
  taglineAr: {
    was: 'استيراد مباشر من الصين والإمارات · جملة فقط',
    now: 'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر',
  },
  heroTitleEn: {
    was: 'Motorcycle Gear Built to Move Off Your Shelves.',
    now: 'Gear up for the road.',
  },
  heroTitleAr: {
    was: 'إكسسوارات وسماعات موتوسيكلات بجودة استيراد مباشر لمحلك.',
    now: 'جهّز موتوسيكلك للطريق.',
  },
} as const;

/**
 * The terms as first seeded: "held for 24 hours". The hold is 20 minutes now
 * (owner 2026-12-17), and the buyer is never told anything is held for them —
 * so a page still holding exactly this text is moved to SHOP_PAGES' wording
 * (and by migration 20261217230000_shop_hold_20_minutes). Edited text stays.
 */
const TERMS_AS_FIRST_SEEDED: Record<string, string> = {
  termsEn:
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. An InstaPay order is held for 24 hours while we wait for the transfer; a cash order is confirmed by phone before it ships.',
  termsAr:
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. طلب InstaPay محجوز لمدة 24 ساعة في انتظار التحويل، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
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
      !pages[k] || pages[k] === TERMS_AS_FIRST_SEEDED[k] ? v : pages[k],
    ]),
  );
  const fees = Array.isArray(row.shopDeliveryFees) ? row.shopDeliveryFees : [];
  const copy = Object.fromEntries(
    Object.entries(SHOP_COPY)
      .filter(([k, { was }]) => row[k as keyof typeof SHOP_COPY] === was)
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
