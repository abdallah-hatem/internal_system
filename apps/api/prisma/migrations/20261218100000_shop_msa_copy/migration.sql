-- The store's Arabic is Modern Standard Arabic, not Egyptian colloquial (owner
-- 2026-12-18: "I want normal arabic not egyptian arabic in the store"). The
-- Arabic tagline and hero defaults said موتوسيكل; the seeded about, delivery and
-- terms pages said موتوسيكلات and wrote InstaPay in Latin letters.
--
-- Same rule as 20261217220000_shop_b2c_copy: a field is changed only where it
-- still holds the exact old default, so text the owner typed in the CMS is
-- never overwritten. Each column and each page on its own.

ALTER TABLE "site_settings"
  ALTER COLUMN "tagline_ar" SET DEFAULT 'إكسسوارات الدراجات النارية · توصيل لجميع محافظات مصر',
  ALTER COLUMN "hero_title_ar" SET DEFAULT 'جهّز دراجتك النارية للطريق.';

UPDATE "site_settings" SET "tagline_ar" = 'إكسسوارات الدراجات النارية · توصيل لجميع محافظات مصر'
 WHERE "tagline_ar" = 'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر';
UPDATE "site_settings" SET "hero_title_ar" = 'جهّز دراجتك النارية للطريق.'
 WHERE "hero_title_ar" = 'جهّز موتوسيكلك للطريق.';

UPDATE "site_settings"
   SET "shop_pages" = jsonb_set("shop_pages", '{aboutAr}',
         to_jsonb('تستورد S&F إكسسوارات وقطع غيار الدراجات النارية مباشرةً من الصين والإمارات، وتبيعها لراكبي الدراجات النارية في جميع أنحاء مصر. كل منتج مستورد أصلي، ونفحصه عند وصوله.'::text))
 WHERE "shop_pages"->>'aboutAr' = 'S&F تستورد إكسسوارات وقطع غيار الموتوسيكلات مباشرة من الصين والإمارات وتبيعها لراكبي الموتوسيكلات في كل مصر. كل منتج استيراد أصلي ويتم فحصه عند وصوله.';

UPDATE "site_settings"
   SET "shop_pages" = jsonb_set("shop_pages", '{deliveryReturnsAr}',
         to_jsonb('نوصّل الطلبات إلى جميع المحافظات الظاهرة عند إتمام الطلب، وتظهر رسوم التوصيل قبل تأكيده. ادفع عبر إنستاباي قبل الشحن، أو نقدًا عند الاستلام. يمكنك إرجاع المنتج خلال 14 يومًا من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.'::text))
 WHERE "shop_pages"->>'deliveryReturnsAr' = 'نوصل لكل المحافظات الظاهرة عند إتمام الطلب، ورسوم التوصيل تظهر قبل تأكيد الطلب. ادفع عن طريق InstaPay قبل الشحن أو نقداً عند الاستلام. يمكنك إرجاع المنتج خلال 14 يوماً من الاستلام إذا كان غير مستخدم وفي عبوته الأصلية.';

UPDATE "site_settings"
   SET "shop_pages" = jsonb_set("shop_pages", '{termsAr}',
         to_jsonb('الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وُجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب إنستاباي خلال 20 دقيقة من تأكيده وإلا يُلغى الطلب، أما طلب الدفع عند الاستلام فنؤكده معك هاتفيًا قبل الشحن.'::text))
 WHERE "shop_pages"->>'termsAr' = 'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب InstaPay خلال 20 دقيقة من تأكيده وإلا يُلغى، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.';
