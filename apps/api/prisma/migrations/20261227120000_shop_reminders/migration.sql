-- Reminders for online orders nobody acts on, and the end of a cash order nobody confirms (BUSINESS_LOGIC §24, owner
-- 2026-12-27). Additive: nothing already stored changes.
--
-- When the partners were last reminded of the order. Null: never.
ALTER TABLE "shop_orders" ADD COLUMN "reminded_at" TIMESTAMPTZ;

-- The clock cancelled it. A step with no partner on it was the buyer's or the clock's, and a cancellation can be either.
ALTER TABLE "shop_order_events" ADD COLUMN "by_clock" BOOLEAN NOT NULL DEFAULT false;
