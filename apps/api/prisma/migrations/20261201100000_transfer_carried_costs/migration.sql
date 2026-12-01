-- Moving leftovers may carry their share of the giving cycle's costs
-- (BUSINESS_LOGIC §8 — owner 2026-12-01). Additive: three columns with
-- defaults on stock_transfers (every existing move carried nothing) and a new
-- table of the carried lines.
ALTER TABLE "stock_transfers"
  ADD COLUMN "carries_costs" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "goods_cost_egp" DECIMAL(18,2),
  ADD COLUMN "carried_total_egp" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- Units out at a shop moved with the leftovers (owner 2026-12-01, "i want to
-- move the samples as well"): the samples order and the draw re-pointed at the
-- moved batch. No foreign keys: the shop's later decisions cut and remove
-- draws, and must never be stopped by the record of a move.
ALTER TABLE "stock_transfer_lines"
  ADD COLUMN "sample_order_id" UUID,
  ADD COLUMN "sample_allocation_id" UUID;

CREATE TABLE "stock_transfer_carried_costs" (
    "id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT,
    "total_egp" DECIMAL(18,2) NOT NULL,
    "carried_egp" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "stock_transfer_carried_costs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_transfer_carried_costs_transfer_id_idx" ON "stock_transfer_carried_costs"("transfer_id");

-- AddForeignKey
ALTER TABLE "stock_transfer_carried_costs" ADD CONSTRAINT "stock_transfer_carried_costs_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A move that carried nothing has no goods cost and no carried total; one
-- that carried has a goods cost above zero (TRANSFER_NO_GOODS_COST).
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_carry_shape" CHECK (
  ("carries_costs" = false AND "goods_cost_egp" IS NULL AND "carried_total_egp" = 0)
  OR ("carries_costs" = true AND "goods_cost_egp" > 0)
);

-- A samples line names both its order and its draw, a shelf line neither.
ALTER TABLE "stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_sample_shape" CHECK (
  ("sample_order_id" IS NULL) = ("sample_allocation_id" IS NULL)
);
