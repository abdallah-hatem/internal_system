-- Website CMS: additive columns on products, singleton site_settings, and B2B website_inquiries

ALTER TABLE "products"
  ADD COLUMN "published_on_website" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "website_featured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "website_sort_order" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "website_badge_en" TEXT,
  ADD COLUMN "website_badge_ar" TEXT,
  ADD COLUMN "website_price_visibility" TEXT NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "website_gallery_urls" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "products"
  ADD CONSTRAINT "products_website_price_visibility_check"
  CHECK ("website_price_visibility" IN ('INHERIT', 'SHOW', 'HIDE'));

CREATE TABLE "site_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "brand_name_en" TEXT NOT NULL DEFAULT 'S&F Moto Wholesale',
  "brand_name_ar" TEXT NOT NULL DEFAULT 'S&F لتجارة قطع الغيار بالجملة',
  "tagline_en" TEXT NOT NULL DEFAULT 'Direct China & UAE Import · B2B Wholesale',
  "tagline_ar" TEXT NOT NULL DEFAULT 'استيراد مباشر من الصين والإمارات · جملة فقط',
  "hero_title_en" TEXT NOT NULL DEFAULT 'Motorcycle Gear Built to Move Off Your Shelves.',
  "hero_title_ar" TEXT NOT NULL DEFAULT 'إكسسوارات وسماعات موتوسيكلات بجودة استيراد مباشر لمحلك.',
  "hero_subtitle_en" TEXT NOT NULL DEFAULT '',
  "hero_subtitle_ar" TEXT NOT NULL DEFAULT '',
  "hero_image_url" TEXT,
  "whatsapp_number" TEXT NOT NULL DEFAULT '201000000000',
  "phone_number" TEXT NOT NULL DEFAULT '',
  "address_en" TEXT NOT NULL DEFAULT 'Cairo, Egypt',
  "address_ar" TEXT NOT NULL DEFAULT 'القاهرة، مصر',
  "show_prices_globally" BOOLEAN NOT NULL DEFAULT true,
  "maintenance_mode" BOOLEAN NOT NULL DEFAULT false,
  "updated_by_user_id" UUID,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "site_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "website_inquiries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "shop_name" TEXT NOT NULL,
  "contact_name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "city" TEXT,
  "product_id" UUID,
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "note" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "website_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_inquiries_status_check"
    CHECK ("status" IN ('NEW', 'CONTACTED', 'CONVERTED', 'ARCHIVED')),
  CONSTRAINT "website_inquiries_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "products"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "website_inquiries_status_created_at_idx" ON "website_inquiries"("status", "created_at");
CREATE INDEX "website_inquiries_product_id_idx" ON "website_inquiries"("product_id");
CREATE INDEX "products_published_on_website_idx" ON "products"("published_on_website", "website_sort_order");
