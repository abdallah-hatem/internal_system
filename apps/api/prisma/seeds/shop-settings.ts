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
  aboutEn: `S&F imports motorcycle accessories and parts directly from China and the UAE and sells them to riders across Egypt.

What we do
- We choose each product ourselves and bring it in ourselves, so you buy from the importer.
- We check the goods when they arrive, before they go on sale.
- We write what a product does and what it does not do, so you know before you pay.

How buying works
Order on this site without an account. Pay by InstaPay, or in cash when the order arrives. You can follow the order with its number and your mobile number.

Where we are
We work from Cairo and deliver across Egypt. If you are not sure what fits your motorcycle or your helmet, ask us before you order.`,
  aboutAr: `تستورد S&F إكسسوارات وقطع غيار الدراجات النارية مباشرةً من الصين والإمارات، وتبيعها لراكبي الدراجات النارية في جميع أنحاء مصر.

ماذا نفعل
- نختار كل منتج ونستورده بأنفسنا، فأنت تشتري من المستورد مباشرةً.
- نفحص البضاعة عند وصولها وقبل عرضها للبيع.
- نكتب ما يفعله المنتج وما لا يفعله، لتعرف ذلك قبل أن تدفع.

كيف تشتري
اطلب من الموقع دون إنشاء حساب. ادفع عبر إنستاباي، أو نقدًا عند استلام الطلب. ويمكنك متابعة الطلب برقمه ورقم هاتفك.

أين نحن
نعمل من القاهرة ونوصّل إلى أنحاء مصر. إذا لم تكن متأكدًا مما يناسب دراجتك أو خوذتك، فاسألنا قبل أن تطلب.`,
  deliveryReturnsEn: `Delivery time
- Cairo: 1 to 3 days.
- Other governorates: 3 to 7 days.
The days count from when we confirm your order: when you confirm it from our WhatsApp message for a cash order, after we check your transfer for InstaPay.

Delivery fee
The fee depends on your governorate. You see it at checkout, before you place the order.

When it arrives
Open the box and try the item while you are with the courier. If it is damaged, does not work, is not what you ordered, or something is missing, give it back to the courier and message us. You pay nothing, not even the delivery. If you paid by InstaPay, we send your money back.

If nothing is wrong with it and you refuse it, you still pay the delivery fee.

One-month warranty
Every product has a one-month warranty against manufacturing defects, from the day you receive it.
- If it stops working in normal use, message us with your order number and a photo or a video.
- We repair it, replace it or give you your money back, and we pay the delivery.
- The warranty does not cover damage from a fall, water beyond what the product allows, or taking it apart.

Getting your money back
We send the price of the item by InstaPay within 7 days of receiving it back and checking it. The delivery fee is returned only when the mistake was ours.`,
  deliveryReturnsAr: `مدة التوصيل
- القاهرة: من يوم إلى 3 أيام.
- المحافظات الأخرى: من 3 إلى 7 أيام.
تُحسب الأيام من تأكيد طلبك: عند تأكيدك له من رسالتنا على واتساب في الدفع عند الاستلام، وبعد مراجعة التحويل في الدفع عبر إنستاباي.

رسوم التوصيل
تختلف الرسوم حسب المحافظة، وتظهر لك عند إتمام الطلب، قبل تأكيده.

عند وصول الطلب
افتح العلبة وجرّب المنتج قبل مغادرة مندوب التوصيل. إذا كان تالفًا أو لا يعمل، أو لم يكن ما طلبته، أو كان به نقص، فأعده إلى المندوب وراسلنا. لا تدفع شيئًا، ولا حتى رسوم التوصيل، وإذا دفعت عبر إنستاباي أعدنا إليك المبلغ.

أما إذا رفضت الاستلام دون عيب أو خطأ، فتدفع رسوم التوصيل.

ضمان لمدة شهر
على كل منتج ضمان لمدة شهر ضد عيوب الصناعة، من يوم الاستلام.
- إذا توقف عن العمل في الاستخدام العادي، فراسلنا برقم طلبك مع صورة أو فيديو.
- نصلحه أو نستبدله أو نعيد إليك ثمنه، ونتحمل تكلفة التوصيل.
- لا يشمل الضمان التلف الناتج عن السقوط، أو عن ماء يتجاوز ما يتحمله المنتج، أو عن تفكيكه.

استرداد المبلغ
نرسل إليك ثمن المنتج عبر إنستاباي خلال 7 أيام من استلامه وفحصه. ولا تُرد رسوم التوصيل إلا إذا كان الخطأ منا.`,
  privacyEn: `What we collect
- Your name, mobile number and delivery address, to deliver your order.
- Your email, if you give it, to tell you about the order.
- A pin on the map, if you add one, to help the courier find you.
- The picture of your InstaPay transfer, to check your payment. Only the shop's partners can open it.
- If you sign in with Google or Apple: the name and email they send us. We never see your password.

What we use it for
To deliver your order, to contact you about it, to handle a return, and to keep our accounts. We do not send advertising.

Who sees it
- The courier gets your name, mobile number, address and the amount to collect.
- The companies that run our website and send our emails handle the data for us.
- The map picture comes from OpenStreetMap, so its servers see that your browser asked for it.
- If you search for a place on the map, the words you type go to Photon, a search service for that map. Your name and mobile number do not.
We do not sell your data.

On your phone or computer
The site remembers your cart, your language, light or dark, and your last order numbers. If you order without an account, it also remembers the name, mobile number, address and email of your last order for 180 days, so you do not type them again. You can remove them at checkout: press Forget them. If you sign in, it also keeps you signed in. We use no advertising cookies, and nothing follows you to other sites.

How we count visits
We count visits, the pages opened, the buttons pressed, the words searched for, what is put in the cart, the site you came from and the kind of phone or computer, to make the shop better. For this your device keeps a random number. It is never kept with your name, mobile number, address or order number. We also keep the country and city your connection appears to come from, never your exact location or your internet address. We do this ourselves, with no advertising or statistics company. We delete the details after 180 days, and the summary of each visit after 13 months.

How long we keep it
We keep order records for our accounts and for returns.
If you sign in, we keep your name and email, and the delivery details you save in your account. You can change or remove those details on your account page.

Your choice
Message us to see your data, correct it or ask us to delete it. We delete what we are not required to keep.`,
  privacyAr: `ما الذي نجمعه
- اسمك ورقم هاتفك وعنوان التوصيل، لتوصيل طلبك.
- بريدك الإلكتروني إذا كتبته، لإبلاغك بحالة الطلب.
- موقعك على الخريطة إذا حددته، لمساعدة مندوب التوصيل على الوصول إليك.
- صورة تحويل إنستاباي، لمراجعة الدفع. ولا يفتحها إلا الشركاء في المتجر.
- إذا سجّلت الدخول عبر Google أو Apple: الاسم والبريد اللذان يرسلانهما إلينا. ولا نرى كلمة مرورك أبدًا.

فيمَ نستخدمه
لتوصيل طلبك، والتواصل معك بشأنه، ومعالجة الإرجاع، وحفظ حساباتنا. ولا نرسل إعلانات.

من يطّلع عليه
- يحصل مندوب التوصيل على اسمك ورقم هاتفك وعنوانك والمبلغ المطلوب تحصيله.
- الشركات التي تشغّل موقعنا وترسل رسائلنا تعالج البيانات نيابةً عنا.
- صورة الخريطة من OpenStreetMap، فتعرف خوادمها أن متصفحك طلبها.
- إذا بحثت عن مكان على الخريطة، تُرسل الكلمات التي تكتبها إلى Photon، وهي خدمة بحث لتلك الخريطة. ولا يُرسل اسمك أو رقم هاتفك.
لا نبيع بياناتك.

على هاتفك أو حاسوبك
يتذكر الموقع سلتك ولغتك والمظهر الفاتح أو الداكن وأرقام طلباتك الأخيرة. وإذا طلبت دون حساب، يتذكر أيضًا اسمك ورقم هاتفك وعنوانك وبريدك الإلكتروني من طلبك الأخير لمدة 180 يومًا، حتى لا تكتبها مرة أخرى. ويمكنك مسحها من صفحة إتمام الطلب. وإذا سجّلت الدخول، يبقيك مسجّلًا. لا نستخدم ملفات إعلانات، ولا نتتبعك في المواقع الأخرى.

كيف نحصي الزيارات
نحصي الزيارات والصفحات المفتوحة والأزرار المضغوطة وكلمات البحث وما يوضع في السلة والموقع الذي جئت منه ونوع الجهاز، لتحسين المتجر. ولهذا يحتفظ جهازك برقم عشوائي، ولا نحفظه أبدًا مع اسمك أو رقم هاتفك أو عنوانك أو رقم طلبك. ونحفظ أيضًا الدولة والمدينة اللتين يبدو أن اتصالك منهما، ولا نحفظ موقعك الدقيق أو عنوان اتصالك بالإنترنت أبدًا. نفعل ذلك بأنفسنا، دون أي شركة إعلانات أو إحصاءات. ونحذف التفاصيل بعد 180 يومًا، وملخص كل زيارة بعد 13 شهرًا.

مدة الاحتفاظ بالبيانات
نحتفظ بسجلات الطلبات من أجل حساباتنا ومن أجل الإرجاع.
إذا سجّلت الدخول، نحتفظ باسمك وبريدك الإلكتروني وببيانات التوصيل التي تحفظها في حسابك. ويمكنك تعديل هذه البيانات أو حذفها من صفحة حسابك.

اختيارك
راسلنا للاطلاع على بياناتك أو تصحيحها أو طلب حذفها. ونحذف كل ما لسنا ملزمين بالاحتفاظ به.`,
  termsEn: `Using this shop
These terms apply to orders placed on this site. By placing an order you accept them.

Prices
Prices are in Egyptian pounds. The total you confirm, with delivery, is what you pay. If a price changes while you are ordering, we show you the new total first.

Paying by InstaPay
Send the exact total, then upload a picture of the transfer within 20 minutes of placing the order, or the order is cancelled. We check that the money arrived before we prepare the order. If you already sent the money and the time ran out, do not pay again. Send us the picture with your order number.

Paying in cash
We send you a WhatsApp message with a link, and you confirm the order there before it ships. If this number has no WhatsApp, we call you. If we get no answer, we may cancel it. Have the exact amount ready when it arrives.

Changing or cancelling
Message us before the order ships and we will change or cancel it. If you have already paid, we send the money back by InstaPay.

If we cannot send your order
Sometimes an item runs out or turns out to be damaged. We tell you, and we give back everything you paid for it.

Products
Photos and descriptions are written to match what arrives. Small differences in colour or packaging can happen. Fit an accessory as its instructions say, and keep your attention on the road while you use it.

Returns
Our return rules are on the Delivery & returns page. Nothing here takes away the rights that Egyptian law gives you as a buyer.`,
  termsAr: `استخدام المتجر
تسري هذه الشروط على الطلبات من هذا الموقع، وتأكيدك للطلب يعني قبولك لها.

الأسعار
الأسعار بالجنيه المصري. الإجمالي الذي تؤكده، شاملًا التوصيل، هو ما تدفعه. وإذا تغيّر سعر أثناء طلبك، نعرض عليك الإجمالي الجديد أولًا.

الدفع عبر إنستاباي
حوّل الإجمالي بالضبط، ثم ارفع صورة التحويل خلال 20 دقيقة من تأكيد الطلب، وإلا يُلغى الطلب. نتأكد من وصول المبلغ قبل تجهيز الطلب. إذا كنت قد حوّلت المبلغ وانتهى الوقت، فلا تدفع مرة أخرى، وأرسل إلينا الصورة مع رقم طلبك.

الدفع عند الاستلام
نرسل إليك رسالة على واتساب فيها رابط، وتؤكد الطلب منه قبل شحنه. وإذا لم يكن على هذا الرقم واتساب، فسنتصل بك. وإذا لم يصلنا رد، فقد نلغي الطلب. جهّز المبلغ المطلوب عند وصول الطلب.

التعديل والإلغاء
راسلنا قبل شحن الطلب لتعديله أو إلغائه. وإذا كنت قد دفعت، نعيد إليك المبلغ عبر إنستاباي.

إذا تعذّر إرسال طلبك
قد ينفد منتج أو يتبيّن أنه تالف. نخبرك بذلك، ونعيد إليك كل ما دفعته مقابله.

المنتجات
نكتب الأوصاف ونختار الصور لتطابق ما يصلك. وقد توجد فروق بسيطة في اللون أو التغليف. ركّب الإكسسوار حسب تعليماته، وأبقِ انتباهك على الطريق أثناء استخدامه.

الإرجاع
قواعد الإرجاع في صفحة التوصيل والإرجاع. ولا ينتقص شيء هنا من حقوقك كمشترٍ في القانون المصري.`,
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
 * - One paragraph each until 2026-12-24, when the owner asked for real pages
 *   with basic return rules.
 * - A cash order was confirmed by our call until 2026-12-25; the buyer confirms
 *   it from our WhatsApp message now.
 * - 14 days to send an item back until 2026-12-26: now it is tried at the door,
 *   with a one-month warranty.
 * - The fee was also on the product page until 2026-12-26: at checkout only now.
 * - Nothing said who pays the delivery of a refused parcel until 2026-12-26: the
 *   buyer does, unless something is wrong with it.
 * - Privacy did not say that the device keeps a guest's details until
 *   2026-12-27, when it began to.
 * - Visits were not counted until 2026-12-27, and "no tracking cookies" said more
 *   than is true once a device keeps a random number (§25).
 */
export const PAGES_EARLIER: Partial<
  Record<keyof typeof SHOP_PAGES, readonly string[]>
> = {
  termsEn: [
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. An InstaPay order is held for 24 hours while we wait for the transfer; a cash order is confirmed by phone before it ships.',
    'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. Send the InstaPay transfer within 20 minutes of placing the order, or it is cancelled; a cash order is confirmed by phone before it ships.',
  ],
  termsAr: [
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. طلب InstaPay محجوز لمدة 24 ساعة في انتظار التحويل، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب InstaPay خلال 20 دقيقة من تأكيده وإلا يُلغى، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.',
    'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وُجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب إنستاباي خلال 20 دقيقة من تأكيده وإلا يُلغى الطلب، أما طلب الدفع عند الاستلام فنؤكده معك هاتفيًا قبل الشحن.',
  ],
  aboutAr: [
    'S&F تستورد إكسسوارات وقطع غيار الموتوسيكلات مباشرة من الصين والإمارات وتبيعها لراكبي الموتوسيكلات في كل مصر. كل منتج استيراد أصلي ويتم فحصه عند وصوله.',
    'تستورد S&F إكسسوارات وقطع غيار الدراجات النارية مباشرةً من الصين والإمارات، وتبيعها لراكبي الدراجات النارية في جميع أنحاء مصر. كل منتج مستورد أصلي، ونفحصه عند وصوله.',
  ],
  deliveryReturnsAr: [
    'نوصل لكل المحافظات الظاهرة عند إتمام الطلب، ورسوم التوصيل تظهر قبل تأكيد الطلب. ادفع عن طريق InstaPay قبل الشحن أو نقداً عند الاستلام. يمكنك إرجاع المنتج خلال 14 يوماً من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.',
    'نوصّل الطلبات إلى جميع المحافظات الظاهرة عند إتمام الطلب، وتظهر رسوم التوصيل قبل تأكيده. ادفع عبر إنستاباي قبل الشحن، أو نقدًا عند الاستلام. يمكنك إرجاع المنتج خلال 14 يومًا من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.',
  ],
  aboutEn: [
    'S&F imports motorcycle accessories and parts directly from China and the UAE and sells them to riders across Egypt. Every product is an original import, checked when it arrives.',
  ],
  deliveryReturnsEn: [
    'We deliver to every governorate we list at checkout; the fee is shown before you place the order. Pay by InstaPay before we ship, or in cash when it arrives. You can return an item within 14 days of delivery if it is unused and in its original packaging.',
  ],
  privacyEn: [
    'We use your name, phone, email and address only to deliver your order and to tell you about it. We do not sell or share them, and the site sets no tracking cookies.',
  ],
  privacyAr: [
    'نستخدم اسمك ورقم هاتفك وبريدك الإلكتروني وعنوانك فقط لتوصيل طلبك وإبلاغك بحالته. لا نبيع بياناتك ولا نشاركها، والموقع لا يستخدم ملفات تتبع.',
  ],
};

/** The same pages, as they said it before: one change at a time, the newest first. */
const asItWas: Partial<Record<keyof typeof SHOP_PAGES, string>> = {};
for (const [page, now, before] of [
  [
    'privacyEn',
    ' We also keep the country and city your connection appears to come from, never your exact location or your internet address.',
    '',
  ],
  [
    'privacyAr',
    ' ونحفظ أيضًا الدولة والمدينة اللتين يبدو أن اتصالك منهما، ولا نحفظ موقعك الدقيق أو عنوان اتصالك بالإنترنت أبدًا.',
    '',
  ],
  [
    'privacyEn',
    `We keep order records for our accounts and for returns.
If you sign in, we keep your name and email, and the delivery details you save in your account. You can change or remove those details on your account page.`,
    'We keep order records for our accounts and for returns.',
  ],
  [
    'privacyAr',
    `نحتفظ بسجلات الطلبات من أجل حساباتنا ومن أجل الإرجاع.
إذا سجّلت الدخول، نحتفظ باسمك وبريدك الإلكتروني وببيانات التوصيل التي تحفظها في حسابك. ويمكنك تعديل هذه البيانات أو حذفها من صفحة حسابك.`,
    'نحتفظ بسجلات الطلبات من أجل حساباتنا ومن أجل الإرجاع.',
  ],
  [
    'privacyEn',
    `We use no advertising cookies, and nothing follows you to other sites.

How we count visits
We count visits, the pages opened, the buttons pressed, the words searched for, what is put in the cart, the site you came from and the kind of phone or computer, to make the shop better. For this your device keeps a random number. It is never kept with your name, mobile number, address or order number. We do this ourselves, with no advertising or statistics company. We delete the details after 180 days, and the summary of each visit after 13 months.`,
    'We use no advertising or tracking cookies.',
  ],
  [
    'privacyAr',
    `لا نستخدم ملفات إعلانات، ولا نتتبعك في المواقع الأخرى.

كيف نحصي الزيارات
نحصي الزيارات والصفحات المفتوحة والأزرار المضغوطة وكلمات البحث وما يوضع في السلة والموقع الذي جئت منه ونوع الجهاز، لتحسين المتجر. ولهذا يحتفظ جهازك برقم عشوائي، ولا نحفظه أبدًا مع اسمك أو رقم هاتفك أو عنوانك أو رقم طلبك. نفعل ذلك بأنفسنا، دون أي شركة إعلانات أو إحصاءات. ونحذف التفاصيل بعد 180 يومًا، وملخص كل زيارة بعد 13 شهرًا.`,
    'لا نستخدم ملفات تتبع أو إعلانات.',
  ],
  [
    'privacyEn',
    'The site remembers your cart, your language, light or dark, and your last order numbers. If you order without an account, it also remembers the name, mobile number, address and email of your last order for 180 days, so you do not type them again. You can remove them at checkout: press Forget them.',
    'The site remembers your cart, your language, light or dark, and your last order numbers.',
  ],
  [
    'privacyAr',
    'يتذكر الموقع سلتك ولغتك والمظهر الفاتح أو الداكن وأرقام طلباتك الأخيرة. وإذا طلبت دون حساب، يتذكر أيضًا اسمك ورقم هاتفك وعنوانك وبريدك الإلكتروني من طلبك الأخير لمدة 180 يومًا، حتى لا تكتبها مرة أخرى. ويمكنك مسحها من صفحة إتمام الطلب.',
    'يتذكر الموقع سلتك ولغتك والمظهر الفاتح أو الداكن وأرقام طلباتك الأخيرة.',
  ],
  [
    'deliveryReturnsEn',
    `You pay nothing, not even the delivery. If you paid by InstaPay, we send your money back.

If nothing is wrong with it and you refuse it, you still pay the delivery fee.`,
    'You do not pay for it. If you paid by InstaPay, we send your money back.',
  ],
  [
    'deliveryReturnsAr',
    `لا تدفع شيئًا، ولا حتى رسوم التوصيل، وإذا دفعت عبر إنستاباي أعدنا إليك المبلغ.

أما إذا رفضت الاستلام دون عيب أو خطأ، فتدفع رسوم التوصيل.`,
    'لا تدفع ثمنه، وإذا دفعت عبر إنستاباي أعدنا إليك المبلغ.',
  ],
  [
    'deliveryReturnsEn',
    'The fee depends on your governorate. You see it at checkout, before you place the order.',
    'The fee depends on your governorate. You see it on the product page and before you place the order.',
  ],
  [
    'deliveryReturnsAr',
    'تختلف الرسوم حسب المحافظة، وتظهر لك عند إتمام الطلب، قبل تأكيده.',
    'تختلف الرسوم حسب المحافظة، وتظهر لك في صفحة المنتج وقبل تأكيد الطلب.',
  ],
  [
    'deliveryReturnsEn',
    `When it arrives
Open the box and try the item while you are with the courier. If it is damaged, does not work, is not what you ordered, or something is missing, give it back to the courier and message us. You do not pay for it. If you paid by InstaPay, we send your money back.

One-month warranty
Every product has a one-month warranty against manufacturing defects, from the day you receive it.
- If it stops working in normal use, message us with your order number and a photo or a video.
- We repair it, replace it or give you your money back, and we pay the delivery.
- The warranty does not cover damage from a fall, water beyond what the product allows, or taking it apart.`,
    `When it arrives
Check the box while you are with the courier. If it is damaged or something is missing, tell us the same day and send a photo.

Returning an item
- You have 14 days from the day you receive it.
- It must be unused, with its box and everything that came in it.
- Message us with your order number first. We will agree how it comes back.
- If you changed your mind, you pay the return delivery.
- If we sent the wrong item, or it arrived damaged or faulty, we pay it.

An item that is faulty
If it stops working within 30 days of normal use, tell us. We repair it, replace it or give you your money back. This does not cover damage from a fall, water beyond what the product allows, or opening it.`,
  ],
  [
    'deliveryReturnsAr',
    `عند وصول الطلب
افتح العلبة وجرّب المنتج قبل مغادرة مندوب التوصيل. إذا كان تالفًا أو لا يعمل، أو لم يكن ما طلبته، أو كان به نقص، فأعده إلى المندوب وراسلنا. لا تدفع ثمنه، وإذا دفعت عبر إنستاباي أعدنا إليك المبلغ.

ضمان لمدة شهر
على كل منتج ضمان لمدة شهر ضد عيوب الصناعة، من يوم الاستلام.
- إذا توقف عن العمل في الاستخدام العادي، فراسلنا برقم طلبك مع صورة أو فيديو.
- نصلحه أو نستبدله أو نعيد إليك ثمنه، ونتحمل تكلفة التوصيل.
- لا يشمل الضمان التلف الناتج عن السقوط، أو عن ماء يتجاوز ما يتحمله المنتج، أو عن تفكيكه.`,
    `عند وصول الطلب
افحص العلبة قبل مغادرة مندوب التوصيل. إذا كانت تالفة أو كان بها نقص، فأخبرنا في اليوم نفسه وأرسل صورة.

إرجاع منتج
- لديك 14 يومًا من يوم الاستلام.
- يجب أن يكون المنتج غير مستخدم، ومعه علبته وكل ما جاء فيها.
- راسلنا أولًا برقم طلبك، ونتفق معك على طريقة إعادته.
- إذا غيّرت رأيك، فتكلفة الإرجاع عليك.
- إذا أرسلنا منتجًا خاطئًا، أو وصل تالفًا أو معيبًا، فتكلفة الإرجاع علينا.

إذا كان المنتج معيبًا
إذا توقف عن العمل خلال 30 يومًا من الاستخدام العادي، فأخبرنا. نصلحه أو نستبدله أو نعيد إليك ثمنه. لا يشمل ذلك التلف الناتج عن السقوط، أو عن ماء يتجاوز ما يتحمله المنتج، أو عن فتحه.`,
  ],
  [
    'deliveryReturnsEn',
    'when you confirm it from our WhatsApp message for a cash order,',
    'after our call for a cash order,',
  ],
  [
    'deliveryReturnsAr',
    'عند تأكيدك له من رسالتنا على واتساب في الدفع عند الاستلام،',
    'بعد اتصالنا بك في الدفع عند الاستلام،',
  ],
  [
    'termsEn',
    'We send you a WhatsApp message with a link, and you confirm the order there before it ships. If this number has no WhatsApp, we call you. If we get no answer, we may cancel it.',
    'We call you to confirm the order before it ships. If we cannot reach you, we may cancel it.',
  ],
  [
    'termsAr',
    'نرسل إليك رسالة على واتساب فيها رابط، وتؤكد الطلب منه قبل شحنه. وإذا لم يكن على هذا الرقم واتساب، فسنتصل بك. وإذا لم يصلنا رد، فقد نلغي الطلب.',
    'نتصل بك لتأكيد الطلب قبل شحنه. وإذا لم نتمكن من الوصول إليك، فقد نلغيه.',
  ],
] as const) {
  const text = (asItWas[page] ?? SHOP_PAGES[page]).replace(now, before);
  asItWas[page] = text;
  PAGES_EARLIER[page] = [...(PAGES_EARLIER[page] ?? []), text];
}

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
