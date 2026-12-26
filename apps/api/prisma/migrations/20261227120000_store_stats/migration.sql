-- The store's own statistics (BUSINESS_LOGIC §25, owner 2026-12-27): visits, and what was done in each. Two new tables;
-- nothing that exists is changed. No name, phone, address, order number or IP address is in them, and no foreign key to
-- an order or a product.

-- CreateTable
CREATE TABLE "shop_visits" (
    "id" UUID NOT NULL,
    "visitor_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL,
    "last_at" TIMESTAMPTZ NOT NULL,
    "language" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "browser" TEXT NOT NULL,
    "referrer" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "first_page" TEXT,
    "step" SMALLINT NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "order_total" DECIMAL(18,2),
    "payment_method" "ShopPaymentMethod",
    "cart" JSONB NOT NULL DEFAULT '[]',
    "cart_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "last_stop" TEXT,

    CONSTRAINT "shop_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_visit_events" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,
    "seq" SMALLINT NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "page" TEXT,
    "product_id" UUID,
    "category" TEXT,
    "target" TEXT,
    "words" TEXT,
    "count" INTEGER,
    "ms" INTEGER,
    "lines" JSONB,
    "value" DECIMAL(18,2),

    CONSTRAINT "shop_visit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_visits_started_at_idx" ON "shop_visits"("started_at");

-- CreateIndex
CREATE INDEX "shop_visits_visitor_id_started_at_idx" ON "shop_visits"("visitor_id", "started_at");

-- CreateIndex
CREATE INDEX "shop_visit_events_visit_id_at_idx" ON "shop_visit_events"("visit_id", "at");

-- CreateIndex
CREATE INDEX "shop_visit_events_at_idx" ON "shop_visit_events"("at");

-- AddForeignKey
ALTER TABLE "shop_visit_events" ADD CONSTRAINT "shop_visit_events_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "shop_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
