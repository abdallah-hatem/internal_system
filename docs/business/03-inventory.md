> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Moved here verbatim 2026-11-01.

## 3. Inventory

**Stock is tracked in batches, and this is the one rule the BRD marks CRITICAL.**
The same product bought in three cycles at three costs stays three batches. A
batch keeps its own landed cost forever.

**FIFO.** A sale draws from the oldest verified batch first. A sale spanning two
batches records a separate allocation per batch, each with the cost that batch
was bought at. That allocation is the COGS for that sale and is never
re-priced — not by a later purchase, not by a supplier refund, not by anything —
except by correcting the cycle's own leg cost before it is settled (§2,
2026-10-17), which re-costs the batch and every sale drawn from it together.

**DECIDED 2026-08-21 — confirming a sale is when the goods leave.** These are
counter sales to shops and marketplace sales; there is no separate dispatch
step in the business, so there is none in the system. Confirming reduces the
stock physically held. Cancelling or returning restores it.

**Available means what a sale can take now (2026-12-23).** Units held by an online order (§24) or a shop's request
(`inventory_reservations`, while live) are not available: the product page, New order and the assistant read the shelf
less those holds, the same rule the sale itself applies. Stock on the shelf (`totalStock`) and its value still count
them, since a hold moves nothing. Before this, New order offered held units and the sale was then refused.

**DECIDED 2026-10-18 (owner), built 2026-10-20 — the product page has no Suppliers or Compatibility card.** Both
cards are gone from a product's page; the data stays where it is (a product's suppliers and motorcycle models are still
stored and still read by the API) — only the cards were removed. TC-PROD-CARDS-01.

**DECIDED 2026-10-19 (owner) — no "Reserved" on screen; a product shows its stock value instead.**
The product page's Reserved tile and the Inventory table's Reserved column read the batch field
above, which nothing writes, so they always said 0; both are removed. Storefront order-request holds
are a separate table (`available-stock.ts`) and were never shown there. In the tile's place:
**Stock value** = each batch's remaining units × its landed unit cost, summed and rounded once, half
up, to the piastre — one definition (`common/stock-value.ts`) shared with the dashboard's Inventory
Value, so the products' values add up to it.

**DECIDED 2026-10-10 — stock is received one delivery at a time.** *Built 2026-10-11 (B3, F1a).*
Each delivery that reaches Egypt is counted and checked into stock as its own
batch, with its own arrival date, and can be sold the moment it is checked in —
while the rest of the shipment is still on the way. A count lower than the
delivery said leaves the difference **waiting to be received** against that
delivery: it is checked in when it is found, or marked lost. Receiving more than
a delivery brought is refused, and the units ever received or lost on an order
line can never total more than were ordered.

Stock can only be received once the cycle has reached Arrived Egypt. The first
receipt moves the cycle on to Selling, through each step's own checks, as the
wizard used to. Since L3 (§1, 2026-10-11) the delivery that reaches Egypt
has already moved the cycle to Arrived Egypt by itself, so a cycle in transit
holding a last-leg delivery exists only in data from before that rule; the
refusal (`CYCLE_NOT_ARRIVED`) stays for it. Selling then continues while later deliveries come in.

FIFO still means the oldest **received** batch first: the day it was checked
in, not the day it landed.

**DECIDED 2026-10-16 (owner asked for the capability; details a GUESS, the
recommended option) — received stock carries the day it was received.** The
owner is entering a cycle that already happened: goods received in Cairo weeks
ago. Receiving takes a **Received on** day (`receivedOn` on
`POST /receipts/verify`), optional, today when left out.
- Never in the future (`DATE_IN_FUTURE`), never a non-date (`BAD_DATE`), and
  never before the delivery that brought the goods reached Egypt
  (`RECEIVED_BEFORE_ARRIVAL`, naming both days).
- That day is the batch's received instant (`createdAt`), which FIFO orders by
  and a back-dated sale is cut off at (§4): today is now, to the second, as
  before; an earlier day is stored at midday Cairo time, so the stored instant
  is that day in Cairo and in UTC alike, on either side of a clock change.
- The office dialog prefills it with the delivery's arrival day (today if it
  arrived today), greys out days before arrival and after today, and keeps the
  counts prefilled with what was delivered (owner: they will not count per
  model).
- GUESS: the arrival day, not today, is the prefill — opening the dialog late
  is the usual reason the day matters. A part of a delivery received on another
  day is its own batch on its own day.
- `check-data` 25.3 and 25.4 watch for a batch received before its delivery
  arrived, or on a day that has not come.

**DECIDED 2026-10-10 — one meaning of "low stock".** A product is low when it is
active, has a minimum set, and the stock on hand is below that minimum. A product
with no minimum is never low. The dashboard count, the inventory filter and the
inventory highlight all use this one rule; the inventory page used to colour any
batch under 10 instead, so the two screens could disagree. *Stock on hand* is
what is on the shelf — every batch's remaining quantity summed — not what is left
after holds: a held unit is still on the shelf, and a minimum is a reorder point
(L2, 2026-10-10). The alert raised on receiving uses the same rule. Defined once
in `apps/api/src/common/low-stock.ts`, with one pinned web copy.

**DECIDED 2026-10-11 (I1, autonomous run) — a sale that takes a product into low
stock raises the alert too.** *Built 2026-10-11.* The low-stock alert used to be
raised only on receiving, so the sale that actually emptied the shelf said
nothing. Now every confirmed sale — a shop's order (in one step or confirmed
from a draft), a walk-in sale, a sale the assistant records, an approved
storefront request — raises the same alert to every active core partner when
it takes a product from not low to low, by the one rule above (below the
minimum; left exactly at the minimum is not low). **No repeat while it stays
low:** a sale of a product that was already low raises nothing. It can alert
again only once stock has been back at or above its minimum — a receipt, a
cancelled sale, a return — and a sale takes it under once more. Sent after the
sale is saved; a refused sale, a draft, or an assistant preview raises nothing.
The brief for this asked for "to or below the minimum"; the decided rule of
2026-10-10 (at the minimum is not low) was kept, so the alert, the dashboard
and the inventory page cannot disagree. Guess, open until confirmed: receiving
stock still alerts whenever the product is low after the receipt, even if it
was already low before (unchanged from 2026-10-10).

**DECIDED 2026-10-14 by the owner — a product is switched off, never deleted.**
*Built 2026-10-14 (`feature/product-deactivate`).* Its orders, batches, receipts,
returns and settlements all point at it, so it is never removed. A core partner
**deactivates** it and can **reactivate** it — from the product page and from the
row's actions on the products list, each after a short confirm that says what it
does. `PUT /products/:id/status` with `{ status }`, core partners only; the status
is ACTIVE or INACTIVE and nothing else, checked on the server on every way in
(that endpoint, `PUT /products/:id`, `POST /products`) — `PRODUCT_STATUS_INVALID`.
Defined once in `apps/api/src/common/product-status.ts` (web reading:
`apps/web/src/lib/product-status.ts`). Any stored value other than ACTIVE reads
as off. Switching to the status it already has changes nothing and logs nothing.
The audit log records DEACTIVATE / REACTIVATE.

**DECIDED 2026-10-14 by the owner — switched off means no more is BOUGHT; what is
on the shelf is still SOLD.**
- *Blocked:* a new purchase-order line, on a new order or added to a draft — from
  the Purchases form, the wizard, or the assistant (`create_purchase_order`) —
  refused as `PRODUCT_INACTIVE`, naming the product (en + ar). The Purchases
  form, the wizard and the assistant's receipt matching (`match_receipt`) stop
  offering it. A product created through quick-create is always active.
- *Allowed while there is stock:* the sale form (shop and walk-in) and the
  assistant's `record_sale`. The sale picker tags it "Inactive" and lists it only
  while some is available; once its stock reaches zero it drops out of every sale
  picker and the assistant no longer matches it. A sale beyond what is on the
  shelf is refused as for any product (`NOT_ENOUGH_STOCK`).
- *Never touched:* orders already made, drafts holding it (confirming one still
  works), a shop's pending request for it (approving still works), stock on the
  shelf, receipts, returns, settlements, history, its prices, and the product
  page, which keeps showing its stock and batches with a note that it is off.
- The low-stock rule above already skips it. The products list filters
  Active / Inactive / All, opening on Active.

Guesses made while building it, open until confirmed (2026-10-14):
- **The storefront keeps showing it while stock remains, and hides it at zero**
  (the owner's recommendation, taken). A shop can still ask for it while there is
  some; asking for more than is left is refused as for any product. "Stock" for
  the catalogue is verified units on the shelf, held ones included, so a product
  whose every unit is held by another shop's request still shows, as "out of
  stock", until the hold ends or the sale empties the shelf. An *active* product
  with nothing on the shelf stays listed as before — it will be bought again.
- **An import request cannot be answered with a switched-off product**
  (`PRODUCT_INACTIVE`): answering one says "we stock this now", and no more of it
  will be bought. The office's answer picker does not offer it.
- "The price list" in the brief was read as the storefront catalogue, which is
  the shops' price list; the office has no separate one. Setting a price on an
  inactive product is still allowed — it is still sold from the shelf.
- On a receipt, a switched-off product's printed SKU is not matched; creating a
  new product under the same SKU is then refused as `PRODUCT_SKU_TAKEN`, naming
  the product — the cue to reactivate it rather than duplicate it.

### Arabic names for categories and products  — DECIDED 2026-10-14 (owner), details GUESSED

The owner, 2026-10-14: categories and products get an Arabic name, products an Arabic description too, and
a reader on Arabic sees them. Migration `20261014150000_arabic_names` (additive, nullable).

**DECIDED (owner's brief):**
- A category has an optional Arabic name; a product an optional Arabic name and Arabic description.
- **Fallback:** wherever the reader's language is Arabic, the Arabic value is shown when there is one, the English
  one otherwise — never a blank. The office follows its URL locale (`/ar`, `/en`); the storefront opens in English
  for everyone (§13, since 2026-12-28), so a reader sees the Arabic after switching to it.
- **Search in both languages:** a search matches the English name, the Arabic name and the SKU — the office's
  product and category lists and every product or category picker, the storefront catalogue (plus the barcode, as
  before), and the assistant (`find_products`, receipt matching, `record_sale`).
- **The assistant never invents a translation.** `create_product`, and a new product inside
  `create_purchase_order`, take `nameAr`/`descriptionAr` only when the partner gave them, and leave them empty
  otherwise (§16).

| Question | What the code does | Status |
|---|---|---|
| Is a category's Arabic name unique? | **Yes, when present** — compared ignoring case and surrounding space, the same question the English name answers. Refused as `CATEGORY_NAME_AR_TAKEN`, naming the category that has it. Any number of categories may have none. Enforced twice: the service asks first (so the refusal names itself), and a partial unique index on `lower(name_ar)` stops two at once. | **GUESS** (recommended option, taken) |
| Is a product's Arabic name unique? | **No** — English product names are not unique either (the SKU is what identifies a product). | **GUESS** |
| What is stored | Trimmed. An empty or blank value is stored as **null**, so "no Arabic" has one spelling. Not sent on an edit leaves what is stored; sent empty clears it. A number or object is `VALIDATION_FAILED`. | **GUESS** |
| How long | Arabic name ≤ **200** characters (`NAME_AR_TOO_LONG`), Arabic description ≤ **1000** (`DESCRIPTION_AR_TOO_LONG`) — the limits the assistant's tools already set for the English fields. The office's own English fields still have none; not changed here. | **GUESS** |
| Which name the API sends | **Both.** Responses carry `name` and `nameAr` (and `description`/`descriptionAr`; an invoice line `product`/`productAr`; shipment and stock lines `productName`/`productNameAr`) and the client picks, because only the client knows which language the reader chose (CLAUDE.md §9). One helper per app picks: `apps/api/src/common/arabic-names.ts`, `apps/web/src/lib/localized-name.ts`, `apps/storefront/src/lib/localized-name.ts`; the office's unit test runs its copy against the API's. | DECIDED |
| What a list shows on the other language | The office's category list and product page also show the name in the *other* language (the Arabic under the English on `/en`, and the reverse), so a partner can see whether one was entered. | **GUESS** |
| How the assistant matches an Arabic name | The same matcher, against both names: an exact Arabic name (case, spacing, punctuation, short vowels and the tatweel ignored; أ إ آ read as ا, ة as ه, ى as ي) is a match; anything weaker is offered as a candidate, never taken. Its outputs carry both names (`nameAr`, `categoryAr`, `productAr`; null when none — never a guess). | **GUESS** (the folding) |
| Screens that still show only the English | Stock transfers between cycles, the leftovers dialog, the import-request queue's own text, and the products named inside refusal messages (those are English params the client interpolates). | Recorded, not built — not in the brief's list of screens. |

**Arabic search forgives spelling — DECIDED 2026-10-15 (owner), one detail GUESSED.** Every search over product
and category names, in the office and the storefront, compares Arabic as people type it:

- **ة counts as ه** (خوذه finds خوذة), **ى counts as ي** (هوندي finds هوندى), and **أ إ آ count as ا** (اطار finds
  إطار).
- **Vowel marks and the tatweel are ignored:** fatha, damma, kasra and their tanween, shadda, sukun (U+064B–U+0652),
  the madda and hamza marks above and below (U+0653–U+065F), the superscript alef (U+0670) and the tatweel ـ
  (U+0640). تَيْل فـرامل is found by تيل فرامل.
- **Case is ignored, as before. Nothing else:** no synonyms, no typo forgiveness, no search by meaning. A different
  letter is a different word — ه is not ح, ة is not ت, ء is not ا. English search is unchanged: case only, accents
  and punctuation still count.
- **Where:** the office's Products list and every picker (sale lines, purchase lines, categories, the `+` forms'
  pickers, and every other searchable list built on the shared select), the Categories list, the Inventory list,
  `GET /products?search=` (and so the assistant's `find_products`), the storefront catalogue search and its category
  filter. The assistant's receipt and sale matching already folded the same way and now uses the same definition.
- **How:** one definition, `arabicSearchKey` in `apps/api/src/common/arabic-names.ts`; the office and storefront
  carry copies pinned to it by unit tests over `arabic-search-cases.json`. Prisma's `contains` cannot fold, so each
  product stores the key of its Arabic name in `products.name_ar_search` (migration
  `20261015100000_arabic_search_key`, additive; existing rows backfilled). It is written with every write of the
  Arabic name, never shown, and left out of every API response. Postgres has the same rule as
  `arabic_search_key()`; `scripts/check-data.sh` (check 23) counts any product whose stored key disagrees with it.

| Question | What the code does | Status |
|---|---|---|
| أ / إ / آ as ا | **Folded.** The owner's list of 2026-10-15 named ة, ى and the marks; the alef line was very likely lost in copying — the assistant has folded the alef forms since 2026-10-14, and a search that found إطار in the assistant but not in the office would be the drift §11 warns about. | **GUESS** (kept; owner to confirm) |
| ؤ and ئ | **Read as و and ي.** Unicode writes them as و and ي with a hamza *mark*, and the assistant's matcher has always folded them so (it decomposes text first); search follows it rather than the two disagreeing. So رييس finds رئيس. A standalone ء is a letter and is not folded. | **GUESS** (consistency with the assistant) |
| Customer, supplier and other names | ~~Not folded in their own lists or the API.~~ **Folded since 2026-10-25**, when every list's search moved to the server (below). | Built 2026-10-25 |

**Every office list searches, filters, sorts and pages on the server — 2026-10-25 (owner: "this is the purpose of
pagination, how can you do it client from the first place"), details GUESSED; live 2026-10-26 (`d3955e9`), the Sales
branch filter live 2026-10-27 (`d87b68b`).** The fourteen lists that loaded every
row and worked in the browser — Sales, Payments, Customers, Ledger, Inventory, Notifications, Suppliers, Providers,
Cycles, Purchases, Shipments, Categories, Products, Audit log — now send what their URL says (`page`, `pageSize`,
`q` as `search`, `sort`, and their filters) to their endpoint, which filters, counts and pages in the query. One
definition, `apps/api/src/common/list-query.ts`.

- **The search is this section's, on every list.** Each list's search goes through `arabic_search_key()` in SQL
  (the same rule as `arabicSearchKey`), so the folding above now reaches customer, supplier, provider and buyer
  names, references and order numbers too. What each list searches: Sales — order number, buyer; Payments — shop,
  reference, amount; Customers — name, phone, email; Suppliers — name, phone, email, and the country by part of its
  name in either language or its code; Providers — name, contact, phone, email; Ledger — type, category, reason,
  amount; Purchases — reference, supplier, cycle code; Shipments — cycle code, provider, tracking, either place;
  Cycles — code; Products, Inventory, Categories — the product rule above; Notifications — the text; Audit log — who
  (name or email), the record as written before and after, and the action and record-type codes, plus the codes
  whose names in the reader's language contain the search (the office sends those, as only it knows the words).
- **What a search no longer finds (GUESS):** words only the browser knew — the Ledger's category *in words* (its
  category filter remains), the walk-in buyer by its Arabic name "زبون عابر" (English "Walk-in" still finds it; the
  customer filter's Walk-in choice is the way), and an audit row by a record name its own before/after does not
  carry.
- **Refused, with a code (validate on the server):** a page that is not a whole number from 1 to 1,000,000
  (`LIST_PAGE_INVALID`; the upper bound added 2026-10-26 — a page of 10^20 reached Postgres as an OFFSET it cannot
  hold and answered a 500), a page size outside 1–200 (`LIST_PAGE_SIZE_INVALID`), an order the list does not offer
  (`LIST_SORT_UNKNOWN`), a filter value the list does not offer — an order status, a ledger direction, a type that
  is not a code (`LIST_FILTER_INVALID`), a search over 100 characters (`LIST_SEARCH_TOO_LONG`). A page past the
  end is not refused: it is empty, with the total, and the office moves to the last page.
- **Customers by what they owe** (`?sort=balance`, the dashboard tile): worked out over every match on the server,
  then paged — the whole list in that order, not each page sorted on its own.
- **Sorting and filtering by figures — 2026-12-24 (owner picked the Filters and Sort buttons; which orders and filters each
  list offers is a GUESS).** All worked out over every match, then paged, and each by the figure its card shows:
  - Sales: newest, oldest, **largest** (what the order is worth now, §4, so one mostly returned does not lead) and **owes
    most** (a draft and a cancelled order owe nothing).
  - Customers: newest, **owes most**, name; and a filter **owes money / settled**, off the same balance.
  - Products: oldest, newest, name (the Arabic one for an Arabic reader, products without one last), and **most in
    stock**, every batch added up. Somebody who may not see stock is refused that order, since it would tell them.
  - Ledger: newest, oldest, largest in pounds; and a date range on the day the money moved, or the day the row was
    written when none was entered. Both ends are included, in Cairo's days.
  - Payments and Purchase orders: newest, and **oldest**.
  - What a list opens on (Active products, partly paid sales) is said in words beside the count and is not counted as a
    filter. **Clear all** takes the search, the filters and the order away together (owner 2026-12-22: it did nothing
    after only the order had changed); **Clear** inside Filters keeps the search. An address with a value no list offers
    (`?stock=maybe`) filters nothing and says so.
- **Notifications:** the page lists every notification, a page at a time; it used to page the bell's 50 newest.
- **The Sales list filters by customer** (owner 2026-10-25): a searchable picker beside status and dates, every shop
  and **Walk-in** as its own choice; `?customer=<id>` (`walk-in` for the walk-in buyer) in the URL, sent as
  `customerId`. A `customerId` that cannot be an id is a 400 and one that is nobody a 404 — never an empty list
  that reads as "no orders". A shop's **New Order** button now opens `/sales?new=1&customer=<id>` (`?customer=`
  alone used to mean "open the form"): the form opens on that shop, and the list underneath shows that shop's
  orders (GUESS).
- **…and, for a customer with branches, by branch** (2026-10-26, §7): once such a customer is picked, a second
  picker lists its branches (an archived one marked, its orders still its) and **On the owner** for its orders on no
  branch; `?branch=<id>` (`none` for the owner) in the URL, sent as `branchId`. Picking another customer, or
  clearing it, drops the branch in the same change. The API takes `branchId` only beside a shop's `customerId`
  (`LIST_FILTER_INVALID` alone or with Walk-in), refuses another customer's branch (`BRANCH_NOT_THIS_CUSTOMER`, as
  the sale does) and one that does not exist (404). GUESS: "On the owner" is always offered, even when the owner has
  no such orders (it then lists none).
- **A list is read again on every visit** (2026-10-26): the page last seen shows at once and is replaced by the
  server's answer, rather than trusted for the office's usual minute — a change made on another screen (a payment
  reversed moves a sale's status) or by another partner shows on the second visit.
- **Still loaded whole, on purpose:** pickers (they list every choice), the CSV exports (every match of the filters
  showing, walked a page at a time), and screens that sum or rank everything they show (a shop's own orders and
  payments, Contracts, Settlements) — not lists that search or page.

### A default price: landed cost + 20%  — DECIDED 2026-10-18 (owner), details GUESSED

The owner: "The default of any product price — B2B and B2C — is landed cost + 20% of its landed cost. Landed 100 →
default price 120 EGP. So I don't have to enter the price manually on the product details page."

| Rule | What the code does | Status |
|---|---|---|
| The default | **landed cost × 1.20**, for B2B and for B2C, in EGP. The 20 is `DEFAULT_MARKUP_PCT`, once, in `apps/api/src/common/default-price.ts`. | **DECIDED** (owner) |
| A set price wins | A price the owner set on a channel is that channel's price; the default applies only to a channel with no open price row. Each channel on its own: B2B set and B2C default is normal. | **DECIDED** (owner) |
| Which landed cost | The **weighted average landed unit cost of the units on the shelf now** — `remainingQty` × `landedUnitCostEgp` over every batch with some left, divided by the units left (verified or not, as "stock on hand" counts them, §3). Nothing on the shelf → the landed cost of the **most recently received batch** (newest `createdAt`). Never received → **no default** (null, shown "—", as an unpriced product was before). | **GUESS** (owner was told and did not object) |
| Rounding | To the **nearest whole pound, half up**, on the price, not on the cost: worked as Σ(qty × cost) × 120 / (Σqty × 100), so an exact .5 is seen as .5 (11 at 50 and 1 at 55 → 60.5 → 61). | **GUESS** |
| Landed at nothing | A cost of 0 is a batch not yet costed, not free goods: when the cost the default would use is 0, there is **no default** rather than a price of 0 (CLAUDE.md §10). A zero-cost batch beside costed ones is averaged in like any other. | **GUESS** |
| It moves | A default is worked out whenever it is read, so it follows the shelf: sell the cheap batch and the default rises. Nothing is stored, and the price history shows only prices the owner set. | **GUESS** (follows from "default") |
| Switched-off products | Unchanged: an inactive product still on the shelf is priced as any other (set, else default). | Follows §3 2026-10-14 |

**Who reads it — one function.** `listPricesFor` / `listPriceOn` in `common/default-price.ts` answer every reader:
`GET /products` and `GET /products/:id` (as `listPrices: { B2B, B2C }`, each `{ amount, currency, source: 'SET' |
'DEFAULT', markupPct? }` or null; the raw `prices` rows stay for the history), the New Order popup and the samples
"They're buying" dialog (both prefill from the products list), the assistant's `find_products` (the same objects) and
`record_sale` (a line without a stated price takes it, marked `priceSource: 'default'` and "default price (landed cost
+ 20%) … confirm or give the price" in the preview), and the storefront's catalogue, product page and request.

**A default is never saved as typed.** A sale line starts from it, and what is saved is the line's price, as for any
list price; a typed price is never overwritten. **2026-10-21 (owner):** in the Products list a default price carries a small
"Default" tag on its own line, the full "Default (landed + 20%)" on hover, so every row is one line. The product page shows the default under whichever of the B2B and B2C fields
is empty (as its placeholder, with "Default (landed + 20%)"; the B2C field was missed until 2026-10-19) and Save stays
off until a price is typed — the default never becomes a set
price by itself. The products list shows the default with the same muted hint.

**The storefront.** It already listed products with no price, as unpriced, and refused a request for one
(`PRODUCT_NOT_PRICED`). It now follows the office: a product with a default shows that figure on its card, its page and
the request, and only a product with neither a set price nor a default is unpriced. A shop is shown **the figure only,
never that it is a default** — "landed + 20%" beside a price would hand any shop the landed cost. **GUESS**, the same
rule as the office.

Open: whether the markup should differ by channel (retail above trade) — the owner said one figure for both.

### What a product costs on average, on screen — DECIDED 2026-12-30 (owner)

The owner: "where do we show the average cost of a product in the admin ??", then to add it to the product page, beside
the price boxes, on the Website CMS cards and in the Products tab.

| Rule | What the code does | Status |
|---|---|---|
| The figure | The landed cost a default price marks up (the table above), before the 20%, to the piastre, half up: `averageCostOf` in `common/default-price.ts`, the same function. | **DECIDED** |
| Nothing on the shelf | The last batch's own cost, called "Last cost" and not "Average cost". Never received: "No cost yet". | **GUESS** |
| Beside a price | "You make N a piece" as the price is typed: price less that average. Nothing else is taken off (no ads, delivery or running costs). The below-cost warning stays its own, against the oldest batch (§4). | **DECIDED** (shown); **GUESS** (wording) |
| Who sees it | `averageCost` on `GET /products` and `/products/:id` goes to core partners and support only, as the stock does; `GET /website/products` is the core partners'. Never the store, the merchants' portal or an investor. | **DECIDED** |

The product page has six tiles now: two across on a phone, three from 768px.

### What is on the way, per product — DECIDED 2026-12-30 (owner)

The owner: on a product's card, "is there an order of this product on the way … the first order thats most likely to
arrive", and on the product's page "all the orders upcoming for that product". He picked one sentence on the cards and
one line per order on the page. One definition, `common/coming-orders.ts`, read by both lists and the page.

| Rule | What the code does | Status |
|---|---|---|
| What counts | Pieces ordered on a cycle that is not closed or cancelled, less what is in stock, lost or marked missing. A draft purchase is not an order. An order with only missing pieces left is not listed; missing ones are said beside the order. | **DECIDED** (missing and lost are not coming); **GUESS** (drafts, closed cycles) |
| Where they are | In China, on the way to the UAE, in the UAE, on the way to Egypt, or in Egypt and waiting to be counted in: the exact number that arrived. From the shipment's own records (§1). | **DECIDED** |
| With the forwarder | A lot handed over names no products. All of it handed over: "on the way to Egypt". Only a part, or a lot nobody counted: "in the UAE or going to Egypt". | **GUESS** |
| An order in parts | Each part is said with its own number and day; the card names the closest. | **GUESS** |
| Which is first | The closest to Egypt, then the older order. The card adds how many pieces follow it. | **DECIDED** |
| The day | The day the oldest of those pieces got there, the first in being the first out, and how many days ago. No arrival date is guessed. | **GUESS** |
| Who sees it | `coming` on `GET /products` and `/website/products`, `comingOrders` on `/products/:id`: core partners and support, as the average cost. Never the store, the merchants' portal or an investor. | **GUESS** |

### Units sold on a product page  — DECIDED 2026-10-26 (owner), details GUESSED, live 2026-10-26 (`d63070d`)

The owner: "in product page we need a card to display how many units were sold".

| Rule | What the code does | Status |
|---|---|---|
| The figure | **Units on realised sales — CONFIRMED, PARTIALLY_PAID, PAID — less units returned**, on a credit note or for cash. The same count as the Analytics top products' units: one definition, `netUnitsSold` / `SOLD_LINE_WHERE` / `REALISED_SALE_STATUSES` in `apps/api/src/common/units-sold.ts`, imported by both (CLAUDE.md §11). | **DECIDED** (owner, 2026-10-26) |
| Not sold | Drafts, cancelled orders, and samples still at a shop (status SAMPLES). Samples count once "They're buying" turns the order into a sale, and only the units the shop kept. A fully returned order (RETURNED) nets to nothing. | **DECIDED** (follows "what counts as sold everywhere else") |
| Price cuts | A price lowered after the sale changes what the units brought in, never how many there were. | **DECIDED** |
| Second line | "across N orders" — the realised orders that still hold at least one unit of the product; an order handed back in full drops out. Hidden at zero. | **GUESS** |
| Arabic label | "الوحدات المباعة", "في N طلب" with Arabic plural forms. | **GUESS** (wording) |
| Who sees it | Sent on `GET /products/:id` as `unitsSold` / `unitsSoldOrders` to the office only, as the stock is; an investor's read of the catalogue does not carry it. | **GUESS** |

The tile is the last of six (see above).

---


### A movement's customer and price  — 2026-11-06 (owner), details GUESSED, on `feature/movement-customer-price`, not merged

Owner: "in a product details page, in movement I want to see the customer name and the price". Opening a batch on the
product page (and on Inventory) lists its movements; each row now says who it went to or came back from, and the price
per unit. `GET /inventory/batches/:id/movements` resolves both (`customerName`, `walkIn`, `branchName`, `unitPrice`,
`priceKind` `'sale' | 'refund' | 'cost' | null`, `currency`) in the same three batched reads it already made for the
record numbers — one per kind of record, never one per row; the screen looks nothing up.

| Rule | What the code does | Status |
|---|---|---|
| Customer | SALE and a cancel's RELEASE: the order's customer. RETURN (and a damaged return's WRITE_OFF): the customer of the order it was made on. SAMPLE_OUT / SAMPLE_BACK: the shop holding the samples. The branch, if the order has one, small under the name. The shared walk-in record says "Walk-in", never its stored name. Receipts, transfers, adjustments: "—". | **DECIDED** (owner asked); RELEASE and WRITE_OFF carrying the customer is a **GUESS** |
| Sale price | The line's total ÷ its quantity — after a line discount, the same per-unit rule a return refunds at (`heldUnitPrice`, `common/held-price.ts`) — in the order's currency. As sold: a price lowered later is its own dated record and does not rewrite the sale row. The order-level discount is not spread over the lines. | **GUESS** (as sold, not as later adjusted; order discount left out) |
| Two lines, two prices | Two lines of the same product on one order at different prices: no price ("—"), never an average nobody charged. Only the lines that drew from this batch count, and only this batch's product — another product on the same order never lends its price. | **GUESS** |
| Refund price | `sale_return_items.unit_price` of the return's lines that went back to this batch, in the order's currency. | **DECIDED** |
| Receipt | The batch's landed unit cost in EGP, with a muted "cost" after it, so it is never read as a selling price. Today's landed cost: a leg recosted later shows the new figure. | **DECIDED** (owner's brief) |
| Samples, others | No charge, so "—". Never an invented price. | **DECIDED** |
| A record that is gone | A movement whose order or return no longer exists, or whose reference type names another kind of record, shows nothing — never a 500, never another record's customer. | **DECIDED** |
| Who sees it | Customers and selling/refund prices only for CORE_PARTNER and ADMIN_SUPPORT, who read Sales. A temporary investor's read of their cycle's batch keeps the record numbers and the landed cost (already on the batch), with customer and price null. | **GUESS** |

Desktop: the movements are the shared table (Movement, Customer, Price, Record, Date); a phone: a card per movement,
the customer and price on its second line.

---

### Goods damaged in storage — DECIDED 2026-11-28 (owner: "a damaged product or two from cycle CYC-2026-0001"), on `feature/mark-damaged`, not merged, details GUESSED where marked (decided by the assistant 2026-11-28; owner can change)

A unit that breaks on the shelf is written off: it leaves the batch's stock, and what it cost — the batch's landed unit
cost — is a loss of the cycle that batch belongs to. **No money moves** (the cash left when the goods were bought), so
no ledger row is written (§9). The loss is read through the one write-off definition every profit figure uses
(`cycleWriteOffsEgp`, `common/cycle-losses.ts`, CLAUDE.md §11) — see §8.

| Question | Rule | Status |
|---|---|---|
| Where | The cycle page's Inventory card: **Mark damaged** on each batch row with units on the shelf. A **Damaged in storage** list below it shows each damage (day, product × units, loss, who, note) with **Undo**. `POST /inventory/batches/:id/damages`, `POST /inventory/damages/:id/undo`, `GET /cycles/:id/damages`. A remainder's Stock tab has the same button beside each product and the same list (2026-12-27: the owner found it missing there); a product lying in two batches offers the first with units, then the next. | GUESS (placement) |
| Who | Core partners only (`RolesGuard`); anyone else `ROLE_NOT_ALLOWED`. An investor reads his own cycles' list. | GUESS |
| How many | Whole units, more than zero: 0 or negative `STOCK_DAMAGE_QTY_NOT_POSITIVE`, 1.5 `STOCK_DAMAGE_QTY_NOT_WHOLE`. | GUESS (whole units) |
| From what | What is on the batch's shelf (sellable) less what is held for a shop's storefront request right now — a hold is a promise, as Move leftovers reads it. Sold units, samples out at a shop and damaged returns are not on the shelf. More: `STOCK_DAMAGE_MORE_THAN_ON_SHELF` (`available`, `requested`). A broken sample goes through the samples order's **Write off** (§4). A draft order holds nothing, so it never refuses a damage — confirming it later may be refused for stock (`INSUFFICIENT_STOCK`). Two marks at once cannot take the same units (a guarded update under the cycle's lock). | GUESS (holds count; samples apart) |
| The day | "Found on": today by default, not in the future (`DATE_IN_FUTURE`, label `STOCK_DAMAGED`), not before the batch was received (`STOCK_DAMAGE_BEFORE_RECEIVED`). Analytics puts the loss on that day. | GUESS |
| Note | Optional when marking; an undo needs a reason (`STOCK_DAMAGE_REASON_REQUIRED`), like every undo. At most 500 characters. | GUESS |
| The cost | Units × the batch's landed unit cost, to the piastre, half up — never re-pricing the batch or anything sold from it. When the damage takes the **last units of its order line** (every batch of the line empty, nothing of it moved to another cycle) it takes the rounding residual, as the last receipt or loss does (§2), so the line's sold cost + damages = what it cost. | GUESS (the residual) |
| Records | A `stock_damages` row (migration `20261128100000_stock_damages`, additive) and a `WRITE_OFF` movement of −N on the batch (reference `STOCK_DAMAGE`). In the batch's movements it reads **Damaged in storage**, no customer, the landed cost as "cost". | GUESS (reuse `WRITE_OFF`) |
| Undo | Puts the units back on the same batch (an `ADJUSTMENT` +N, reads **Damage undone**) and the loss off the cycle. The row is kept, marked undone with who, when and why; an undone damage counts in no profit figure and in no period. A second undo: `STOCK_DAMAGE_ALREADY_UNDONE` (two at once put the units back once). Allowed even after the rest of the batch sold — it only adds stock. | GUESS |
| A settled cycle | Refused (marking and undoing) once the settlement is approved or paid, or the cycle is in Settlement or Closed (`CYCLE_SETTLING`), or cancelled (`CYCLE_CLOSED`). Reversing the settlement opens it again. A **draft** settlement does not refuse it: the draft goes stale and is refused at approval (`SETTLEMENT_STALE_WRITE_OFFS`) until calculated again. | GUESS |
| Stock moved in | A damage on a batch moved in from another cycle is the receiving cycle's loss (it funded those units). Any damage on it — even one undone — makes that transfer permanent (`TRANSFER_UNITS_SOLD`). | GUESS |
| Leg cost | While a damage stands, the cycle's leg cost cannot be recalculated (`LEG_COST_LOCKED_DAMAGED`), as with a loss (§2). | GUESS |
| Low stock | A damage that takes a product under its minimum raises the same low-stock alert a sale does. No refund can be recorded against a damage. | GUESS |
| Where the goods are | Damaged units are counted inside **Lost** ("N damaged in storage" under it), never as sold; the places still add up to what was ordered. | GUESS |
| Data checks | `scripts/check-data.sh` 12.96–12.991: a damage dated forward; a line or batch with more damaged than received; an undone damage with no movement putting its units back; a damage with no write-off movement. | — |
| Button | **Mark damaged** shows only on a batch the server would take a damage from, and the dialog's most is that number: `GET /cycles/:id/damages` returns `damageable` per batch, worked out by `damageableOn` — the rule `mark` checks (verified, sellable less live holds; 0 while the cycle is locked). The page no longer counts the shelf itself (it ignored checks and holds, so the button showed on an unverified or fully held batch). Fixed 2026-11-29 on `fix/stock-race-and-damage-button`. | DECIDED 2026-11-29 (owner: "fix both") |

### Stock never goes below zero — DECIDED 2026-11-29 (owner: "fix both"), on `fix/stock-race-and-damage-button`, not merged

A batch can never hold less than nothing, and never have more promised than is on it. Found by a review of Mark
damaged: confirming a sale read the shelf and then took the units with a plain decrement, without a lock, so two sales
at once, or a sale and a damage, could both take the same last units and leave the batch negative; a shop's storefront
request held stock the same way, so holds could exceed the shelf.

| Question | Rule | Status |
|---|---|---|
| Who | Every writer that lowers a batch's sellable / in-the-room counts or holds units: confirming a sale (and create-and-confirm, walk-in, paid), samples left at a shop, "They're buying" on samples, Move leftovers, Mark damaged, a shop's request. | DECIDED |
| How | Each locks the batch rows it may touch first (`SELECT … FOR UPDATE`, ascending id, one pass, after any cycle lock), reads the shelf and live holds after the lock, and takes units only through `takeFromBatch` — a guarded update that matches only while the batch still has them (`common/batch-stock.ts`, one definition). Every other write to a batch row locks first the same way, so writers queue instead of deadlocking: a cancel, a return, samples coming back (part or all), undoing a damage, undoing a move (both sides), and a leg's cost corrected after arrival (every batch it re-costs). Should Postgres still give up on a transaction for a deadlock or a serialization failure anywhere, the person gets `WRITE_CONFLICT_RETRY` (409, nothing saved, try again), never a 500. | DECIDED (mechanism the assistant's) |
| The loser | The second of two writers racing for the same units gets that writer's own coded refusal: a sale `INSUFFICIENT_STOCK` (or `NOT_ENOUGH_STOCK` when its own check ran after the winner), a damage `STOCK_DAMAGE_MORE_THAN_ON_SHELF`, a move `TRANSFER_MORE_THAN_ON_SHELF`, a shop's request `NOT_ENOUGH_STOCK`. Never a 500, never a negative batch. | DECIDED |
| Held units | Confirming a sale draws around units held for a shop's live request, as Move leftovers and Mark damaged already did — a draft saved before the hold cannot confirm the held units (`INSUFFICIENT_STOCK`). Approving a request releases its own holds first, so its sale is unaffected. One rule for "free on a batch": `freeOnBatch` (verified, sellable less live holds), which `damageableOn` and `movableOn` read. The below-cost warning (§4) costs the same free units confirming would draw; when it costs a shop's request for approval (`orderRequestId`), that request's own holds count as free, since approving releases them. | GUESS (the assistant, 2026-11-29: creating a sale already refused held units; confirming a draft did not; owner can change) |
| The database | CHECK constraints: `saleable_qty`, `remaining_qty`, `reserved_qty`, `received_qty` ≥ 0 on `inventory_batches` (migration `20261129100000_stock_never_negative`); a hold's `qty` > 0 was already there (`20260830170725_customer_storefront`). Production checked read-only first: 14 batches, none negative, no holds. | DECIDED |
| Recurrence | `batch-stock.spec.ts` fails if any shipped file but `common/batch-stock.ts` decrements `saleableQty`/`remainingQty`, writes a hold without locking first, or writes a batch row (update, delete, take) in a function that has not locked the batches before it — or, for a helper, whose every caller has not; `stock-race.db.spec.ts` races two confirms, a sale and a damage, a hold and a damage, two holds, a hold and a confirm, a two-product sale and its leg's re-cost, a sale and a move undone, a sale and samples coming back. A shop's request number reads only this year's `REQ-YYYY-` numbers under a lock on the series (two shops at once, or a number of another shape, took a number already used). `scripts/check-data.sh` 7.3: live holds exceeding what is sellable. | — |

### The Products tab's Status and Stock dropdowns — DECIDED 2026-12-01 (owner: "also a filter with in stock or out of stock"; "active and inactive and all needs to be in their own dropdown like the categories dropdown")

On `fix/products-status-stock-dropdowns`, PR to `dev`, not merged. The Products tab's toolbar is search, then three dropdowns of the one shared Select: **Category**, **Status** (Active — the default — / Inactive / All; `?status=`, as before) and **Stock** (All stock — the default — / In stock / Out of stock; `?stock=in|out`, none for all).

| Question | Rule | Status |
|---|---|---|
| In stock | A product whose units on the shelf are above 0 — the figure the list's In stock column shows, the sum of its batches' `remainingQty` (`stockOnHand`). Out of stock is 0, which includes a product never received. Not "above its minimum": a product at or under its minimum is low, not out. | DECIDED (the figure reused, never a second one) |
| Where it lives | `productListWhere`, the one `where` the table, its count and the cards above it read — so the cards follow the Stock filter as they follow the others, and paging and totals stay right. A batch is never negative (CHECK `inventory_batches_remaining_qty_not_negative`), so "some batch above 0" is the same set as "sum above 0". | DECIDED |
| A bad value | Any `stock` other than `in` or `out` is a 400 `LIST_FILTER_INVALID` naming the field, as `status` is — never a 500. Empty is no filter. | DECIDED |
| Not "Available to sell" | Products' In stock / Out of stock means units on the shelf (`remainingQty`), which is deliberately different from Inventory's "Available to sell" (units a sale can draw, after holds). | DECIDED |
| Inactive products | The filter does not look at status: Out of stock with Status Active lists the active products with nothing on the shelf; with All, the switched-off ones too. | DECIDED |

---

### Inventory filters — DECIDED 2026-12-01 (owner: "in inventory tab there are no filters at all, need to filter by category, samples, available, low etc"), on `feature/inventory-filters`, not merged, definitions GUESSED where marked

The Inventory tab's search gains three pickers beside it, in the same toolbar every list uses. Each is a URL parameter, sent to the API and applied in the query (§3, lists), so the page count and the total follow the filter, and a refresh or shared link shows the same rows. "All" is a picker left empty.

| Filter | Values (URL) | Rule | Status |
|---|---|---|---|
| Category | `?category=<id>` (sent as `categoryId`) | The products of that category. Together with the search, never instead of it. A category with nothing in stock is an empty list. | DECIDED |
| Stock | `?stock=available` ("Available to sell") | Units a sale can draw: `availableByProduct` (`common/available-stock.ts`, the one definition the catalogue and `sales.create` use) is above zero — verified batches' sellable units less units held by live reservations. | DECIDED (owner: "available"); definition GUESS (units a sale can draw, not the shelf count) |
| Stock | `?stock=low` | The one low-stock rule (`common/low-stock.ts`, §3): active, a minimum set, the shelf total below it. The dashboard's Low stock tile opens this same filter. An inactive product, or one with no minimum, is never low. | DECIDED (owner: "low"; the rule was already decided 2026-10-10) |
| Stock | `?stock=out` ("None available to sell") | Nothing a sale can draw: `availableByProduct` is zero — including a product whose shelf units are all held by a live reservation. | GUESS (the owner named available and low; this option is the assistant's addition and its definition) |
| Samples | `?samples=with` | Products with units out at shops as samples now: "At shops" above zero, counted from the open samples orders — the same draws as the Samples column and the settlement gate, never a second count. | DECIDED (owner: "samples"); the single value "with samples at shops" is a GUESS |
| Combined | any of the above together | All must hold: Category and Stock and Samples and the search. | DECIDED |
| A value in the address the list does not offer | e.g. `?stock=maybe`, `?samples=x`, a category that is not an id | The page shows the default and sends no parameter. | DECIDED |
| A value sent to the API that the list does not offer | e.g. `?stock=plenty`, `?samples=none` | `400 LIST_FILTER_INVALID`; a category id that is not an id, `400 VALIDATION_FAILED`. Never a 500. | DECIDED |

**Where it is filtered.** Category is in the query (`where.product`). Stock and samples are decided in the service after the matching batches are loaded and grouped by product — low, available and at-shops are sums over a product's batches, which a `where` cannot express — and the count and page are taken from the products that pass.

**Two "out of stock"s, deliberately different.** The Products tab's In stock / Out of stock means units **on the shelf**; this tab's Available to sell / None available to sell means units **a sale can draw** (shelf less live holds). A product with its whole shelf held for a shop's request is In stock on Products and None available to sell here. The labels differ so they are not read as the same thing.

Open: the owner's "etc" may mean more filters (batch verification, cycle, supplier) — none built until named.

---

### Product primary (main) photo & card grid — DECIDED 2026-12-17 (owner, on `v2`)

- **Multiple photos & Main photo:** A product can hold multiple uploaded photos (`file_assets` with `variant = ORIGINAL` + resized WebP derivatives). One photo is marked `isPrimary = true` (the **Main** photo).
  - Uploading a product's first photo automatically marks it `isPrimary = true`.
  - A core partner can switch the main photo from the Product Details gallery (`PUT /api/v1/files/:id/primary`), which clears `isPrimary` on the product's other photos and sets it on the chosen original in one transaction.
  - Deleting the main photo automatically promotes the oldest remaining original photo of that product to `isPrimary = true`.
- **Product cards & Categories cards:** Both Products and Categories render as 3-column S&F Apex card grids paginated at **9 cards per page** (Categories paginated by top-level root categories via `?roots=true` with subcategories nested inside their parent card). Clicking anywhere on a Product Card navigates to `/products/[id]`; cards with no photo show a read-only default empty-state placeholder (uploading and choosing Main happen on the Product Details page).
