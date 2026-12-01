-- A cycle's remainder (BUSINESS_LOGIC §8 — owner 2026-12-01: "lets say we
-- finished 90% of cycle 1 we want to settle to take money but there is still
-- another 10% … maybe a sub cycle so it shares all the data already from the
-- parent cycle"). Additive: every existing cycle is MAIN, with no parent.

-- CreateEnum
CREATE TYPE "CycleKind" AS ENUM ('MAIN', 'REMAINDER');

-- AlterTable
ALTER TABLE "import_cycles"
  ADD COLUMN "kind" "CycleKind" NOT NULL DEFAULT 'MAIN',
  ADD COLUMN "parent_cycle_id" UUID,
  ADD COLUMN "remainder_transfer_id" UUID,
  ADD COLUMN "funded_by_settlement_id" UUID;

-- AlterTable
ALTER TABLE "cycle_participants" ADD COLUMN "left_in_egp" DECIMAL(18,2);

-- CreateIndex
CREATE UNIQUE INDEX "import_cycles_remainder_transfer_id_key" ON "import_cycles"("remainder_transfer_id");

-- CreateIndex
CREATE INDEX "import_cycles_parent_cycle_id_idx" ON "import_cycles"("parent_cycle_id");

-- CreateIndex
CREATE INDEX "import_cycles_funded_by_settlement_id_idx" ON "import_cycles"("funded_by_settlement_id");

-- AddForeignKey
ALTER TABLE "import_cycles" ADD CONSTRAINT "import_cycles_parent_cycle_id_fkey" FOREIGN KEY ("parent_cycle_id") REFERENCES "import_cycles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_cycles" ADD CONSTRAINT "import_cycles_remainder_transfer_id_fkey" FOREIGN KEY ("remainder_transfer_id") REFERENCES "stock_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_cycles" ADD CONSTRAINT "import_cycles_funded_by_settlement_id_fkey" FOREIGN KEY ("funded_by_settlement_id") REFERENCES "settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A remainder has exactly one parent, and only a remainder has one; only a
-- remainder is kept by a move or funded by a payout (§8, 2026-12-01). Prisma
-- does not model CHECK constraints, so the schema-drift check does not see
-- these (as with 20261129100000_stock_never_negative).
ALTER TABLE "import_cycles" ADD CONSTRAINT "import_cycles_remainder_has_one_parent"
  CHECK (("kind" = 'REMAINDER') = ("parent_cycle_id" IS NOT NULL));
ALTER TABLE "import_cycles" ADD CONSTRAINT "import_cycles_only_remainder_kept_open"
  CHECK ("kind" = 'REMAINDER' OR ("remainder_transfer_id" IS NULL AND "funded_by_settlement_id" IS NULL));
