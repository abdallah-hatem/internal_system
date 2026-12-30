-- A customer's balance with us (§7c, owner 2026-12-30). Additive only.
-- A payment may say what it is for, and one request records it once.
ALTER TABLE "payments" ADD COLUMN "note" TEXT;
ALTER TABLE "payments" ADD COLUMN "idempotency_key" TEXT;
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");

-- Set when an order was paid from money already with us: the day it was used.
-- Null: the order was paid when the money came in, as before.
ALTER TABLE "payment_allocations" ADD COLUMN "applied_on" DATE;

-- Money of his handed back to him, and which payments it came out of.
CREATE TABLE "balance_give_backs" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "given_on" DATE NOT NULL,
    "method" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "undone_at" TIMESTAMPTZ,
    "undo_reason" TEXT,
    "idempotency_key" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "balance_give_backs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "balance_give_backs_amount_positive" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "balance_give_backs_idempotency_key_key" ON "balance_give_backs"("idempotency_key");
CREATE INDEX "balance_give_backs_customer_id_idx" ON "balance_give_backs"("customer_id");
ALTER TABLE "balance_give_backs" ADD CONSTRAINT "balance_give_backs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "balance_give_back_parts" (
    "id" UUID NOT NULL,
    "give_back_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "balance_give_back_parts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "balance_give_back_parts_amount_positive" CHECK ("amount" > 0)
);
CREATE INDEX "balance_give_back_parts_give_back_id_idx" ON "balance_give_back_parts"("give_back_id");
CREATE INDEX "balance_give_back_parts_payment_id_idx" ON "balance_give_back_parts"("payment_id");
ALTER TABLE "balance_give_back_parts" ADD CONSTRAINT "balance_give_back_parts_give_back_id_fkey" FOREIGN KEY ("give_back_id") REFERENCES "balance_give_backs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_give_back_parts" ADD CONSTRAINT "balance_give_back_parts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
