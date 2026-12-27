-- The price a product was sold at before its offer, shown crossed out on the store (BUSINESS_LOGIC §24, owner 2026-12-27).
-- Empty for every product, so nothing on the store changes until a partner writes one.
ALTER TABLE "products" ADD COLUMN "website_old_price" DECIMAL(18,2);
ALTER TABLE "products" ADD CONSTRAINT "products_website_old_price_check" CHECK ("website_old_price" > 0);
