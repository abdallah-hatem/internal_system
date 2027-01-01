-- Repeating bills, such as the server's rent (BUSINESS_LOGIC §9, owner 2027-01-01): what comes again every month or year, so the
-- partners are told before its day. Paying one writes an ordinary expense in the ledger and moves the bill to its next day.
-- Only adds: the version running while this is applied never reads it.
CREATE TABLE "recurring_bills" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "every" TEXT NOT NULL,
    "due_day" INTEGER NOT NULL,
    "next_due_on" DATE NOT NULL,
    "remind_days_before" INTEGER NOT NULL DEFAULT 3,
    "reminded_on" DATE,
    "stopped_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "recurring_bills_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recurring_bills_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "recurring_bills_every" CHECK ("every" IN ('MONTH', 'YEAR')),
    CONSTRAINT "recurring_bills_due_day" CHECK ("due_day" BETWEEN 1 AND 31)
);

CREATE TABLE "recurring_bill_payments" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "due_on" DATE NOT NULL,
    "ledger_transaction_id" UUID NOT NULL,
    "undone_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recurring_bill_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recurring_bill_payments_ledger_transaction_id_key" ON "recurring_bill_payments"("ledger_transaction_id");
CREATE INDEX "recurring_bill_payments_bill_id_idx" ON "recurring_bill_payments"("bill_id");
-- One day of one bill is paid once.
CREATE UNIQUE INDEX "recurring_bill_payments_one_standing" ON "recurring_bill_payments"("bill_id", "due_on") WHERE "undone_at" IS NULL;

ALTER TABLE "recurring_bill_payments" ADD CONSTRAINT "recurring_bill_payments_bill_id_fkey"
    FOREIGN KEY ("bill_id") REFERENCES "recurring_bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recurring_bill_payments" ADD CONSTRAINT "recurring_bill_payments_ledger_transaction_id_fkey"
    FOREIGN KEY ("ledger_transaction_id") REFERENCES "financial_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
