> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Written 2026-12-17.

## 24. The public shop (B2C)

Riders across Egypt buy S&F's products on the public site (`apps/site`), at the **B2C (retail) price**, and the order
becomes a real sale in the office. The plan, with every question asked, is `docs/specs/2026-12-17-b2c-shop-plan.md`;
the contract both sides import is `packages/shared/src/shop.ts`. Built on branch `shop/backend` (2026-12-17), not merged.

**DECIDED** below is the owner's word (2026-12-17: "this website is a b2c shop"; "pay through instapay … we get a
notification in dashboard then we can approve that money is received and changed status so the client gets whatsapp
message or email"; "and a cash on delivery of course"; and "go" — every GUESS in the plan stands). Everything else is
**GUESS**: the agent's pick, standing until the owner says otherwise.

### Finding products

- The homepage has one search field, in the desktop header or above the mobile hero. After 300 ms without typing, the shop asks the server for up to six matches. Enter runs the search immediately. The page stays in place.
- Each dropdown row shows the saved photo or “No photo”, the product name and retail price. Tap or click a row to open its details. Keyboard users can move through rows with the arrow keys and press Enter to open a product. Escape or a click outside closes the dropdown.
- The server matches English names, Arabic names and SKUs. It applies the same listing rules as the catalogue and handles filtering, sorting and pagination.
- On catalogue and category pages, typing updates the grid and returns to page one while keeping the chosen category and sort. The compact sort menu offers featured, newest, lowest price first and highest price first.

- **DECIDED 2026-12-24** (owner, on the audit's list: "do them"): in the shop's own order (featured), what can be bought
  comes before what is sold out, even before a starred product. A sort the buyer picks (price, newest) is left alone.
- **DECIDED 2026-12-24** ("Similar products on the product page: need"): under a product, up to four others that can be
  ordered now, its own category first, then the rest of the shop. Never a sold-out one; none to show, no heading.

### Home banners

- Up to eight, set by a core partner in Website CMS. Each opens a product or a category, with its own picture and titles.
- **DECIDED 2026-12-24** (owner: "i can delete banner manually and make as much banners as i need"): the partner manages
  banners. The shop never marks or hides one because its product sold out.
- A banner whose product is not listed is hidden. **DECIDED 2026-12-22** (owner: "push the 4 banners that we had"): a
  category's banner always shows; while the category lists nothing it opens all products, and its own page once it does.
- **Categories — DECIDED 2026-12-22** (owner: "I need to control what category shows in store, and also automatically show
  the category of a published product"). A category appears by itself once one of its products is listed (active,
  published, with a price) and leaves with the last one. Website CMS → Products has a switch per category, on by
  default; off keeps it out of the shop's categories, its page and the sitemap. **GUESS:** its products stay on sale,
  without naming the category. A published product with no price says so on its card.

### Product details and preview

- Core partners edit bilingual summaries, full descriptions, features, ordered specifications, compatibility, installation and box contents. The readiness checklist guides editing and does not control publication.
- The first three saved specifications are highlights. The full table uses the saved order. Omit unverified specifications and hide empty sections. Existing products retain their descriptions. Missing Arabic details fall back to English.
- The product page shows every picture in the office's order (it stopped at 12, silently, until 2026-12-23). The small ones sit in one row that slides once there are more than 4 on a phone or 6 on a computer, with a line and a count under it ("3 / 20"); a swipe on the big picture goes to the next or the one before, following the language's direction, and a computer has two arrows (owner: "lets see it as slide"). The first is the product photo on the stage. Every later one is shown large and uncropped, because detail pictures carry words: edge to edge and square on a phone, a framed card in a slightly shorter stage on a computer (owner 2026-12-23). Detail pictures are our own: our photo, facts already on the page, Arabic and English together (2026-12-23).
- Store preview uses the same product layout as the shop. Draft text stays in the browser until Save. Gallery changes take effect immediately. Preview cannot add to cart or start checkout. The normal listing and ordering rules still apply.

### Mobile catalogue and order tracking

- **DECIDED 2026-12-23** (owner: "store default should be dark"): the shop opens dark, whatever the phone or computer is
  set to. A buyer who picks white with the switch keeps white. It opened white from 2026-12-22 until then. The admin
  still opens white.

- On screens below 900 px the Shop tab shows the current category, search, a scrollable category list, the server’s result count and the sort menu. Clearing a search keeps the selected category. Shoppers can return to all products from an empty category or cart.
- The Orders tab asks for the order number and the phone used at checkout. Following an order link supplies the number. The same tab can reuse a previously verified phone for that order during the session.
- **The last orders are kept on the device (2026-12-24; the owner approved the fix, the details are GUESS).** Paying by
  InstaPay means leaving the page, and a guest who closed it had lost the number. The browser now keeps the last 3
  orders placed on it for 30 days: the number and the date only, never the phone, name or address. Track lists them
  ("Your last order SF-…, Continue") and the empty cart offers the last one. Opening one still asks for the phone when
  the tab does not know it. GUESS: signing out forgets them, so the next person on a shared device is not shown them;
  an order opened from Track but placed elsewhere is not added.
- Browser storage that is blocked, full or holds rubbish never stops a page or an order: what cannot be stored is kept
  until the page is closed.
- The receipt separates order placement from payment or confirmation. A cash order starts with “Order received” while the team confirms it by phone. InstaPay buyers see the transfer details and deadline until proof is submitted. The receipt shows the current status, total, next steps and newest history entry first. Final orders no longer offer a status refresh.

### Reaching the shop, and its pages

- **DECIDED 2026-12-24** ("we need to add Phone, email to the store"; "Links to their social pages: ok … dynamic from
  admin panel"): Website CMS → Site settings holds WhatsApp, a phone number, an email, and a link each for Facebook,
  Instagram, TikTok and YouTube. The footer shows those that are set, and nothing for an empty one; WhatsApp, phone and
  email also stand under every information page. A link must be a page on that network (`SOCIAL_LINK_INVALID`), the email
  a complete address (`CONTACT_EMAIL_INVALID`).
- **DECIDED 2026-12-24:** About, Delivery & returns, Terms and Privacy have full texts in both languages, seeded and
  edited in the CMS. In a page, an empty line parts blocks, a short first line over more lines is a heading, and lines
  starting with "-" are a list.
- **Delivery time — DECIDED 2026-12-24** ("1 to 3 days in Cairo, 3 to 7 elsewhere"): `SHOP_DELIVERY_DAYS`, shown beside
  the price, beside each governorate's fee and at checkout. "Cairo" is the governorate; Giza counts as elsewhere (GUESS).
  The days count from the order's confirmation (GUESS).
- **Free delivery — DECIDED 2026-12-24:** from 4,000 EGP of goods.
- **Returns — DECIDED 2026-12-24** ("the customer pays delivery, if faulty he dont pay delivery"): the buyer pays to send
  an item back; if it is faulty we pay. GUESS, for the owner to check: 14 days from delivery, unused and complete; a wrong
  or damaged item counts as our fault too; 30 days for something that stops working; money back by InstaPay within 7 days
  of getting it back; the first delivery fee is refunded only when the mistake was ours. Not checked by a lawyer.

### What can be bought

- **DECIDED:** a product is on the shop when it is **active**, **published** on the website, and has a **price**: the
  retail (B2C) price the office set, else its default price, landed cost + 20% (§3). **Owner 2026-12-23**, replacing the
  guess that a default was not a shop price: "for each product there is one right ? it should be like that too". A
  product never received has no landed cost, so no default, and is not listed; nor is one whose retail price is set at 0.
  One definition (`shopPrices` in `modules/shop/shop-catalogue.service.ts`): the catalogue lists by it and checkout
  refuses by it (`PRODUCT_UNAVAILABLE`, never a 500). The shop never says a price is a default: "landed + 20%" would hand
  the public the landed cost.
- A default follows the landed cost of what is on the shelf, so it can move when stock arrives or sells. Setting a retail
  price fixes it.
- **DECIDED:** the price charged is the server's price, by the same rule, at the moment the order is placed. The cart's
  price is never read. Each line keeps the price it was placed at; a price changed afterwards does not change the order.
- **The buyer pays the total they saw, or is asked again (2026-12-24; the owner approved the fix, the details are GUESS).**
  Checkout sends the total it showed, delivery included (`seenTotalEgp`). When the server's own total differs, up or
  down, by any amount, nothing is written and the order is refused `PRICE_CHANGED` with the new goods, fee and total.
  The page shows those figures, says what each was and is now, and the button becomes "Accept and place order"; only that
  press orders, with the same key. It is never the price charged, only a check. An order already placed comes back for
  its key whatever the prices are now.
  - GUESS: the price is checked before the stock and the cash limit, so a new price is never hidden behind another
    refusal. If the new total passes the cash limit, the page says that too, before they accept.
  - GUESS: a page opened before this existed sends no total and is charged the price of the moment, as before.
- **DECIDED:** the stock shown is a band — In stock / Only a few left / Out of stock — never a count. Worked out from what
  can be sold now (verified batches less every live hold, a shop order's included), with the website's band rule
  (low at the product's minimum, else 5).
- GUESS: at most 10 of one product and 20 lines per order (`SHOP_MAX_QTY_PER_LINE`, `SHOP_MAX_LINES`); two lines of
  the same product count together (`SHOP_QTY_LIMIT`).
- **DECIDED:** no discounts and no coupons in the first version. Quantity is a whole number ≥ 1; an order totals more
  than zero (database checks: line = price × qty, total = goods + fee, goods > 0).
- **Addresses (slugs).** Products and categories have a unique URL slug made from the English name when they are
  created (a database trigger, so every way a product is made gets one), backfilled for existing ones, editable on
  `PUT /website/products/:id` (`SLUG_INVALID`, `SLUG_TAKEN`). GUESS: renaming a product keeps its slug, so a shared link
  never breaks; a clash takes `-2`, `-3`.

### Placing an order

- **DECIDED:** InstaPay or cash on delivery, chosen at checkout; no payment gateway. The method cannot be changed once
  placed (GUESS: no office switch in the first version either — cancel and re-order).
- One transaction: the products' batches are locked (as a sale locks them), availability is read after the lock, every
  line priced from the server, the delivery fee added, the units **held** (`inventory_reservations` with
  `shop_order_id`, FIFO like a sale), the order written. Two checkouts racing for the last unit queue on the lock; the
  second is refused `NOT_ENOUGH_STOCK` (no count in it).
- **Idempotent (DECIDED):** the checkout page makes one key; placing again with it returns the same order (200), never a
  second — the unique index settles two that arrive together. GUESS: a key answers only to the phone that placed it;
  another phone gets `IDEMPOTENCY_KEY_REUSED`, never the first buyer's address.
- Refused: a total that is not the one the buyer saw (`PRICE_CHANGED`, above); shop closed (`SHOP_CLOSED`); maintenance on (`MAINTENANCE`); cash on delivery switched off (`COD_DISABLED`); InstaPay
  with no address set (`INSTAPAY_UNAVAILABLE`); a governorate not delivered to (`GOVERNORATE_NOT_DELIVERED`); cash on
  delivery above the cap (`COD_LIMIT`, on the total with the fee); a phone that is not an Egyptian mobile
  (`PHONE_INVALID`: 010/011/012/015 + 8 digits, `+20`/`0020` and spaces accepted).
- **English digits only (DECIDED 2026-12-24, owner: "no only english").** A phone or an order number is written in
  English digits (0-9). Arabic (٠-٩) and Persian (۰-۹) digits are never accepted or converted, by the page or the
  server. Typed or pasted, they leave the field as it was, and the field says at once to write the number in English
  digits, until its value changes. This holds at checkout and on the two tracking fields. GUESS: the sentence does not
  stop an order when the field already holds a good number.
- **Delivery fee (GUESS):** per governorate, set in the CMS; seeded at Cairo/Giza 75 and every other governorate 100 —
  OPEN until the owner says who delivers and for how much. Free when the goods reach `freeDeliveryFromEgp` (4,000 since
  2026-12-24).
- **Order number:** `SF-` and seven random digits — readable, not a sequence. **DECIDED:** reading an order needs its
  number **and** the phone; either wrong is the same 404.
  GUESS 2026-12-24: the seven digits alone, or `SF3432333` without the dash, are read as `SF-3432333`; still only with the phone.
- **Status:** InstaPay → *Awaiting payment*; cash → *Awaiting confirmation*.

### The hold

- **DECIDED 2026-12-17 (owner: "dont tell the user that a product is booked for him"):** the hold is internal. The
  buyer is never told items are held, reserved or booked for them — the site shows only a deadline to pay (InstaPay) or
  that we will call to confirm (COD), and an expired order reads as cancelled for not being paid or confirmed in time.

- **DECIDED (owner 2026-12-17: "hold should be 20 mins only"):** an order holds its units for **20 minutes** from
  placing (`SHOP_HOLD_MINUTES`; it replaces the plan's 24 hours).
- **InstaPay:** no proof within the 20 minutes → the order is **Expired** and the units go back on sale; the buyer is
  told. The site shows the time to pay as a countdown (mm:ss), the checkout note and the product page say minutes.
- **Cash on delivery (GUESS 2026-12-17):** a 20-minute expiry would cancel every cash order the office does not call
  within 20 minutes — every one placed at night. So a cash order is **not** expired by the clock: when its hold
  lapses the units go back on sale, but the order stays *Awaiting confirmation*. **Confirm** then takes the stock again
  at that moment, like any sale, and is refused `NOT_ENOUGH_STOCK` if it sold meanwhile — the office tells the buyer
  and cancels. The office list and detail say "stock no longer held — confirming re-checks it"; the buyer is shown no
  deadline for a cash order (only that we will call).
- The deadline is the rule, not the job: a hold past its time is not counted against stock even before anything marks
  it. The job marks it — an InstaPay order Expired, a cash order's units released — every 5 minutes on the
  server (`GET /jobs/sweep-holds` runs it by hand); and lazily
  whenever an order is read, a proof is sent, the office list is opened, or an order is placed.
- GUESS: once a proof is sent the hold stops running while the office checks. "Payment not found" restarts it for
  another 20 minutes from the rejection.
- An expired or cancelled order holds nothing. An expired order cannot be approved, confirmed, cancelled or paid
  (`SHOP_ORDER_EXPIRED`).

### InstaPay: proof and approval

- The order page shows the total, S&F's InstaPay address and name, and the order number to write in the transfer.
- **Proof (GUESS: screenshot required, reference optional):** an image (JPEG, PNG, WebP, HEIC) or a PDF, at most 5 MB,
  recognised by its first bytes, not its name (`PROOF_TYPE`, `PROOF_TOO_LARGE`, `PROOF_EMPTY`). Only with the
  right number and phone, and only while *Awaiting payment* (`ORDER_NOT_AWAITING_PAYMENT`; an expired one `SHOP_ORDER_EXPIRED`). Stored privately;
  only core partners read it, through the office API. A second proof is a second file — nothing is replaced. The order
  becomes *Payment sent — checking* (`PAYMENT_SUBMITTED`).
- **DECIDED:** a partner checks the money really arrived — the screenshot alone is never proof.
  - **Payment received:** the order becomes a **sale** for a B2C customer (the one with that phone, else a new one,
    verified), on the held units, through `SalesService` like any sale — and a payment of the goods, method
    `INSTAPAY`, dated today in Cairo, so it reads **Paid** and counts in the dashboard like any other. Only once: a
    second click or a second partner gets `STALE_VERSION` or `SHOP_ORDER_WRONG_STATUS`.
  - **Payment not found:** with a reason; back to *Awaiting payment*; the buyer is told and may send proof again.
- **The delivery fee (GUESS):** the sale is the goods. The fee is recorded beside it as **other income**
  (`other_income`, §9) — it raises net profit, is not Revenue — and the courier's bill is an expense
  (`transport_delivery`) when paid. Payment received therefore records exactly the order total: the sale's payment for
  the goods plus one ledger row for the fee (none when delivery was free).

### Cash on delivery

- GUESS: confirmed by phone. *Awaiting confirmation* → a partner calls → **Confirm** makes the sale (unpaid, on the held
  units, or on the shelf again if its 20-minute hold lapsed — see the hold) → *Confirmed*. Nothing is prepared before
  that call.
- **Delivered — cash received:** records a **cash** payment of the sale's goods, plus the fee as other income — exactly
  the order total, once. GUESS: "received" means the courier has the cash; when the courier pays S&F is not tracked
  in the first version. Refused (`SHOP_SALE_ALREADY_PAID`) if money was already recorded on the sale by hand.
- **Refused at the door → Returned:** the sale is returned through the existing sale return (credit note: it owes
  nothing), the units go back to the batches they left, and **no money** is recorded. OPEN (GUESS no): does the buyer
  owe the delivery fee? Nothing is charged.
- GUESS: the CMS can cap cash orders (`codMaxTotalEgp`, off until set).

### Shipping, delivery, cancelling

- **DECIDED:** nothing ships before it is ready: InstaPay only once *Paid*, cash only once *Confirmed*
  (`SHOP_ORDER_WRONG_STATUS`). Shipped → Delivered.
- **Cancel** (with a reason) from any status before shipping. GUESS: a shipped order is not cancelled — it ends
  Delivered or (cash) Returned; a return after delivery is the existing sale return. Before a sale exists the hold is
  released. A confirmed cash order's sale is cancelled (units back, it owes nothing).
- **Cancel after payment is a refund (DECIDED):** the partner sends the money back by InstaPay, then cancels with
  `refunded: true`; without it the cancel is refused (`REFUND_REQUIRED`). The refund is recorded as the existing
  return, refunded in cash (the goods' revenue and cash go back out), and the fee's income is undone by a reversal row
  — so the sale never shows paid money that was sent back. GUESS: cancelling while a proof is being checked
  (`PAYMENT_SUBMITTED`) records no refund — no money was recorded received; if some did arrive the partner sends it back.
- Every office action names the version it saw (`STALE_VERSION` otherwise), is core-partner only, and is audited
  (`SHOP_<ACTION>` on `ShopOrder`). Each status change is written into the order's history (who, when, why).
- **Returns after delivery:** the rules are under "Reaching the shop, and its pages"; recorded as the existing sale return.

### Telling the buyer and the office

- **Office (§10):** every active core partner gets `SHOP_ORDER_PLACED` and `SHOP_PAYMENT_PROOF_SENT` (the one that needs
  action), in the bell and pushed, after the commit; a failure is logged and never fails the order.
- **Buyer (decided 2026-12-20)** — one email per status change for orders with an email address, in the order's language (Arabic or English, from checkout):
  placed (with the InstaPay details), proof received, paid, payment not found (with the reason), confirmed, shipped,
  delivered, returned, cancelled (with the reason), expired.
  - **Google and Apple** are the storefront sign-in options. Signed-in checkout requires a valid order email and prefills the verified provider address when available. Guest checkout keeps email optional. Only the signed-in identity links orders to an account.
  - **A signed-in buyer's details come back** at checkout from their last order placed while signed in: name, phone, governorate,
    city, address, delivery notes, email and, since 2026-12-23, the map pin. All can be changed. The pin comes back
    unconfirmed: the buyer confirms or removes it before ordering, so an old location is never sent unseen. A guest
    order is never linked to an account by its phone or email, so its details do not come back.
  - **Email** goes to the address saved at checkout through Resend's HTTP API when `SHOP_EMAIL_API_KEY` and `SHOP_EMAIL_FROM`
    are set (it needs the shop's domain); otherwise skipped and logged. An email failure never fails the action.
    Each update includes Night Ride HTML and plain text in the checkout language. The order button uses
    `STORE_ORIGIN` (HTTPS or local development) and the order number alone. If the origin is missing
    or invalid the button is omitted. The buyer still needs their phone number to look up the order.
  - **WhatsApp:** every office action returns the message already written and a `https://wa.me/20…` link to the buyer;
    the partner presses send. WhatsApp login and automatic WhatsApp updates are out of scope.
  - The order page always shows the live status (number + phone).

### Office catalog and order filters (2026-12-21)

- The Website CMS Products tab lets core partners change publication, featured placement and the shop address independently. Its cover uses the primary upload's card image, then the original, with the first gallery photo as a fallback when there is no upload. Missing images show the empty state. Publishing a product does not open the store or checkout.
- `GET /shop/orders` applies search, payment method (`COD` or `INSTAPAY`) and the date the order was placed. The periods `today`, `yesterday` and `week` use Cairo calendar days. Last 7 days includes today and the six preceding days.
- The four counts in `meta.counts` cover all matching orders across pages before applying status. Payments to check counts submitted proofs, Calls to confirm counts cash orders awaiting confirmation, and To ship combines paid and confirmed orders. Status narrows the rows, pagination total and needs-action count. Clearing one filter preserves the others. Changing filters returns to page one.
- Today's online sales is a separate shop-wide figure and stays unchanged when the list is filtered.

### Today's online sales (office heading)

- **GUESS 2026-12-17:** `GET /shop/orders/summary` (core partners) answers `todaySalesEgp` and `todaySalesCount`: the
  shop orders that **became a sale today** — payment received (`PAID`) or cash confirmed (`CONFIRMED`), the day read
  in Cairo — and are still a sale: not cancelled, not refused at the door (`RETURNED`), and their sale not cancelled or
  wholly returned since. The figure is the **goods only** (the order's subtotal): the card says "sales", the sale is the
  goods, and the delivery fee is other income booked beside it, not revenue. A partial return after delivery does not
  lower it.

### What the public API never says

Cost, landed cost, batches, cycles, suppliers, a stock count, office notes beyond the reason given to the buyer, a
proof file, or another buyer's order. A refusal about stock names the product, never how many are left.

### Spam

- GUESS: writes (`POST /public/shop/orders`, the proof upload) are capped per address — 10 every 10 minutes; reads of
  an order 60 (`TOO_MANY_REQUESTS`). A `PRICE_CHANGED` refusal is not counted, because our price moved and not the buyer
  (GUESS 2026-12-24: at most 10 of those in 10 minutes, so a script gains nothing by it). In memory per instance; loopback is not counted outside production (the test
  suites). Cloudflare Turnstile only if fake orders appear.
- The gateway passes on the visitor's own address and only that one. Until 2026-12-24 it passed none, so the API counted all
  buyers together and ten orders in ten minutes would have closed checkout for everybody.
- A honeypot field (`website`) a person never sees: anything in it is refused (`SPAM`).

### At the same moment (2026-12-23)

Tested on a throwaway database on every push (`apps/site/tests/real-api/races.spec.ts`), never on the real books:

- Buyers after the last pieces, or a buyer and a counter sale: only what is there is sold; the rest are told there is not enough.
- Two partners pressing buttons on one order: one wins, the other is told the order changed. The sale, the money, the delivery fee and a refund are each recorded once.
- A picture after the 20 minutes is refused and the pieces are free; one sent in time keeps them until a partner decides.
- **OPEN:** the same transfer picture sent for two orders is not noticed. A partner still checks the money in the bank.

### Where it lives

- Model: a new `ShopOrder` (+ lines, history events, payment proofs), **not** an extension of `OrderRequest` — GUESS,
  replacing the plan's guess: a request belongs to a portal shop owner with a login and a verified B2B customer; a
  rider has neither until the office takes the money or confirms by phone. `inventory_reservations` gains a third
  owner (`shop_order_id`; exactly one of the three, a check constraint).
- Settings: on the `site_settings` singleton (InstaPay, cash on delivery and its cap, free delivery, fees per
  governorate, the static pages). `GET/PUT /website/shop-settings`. Seeded with **placeholder** InstaPay details marked
  as such — OPEN: the real address.
- **The shop speaks to riders (2026-12-17):** the brand, tagline and hero defaults were the old B2B showcase's
  ("S&F Moto Wholesale", "B2B Wholesale", "جملة فقط", "for your shop"). Now: brand **S&F Moto** / **S&F موتو**; tagline
  **Motorcycle accessories · Delivered across Egypt** / **إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر**; hero
  **Gear up for the road.** / **جهّز موتوسيكلك للطريق.** (the Night Ride design). A stored field moves only while it
  still holds the exact old default (migration `20261217220000_shop_b2c_copy`, and the seed): what the owner typed in
  the CMS is never overwritten. Office B2B prices for shop owners are untouched — that business is real.
- **DECIDED 2026-12-18:** The store's Arabic is Modern Standard Arabic, not Egyptian colloquial (owner 2026-12-18: "I
  want normal arabic not egyptian arabic in the store"). Plain, short and warm فصحى مبسّطة: الدراجات النارية, never
  موتوسيكل; إنستاباي and «الدفع عند الاستلام» kept; brand and model names as they are. It covers everything a buyer
  reads: the site's messages, the dev mock, the WhatsApp texts and emails (`shop-messages.ts`), and the seeded tagline,
  hero and static pages — tagline now **إكسسوارات الدراجات النارية · توصيل لجميع محافظات مصر**, hero **جهّز دراجتك
  النارية للطريق.** Stored text moves only where it still equals the exact old default (migration
  `20261218100000_shop_msa_copy`, and the seed). `apps/site/src/lib/msa-words.test.ts` fails if a colloquial form comes
  back. The office (`apps/web`) is not covered by this rule.
- A portal request whose hold lapsed is checked against every live hold, a rider's included, before it is approved
  (TC-INV-115).
- The old B2B inquiry form and the price-visibility settings still work; removing them comes with the office wave.
