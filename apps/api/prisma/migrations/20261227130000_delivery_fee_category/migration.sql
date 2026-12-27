-- The delivery fee of a shop order is its own line of income, not "other income" (BUSINESS_LOGIC §24, owner 2026-12-27).
-- Only the name changes: no amount, day or direction moves, so cash and net profit stay as they are.
UPDATE "financial_transactions"
   SET "category" = 'delivery_fee', "type" = 'DELIVERY_FEE'
 WHERE "related_type" = 'SHOP_ORDER' AND "category" = 'other_income';
