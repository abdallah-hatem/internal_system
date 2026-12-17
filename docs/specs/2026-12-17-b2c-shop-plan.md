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
| Home | `/ar` | Hero, featured products, categories, and "why buy from us" (original imports, delivery across Egypt, cash on delivery) |
| Catalogue / category | `/ar/products`, `/ar/c/<slug>` | Grid with price and stock band; filter, search, and sort (newest, price) |
| Product | `/ar/p/<slug>` | Gallery, name, retail price, stock band (In stock / Only a few left / Out, never the count), description, quantity, **Add to cart**, **Buy now**, and a WhatsApp link for questions |
| Cart | `/ar/cart` | Lines, quantities (capped at what can be sold), subtotal, delivery estimate. Kept in the browser |
| Checkout | `/ar/checkout` | Name, phone, governorate, city/area, address, notes → delivery fee → total → payment method → **Place order** |
| Order placed | `/ar/order/<number>` | Order number, summary, and what happens next. Can be opened later with the number and phone |
| Track order | `/ar/track` | Number + phone → status |
| About, delivery & returns, contact, privacy, terms | static, from the CMS | Needed for a shop people trust |
| 404 / maintenance | — | `maintenanceMode` closes ordering while browsing stays open |

## 3. The order, end to end

1. **Place.**
   - The API, never the browser, prices every line at the current B2C price, adds the delivery fee, and checks stock.
   - The checkout form only helps the buyer; every rule is enforced on the server (CLAUDE.md §3).
2. **Hold stock.**
   - Placing an online order reserves its units, using the existing `InventoryReservation` as the old portal's requests did. That way two buyers cannot both buy the last unit.
   - **GUESS:** the hold lasts 48 hours. An order not confirmed by then releases its units and is marked expired.
3. **Office confirms.**
   - Core partners get a notification, and the order appears in a new **Online orders** list in the office.
   - A partner calls the buyer before confirming. Cash-on-delivery orders are confirmed by phone, because otherwise fake orders are common.
   - **Confirm:** the order becomes a sale order for a B2C customer (found by phone number, or created), on the branch/cycle stock the reservation holds.
   - **Cancel:** with a reason; the units are released.
4. **Ship and deliver.**
   - The buyer sees: Placed → Confirmed → Shipped → Delivered, or Cancelled.
   - When a cash-on-delivery order is marked Delivered, the payment is recorded against the sale, the same way any payment is recorded today.
5. **Returns.**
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
- An expired or cancelled order holds no stock. A confirmed one is a sale and counts in the dashboard like any other.

## 5. Payment and delivery

- **Payment in the first version: cash on delivery only (GUESS).** It needs no payment-gateway contract, and it is how most Egyptian
  buyers pay.
  - **OPEN:** card or wallet payment (Paymob, Fawry or similar). It needs an account in the business's name, has fees, and is its own build step.
- **Delivery fee by governorate, set in the CMS (GUESS).** **OPEN:** the fee for each governorate, or one flat fee to start with.
- **OPEN:** who delivers: your own courier, or a company like Bosta or Mylerz. A later step could use their API to create the shipment
  and update the status.
- **GUESS:** free delivery above an amount set in the CMS (off until an amount is set).

## 6. What the backend needs (v2 today has only the showcase API)

- **Public catalogue:**
  - Return the B2C price.
  - **GUESS:** remove the wholesale `showPricesGlobally` and per-product price visibility settings, because a shop shows prices. (The alternative was to reuse them as "hide price".)
  - Today only 2 products in the v2 database have a B2C price. Every product that is published needs one.
- **Slugs** for products and categories, for readable URLs (an additive migration).
- **Online orders:**
  - Needs a new model, or an extension of `OrderRequest`, which already holds stock and has pending/approved/declined statuses.
  - It stores: buyer details, delivery address, governorate, fee, payment method, idempotency key, and status history.
  - **GUESS:** extend `OrderRequest` with a `WEBSITE` channel, since its hold-and-approve flow is exactly steps 2–3 above.
- **Endpoints:**
  - Public: `POST /public/shop/orders`, `GET /public/shop/orders/:number?phone=`, and the list of delivery fees.
  - Office: list, confirm, cancel, mark shipped, mark delivered.
- **CMS:** delivery fees per governorate, the free-delivery threshold, and the static pages (about, delivery & returns, privacy, terms).
- **Notifications:**
  - A new code for a placed online order.
  - **OPEN:** an SMS or WhatsApp message to the buyer when the order is confirmed and when it ships (each message costs money).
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
| 3 | **Design gate:** three different directions for the shop as mockups (home, product, cart/checkout; phone and desktop; Arabic and English); owner picks one | — | 2, 4 |
| 4 | Backend: B2C catalogue, slugs, online orders with a stock hold, office endpoints, invariant tests | step 2 | 3 |
| 5 | Office: an Online orders list (confirm / cancel / shipped / delivered), plus CMS fields for fees and pages | step 4 | 6 |
| 6 | `apps/site`: every page in §2, plus cart, checkout, order page, tracking, i18n, SEO | steps 3, 4 | 5 |
| 7 | Verify: unit, invariant and e2e tests (browse → cart → checkout → office confirms → the sale exists and stock went down); UI audit and break-ui at 320/390/1440, RTL and dark | 5, 6 | — |
| 8 | Hosting and launch: domain, VPS (Coolify + Cloudflare), images to R2, then go live | owner: domain, VPS | — |

## 9. Questions for the owner (OPEN)

1. **Payment:** cash on delivery only to start, agree? Card or wallet later?
2. **Delivery:** who delivers, and what's the fee: per governorate or one flat fee? Free above some amount?
3. **Returns:** 14 days, unused, in original packaging, agree?
4. **Confirming by phone** before shipping, agree?
5. **Domain:** which one, and is it bought?
6. **Shops (B2B):** nothing on the site for them, agree?
