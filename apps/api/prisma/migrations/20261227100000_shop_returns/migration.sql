-- Return on a finished shop order (BUSINESS_LOGIC §24, owner 2026-12-27). Additive: nothing already stored changes.
--
-- Units that did not go back on the shelf were damaged, or were lost and never seen again. `restocked` says the first
-- part; this says which of the two. False on every return there is: the Sales page only ever asked about damage.
ALTER TABLE "sale_return_items" ADD COLUMN "lost" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_lost_not_restocked" CHECK (NOT ("lost" AND "restocked"));

-- The return a step of the order's history recorded, so its units and money are read from the return and never copied.
ALTER TABLE "shop_order_events" ADD COLUMN "sale_return_id" UUID;
ALTER TABLE "shop_order_events" ADD CONSTRAINT "shop_order_events_sale_return_id_fkey" FOREIGN KEY ("sale_return_id") REFERENCES "sale_returns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "shop_order_events_sale_return_id_idx" ON "shop_order_events"("sale_return_id");
