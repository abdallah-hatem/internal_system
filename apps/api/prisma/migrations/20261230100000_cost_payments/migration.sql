-- What the business paid a supplier or a shipping company, on the day it paid
-- (BUSINESS_LOGIC §9, owner 2026-12-28).
CREATE TABLE "cost_payments" (
    "id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "purchase_order_id" UUID,
    "leg_id" UUID,
    "paid_on" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "rate_to_egp" DECIMAL(18,4) NOT NULL,
    "amount_egp" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ledger_transaction_id" UUID NOT NULL,
    "undone_at" TIMESTAMPTZ,
    "undone_by" UUID,
    "undo_transaction_id" UUID,

    CONSTRAINT "cost_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cost_payments_one_target" CHECK (("purchase_order_id" IS NULL) <> ("leg_id" IS NULL)),
    CONSTRAINT "cost_payments_above_zero" CHECK ("amount" > 0 AND "rate_to_egp" > 0)
);

CREATE UNIQUE INDEX "cost_payments_ledger_transaction_id_key" ON "cost_payments"("ledger_transaction_id");
CREATE UNIQUE INDEX "cost_payments_undo_transaction_id_key" ON "cost_payments"("undo_transaction_id");
CREATE INDEX "cost_payments_cycle_id_idx" ON "cost_payments"("cycle_id");
CREATE INDEX "cost_payments_purchase_order_id_idx" ON "cost_payments"("purchase_order_id");
CREATE INDEX "cost_payments_leg_id_idx" ON "cost_payments"("leg_id");

ALTER TABLE "cost_payments" ADD CONSTRAINT "cost_payments_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "import_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cost_payments" ADD CONSTRAINT "cost_payments_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cost_payments" ADD CONSTRAINT "cost_payments_leg_id_fkey" FOREIGN KEY ("leg_id") REFERENCES "shipping_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Handover freight already carries the day it was paid. Each payment the
-- business made (or an investor's money, which came in as his contribution)
-- gets the cash row it never had; one a partner paid himself is owed to him
-- (a lender's payment) and leaves when he is repaid.
INSERT INTO "financial_transactions"
  ("id", "type", "category", "direction", "amount", "currency", "fx_rate_to_egp", "cycle_id",
   "related_type", "related_id", "reason", "occurred_on", "original_amount", "original_currency", "created_by")
SELECT gen_random_uuid(), 'SHIPPING_PAYMENT', 'shipping_payment', 'OUTFLOW', p."amount_egp", 'EGP', p."rate_to_egp", l."cycle_id",
       'HANDOVER_FREIGHT_PAYMENT', p."id",
       'Paid ' || to_char(p."amount", 'FM999,999,999,990.00') || ' ' || coalesce(d."freight_currency", 'EGP') || ' of handover freight',
       p."paid_on",
       CASE WHEN coalesce(d."freight_currency", 'EGP') <> 'EGP' THEN p."amount" END,
       CASE WHEN coalesce(d."freight_currency", 'EGP') <> 'EGP' THEN d."freight_currency" END,
       (SELECT u."id" FROM "users" u WHERE u."id" = p."created_by")
  FROM "handover_freight_payments" p
  JOIN "shipment_departures" d ON d."id" = p."departure_id"
  JOIN "shipping_legs" l ON l."id" = d."leg_id"
 WHERE NOT EXISTS (SELECT 1 FROM "lender_financings" f WHERE f."freight_payment_id" = p."id" AND f."removed_at" IS NULL);
