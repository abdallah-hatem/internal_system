-- CreateEnum
CREATE TYPE "ShopOrderStatus" AS ENUM ('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'AWAITING_CONFIRMATION', 'PAID', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'RETURNED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ShopPaymentMethod" AS ENUM ('INSTAPAY', 'COD');

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "inventory_reservations" ADD COLUMN     "shop_order_id" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN     "shop_cod_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "shop_cod_max_total_egp" DECIMAL(18,2),
ADD COLUMN     "shop_delivery_fees" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "shop_free_delivery_from_egp" DECIMAL(18,2),
ADD COLUMN     "shop_instapay_account_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shop_instapay_address" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shop_instapay_link" TEXT,
ADD COLUMN     "shop_instapay_phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shop_instapay_qr_url" TEXT,
ADD COLUMN     "shop_orders_open" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "shop_pages" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "shop_orders" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "locale" TEXT NOT NULL,
    "status" "ShopOrderStatus" NOT NULL,
    "payment_method" "ShopPaymentMethod" NOT NULL,
    "buyer_name" TEXT NOT NULL,
    "buyer_phone" TEXT NOT NULL,
    "buyer_email" TEXT,
    "governorate" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address_line" TEXT NOT NULL,
    "address_notes" TEXT,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "delivery_fee" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "hold_expires_at" TIMESTAMPTZ,
    "reason" TEXT,
    "customer_id" UUID,
    "sale_order_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "shop_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_order_lines" (
    "id" UUID NOT NULL,
    "shop_order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "qty" INTEGER NOT NULL,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "line_total" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "shop_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_order_events" (
    "id" UUID NOT NULL,
    "shop_order_id" UUID NOT NULL,
    "status" "ShopOrderStatus" NOT NULL,
    "note" TEXT,
    "by_user_id" UUID,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_payment_proofs" (
    "id" UUID NOT NULL,
    "shop_order_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "reference" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_payment_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shop_orders_number_key" ON "shop_orders"("number");

-- CreateIndex
CREATE UNIQUE INDEX "shop_orders_idempotency_key_key" ON "shop_orders"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "shop_orders_sale_order_id_key" ON "shop_orders"("sale_order_id");

-- CreateIndex
CREATE INDEX "shop_orders_status_hold_expires_at_idx" ON "shop_orders"("status", "hold_expires_at");

-- CreateIndex
CREATE INDEX "shop_orders_buyer_phone_idx" ON "shop_orders"("buyer_phone");

-- CreateIndex
CREATE INDEX "shop_orders_created_at_idx" ON "shop_orders"("created_at");

-- CreateIndex
CREATE INDEX "shop_order_lines_shop_order_id_idx" ON "shop_order_lines"("shop_order_id");

-- CreateIndex
CREATE INDEX "shop_order_events_shop_order_id_at_idx" ON "shop_order_events"("shop_order_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "shop_payment_proofs_object_key_key" ON "shop_payment_proofs"("object_key");

-- CreateIndex
CREATE INDEX "shop_payment_proofs_shop_order_id_idx" ON "shop_payment_proofs"("shop_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "inventory_reservations_shop_order_id_idx" ON "inventory_reservations"("shop_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_slug_key" ON "products"("slug");

-- AddForeignKey
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_shop_order_id_fkey" FOREIGN KEY ("shop_order_id") REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_sale_order_id_fkey" FOREIGN KEY ("sale_order_id") REFERENCES "sale_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_order_lines" ADD CONSTRAINT "shop_order_lines_shop_order_id_fkey" FOREIGN KEY ("shop_order_id") REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_order_lines" ADD CONSTRAINT "shop_order_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_order_events" ADD CONSTRAINT "shop_order_events_shop_order_id_fkey" FOREIGN KEY ("shop_order_id") REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_order_events" ADD CONSTRAINT "shop_order_events_by_user_id_fkey" FOREIGN KEY ("by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_payment_proofs" ADD CONSTRAINT "shop_payment_proofs_shop_order_id_fkey" FOREIGN KEY ("shop_order_id") REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────
-- The public shop (BUSINESS_LOGIC §24). What Prisma cannot say.
-- ─────────────────────────────────────────────────────────────────────

-- A reservation holds for an order, a shop's request, or a rider's shop order:
-- exactly one of the three.
ALTER TABLE "inventory_reservations" DROP CONSTRAINT "inventory_reservations_one_owner";
ALTER TABLE "inventory_reservations"
  ADD CONSTRAINT "inventory_reservations_one_owner"
  CHECK (num_nonnulls("sale_order_id", "order_request_id", "shop_order_id") = 1);

-- A shop order's money: lines of at least one unit at a price above zero, a fee
-- of zero or more, and a total that is exactly the goods plus the fee.
ALTER TABLE "shop_order_lines"
  ADD CONSTRAINT "shop_order_lines_qty_positive" CHECK ("qty" > 0),
  ADD CONSTRAINT "shop_order_lines_price_positive" CHECK ("unit_price" > 0),
  ADD CONSTRAINT "shop_order_lines_total" CHECK ("line_total" = "unit_price" * "qty");
ALTER TABLE "shop_orders"
  ADD CONSTRAINT "shop_orders_subtotal_positive" CHECK ("subtotal" > 0),
  ADD CONSTRAINT "shop_orders_fee_not_negative" CHECK ("delivery_fee" >= 0),
  ADD CONSTRAINT "shop_orders_total" CHECK ("total" = "subtotal" + "delivery_fee"),
  ADD CONSTRAINT "shop_orders_locale" CHECK ("locale" IN ('ar', 'en'));

-- ── Slugs ────────────────────────────────────────────────────────────
-- The shop's URLs (`/p/<slug>`, `/c/<slug>`). Made from the English name, and
-- made here rather than in each service: products and categories are created by
-- the office, the assistant, the seeds and the e2e fixtures, and a slug that
-- only one of them remembered to write would leave the others' products with
-- no address. A slug given on insert (the CMS) is kept. Unique; a clash takes
-- -2, -3 … A rename keeps the slug, so a shared link never breaks.
CREATE OR REPLACE FUNCTION shop_slugify(txt TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE AS $$
  SELECT left(trim(BOTH '-' FROM regexp_replace(lower(coalesce(txt, '')), '[^a-z0-9]+', '-', 'g')), 80)
$$;

CREATE OR REPLACE FUNCTION products_fill_slug() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  base TEXT;
  candidate TEXT;
  n INT := 1;
BEGIN
  IF NEW.slug IS NOT NULL AND NEW.slug <> '' THEN
    RETURN NEW;
  END IF;
  base := shop_slugify(NEW.name);
  IF base = '' THEN base := shop_slugify(NEW.sku); END IF;
  IF base = '' THEN base := 'product'; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM products WHERE slug = candidate AND id <> NEW.id) LOOP
    n := n + 1;
    candidate := base || '-' || n;
  END LOOP;
  NEW.slug := candidate;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION categories_fill_slug() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  base TEXT;
  candidate TEXT;
  n INT := 1;
BEGIN
  IF NEW.slug IS NOT NULL AND NEW.slug <> '' THEN
    RETURN NEW;
  END IF;
  base := shop_slugify(NEW.name);
  IF base = '' THEN base := 'category'; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM categories WHERE slug = candidate AND id <> NEW.id) LOOP
    n := n + 1;
    candidate := base || '-' || n;
  END LOOP;
  NEW.slug := candidate;
  RETURN NEW;
END $$;

-- Backfill, oldest first, so the first of two same-named products keeps the
-- plain slug. An UPDATE that writes NULL → slug goes through the same function.
CREATE TRIGGER products_fill_slug BEFORE INSERT OR UPDATE OF slug ON products
  FOR EACH ROW EXECUTE FUNCTION products_fill_slug();
CREATE TRIGGER categories_fill_slug BEFORE INSERT OR UPDATE OF slug ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_fill_slug();

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM products WHERE slug IS NULL ORDER BY created_at, id LOOP
    UPDATE products SET slug = '' WHERE id = r.id;
  END LOOP;
  FOR r IN SELECT id FROM categories WHERE slug IS NULL ORDER BY created_at, id LOOP
    UPDATE categories SET slug = '' WHERE id = r.id;
  END LOOP;
END $$;

-- An address is lowercase words joined by single hyphens.
ALTER TABLE "products"
  ADD CONSTRAINT "products_slug_shape" CHECK ("slug" IS NULL OR "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "categories"
  ADD CONSTRAINT "categories_slug_shape" CHECK ("slug" IS NULL OR "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
