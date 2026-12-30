# Where things stand — 23 December 2026

A snapshot for someone picking this up, or for you in three months. What the
business does, what is built, what is live, and what is knowingly unfinished.

`docs/BUSINESS_LOGIC.md` is the authority on *rules*; this file is the authority
on *state*. Where they disagree, the rules file wins and this one is stale.
`docs/BUILD_LOG.md` carries the day-to-day: current stage, what waits on the
owner, what is queued next. (Earlier snapshots — 9 September, 21 October — are
in the file's history.)

---

## Update, 23 December 2026

Read this first. The sections below began as the 8 November snapshot and still describe the business correctly; where
they differ from this, this wins.

**The business runs on its own server. The old office is only an old copy:**

| | Branch | Runs on | State |
|---|---|---|---|
| The old office | `master` | Vercel, Neon Postgres | An old copy (owner, 2026-12-23). The three Vercel projects are paused, to be deleted; never copy Neon over the server |
| The new office and the shop for riders | `prod` | Our own server (Contabo, through Coolify), its own Postgres | **The real books since 2026-12-23**: `admin.sfmotostore.com` opens with the office login; `sfmotostore.com` is open to everybody since 2026-12-31, ordering still closed |

The new system started from a copy of the old one's data. Nothing typed in one reaches the other. The
database is still named `sf-review-db`, and it is the real one: never reset, seed or replace it.

**What `prod` adds:** the shop for riders (`apps/site`: catalogue, cart, InstaPay checked by hand, cash on delivery,
tracking), Online orders and Website CMS in the office, and a new design for every main page (`docs/DESIGN.md`, "Which
layout each page has"). The old shop-facing store (`apps/storefront`) and its Requests page are gone from it. Product
pictures are in a public R2 bucket and payment screenshots in a private one.

**Before the shop can open:** retail prices (Y20 and Y20 MAX 2 are published without one), delivery fees and a courier,
the seller's details for the terms page, the links to the shop's social pages, a helmet picture without the AGV logo, and the owner's switch that opens ordering.

How it is released: `docs/deployment.md`. The server: `docs/CONTABO_REVIEW.md`. Backups: `docs/CONTABO_BACKUPS.md`. Opening checks:
`docs/STORE_OPERATIONS.md`. Day to day: `docs/BUILD_LOG.md`.

---

## The business

Three partners (Abdallah, Shady, Fares — trading as S&F) import motorcycle parts
into Egypt and sell them to shops.

Money goes out in one currency, comes back in another, and the gap between those
two events is weeks. The whole system exists to answer one question honestly:
**did this import make money, and whose money was it?**

An import runs as a **cycle** — a single batch of buying, shipping, receiving and
selling that is funded, tracked and settled as one unit.

```
PLANNING → FUNDING → PURCHASING → [IN_TRANSIT] → ARRIVED_UAE
        → IN_TRANSIT_TO_EGYPT → ARRIVED_EGYPT → VERIFICATION
        → SELLING → SETTLEMENT → CLOSED            (or CANCELLED)
```

Two shapes of import: `CHINA` (China → UAE → Egypt, two legs) and `UAE_DIRECT`
(UAE → Egypt, one leg). Goods may leave and arrive in parts; the cycle's status
follows its departures and deliveries by itself.

Who pays for a cycle: the partners, and sometimes temporary investors. A partner
pays suppliers from his own pocket as an **advance** on his running account; an
advance funds only the cycle it was paid for (2026-10-26). The cycle's
contributions default to equal thirds, drawn from those accounts, which never go
negative. **A friend (lender)** may pay the supplier — goods, shipping and fees —
and the partners repay him later in pounds at the day's rate: his payment is a
loan to them, not funding in their place. Part of such a loan may stay in the
cycle as the friend's own investment (CYC-2026-0001, 2026-10-27). Profit is split
by contribution, investors included, so funding decides who gets paid; a cycle
with nothing entered cannot be settled. Running costs with no cycle (rent,
fuel…) come out of the partners' payouts.

Stock is costed **FIFO** in batches at landed cost (purchase + that batch's share
of freight and fees). Shops buy at trade (B2B) prices, walk-ins at retail (B2C)
and pay on the spot. Shops can owe, pay in parts, or sign an instalment contract;
a shop may have **branches** under one owner who pays for all (2026-10-27). Where
no price is set, a product's price defaults to landed cost + 20%. Samples can be
left at a shop free until it decides to buy, return or keep them.

### Who uses it

| | |
|---|---|
| **Core partners** | the office app — only the three partners use it (owner, 2026-10-18) |
| **Admin support** | a role the code knows (sells, records payments, reads the books); the production logins are the three partners |
| **Temporary investors** | participants on cycles they fund (Ahmad Eraiby and Mohammed Setta on CYC-2026-0001); they cannot sign in to the office (`OFFICE_NOT_FOR_INVESTORS`); the server's role guards stay |
| **Riders** | the public shop, once it opens: browse, order, pay by InstaPay or cash on delivery |
| **Shop owners** | no app of their own since the old store was removed (2026-12-17); the partners record their orders |
| **The assistant** | in the office (the chat button on every page) or Claude/ChatGPT over MCP, signed in as a partner: reads the books, records sales, payments, receipts, legs and lenders with a preview and a Confirm before every write |

---

## What is built

Three apps in one repository. The two frontends never share a token.

```
apps/api          NestJS 11 · Prisma 6 · PostgreSQL     the only thing with the database
apps/web          Next.js 16 · English default, Arabic   the office app, "S&F System" (installable)
apps/site         Next.js 16 · Arabic default, RTL       the public shop for riders
```

About 1,480 commits · 63 migrations · 142 Playwright spec files (134 office, 8 shop) plus the API, office and shop unit
suites, counted 2026-12-23.

The office, by menu entry, as of November (the December redesign is in `docs/DESIGN.md`; Online orders and Website CMS
came with it; related pages are tabs of one page):

- **Dashboard** — two groups of tiles: Right now (cash on hand, to collect, owed to lenders, stock value, items in
  stock, low stock, active cycles) and This month (revenue, collected, net profit, expenses — the Profit and loss
  computation); on a phone four + four, then See more. Top products by units or revenue; quick actions New sale,
  Record payment, New cycle.
- **Cycles | Purchases | Shipments** — a three-step wizard (origin and currency picked from cards, purchase order,
  shipping leg), then everything on the cycle page: departures and deliveries in parts, receiving with a date, losses
  and refunds, leg cost corrected after arrival with re-costing, where-the-goods-are cards, and below the Shipment
  card **one Funding card**: target and put in so far (advances, contributions, a repaid friend, investors), each
  partner's contribution covered or short, shares as agreed, the exchange difference on repaying a friend as its own
  line, the profit split by largest-remainder percentages with Change split and Add investor. A friend's payment,
  leftovers moved to another cycle.
- **Sales** — New Order popup (draft, confirm, walk-in paid on the spot, samples; a hint when the shop already holds
  samples; a Branch picker for a shop with two or more branches, starting on its default), back-dated sales, invoice
  and delivery note as PDF (deliver-to branch), instalment contract as PDF, Adjust price and History on a confirmed
  order, returns, cancel.
- **Customers** (branches card, statement with a Branch and a screen-only Profit column), **Payments (with
  Contracts**; pay to all branches or one), **Lenders, Ledger, Inventory, Products | Categories** (a Units sold tile
  on the product page), **Suppliers | Providers, Partners | Settlements** (each partner's running account: advances,
  contributions, withdrawals, payouts left in), **Analytics** (Profit and loss, top products, cycle comparison),
  **Settings | Exchange rates | Audit log**. Every office list searches, filters, sorts and pages on the server;
  the Sales list also filters by customer and branch. Notifications open from the bell — a sale, payment, return,
  reversal or cancel by one partner reaches the others — and every one is pushed to the partners' phones, in
  the language each phone was set up with.
  Requests (order/import requests from shops) has no menu entry any more; only old alerts open it.

The parts worth knowing about:

- **Coded refusals.** A service never writes user-facing English; a refusal names
  itself (`NOT_ENOUGH_STOCK`) and the client translates it (CLAUDE.md §9).
- **One definition per rule.** Ledger categories, available stock, low stock,
  write-offs, default price, funding lock, profit figures, undone entries, units
  sold, a sale's branch — each lives once, after copies drifted (CLAUDE.md §11).
- **Server-side guards and roles** on every money endpoint (CLAUDE.md §3, §12),
  with `scripts/check-data.sh` for records the business could not have produced.
- **One server.** Three containers behind a gateway, PostgreSQL beside them, files in Cloudflare R2 (public pictures,
  private proofs). The API stays up, so its own timers run the jobs: unpaid shop orders every 5 minutes, holds every
  30 minutes, overdue instalments and samples reminders daily. The office chat's model comes from the API's
  environment (`AI_PROVIDER`, `AI_API_KEY`).

---

## What is live

| | URL | |
|---|---|---|
| Office | `admin.sfmotostore.com` | opens with the office login |
| Shop | `sfmotostore.com` | Open to everybody since 2026-12-31. Ordering is closed, with a countdown to 2027-01-01, until the office's switch opens it |
| API | `api.sfmotostore.com` | needs a key, except Claude's connection, which asks for a partner's login |
| Pictures | `media.sfmotostore.com` | Cloudflare R2, public |

All of it runs from `prod` on our own server. Which commit is live: `/opt/sf/deployed.sha` there. How to ship:
`docs/deployment.md` "Shipping a release". What changed lately: `docs/BUILD_LOG.md`.

### Before the move: the old office's last releases

History. Everything from here to the end of this section is about the old Vercel office and its branches.

It ran `origin/master` at `1daf16d5` (2026-11-08): partners can take part of their profit share before a cycle settles (profit draws); a running cost with no cycle (rent, fuel) is shared equally to every cycle running on its day, from Preparing to settlement approval, so investors bear their part; each cycle keeps its status history; the office chat runs on Gemini (`gemini-flash-lite-latest`) and answers again; Analytics' How it adds up no longer shows Cash paid out. 2026-11-06/07: the dashboard's Cash from sales tile with a profit pill and (i), Sales cash on Analytics, a credit note limited to what the order owes, batch movements with customer and price, Products oldest first, phone fixes, CI fixes. Before that, 2026-10-27 (evening): a new temporary investor from the Funding card's `+`, Change split
saved on the server in one go, samples into the current order (migration `20261027120000_samples_into_order`) and the
known-bugs batch (batch names in the order popup, ledger reverse 404, locked RET- numbers). Before that, `d87b68b`: customer branches and the Sales branch filter, migration
`20261025120000_customer_branches` applied first; a walk-in looks up no branch. Earlier the same day the Funding card
learnt to count investors, read shares as agreed and show true percentages (`962ab07`), and CYC-2026-0001's funding
was corrected by a one-off script. On 2026-10-26: the office chat, partner notifications, the New Order samples
hint, partner running accounts (migration `20261025100000_partner_running_accounts`), the wizard's choice cards, the
statement's Profit column, a picker's search box that does not raise a phone's keyboard, units sold on the product
page, each cycle's funding its own, undone entries leaving every period, the Funding card (`105bd6b`, `42d2272`),
and server-side lists with the Sales customer filter (`d3955e9`). Earlier releases: "Live in production" in `docs/build-log/history/2026-10.md`.
Nothing is merged and waiting.

**Not shipped:** Edit order on a confirmed order is saved on `feature/edit-order` (`4bdbf1e`, with its migration
`20261026100000_sale_order_edits`) for possible later use; that migration must not reach production until the branch
ships.

### The data as it was on 2026-11-08

An old reading, kept for its reasons and dates. For today's figures open the office.

Since 2026-10-27: **CYC-2026-0002** is IN_TRANSIT (Preparing 29 Oct, left 30 Oct); Mohamed Youssef paid its supplier 12,999.13 AED (197,586.78 EGP) and is owed 2,092.15 AED after three repayments (165,182 EGP, paid by the partners from their own money, recorded as advances — Abdallah 50,775, Shady 63,100, Fares 51,207 — not yet drawn into contributions; 100 EGP of the repayments is not matched by an advance). Cash from sales 164,200 EGP; customers owe 56,525, all on cycle 1 (Ahmad Zogmar 34,425, Koshary 17,450, Flesteeny 4,650). The Sameh test sale of 2026-11-06 was deleted (one-off script, backup first). Ahmad Zogmar holds 4 samples past their reminder. No running cost (expense with no cycle) stands.

As of 2026-10-27:

Real, small, and entered partly after the fact. Production was emptied by the
owner on 2026-10-14 (`scripts/prod-reset-partners.sh`; logins abdallah@, shady@,
fares@ with his own passwords); the old test cycle and, on 2026-10-18, the
owner's test sales were deleted.

- **CYC-2026-0001** — the first real cycle, entered mid-cycle (an Alibaba order,
  PO-2026-0001). Received in Egypt 9 Sep (the owner's date; China/UAE dates
  estimated 20 Jul / 10 Aug / 28 Aug). **SELLING**, five participants. Corrected
  2026-10-23: 18 forgotten pieces added (9 products, 3 categories); leg 2 Dubai →
  Cairo 5,250 AED flat at 14 = 73,500 EGP for all 248 pieces. 2026-10-26: the
  Alibaba card fee (241.07 AED) moved from an expense into leg 1, every unit
  +13.46 EGP, total cost unchanged at 193,382.28; Abdallah's double-counted
  65,000 EGP advance reversed. 2026-10-27, funding as it really was
  (`prisma/one-off/2026-10-27-cyc-0001-funding.ts`): Ahmad Eraiby's loan is
  9,878.84 AED (60,000 EGP of it stayed in as his investment), repaid on 15 Aug /
  15 Sep / 15 Oct and owing nothing; contributions Abdallah 55,000, Shady
  33,084.50, Fares 33,084.49, temporary investors Ahmad Eraiby 60,000 and
  Mohammed Setta 20,000. Exchange difference on repaying him 3,787.84 EGP (was
  7,788.12). Profit split Eraiby 29.82 / Abdallah 27.34 / Shady 16.45 / Fares
  16.45 / Setta 9.94 %.
- **CYC-2026-0002** — started 2026-10-26, China route in AED, **PLANNING**: three
  participants, no purchase order or leg yet; advances recorded on it (Abdallah
  50,775, Shady 10,000 EGP, as read 2026-10-26).
- **Sales** ORD-2026-00001..00005, dated 12–16 Oct: Sameh (paid cash), Koshary,
  Flesteeny (5,000 paid), Ahmad Emad, Hussien El Sayed. Koshary's 100 off every
  unit was applied by the owner through Adjust price on 2026-10-23.
- **Branches**: none entered yet. Ahmad Zogmar's three (Mokattam, Master, LS2) wait
  for the owner to pick a default; the local script refuses production, the
  customer page's Branches card does it by hand.

Waiting on the owner (also in BUILD_LOG): the small UAE costs beyond leg 2's
5,250 AED; Ahmad Zogmar's default branch.

---

## Knowingly unfinished

Ordered by what would hurt first.

- **Guesses waiting for the owner.** Every rule built on a guess is marked GUESS in BUSINESS_LOGIC, the open
  questions are on the Rules Review page (BUILD_LOG "Waiting on the owner"). New this week: the branches guesses
  (§7 — a customer with branches and no default stays on the owner), the Funding card's guesses (§8), the rate at
  which a friend's loan becomes his investment (§18), and **an advance left undrawn on a settled, closed or cancelled
  cycle** (§8, OPEN — stranded today). The biggest older ones for money: running-cost shares (§8), samples kept free
  and write-offs (§4), the default price's basis and rounding (§3), the P&L's dates and buckets.
- **Known bugs** (`docs/build-log/history/2026-10.md`): the order popup's Allocations show raw batch codes; `POST /ledger/<not-a-uuid>/reverse` answers 500 instead of a coded refusal; return numbers
  (`RET-…`) are given without a lock, so two returns at once can collide. Seen in a full-run state
  2026-11-02, fixed 2026-11-04 (`feature/table-widths`, merged into `dev` 2026-11-04 with CI green, not shipped): with an 8-digit owed order the Customers list's balance
  (13px) and the Cycles list's profit (8px) spilled their columns at 1440 — Balance is 10.5rem and Profit 9.75rem
  now, sized for "-99,999,999.99 EGP" as Sales' Total is; Cycles cut off its Actions at 1280 (1060px in a 974px
  card) — ROI moved under Profit, as the origin sits under the code, so the list is 952px; a cycle still in setup
  spilled "Continue setup Details" 5px at 1440 — Continue setup is tighter in the table (px-2); and Arabic dates
  in August ("10 أغسطس 2026", 90px at text-xs and 105px at text-sm in Plex Arabic) were wider than the
  columns holding them in the Ledger (8rem now), Audit logs' timestamp (147px with its time, 11.5rem), the
  contracts' Next due (8.75rem) and a product's batches (8.25rem). TC-COL-07 finds the widest rows by search at
  1280 and 1440, and every table check now measures each date cell against every month's widest date, so a
  November run catches an August spill. Seen, not fixed: the Ledger is 1064px at 1280 and scrolls in its card.
  Fixed 2026-11-02 (owner: "Fix the product bugs"): Arabic was drawn in Arial on Mac/Windows — next/font's
  `local(Arial)` fallback sat ahead of Plex Arabic; the Latin face now names Plex Arabic as its fallback (Turbopack
  ignores `adjustFontFallback: false` alone), and the Arabic columns it overflowed are wider (Purchases' FX rate
  9.5rem, Cycles' ROI 8rem and Date 7rem, Shipments' dates 7rem); dashboard tile figures of 8+ digits no longer
  wrap — one line, stepping down in size only as far as the length needs, the line keeping the skeleton's height;
  the contracts table's Total and Paid are 10.5rem (4,000,000.00 EGP spilled 12px out of 8.5rem); the sales list
  fits 1280 (tight padding, Date no longer cut off at the left in Arabic, TC-COL-06.01); Analytics' Top Products
  fits its half of the page at 1280 and stacks below it (TC-COL-06.02). Fixed 2026-11-02, after CI: on Windows and Linux, whose scrollbars take room, every office card was 20px narrower than on the Mac — `html` reserved a 10px gutter for a bar the one-screen app frame never shows, beside `main`'s own — so Sales (972 in 954px) and Top Products (420 in 416) scrolled at 1280 and Shipments (1116 in 1114) at 1440; `html` keeps no gutter inside the app frame now, and the sales list is 956px (Order # 8rem, Actions 5rem, Customer from 6rem). The dashboard's Owed to lenders tile wrapped a line per two currencies plus two for the no-rate note, so the first row landed 34–50px taller than its skeleton; the currencies are one line cut at the edge, the note a warning sign with the full text on hover and to screen readers (owner chose this compact tile 2026-11-03). (The setup cycle's 5px Actions spill, seen then, is fixed 2026-11-04 above.) Fixed 2026-11-02: the Partners tab kept pre-payout figures after Mark paid (the first fix, refetchType 'all', joined the in-flight request instead of replacing it; refresh() now cancels it first). (Fixed 2026-11-01: CI's container name, and the web and
  storefront lockfiles that stopped `npm ci`.)
- **Browser tests run on GitHub only** (owner, 2026-12-22), on every push to `prod`. A release does not wait for them,
  so read the result after each push. On the Mac, only small quick tests.
- **No rate limiting in the API.** `POST /auth/portal/signup` is public; ten requests
  in a second all succeed. `@nestjs/throttler` is the fix; the limits are a
  judgement call nobody has made. The gateway limits two things only: ten wrong passwords close the login to an
  address for 15 minutes, and Claude connections can be registered 30 times in 15 minutes.
- **The missed-backup watch is not switched on.** The server backs itself up every night at 03:15 Cairo and restores each
  database copy to prove it (`docs/CONTABO_BACKUPS.md`). The watch that alerts the partners' phones when a night is
  missed is built, but its timer is off.
- **Queued features**: Confirm & paid in one step, Paid by on an expense, Edit order
  (saved), selling on Amazon (§17, six questions open).
- **Smaller**: `/inventory` returns every batch with no paging; system-written
  ledger reasons are stored in English; an old
  phone-alert registration with no language falls back to Arabic.

---

## How to work on it

```bash
cd /Users/abdallahhatem/Desktop/Projects/Personal/internal_system
npm run db:up                       # the local database; then each server in its own terminal
(cd apps/api && npm run start:dev)  # API :3001
(cd apps/web && npm run dev)        # office :3000
(cd apps/site && npm run dev)       # shop :3002
npm run db:reset                    # rebuild the local database; restart the API afterwards (CLAUDE.md §8)
(cd apps/api && npm run db:seed:history)   # optional: May–October 2026 of trading for Analytics
scripts/check-data.sh               # records the business could not have produced; every count should be zero
```

`npm run dev` still tries to open the removed `apps/storefront` as its third window; start the shop as above.

Branches: `prod` is production (CLAUDE.md §14). `master` and `dev` hold the old office. Edit order lives only on
`feature/edit-order` (`4bdbf1e`); its migration must not reach production unless it ships.

Agents get their own database and ports: `scripts/agent-env.sh <name>` and
`scripts/agent-servers.sh <name> start` (`docs/build-log/how-to-run.md`).

Read `CLAUDE.md` first — rules written after specific bugs, each naming the bug.
`.claude/LEARNINGS.md` carries the corrections that would otherwise be repeated,
including: docs move with the code in the same change (2026-10-19), keep flows
small, no e2e unless the owner asks, and never chain a production migration to
the push.
