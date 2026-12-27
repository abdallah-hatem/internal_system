-- Units of a product the online store never sells: kept for merchants (BUSINESS_LOGIC §24, owner 2026-12-27).
-- Starts at 0 for every product, so nothing on the store changes until a partner sets one.
ALTER TABLE "products" ADD COLUMN "website_keep_back" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD CONSTRAINT "products_website_keep_back_check" CHECK ("website_keep_back" BETWEEN 0 AND 100000);
