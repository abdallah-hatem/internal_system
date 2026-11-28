-- Stock never goes below zero (BUSINESS_LOGIC §3, owner 2026-11-29 "fix both").
--
-- The services take a batch's units under a row lock with a guarded update
-- (common/batch-stock.ts); these are the floor under them, so a writer that
-- forgets fails with a database error instead of leaving a batch at -1.
-- Production was checked read-only before this was written: 14 batches, none
-- with a negative quantity, no hold of zero or less.
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_saleable_qty_not_negative" CHECK ("saleable_qty" >= 0);
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_remaining_qty_not_negative" CHECK ("remaining_qty" >= 0);
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_reserved_qty_not_negative" CHECK ("reserved_qty" >= 0);
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_received_qty_not_negative" CHECK ("received_qty" >= 0);
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_qty_positive" CHECK ("qty" > 0);
