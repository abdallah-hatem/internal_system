> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section.

## 7c. A customer's balance with us

**DECIDED 2026-12-30, by the owner** ("yes build the customer balance"), from a real case: a merchant asks for about
400 pieces, no products or prices agreed, and pays 100,000 before buying anything — or after taking some pieces whose
price is not agreed yet. "So the 100k is like the balance he has with us to pay for whatever order."

**Money can be received before anything is bought.** It is his balance with us: cash we hold, and still his. It is not a
sale and not profit. A sale is recorded when products and prices are agreed; then the balance pays it, as far as it goes,
and he owes the rest.

| What happens | Cash | Sales and profit | His balance | He owes |
|---|---|---|---|---|
| He pays 100,000 up front | +100,000 | nothing | 100,000 | 0 |
| He takes 60 pieces, no price agreed | nothing | nothing | 100,000 | 0 |
| The order is agreed at 300,000 | nothing | the sale and its profit | 0 | 200,000 |
| He pays 200,000 | +200,000 | nothing | 0 | 0 |
| Or he changes his mind before buying | −100,000, given back | nothing | 0 | 0 |

### The rules

- **The balance is worked out, never stored:** the payments received from him, less what of them is on orders, less what
  was given back (`common/customer-credit.ts`, the one definition).
- **What he owes is paid first.** A down payment pays his unpaid orders before anything is kept: the order or branch it
  was recorded for, then the oldest sale first.
- **More than he owes is kept only when asked** (`keepExtra`). Without it, it is refused as in §7a, because it is usually
  a typing mistake; the office then asks "Keep the extra as his balance?".
- **A new order asks "Pay from his balance"**, on by default in the office when he has one. The server uses it only when
  told to. Drafts, samples and walk-in sales cannot use it. Confirm & paid uses it first and records only the rest as
  cash.
- **It is used on the day of the sale**, or, when the money came after the sale's day, on the day the money came
  (`applied_on`). The oldest money is used first. No cash moves and nothing reaches the ledger that day.
- **It can also be used later** on what he owes: one order, or all of it, oldest first.
- **Goods with him and no price agreed are Samples** (§4). His page shows how many and what they cost us beside his
  balance, so it is seen when the goods out are worth more than the money in. They are not a debt.
- **Cancelling an order paid only from his balance puts the money back on his balance.** An order with any money paid on
  it directly still cannot be cancelled: that is a return (§5).
- **Giving money back:** never more than his balance, never dated before the money came in or forward, by core partners
  only. It leaves cash and Collected. A mistake is undone with a reason, and the money is his balance again.
- **A payment he already used can be reversed** (the transfer never came): the orders it paid are owed again. One that was
  partly given back cannot, until that is undone (`PAYMENT_GIVEN_BACK`).
- **One balance per customer**, whichever branch the order is for. A branch's own statement does not state it.
- **Pounds only.** The walk-in record and unverified customers cannot have one.
- **His statement** (§7b) shows the money coming in, each order it paid on the day it paid it, money given back, and what
  is with us beside what he owes.
- **The dashboard** says how much of Cash from sales is the customers' money, not the partners' to share yet.
- **An instalment plan** without its own order counts the balance used since the plan was agreed, and not money given back.

### Guesses, open until confirmed

- Pieces returned from an order that his balance paid are refunded in cash or as a credit note, as any return. Putting the
  refund on his balance is not offered: give it as cash and record a down payment.
- The size of the order he has in mind is only written in the note; nothing is worked out from it.
- The office assistant does not record down payments or pay from a balance.
- The online shop never uses it.

Checked by `apps/api/src/modules/payments/customer-balance.db.spec.ts`, `apps/web/tests/114-customer-balance.spec.ts` and
`scripts/check-data.sh` 13 to 13.05.
