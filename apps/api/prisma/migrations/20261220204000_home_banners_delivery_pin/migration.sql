ALTER TABLE "site_settings" ADD COLUMN "shop_banners" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "shop_orders"
  ADD COLUMN "delivery_latitude" DOUBLE PRECISION,
  ADD COLUMN "delivery_longitude" DOUBLE PRECISION,
  ADD CONSTRAINT "shop_orders_pin_pair" CHECK (
    ("delivery_latitude" IS NULL AND "delivery_longitude" IS NULL) OR
    ("delivery_latitude" IS NOT NULL AND "delivery_longitude" IS NOT NULL
      AND "delivery_latitude" BETWEEN -90 AND 90 AND "delivery_longitude" BETWEEN -180 AND 180)
  );
