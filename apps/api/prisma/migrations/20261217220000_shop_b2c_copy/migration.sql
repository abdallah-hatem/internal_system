-- The shop sells to riders (BUSINESS_LOGIC §24, 2026-12-17): the brand, tagline
-- and hero defaults were the old B2B showcase's ("Wholesale", "جملة فقط", "for
-- your shop"). New defaults in the spirit of the approved Night Ride design.
--
-- Rows are changed only where a field still holds the exact old default: text
-- the owner typed in the CMS is never overwritten. Each column on its own, so
-- an edited brand does not keep an untouched hero from being updated.

ALTER TABLE "site_settings"
  ALTER COLUMN "brand_name_en" SET DEFAULT 'S&F Moto',
  ALTER COLUMN "brand_name_ar" SET DEFAULT 'S&F موتو',
  ALTER COLUMN "tagline_en" SET DEFAULT 'Motorcycle accessories · Delivered across Egypt',
  ALTER COLUMN "tagline_ar" SET DEFAULT 'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر',
  ALTER COLUMN "hero_title_en" SET DEFAULT 'Gear up for the road.',
  ALTER COLUMN "hero_title_ar" SET DEFAULT 'جهّز موتوسيكلك للطريق.';

UPDATE "site_settings" SET "brand_name_en" = 'S&F Moto'
 WHERE "brand_name_en" = 'S&F Moto Wholesale';
UPDATE "site_settings" SET "brand_name_ar" = 'S&F موتو'
 WHERE "brand_name_ar" = 'S&F لتجارة قطع الغيار بالجملة';
UPDATE "site_settings" SET "tagline_en" = 'Motorcycle accessories · Delivered across Egypt'
 WHERE "tagline_en" = 'Direct China & UAE Import · B2B Wholesale';
UPDATE "site_settings" SET "tagline_ar" = 'إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر'
 WHERE "tagline_ar" = 'استيراد مباشر من الصين والإمارات · جملة فقط';
UPDATE "site_settings" SET "hero_title_en" = 'Gear up for the road.'
 WHERE "hero_title_en" = 'Motorcycle Gear Built to Move Off Your Shelves.';
UPDATE "site_settings" SET "hero_title_ar" = 'جهّز موتوسيكلك للطريق.'
 WHERE "hero_title_ar" = 'إكسسوارات وسماعات موتوسيكلات بجودة استيراد مباشر لمحلك.';
