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
    Object.entries(SHOP_PAGES).map(([k, v]) => [k, pages[k] || v]),
  );
  const fees = Array.isArray(row.shopDeliveryFees) ? row.shopDeliveryFees : [];
  await prisma.siteSettings.update({
    where: { id: 'default' },
    data: {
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
