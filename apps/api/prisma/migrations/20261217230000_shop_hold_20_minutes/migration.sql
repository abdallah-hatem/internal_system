-- The shop's hold is 20 minutes, not 24 hours (owner 2026-12-17), and the buyer
-- is never told anything is held for them. The seeded terms page said "held for
-- 24 hours"; it is reworded where it still holds exactly the seeded text — a
-- page the owner edited in the CMS is left alone. No schema change.

UPDATE "site_settings"
   SET "shop_pages" = jsonb_set("shop_pages", '{termsEn}',
         to_jsonb('Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. Send the InstaPay transfer within 20 minutes of placing the order, or it is cancelled; a cash order is confirmed by phone before it ships.'::text))
 WHERE "shop_pages"->>'termsEn' = 'Prices are in Egyptian pounds and include VAT where it applies. The price you pay is the one shown when you place the order. An InstaPay order is held for 24 hours while we wait for the transfer; a cash order is confirmed by phone before it ships.';

UPDATE "site_settings"
   SET "shop_pages" = jsonb_set("shop_pages", '{termsAr}',
         to_jsonb('الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. حوّل قيمة طلب InstaPay خلال 20 دقيقة من تأكيده وإلا يُلغى، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.'::text))
 WHERE "shop_pages"->>'termsAr' = 'الأسعار بالجنيه المصري وتشمل ضريبة القيمة المضافة إن وجدت. السعر الذي تدفعه هو المعروض عند تأكيد الطلب. طلب InstaPay محجوز لمدة 24 ساعة في انتظار التحويل، وطلب الدفع عند الاستلام يتم تأكيده بالهاتف قبل الشحن.';
