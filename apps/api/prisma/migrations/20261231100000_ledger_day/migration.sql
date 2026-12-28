-- The day a ledger row shows (§9): the day the money moved, or the Cairo day it was recorded.
-- The database works it out, so the list can be in that order whoever writes the row.
ALTER TABLE "financial_transactions"
  ADD COLUMN "day" DATE GENERATED ALWAYS AS (COALESCE("occurred_on", ("created_at" AT TIME ZONE 'Africa/Cairo')::date)) STORED;
CREATE INDEX "financial_transactions_day_created_at_idx" ON "financial_transactions" ("day", "created_at");
