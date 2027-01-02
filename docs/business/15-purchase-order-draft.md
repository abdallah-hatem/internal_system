> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Moved here verbatim 2026-11-01.

## 15. When a purchase order stops being a draft  — DECIDED 2026-09-09

**A purchase order is confirmed when its cycle leaves PURCHASING.**

`PURCHASING -> IN_TRANSIT` and `PURCHASING -> ARRIVED_UAE` both mean the goods
are moving, so the order was placed in the world and can no longer gain lines.
*Since 2026-10-27 (§1, Preparing) the way on from PURCHASING is `PURCHASING ->
PREPARING`: the order is placed and being prepared. A cycle sent back from
PREPARING keeps its orders confirmed; leaving again confirms only drafts added
since.*
`PURCHASING -> CANCELLED` confirms nothing: a cycle that was abandoned never
ordered anything.

**Why this needed deciding.** Orders were created `DRAFT` and *nothing* moved
them out of it — no endpoint, no transition. Only the demo seeder ever wrote
`CONFIRMED`, which is why a seeded database looked correct and every real one
was wrong. Found by the production audit (TC-AUD-06), not by any feature test.

The label was never the point. `addItem` refuses on a non-DRAFT order — "can
only add items to a DRAFT purchase order" — and with nothing leaving DRAFT that
guard had never once fired. Lines could be added to an order **after its stock
was received and its landed cost computed**, which is the shape of the money
bugs the working rules were written after.

Historical cycles that passed PURCHASING before this rule existed are holding
drafts the transition will never revisit. `scripts/confirm-stranded-orders.sh`
reports them and confirms them with `--fix`. Only the status changes; no line is
touched, because the cycle's own history already implies the order was placed.

### `CANCELLED` was not a real status  — FIXED 2026-09-09

Cancelling any cycle returned "An unexpected error occurred". `CANCELLED` was in
the transition machine, in the office app's copy of it, in the badge colours and
in both locale files — and missing from the `CycleStatus` enum, so the write
failed at the database. Added, with a migration. TC-PO-04 covers it.

### A supplier's invoice is recorded once  — DECIDED 2026-09-19, built 2026-09-25

**The same supplier invoice cannot become two purchase orders.** A purchase order
may carry the supplier's own invoice number; when it does, that number is unique
for that supplier. Numbers are compared trimmed and case-insensitively, since
`inv-001` and ` INV-001` are the same piece of paper. A receipt with no number
is allowed and is not checked. Two suppliers may use the same number. An invoice
number is at most 64 characters.

Why now: receipts are about to arrive by photograph, and the same photo sent twice
— by two partners, or by one partner who was not sure it went through — would
otherwise double the stock and the landed cost of a cycle.

### A draft's rate can be changed  — DECIDED 2027-01-02 (owner), guesses marked

*The owner: "yes build the change rate button while in draft".* An order can be entered before it is paid, at an
estimated rate, and put right once the real one is known. Until then it counts at the estimate everywhere, the
dashboard's Coming payments included.

| | | Status |
|---|---|---|
| When | The order is a draft and its cycle is still buying (PLANNING, FUNDING, PURCHASING). Once the cycle leaves Purchasing the order is confirmed and its rate is locked (`PO_RATE_LOCKED`). | DECIDED |
| What follows it | The cost of the order's goods in pounds, wherever it is shown: each place reads the order's rate when asked. A shipping leg has a rate of its own, changed on the leg; a payment already recorded keeps the rate of its own day. | DECIDED |
| The rate | Above zero, at most four decimals. An order in pounds has none to change. | as for every rate |
| Too low | Not below what the supplier already refunded on it (`PO_RATE_BELOW_REFUNDS`), and not lowered at all while a friend's payment stands on the cycle (`PO_RATE_FRIEND_PAID`, §18); a higher rate is fine. | GUESS |
| Who, and the record | A core partner. The old and new rate are in the audit log; nobody is notified. | GUESS (no notification) |
| Not changeable | The day it was ordered, the supplier, the prices and the quantities. | open |

### The order is shown as it will be saved  — DECIDED 2026-12-24 (owner, from approved mockups)

*Built 2026-12-24 on `feature/popups-b`, not merged.* The new order's pop-up has a slip beside the form (under it on a
phone) that fills in as it is typed. What is asked, sent and refused did not change.

| On the slip | What it is | Status |
|---|---|---|
| Each line, and the order | Quantity × unit price less the discount **as a percent**, each line to the cent half up: the server's own rule, copied in `lib/purchase-totals.ts` and tested against it. A quantity that is not a number, or a discount over 100%, leaves a dash and no total. | DECIDED (mockup); the dash: GUESS |
| In pounds | The order's total at the rate typed, with the pieces. An order in pounds has none. | DECIDED (mockup) |
| An empty rate | Is saved as 1, as before, so the slip says "at 1". | GUESS: whether an empty rate should be refused is open |
| "The last order from them" | Their latest order by its day, cancelled ones left out, at the total stored. Nothing when there is none. | DECIDED (mockup); cancelled left out: GUESS |

An order's card and its window show the totals the server stored. Until 2026-12-24 both took the discount's percent off
as if it were an amount (5% off 2,480 read 2,475, not 2,356); what was stored was always right.

### Rules the office app now enforces too  — DECIDED 2026-09-19, guesses marked

The assistant writes through the same services as the office app, so a check
added for it holds in both places. These were not written down before:

- **A purchase order's FX rate is above zero, and a line discount is between 0
  and 100 percent.** Line totals are exact decimals, never floats.
- **Lines can be added to a draft only while its cycle is open for purchasing**
  (PLANNING, FUNDING, PURCHASING). Adding a receipt to an existing draft needs the
  same supplier, currency and rate; a draft with no invoice number takes the
  receipt's, and one with a different number refuses — record it as its own order.
- **A shipping leg cannot be dated in the future**, and cannot be added to a
  CLOSED or CANCELLED cycle. A new cycle cannot start in the future.
- **Receiving stock is a positive quantity, no more than was ordered, each line
  once.** A line with nothing received is not booked as an empty batch: it stays
  unreceived and can be received when it turns up. *(Guess: the BRD does not say
  what a zero line means; this keeps the record honest and loses nothing.)*
  *Changed 2026-10-10 (§3): "each line once" and "no more than was ordered" are
  now "a delivery line, in as many goes as it takes, never past what it brought
  or what of the line is still waiting". A receipt whose every quantity is zero
  is refused as receiving nothing (B3 guess).*
- **Suppliers and SKUs, when the assistant creates them.** *(Guess.)* A supplier
  whose name matches an existing one — ignoring case, spacing, punctuation and
  "Co., Ltd." — is refused, naming the existing one. A code printed on the receipt
  becomes the new product's SKU, and one already used is refused. The office app's
  own forms are unchanged. Open: a printed code in the house format
  (`PRD-000050`) could later collide with a generated one.

**"Bought so far" on a supplier's card — GUESS, 2026-12-24.** The Suppliers page (owner's pick, design A) says how much
was bought from each supplier, how many orders and when the last one was. What counts was not said, so:

- **An order counts once it is placed**: not a draft, not cancelled, and not on a cancelled cycle. The same reading the
  cycle's timeline uses for "ordered".
- **The figure is its goods, after each line's discount**, in the currency it was ordered in. Two currencies are two
  figures, never added together or turned into pounds.
- **A supplier's refund (§6) is not taken off.** It is money that came back, recorded on its own; the goods were bought.
- An investor sees only the orders of their own cycles in it, as in the rest of the list.
- `GET /suppliers` sends it as `bought` (`totals`, `orders`, `lastOrderedOn`); `common/repositories/bought-from-supplier.ts`
  is the one definition.

---
