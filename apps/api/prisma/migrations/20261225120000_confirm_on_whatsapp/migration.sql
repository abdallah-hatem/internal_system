-- When a partner last sent a cash order's buyer the WhatsApp message asking to confirm, and who sent it (BUSINESS_LOGIC
-- §24, owner 2026-12-25). Empty on every order there is, so nothing changes by applying this.
ALTER TABLE "shop_orders" ADD COLUMN "confirm_asked_at" TIMESTAMPTZ, ADD COLUMN "confirm_asked_by" UUID;
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_confirm_asked_by_fkey" FOREIGN KEY ("confirm_asked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
