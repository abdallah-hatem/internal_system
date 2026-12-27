-- The office corrects a buyer's phone and address before the order ships (BUSINESS_LOGIC §24, owner 2026-12-27).
-- Additive: nothing already stored changes.
--
-- In the key of the private confirm link, so a link sent to the number before stops working. 0 on every order there is:
-- their links keep the key they were sent with.
ALTER TABLE "shop_orders" ADD COLUMN "phone_changes" INTEGER NOT NULL DEFAULT 0;

-- What the corrected details were before. Null on every step that moved the order.
ALTER TABLE "shop_order_events" ADD COLUMN "changed_from" JSONB;
