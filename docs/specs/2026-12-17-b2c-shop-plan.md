# Public website (`apps/site`): a B2C shop — plan

Written 2026-12-17. The first draft planned a B2B showcase. The owner corrected it the same day: **"this website is a
b2c shop"**. This plan builds on `2026-12-17-v2-remake-and-b2b-website.md` (the Website CMS API, already built; this
plan replaces its B2B parts) and BUSINESS_LOGIC §12.
- **GUESS** = the agent's pick, which stands until the owner says otherwise.
- **OPEN** = needs his answer before the step that uses it.

## 1. What it is

Riders (individual buyers) browse S&F's products, put them in a cart, check out, and receive them. The order lands in
the office and becomes a real sale against stock. It is a **shop**, priced at the **B2C (retail) price**.

- **Who:** riders across Egypt, mostly on a phone, mostly in Arabic. **GUESS:** Arabic is the default (`/` → `/ar`) and English is at `/en`.
- **Shops (B2B) are not served here.** They keep buying through the office as today. **GUESS:** no wholesale prices and no
  quote form on the site.

## 2. Pages

| Page | URL (ar) | Holds |
|---|---|---|
| Home | `/ar` | [Product suggestions](../business/24-public-shop.md#finding-products) open product details directly. Hero, featured products, categories, and "why buy from us" (original imports, delivery across Egypt, pay by InstaPay or cash on delivery) |
| Catalogue / category | `/ar/products`, `/ar/c/<slug>` | Grid with price and stock band. Server-side search, category filters, pagination and compact sorting by featured, newest or price |
| Product | `/ar/p/<slug>` | Gallery, name, retail price, stock band (In stock / Only a few left / Out, never the count), description, quantity, **Add to cart**, **Buy now**, and a WhatsApp link for questions |
| Cart | `/ar/cart` | Lines, quantities (capped at what can be sold), subtotal, delivery estimate. Kept in the browser |
| Checkout | `/ar/checkout` | Name, phone, governorate, city/area, address, notes → delivery fee → total → payment method → **Place order** |
| Order placed | `/ar/order/<number>` | Receipt with order number, total, payment instructions when needed, progress and history |
| Track order | `/ar/track` | [Order number and checkout phone](../business/24-public-shop.md#mobile-catalogue-and-order-tracking) open the current receipt |
| About, delivery & returns, contact, privacy, terms | static, from the CMS | Needed for a shop people trust |
| 404 / maintenance | — | `maintenanceMode` closes ordering while browsing stays open |

## 3. The order, end to end — InstaPay (below) or cash on delivery (§5) (DECIDED 2026-12-17, owner)

Owner, 2026-12-17: "we will have checkout and cart and pay through instapay where you send us money and we get a
notification in dashboard then we can approve that money is received and changed status so the client gets whatsapp
message or email".

1. **Place.**
   - The API, never the browser, prices every line at the current B2C price, adds the delivery fee, and checks stock.
   - The checkout form only helps the buyer; every rule is enforced on the server (CLAUDE.md §3).
   - Status: **Awaiting payment**.
2. **Hold stock.**
   - Placing the order reserves its units (the existing `InventoryReservation`), so two buyers cannot both buy the last unit.
   - **GUESS:** the hold lasts 24 hours. An order with no payment sent by then releases its units and is marked Expired; the buyer is told.
3. **Pay by InstaPay.**
   - The order page shows the exact amount, S&F's InstaPay address (and QR / payment link, from the CMS), and the order
     number to write in the transfer's note.
   - The buyer pays in their own bank or InstaPay app, then on the order page presses **I've paid** and uploads the
     transfer screenshot, with the InstaPay reference number if they have it (**GUESS:** screenshot required, reference optional).
   - Status: **Payment sent — checking**. The units stay held while the office checks (**GUESS:** the 24-hour expiry no longer applies once proof is sent).
4. **Office approves the money.**
   - Core partners get a notification; the order shows in a new **Online orders** list with the screenshot beside the amount due.
   - A partner checks the money really arrived in the bank / InstaPay account — the screenshot alone is never proof.
   - **Payment received:** the order becomes a sale for a B2C customer (found by phone number, or created), on the stock
     the reservation holds, with the payment recorded against it — it reads Paid, exactly as an office sale paid in full.
     Status: **Paid — preparing**.
   - **Payment not found:** with a reason (amount wrong, nothing arrived). The buyer is told and can send proof again
     while the hold lasts (**GUESS:** a further 24 hours from the rejection).
   - **Cancel:** with a reason; the units are released. Cancelling after the money was received is a refund — the
     partner sends it back by InstaPay and records it as the existing refund.
5. **Ship and deliver.** Paid — preparing → **Shipped** → **Delivered**. Each change is one button in the office.
6. **The buyer is told at every change of status** (see §5a).
7. **Returns.**
   - A return after delivery is the existing sale return.
   - **GUESS:** 14 days, unused, in original packaging (Egypt's consumer protection law gives 14 days).

## 4. Rules that must not break (invariant tests in `34-business-invariants`)

- A buyer can never order more than can be sold, including when two checkouts race for the last unit.
- The price charged is the server's B2C price at the moment of placing. A price changed in the cart is ignored.
- A product that has no current B2C price, is not published, or is inactive cannot be bought. The refusal carries a clear code and is never a 500.
- Quantity is a whole number ≥ 1, and the total can never be zero or negative.
- No discounts are offered. **GUESS:** no coupons in the first version.
- Placing the same order twice (a double tap or a retry) makes one order, using an idempotency key from the checkout page.
- The buyer's phone must be a valid Egyptian mobile.
- Opening an order needs both its number **and** the phone, so nobody can guess order numbers to read someone's address.
- Cost, landed cost, batches, cycles and the exact stock count never reach the public API.
- An expired or cancelled order holds no stock. A paid one is a sale and counts in the dashboard like any other.
- **Money:** "Payment received" records exactly the order total — never more, never less — and only once; a second
  approval (double click, two partners at once) is refused. An expired or cancelled order cannot be approved.
- Nothing ships before it is ready: an InstaPay order cannot be Shipped before its payment is received, and a cash
  order cannot be Shipped before it is confirmed.
- A cash order's "Delivered — cash received" records exactly the order total, once; a refused delivery records no
  money and puts the units back.
- The payment method cannot be switched after the order is placed by the buyer (GUESS: the office can switch it, logged).
- The proof upload accepts only an image (or PDF) under a size limit, belongs to that order only, and is never
  public — only core partners see it. Sending proof again replaces nothing silently: earlier proofs stay on the order.
- A cancellation after payment requires recording the refund; the sale never shows paid money that was sent back.

## 5. Payment and delivery

- **Payment: InstaPay or cash on delivery — the buyer picks at checkout (DECIDED 2026-12-17, owner: "and a cash on
  delivery of course").** No payment gateway and no fees.
  - **InstaPay:** steps 3–4 of §3 — paid before it ships, approved by hand in the office.
  - **Cash on delivery:** steps 3–4 become **Confirm by phone (GUESS)**. The order arrives as *Awaiting confirmation*;
    a partner calls the buyer and presses **Confirm** (it becomes a sale for a B2C customer, unpaid, on the held stock)
    or **Cancel** (units released). Fake COD orders are common, so nothing is prepared before that call.
    The 24-hour hold applies until it is confirmed (GUESS).
  - Then Shipped → **Delivered — cash received**: marking it delivered records the cash payment against the sale, so it
    reads Paid. **GUESS:** if a courier company collects the cash, "received" means the courier has the cash; when the
    courier pays S&F is not tracked in the first version.
  - **Refused at the door:** the order is marked *Returned*, the units go back on the shelf (the existing sale return),
    and nothing is paid. **OPEN:** does the buyer still owe the delivery fee? (GUESS: no — it is a loss on delivery.)
  - **GUESS:** COD can be capped (a maximum order total, set in the CMS, off until set), since a large COD refusal costs
    the most.
- **InstaPay details live in the CMS:** InstaPay address (e.g. `name@instapay`), the account holder's name as the
  buyer's app will show it, the phone number linked to it, and optionally a QR image / payment link.
- **Delivery fee by governorate, set in the CMS (GUESS).** **OPEN:** the fee for each governorate, or one flat fee to start with.
- **OPEN:** who delivers: your own courier, or a company like Bosta or Mylerz. A later step could use their API to create the shipment
  and update the status.
- **GUESS:** free delivery above an amount set in the CMS (off until an amount is set).

## 5a. Telling the buyer (WhatsApp or email)

Sent when the status changes: order placed (with the InstaPay details), payment received, payment not found, shipped,
delivered, cancelled/expired.

- **Email: automatic (GUESS).** Checkout asks for an email as optional; if given, every status change sends one
  (a transactional email service such as Resend — free at this volume; needs a sending domain, so it comes with the domain).
- **WhatsApp, first version: one tap from the office (GUESS).** Each status change in the office offers **Send on
  WhatsApp**, which opens WhatsApp with the buyer's number and the message already written in Arabic (a `wa.me` link).
  Free, no account, works today — the partner presses send.
- **OPEN: fully automatic WhatsApp** — the WhatsApp Business API (through Meta directly or a provider). It sends with
  no tap, but needs a verified business account, approved message templates, and costs per message (roughly a few
  US cents each in Egypt). A later step, if the one-tap version is too slow.
- The order page always shows the live status too, so a buyer who misses a message can check with number + phone.

## 6. What the backend needs (v2 today has only the showcase API)

- **Public catalogue:**
  - Return the B2C price.
  - **GUESS:** remove the wholesale `showPricesGlobally` and per-product price visibility settings, because a shop shows prices. (The alternative was to reuse them as "hide price".)
  - Today only 2 products in the v2 database have a B2C price. Every product that is published needs one.
- **Slugs** for products and categories, for readable URLs (an additive migration).
- **Online orders:**
  - Needs a new model, or an extension of `OrderRequest`, which already holds stock and has pending/approved/declined statuses.
  - It stores: buyer details (name, phone, optional email), delivery address, governorate, fee, idempotency key,
    payment proofs (file + reference + when sent), who approved or rejected the payment and why, and status history.
  - **GUESS:** extend `OrderRequest` with a `WEBSITE` channel, since its hold-and-approve flow is exactly steps 2–3 above.
- **Endpoints:**
  - Public: `POST /public/shop/orders`, `GET /public/shop/orders/:number?phone=`, `POST /public/shop/orders/:number/payment-proof`
    (number + phone, rate-limited), and the list of delivery fees.
  - Office: list (filter "payment to check" first), payment received, payment not found, cancel (+ refund), mark
    shipped, mark delivered — each returning the prepared WhatsApp message text.
  - Every office action is `CORE_PARTNER` only (CLAUDE.md §12) and audited.
- **CMS:** InstaPay details, delivery fees per governorate, the free-delivery threshold, and the static pages (about, delivery & returns, privacy, terms).
- **Notifications:** new office codes for an order placed and for payment proof sent (the second is the one that needs
  action); buyer messages as in §5a.
- **Remove:** the B2B inquiry form and its table, once nothing uses them (**GUESS**).

## 7. Technical shape

- **`apps/site`:** Next.js App Router.
  - Catalogue pages are static and regenerated every 5 minutes. Cart and checkout are client pages that call the API.
  - At checkout the API always re-checks stock and price; nothing is trusted from the cached page.
- **Data access:** no database of its own; it reads only `/api/v1/public/*`.
- **Bot protection on checkout:** rate limit plus a honeypot field. **GUESS:** add Cloudflare Turnstile only if fake orders appear.
- **Design:** the same brand as the office (S&F Apex tokens, Barlow Condensed / Figtree / Cairo, Phosphor icons), RTL-first.
- **SEO:** hreflang, sitemap, `Product` structured data with price and availability, Open Graph images.
- **Speed:** the home page loads (LCP) in under 2.5 s on a phone on 4G.
- **Analytics:** cookie-free page analytics plus a purchase event, so no consent banner is needed.

## 8. Steps

| # | Step | Waits for | Can run with |
|---|---|---|---|
| 1 | Owner reads this and answers the OPEN items, or lets the GUESSes stand | owner | — |
| 2 | Business doc §12: the online-order rules above, dated | step 1 | 3 |
| 3 | ✅ **Design gate — done 2026-12-17: "Night ride" (docs/DESIGN.md).** three different directions for the shop as mockups (home, product, cart/checkout; phone and desktop; Arabic and English); owner picks one | — | 2, 4 |
| 4 | Backend: B2C catalogue, slugs, online orders with a stock hold, office endpoints, invariant tests | step 2 | 3 |
| 5 | Office: an Online orders list (confirm / cancel / shipped / delivered), plus CMS fields for fees and pages | step 4 | 6 |
| 6 | `apps/site`: every page in §2, plus cart, checkout, order page, tracking, i18n, SEO | steps 3, 4 | 5 |
| 7 | Verify: unit, invariant and e2e tests (browse → cart → checkout → office confirms → the sale exists and stock went down); UI audit and break-ui at 320/390/1440, RTL and dark | 5, 6 | — |
| 8 | Hosting and launch: domain, VPS (Coolify + Cloudflare), images to R2, then go live | owner: domain, VPS | — |

## 9. Questions for the owner (OPEN)

**2026-12-17, owner: "go".** Every GUESS in this plan now stands as the decision. Only the facts that only he
has stay open: the InstaPay address, who delivers and the fees, and the domain. The design gate (step 3) started the same day.

1. ~~Payment~~ — **answered 2026-12-17: InstaPay (approved by hand in the office) and cash on delivery.** Still
   open: the InstaPay address to show, and whether a refused COD buyer owes the delivery fee (GUESS: no).
2. **Delivery:** who delivers, and what's the fee: per governorate or one flat fee? Free above some amount?
3. **Returns:** 14 days, unused, in original packaging, agree?
4. **WhatsApp:** one tap from the office to start (free), or the automatic WhatsApp Business API now (paid per message)?
5. **Domain:** which one, and is it bought?
6. **Shops (B2B):** nothing on the site for them, agree?

## 10. Contract (fixed 2026-12-17, before the build split)

Types and limits: `packages/shared/src/shop.ts` — the one definition both sides import. Envelope as every other
endpoint. Refusals carry codes (CLAUDE.md §9), added to `errors` in both `en.json` and `ar.json` of the office app and
to the site's own messages.

**Public, no auth (`@Surface('public')`), rate-limited writes:**

| Method | Path | Returns | Notes |
|---|---|---|---|
| GET | `/public/shop/config` | `ShopConfig` | cacheable 60 s |
| GET | `/public/shop/categories` | `ShopCategory[]` | only categories with a listable product |
| GET | `/public/shop/products` | `Paginated<ShopProduct>` | `ShopProductQuery`; listable = ACTIVE + published + a current B2C price |
| GET | `/public/shop/products/:slug` | `ShopProduct` | 404 `product` when not listable |
| POST | `/public/shop/orders` | `PublicShopOrder` 201 | `CreateShopOrder`; same idempotency key → same order (200) |
| GET | `/public/shop/orders/:number?phone=` | `PublicShopOrder` | 404 unless number **and** phone match |
| POST | `/public/shop/orders/:number/payment-proof` | `PublicShopOrder` | multipart `file`, `phone`, `reference?`; only AWAITING_PAYMENT |

**Office, `CORE_PARTNER`, audited, each action takes `version` (stale → `STALE_VERSION`):**

| Method | Path | Body | Allowed from |
|---|---|---|---|
| GET | `/shop/orders` | `?status&search&page` | — (default: needs action first) |
| GET | `/shop/orders/:id` | — | — |
| POST | `/shop/orders/:id/payment-received` | `{version}` | PAYMENT_SUBMITTED → PAID (sale created, paid in full) |
| POST | `/shop/orders/:id/payment-not-found` | `{version, reason}` | PAYMENT_SUBMITTED → AWAITING_PAYMENT (hold renewed 24 h) |
| POST | `/shop/orders/:id/confirm` | `{version}` | AWAITING_CONFIRMATION → CONFIRMED (sale created, unpaid) |
| POST | `/shop/orders/:id/ship` | `{version}` | PAID / CONFIRMED → SHIPPED |
| POST | `/shop/orders/:id/deliver` | `{version}` | SHIPPED → DELIVERED (COD: cash payment recorded = total) |
| POST | `/shop/orders/:id/returned` | `{version, reason}` | COD SHIPPED → RETURNED (sale returned, units back, no money) |
| POST | `/shop/orders/:id/cancel` | `{version, reason}` | any open status → CANCELLED (units released; after money: refund recorded) |
| GET/PUT | `/website/shop-settings` | `ShopSettings` | CMS |
| PUT | `/website/products/:id` | + `slug` | CMS (existing) |

Each action returns `OfficeShopActionResult` (order + prefilled WhatsApp text/link + whether an email went).
