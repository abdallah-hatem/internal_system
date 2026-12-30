-- The day the shop counts down to while it takes no orders (BUSINESS_LOGIC §24, owner 2026-12-31).
ALTER TABLE "site_settings" ADD COLUMN "shop_opens_on" DATE;
