-- A handover's freight paid from partners' accounts (BUSINESS_LOGIC §2, §8, owner 2027-01-01): the contribution drawn from each
-- account names the payment it was drawn for, so undoing or correcting the payment puts the money back. RESTRICT: a payment
-- cannot be deleted while money drawn for it still stands. Only adds: the version running while this is applied never reads it.
ALTER TABLE "partner_account_movements" ADD COLUMN "freight_payment_id" UUID;

CREATE INDEX "partner_account_movements_freight_payment_id_idx" ON "partner_account_movements"("freight_payment_id");

ALTER TABLE "partner_account_movements"
    ADD CONSTRAINT "partner_account_movements_freight_payment_id_fkey"
    FOREIGN KEY ("freight_payment_id") REFERENCES "handover_freight_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
