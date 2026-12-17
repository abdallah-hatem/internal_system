# B2B public website (`apps/site`) — plan

Written 2026-12-17, after the owner asked "need to plan for the website". Builds on
`2026-12-17-v2-remake-and-b2b-website.md` (the CMS API contract, already built) and BUSINESS_LOGIC §12 "v2: Old
Storefront & Requests removed". Everything marked **GUESS** is the agent's pick, waiting for the owner. **OPEN**
items need his answer before the step that uses them.

## 1. What it is for

Shop owners across Egypt see what S&F imports, trust that it's a real importer, and **ask to buy**: on WhatsApp, or
through a quote form that lands in the office's Website CMS. It is a **showcase and lead source, not a shop**. There is
no cart, no checkout and no accounts (DECIDED 2026-12-17: the old storefront and its sign-in were removed).

- **Who:** motorcycle-parts and accessories shop owners, mostly on a phone, mostly in Arabic. **GUESS:** Arabic is the
  default language (`/` → `/ar`), with English at `/en`.
- **Success looks like:** inquiries and WhatsApp chats per week. **GUESS:** we count WhatsApp taps and form sends with
  privacy-friendly page analytics (no cookies, so no consent banner).

## 2. Pages

| Page | URL (ar / en) | Holds | Fed by |
|---|---|---|---|
| Home | `/ar` · `/en` | Hero (title, subtitle, image), featured products, categories, "why buy from us" (direct China/UAE import, wholesale only), WhatsApp call to action | `config`, `products?featured=1`, `categories` |
| Catalogue | `/ar/products` | Grid of published products, category filter, search, pages | `products`, `categories` |
| Category | `/ar/c/<slug>` | The same grid, pre-filtered; its own page for search engines | `products?categoryId` |
| Product | `/ar/p/<slug>` | Gallery, name, badge, stock band (In stock / Low / Out — never the count), price if visible, specs, "Order on WhatsApp" (message prefilled with the product name and link), "Ask for a quote" | `products/:id` |
| Quote / contact | `/ar/quote` | Shop name, contact name, phone, city, product (optional, prefilled from a product page), message → thank-you page | `POST inquiries` |
| About | `/ar/about` | Who S&F is, how importing works, address, map link | **gap** (see §4) |
| Not found / maintenance | — | Friendly 404; a maintenance page when `maintenanceMode` is on | `config` |

**Prices.** These follow the CMS: the global `showPricesGlobally` setting plus each product's `INHERIT`/`SHOW`/`HIDE`.
When a price is hidden, the button reads "Ask for price".
**GUESS:** the website shows the **B2B price only**, as "wholesale price", never the B2C price.
**OPEN:** should the minimum order quantity show?

## 3. Flows

1. **Browse → WhatsApp.**
   - The product page's button opens `wa.me/<whatsappNumber>` with "I'm interested in <product> (<link>)" in the page's language.
   - That counts as a lead event.
2. **Browse → quote.**
   - The form validates on the server (the same zod schema as the API).
   - Rate limit (already on the API), plus a hidden honeypot field and a minimum time to fill. **GUESS:** no CAPTCHA (it is friction for real shop owners); add Cloudflare Turnstile only if spam arrives.
   - Saved as `NEW`; core partners get the `WEBSITE_INQUIRY_RECEIVED` notification; it shows on `/website` in the office.
3. **Office → website.**
   - A partner publishes a product, changes the hero, or flips prices in the Website CMS.
   - The site updates within ~5 minutes: pages are regenerated on a timer, and the API purges the edge cache on save once Cloudflare is configured.
4. **Failures.**
   - API down: the site keeps serving the last generated pages (static), and only the quote form shows an error, with the WhatsApp button as the fallback.
   - Product unpublished: its page returns 404 at the next regeneration.

## 4. Gaps in what is built (backend / CMS)

- **Slugs.** Products and categories have ids, not URL slugs. Readable URLs (`/p/q58-max-headset`) need a `slug` field
  (additive migration), or else ids in the URL. **GUESS:** add slugs, generated from the English name and editable in the CMS.
- **About / "why us" content** is not in `SiteSettings`. **GUESS:** add a few bilingual text fields (about text, three "why
  us" points) rather than building a page builder.
- **Category images** for the home page category tiles. **GUESS:** reuse the first published product's main photo; there is
  no new upload field.
- **Product photos.** The site reads the main photo plus `websiteGalleryUrls`. Photos are stored in Vercel Blob today.
  **OPEN:** they move to Cloudflare R2 with the VPS move (§6), so URLs must be swapped then.
- **SEO fields.** **GUESS:** titles and descriptions come from the product's name and description per language; there are no
  separate SEO fields yet.

## 5. Technical shape

- `apps/site`: Next.js (App Router), built as static pages regenerated every 5 minutes (ISR) from the public API, with
  **no database access of its own**. It reads only `/api/v1/public/website/*`.
- Shared zod types from `packages/shared/src/website.ts`.
- Its own design, but on the same brand as the office (S&F Apex tokens, Barlow Condensed / Figtree / Cairo,
  Phosphor icons). RTL-first.
- SEO: `hreflang` ar/en, sitemap.xml, robots.txt, Open Graph images per product, `Product` structured data (with the price
  only when visible).
- Performance budget: a phone on 4G loads the home page in under 2.5s (LCP). Images go through Next's image
  optimiser, or Cloudflare's once on the VPS.
- Tests: the stack's rules. Unit tests for price visibility and the WhatsApp link, component tests for the form, and smoke specs that
  walk home → product → WhatsApp link → quote sent (against a seeded API).

## 6. Hosting

The v2 plan is **a VPS with Coolify behind Cloudflare** (BUILD_LOG "Next up on v2"), not Vercel. The site is the first
thing that needs a public domain.
- **OPEN:** the domain name (and who owns its registrar account).
- **OPEN:** which VPS provider. This waits on the owner, because it costs money.

Until then the site runs locally and on a preview the owner can open. Moving the API and office off Vercel is a
separate step, and this plan does not depend on it: the site only needs the public API reachable over HTTPS.

## 7. Steps

| # | Step | Waits for | Size |
|---|---|---|---|
| 1 | Owner reads this plan; answers the OPEN items or accepts the GUESSes | owner | — |
| 2 | Backend gaps: slugs, about/why-us fields, CMS form fields for them, tests | step 1 | small |
| 3 | **Design gate:** three clearly different directions for the public site (home + product page, phone + desktop, ar + en) as HTML mockups; owner picks | step 1 | mockups |
| 4 | Build `apps/site`: layout, home, catalogue, category, product, quote, about, 404/maintenance; i18n; SEO | step 3 | main build |
| 5 | Verify: tests, smoke specs, UI audit and break-ui on every page at 320/390/1440, RTL, Lighthouse on a phone profile | step 4 | — |
| 6 | Hosting: domain, VPS, Coolify, Cloudflare (DNS, cache, R2 for images), then launch | domain + VPS (owner) | — |

Steps 2 and 3 can run side by side.

## 8. Questions for the owner (OPEN)

1. Domain name, and is it bought?
2. Arabic as the default language: agree? (GUESS: yes)
3. Show the wholesale (B2B) price only, never B2C: agree? (GUESS: yes)
4. Show a minimum order quantity on products?
5. Anything else on the site? For example, brands carried, a "become a reseller" section, customer logos, or Facebook/Instagram/TikTok links.
6. VPS provider and budget, or should the agent propose two options with prices?
