-- Only orders created during a verified storefront session have an owner.
CREATE TABLE "shop_order_owners" (
    "order_id" UUID PRIMARY KEY REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "shopper" TEXT NOT NULL
);
CREATE INDEX "shop_order_owners_shopper_idx" ON "shop_order_owners"("shopper");
