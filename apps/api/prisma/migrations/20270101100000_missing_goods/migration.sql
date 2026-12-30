-- Pieces that did not arrive and whose fate is not known yet (§1, owner 2026-12-30).
CREATE TABLE "missing_goods" (
    "id" UUID NOT NULL,
    "leg_id" UUID NOT NULL,
    "purchase_order_item_id" UUID NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "holder" TEXT NOT NULL,
    "missing_since" DATE NOT NULL,
    "note" TEXT,
    "remind_every_days" INTEGER,
    "reminded_on" DATE,
    "loss_id" UUID,
    "outcome" TEXT,
    "closed_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "missing_goods_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "missing_goods_qty_positive" CHECK ("qty" > 0)
);
CREATE UNIQUE INDEX "missing_goods_loss_id_key" ON "missing_goods"("loss_id");
CREATE INDEX "missing_goods_leg_id_idx" ON "missing_goods"("leg_id");
CREATE INDEX "missing_goods_purchase_order_item_id_idx" ON "missing_goods"("purchase_order_item_id");
ALTER TABLE "missing_goods" ADD CONSTRAINT "missing_goods_leg_id_fkey" FOREIGN KEY ("leg_id") REFERENCES "shipping_legs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "missing_goods" ADD CONSTRAINT "missing_goods_purchase_order_item_id_fkey" FOREIGN KEY ("purchase_order_item_id") REFERENCES "purchase_order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "missing_goods" ADD CONSTRAINT "missing_goods_loss_id_fkey" FOREIGN KEY ("loss_id") REFERENCES "shipment_losses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
