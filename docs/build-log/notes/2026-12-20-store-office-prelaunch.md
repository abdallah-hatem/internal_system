# Store and admin pre-launch audit · 20 December 2026

**Hold public checkout.** On branch `v2` at `eace7f31`, a production build fails on the main catalogue in both languages. Store settings also allow orders against sample payment details on a fresh installation. The order, inventory and accounting integration worked in local testing.

The companion `sf-store-prelaunch.patch` is a proposed change tested in an isolated copy. It covers the two routing defects and three browser test files. The baseline application remains unchanged.

## Required before opening orders

| Priority | Finding and evidence | Release check |
| --- | --- | --- |
| Blocker | Direct requests to `/en/products`, `/ar/products` and search URLs returned HTTP 500 under the production server. Development tests and compilation passed. The server logged `DYNAMIC_SERVER_USAGE` when reading query parameters. | Render the products page dynamically. Run production smoke tests in CI for direct entry, reload, search, sorting and pagination in both languages. Require HTTP 200 and visible results. |
| Blocker | A fresh shop seed allows orders with `placeholder@instapay`, a sample beneficiary, no QR, sample contacts, uncapped COD and all 27 regions enabled. Cairo and Giza cost EGP 75 and the rest EGP 100. These are seed values. Live configuration is unknown. | Keep checkout closed until an operator verifies the recipient, payment instructions, contact links, delivery coverage, rates, COD limits, free delivery, stock, photos and published policies. Make new installations default to closed. Recheck a receipt against the intended account. |
| Blocker | `docs/deployment.md` points at retired `apps/storefront`, which skips builds. The active app is `apps/site`. The API deployment configuration skips previews and named branches other than `master`. | Confirm the actual project roots, release branch, build settings and deployed revision for site, API and admin together. Rehearse migrations, database restore and rollback. Verify that proofs and photos persist after redeploy. |
| High | With only `SHOP_ORIGIN` set, canonical URLs, structured data and crawler links still used localhost port 3002. `apps/site/.env.example` omits `NEXT_PUBLIC_SITE_URL`. | Set the public HTTPS site URL at build time, align `SHOP_ORIGIN` and `STORE_ORIGIN`, and check the admin origin and `NEXT_PUBLIC_API_URL` including `/api/v1`. Inspect published sitemap, robots, language links, receipts and callbacks. |
| High | A missing category such as `/en/c/no-such-category` showed a missing-page message with HTTP 200 in both locales. The loading boundary started the response before the category check. | Resolve the category before streaming the catalogue skeleton. Require HTTP 404 for missing slugs and a working loading state on valid categories. |

## Order traced across the three applications

A browser placed guest cash order **SF-4328686** for one Y30 headset in Cairo. A partner signed in to admin, located the order by number and confirmed, shipped and delivered it. All three actions returned HTTP 200. Reloading the customer receipt showed the corresponding state each time.

| Record | Observed result |
| --- | --- |
| Order history | Awaiting confirmation → confirmed → shipped → delivered, four events |
| Inventory | Reservation consumed |
| Accounting | EGP 1,575 total equals EGP 1,500 paid sale plus one EGP 75 delivery inflow. EGP 1,500 allocated, zero outstanding |
| Staff | Four placement notification records, one per partner |
| Buyer | Four HTML and plain-text emails captured locally with order links, one per state. Inbox delivery was outside this test |

Browser tests also covered guest validation, cart persistence, sign-in return, duplicate taps, lost-response retry, shipping restrictions, COD and free-delivery thresholds, closed checkout, proof submission and rejection, resubmission, expiry and stock availability. Database-backed service tests covered cancellations, refunds of paid orders, refusal at the door, post-delivery returns through Sales and exclusion of reversed sales from totals. No funds moved.

## Test evidence

Local production builds succeeded for site, admin and API. Admin emitted a middleware migration warning. Tests used a separate PostgreSQL database with six seeded products, local uploads and intercepted delivery providers.

| Check | Baseline | Proposed copy |
| --- | --- | --- |
| API shop tests | 70/70 | API unchanged |
| Store unit tests | 145/145 | Baseline only |
| Targeted admin tests | 148/148 | Admin unchanged |
| Browser tests with simulated API | 29/30 | 30/30 |
| Browser tests with local API and PostgreSQL | 24/29 | 29/29 |
| Direct production navigation | Catalogue failed at all five viewport configurations | 32 sitemap URLs and three query URLs returned 200. Missing categories returned 404 |

Two failed browser cases reproduced the category status bug at phone and desktop widths. Four involved stale selectors for the custom governorate menu, a hidden mobile order number and the framework alert. The main catalogue defect was found separately by checking production URLs. The proposed copy passed site type checking and lint on changed files. Its build used an explicit local public URL, with correct canonical links and 12 localized product structured-data entries.

## Mobile, desktop and accessibility

The baseline sweep covered 12 routes at five combinations of width, locale and theme, including 320, 390, 900 and 1440 px, Arabic RTL, English, light and dark. No horizontal page overflow was measured. The cart, checkout, tracking, account and policy routes were included. The production catalogue failures limit the baseline visual assessment.

After the routing change, 20 local Chromium loads across home, catalogue, category and product detail showed no horizontal overflow. Searching Y30 reduced six cards to one correct localized result in every configuration. Measured largest contentful paint ranged from 48 to 192 ms, maximum observed layout shift was 0.0511 or less and reported transfers ranged from 664 to 702 kB. These are local measurements with photo-free seed products. Repeat on a throttled mobile connection with real photos, production caching and realistic catalogue size.

- Increase contrast for white Add text and active chips on red (3.91 to 1) and checkout secondary text (3.99 to 1). Aim for at least 4.5 to 1 for normal text.
- Review the Arabic language switcher's visible EN label against its accessible name. Automated checks also flagged four contrast issues and two label mismatches in the admin order drawer. Verify manually with keyboard and screen reader.
- Recheck loading, empty, failed-request and retry states under slow connections. The sampled routes and automated checks do not establish complete accessibility or physical-device coverage.

## Operational checks still open

1. Verify production Google sign-in and return to checkout. Keep Apple hidden until its related primary app, domain and callback are ready. Repeat guest checkout with and without an email. Guests without an email need a working tracking link.
2. Verify the sender and receive real status messages in test inboxes, including cancellation and refund. Check partner push delivery separately. Local capture validates generation only.
3. Test hold expiry on the chosen host. The long-running scheduler runs every five minutes, while the configured serverless sweep runs daily at 03:00 UTC. Reads can expire holds too. Quiet periods may delay notifications. The expiry path handles up to 200 orders with sequential sends and a five-second email timeout. Monitor failed sends, provide retry or manual recovery and test a backlog.
4. In a controlled staging environment, verify delivery-provider configuration, cross-origin browser requests, durable storage, backup recovery, real-device checkout and performance under concurrent purchases. Run an authorized low-value payment and refund before public rollout.
5. Repeat the order trace against the exact release build, including stock and financial reconciliation. Open checkout only after the blockers and applicable provider checks are cleared.
