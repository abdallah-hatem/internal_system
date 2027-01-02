# Deployment

Updated 31 December 2026. S&F Moto runs on its own server, a Contabo VPS, through Coolify. The `prod` branch is
production. The server's database holds the real books since 2026-12-23.

| app | directory | Coolify application | address |
|---|---|---|---|
| API | `apps/api` | `sf-api` | `api.sfmotostore.com`, and `/api/v1/*` on the other two |
| Office | `apps/web` | `sf-office` | `admin.sfmotostore.com` |
| Shop for riders | `apps/site` | `sf-shop` | `sfmotostore.com` (open to everybody since 2026-12-31) |

**Cloudflare stands in front of the store only** (since 2026-12-28): `sfmotostore.com` and `www` are "Proxied" in its DNS; the
office, the API and the practice shop go straight to the server. `www` is sent to `sfmotostore.com` by a redirect rule there.
The gateway takes the visitor's address from `CF-Connecting-IP`, only when one of Cloudflare's own addresses brings it; the same
holds for the country and city of a visit (§25), which need Rules → Managed Transforms → "Add visitor location headers" on. Scripts
that open the store must send a User-Agent of their own: Cloudflare refuses Python's (error 1010). To take Cloudflare away,
switch the `sfmotostore.com` record to "DNS only". Encryption mode there is Full; "Flexible" would loop.

Product and banner pictures are served from `media.sfmotostore.com`, a public Cloudflare R2 bucket. A small gateway,
`sf-gate` ([gate.mjs](../deploy/contabo/gate.mjs)), stands in front of all three apps. PostgreSQL 18 runs beside them in
`sf-review-db`. The name is left over from the review stage: it is the real database. Never reset, seed or replace it.

Related: [how the server is set up](CONTABO_REVIEW.md), [backups and recovery](CONTABO_BACKUPS.md),
[domain, mail and opening checks](STORE_OPERATIONS.md).

---

## Shipping a release

Push to `prod`, only when the owner says so. The server does the rest:

1. `sf-release.timer` looks at `prod` every three minutes and runs [release.sh](../deploy/contabo/release.sh).
2. It does not wait for CI (owner, 2026-12-22) while `/opt/sf/release-now` exists. A CI run that has already failed
   still stops it. Delete that file to wait for CI again.
3. It stops when a migration in the code is not on the database, when the disk is short, or when ordering is
   open while the store is still behind Coming Soon (once the store is open, ordering is the office's own switch).
4. Coolify builds and starts `sf-api`, `sf-shop` and `sf-office`, one after another. A failed build gets a second try.
5. [check.py](../deploy/contabo/check.py) runs read-only checks against the live addresses. If anything fails, the
   apps already switched go back to the previous commit, and `/opt/sf/failed-<commit>` stops a retry of that commit.
6. When everything passes, `/opt/sf/deployed.sha` holds the new commit and older images are deleted.

After a push, watch CI and fix what it finds. "Shipped" means `deployed.sha` is the new commit, not that the push went
out. The log is `journalctl -u sf-release`; each app also has its own Deployments page in Coolify. To pause releases,
create `/opt/sf/paused`; remove it to go on.

The scripts under `/opt/sf` are installed copies. A push does not update them: after changing `release.sh`, `check.py`,
the Coolify scripts or a systemd unit in `deploy/contabo`, install the new copy on the server.

### Migrations

A release never changes the database. Review and apply each new migration on its own, before its release:

- Run `prisma migrate deploy` from an API image that holds the new migration, on the `sf-review` network with
  `/opt/sf/api.env` ([Redeployment](CONTABO_REVIEW.md#redeployment), step 4). The API image carries the Prisma CLI.
- Until it is applied, `release.sh` stops with "Migration review required" and the old version keeps running. It tries
  again at the next check.
- The old code runs on the new schema until the release finishes, and the apps switch one at a time. Keep migrations and
  API changes compatible with the release before.
- When a release changed how records are written, look for records the business could not have produced (CLAUDE.md §7).
  `scripts/check-data.sh` reads the local container, so it needs a restored copy there.

---

## Environment variables

Secrets live only in root-owned files on the server, mounted into the containers at `/run/keys`: `/opt/sf/api.env` for
the API, `site.env` for the shop, `gate.env` for the gateway, `db.env` for PostgreSQL. Coolify stores only the public
build settings. The full list for the API, with comments, is [.env.example](../apps/api/.env.example).

On the **API**:

| variable | what it is | if it is missing |
|---|---|---|
| `DATABASE_URL` | the server's own PostgreSQL | nothing starts |
| `JWT_SECRET` | generate one, below | **the app refuses to boot**, on purpose |
| `WEB_ORIGIN`, `STORE_ORIGIN` | the office's and the shop's addresses | a browser on that address cannot call the API from another one |
| `CRON_SECRET` | generate one, below | the `/jobs/*` addresses refuse every request, the missed-backup alert included |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | a pair from `npx web-push generate-vapid-keys`; on this server since 2026-12-22, a pair of its own | no phone alerts; the log warns and the bell still works |
| `VAPID_SUBJECT` | a `mailto:` for the push services | a placeholder is used |
| `R2_*` (five) | the public picture bucket | pictures go to the server's disk; with only some of them set, the API does not start |
| `R2_PRIVATE_*` (three) | the private bucket for payment screenshots and request photos | those files go to the server's disk, which the backup does not cover; the same rule for a half-filled set |
| `SHOP_TICKET_SECRET` | the same value as the shop's | shop sign-in does not work |
| `SHOP_EMAIL_API_KEY`, `SHOP_EMAIL_FROM` | Resend, for order emails | no order emails |
| `AI_API_KEY` (+ `AI_PROVIDER`, `AI_MODEL`, `AI_BASE_URL`, `AI_DAILY_LIMIT`) | the office chat's model | the chat says it is not set up; nothing else changes |
| `PUBLIC_BASE_URL` | the API's public address | the assistant's sign-in addresses are read from forwarded headers, which the gateway sets itself |

Built into the **office** and the **shop** ([coolify-apps.php](../deploy/contabo/coolify-apps.php)), so a change needs a
rebuild: `NEXT_PUBLIC_API_URL` (the app's own address plus `/api/v1`), `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_MEDIA_URL`.
The shop's sign-in settings are in [AUTH.md](../apps/site/AUTH.md).

Generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

`JWT_SECRET` is checked at boot. Unset, under 32 characters, or a placeholder like `CHANGE_ME_IN_PRODUCTION`, and the
server will not start: with no secret every login succeeds and every token can be forged.

## Scheduled jobs

The API is a process that stays up, so its own `@Cron` timers run the jobs: unpaid shop orders every 5 minutes, stock
holds every 30 minutes, overdue instalments and samples reminders once a day,
the dollar and dirham rates once a day (tried up to three times). `GET /api/v1/jobs/sweep-holds` and
`/api/v1/jobs/overdue-payments` and `/api/v1/jobs/exchange-rates` run the same work by hand with `CRON_SECRET`; running both is harmless.

---

## Told when it is down
Everything inside the server can say it is well only while the server is on, so something outside has to ask (owner
2026-12-27: UptimeRobot). It asks **`https://sfmotostore.com/up`** every 5 minutes. The gateway answers that address to
anybody, before the preview gate: it opens the store's first page, the office's login and the API's shop settings (read from the
database), and says `store ok / office ok / api ok` with 200, or 503 with the one that is DOWN. The answer is kept 20
seconds, so asking often costs nothing. The store's own address would not do: it says nothing of the office, and behind
Coming Soon the gateway answers it, whatever is behind.

The monitor: type HTTP(s), that address, 5 minutes, alert after it is down twice in a row, to each partner's email and the
UptimeRobot app on their phones. A release restarts the store and the office for a few seconds; two in a row does not
ring for that.

## The practice shop

Buying from real phones, with real mail and alerts and nothing real behind it (owner, 2026-12-23). Files are in
`deploy/contabo/practice/`; on the server it is `/opt/sf-practice`, Docker project `sf-practice`, with
`/data/coolify/proxy/dynamic/sf-practice.yaml` as its route.

- `practice.sfmotostore.com` opens only with a private link (`/enter?pass=…`, kept 14 days in a cookie).
  `practice-admin.sfmotostore.com` has its own login. Keys are in `~/.config/sf-store/practice/`, never in the repo.
- Its network holds only its own database, API, shop, office and gateway. **Never join it to `sf-review`** and never give
  it a key from `/opt/sf`. It is outside Coolify, the release and the backups: a release does not update it.
  `bash /opt/sf-practice/update.sh` does (about ten minutes): it brings it to the live version, keeps its orders, products and
  settings, and puts the old version back if the new one does not answer.
- **A branch that is not live yet** goes there without GitHub. From the branch, its files go to `/opt/sf-practice/src`
  (`git archive HEAD | ssh … 'mkdir -p /opt/sf-practice/src && tar -x -C /opt/sf-practice/src'`), then on the server
  `bash /opt/sf-practice/update.sh <its commit>`. It builds the API too, and applies the branch's migrations to the
  practice database only. The next plain `update.sh` puts the live version back; the new columns stay, unused.
- One page opens without the private link: WhatsApp's own reader gets the confirm link's page and its picture, to draw the
  card in the chat. A buyer's phone still needs the private link first.
- Its gateway refuses shop orders and shop accounts through the office address, since those send mail to any address.
- It is made of a seeded database (`npm run db:seed:shop`) with new passwords, the live API image tagged
  `sf-practice-api`, and two builds with its own addresses (`build.sh` there waits for a running release first).

To remove it: `docker compose -p sf-practice down -v` in `/opt/sf-practice`, delete the route file, the folder and the
three `sf-practice-*` images, the two DNS records, and the "practice shop" key in Resend.

---

## Opening the store

Two switches, apart from each other (owner, 2026-12-31):

| | What it does | Where |
|---|---|---|
| **The store is public** | Coming Soon and the preview key go; anyone can browse, and search engines may list it | the file `/opt/sf/preview/open` on the server |
| **The shop takes new orders** | checkout opens | the office: Website CMS → Shop |

- To open the store: `touch /opt/sf/preview/open`. The gateway reads it at every request, so it counts at once, with no release.
  To put Coming Soon back: `rm /opt/sf/preview/open`. Then `cd /opt/sf && SF_CHECK_KEYS=/opt/sf/gate.env python3 check.py`:
  it checks whichever state it finds.
- Open, the gateway lets through every page and, of the API, only `/api/v1/public/shop/…` (read, and POST for orders, visits and
  the like). The office, `api.` and Claude's connection are as they were. It also drops `noindex` (the store's own pages say
  what is not to be listed), lets Cloudflare keep built code, and refuses to be shown in a frame anywhere but the office.
- **Install `check.py` and `release.sh` on the server before opening.** The older copies expect Coming Soon, so a release would
  be put back.
- **The Google sign-in app must be "In production"** (Google Cloud → Google Auth Platform → Audience), or Google refuses every buyer
  who is not on its list of testers. Done 2026-12-31. Its name and logo show since Google checked them that day, which needs the store
  public and the domain proven in Search Console: [store sign-in](../apps/site/AUTH.md).
- The countdown to the first day of ordering is a day in the same Shop settings, and opens nothing by itself
  ([§24](business/24-public-shop.md)).

## Opening day: being found on Google

What the store does by itself is in [§24, "Being found on Google"](business/24-public-shop.md). This is what is left for the
day it opens, in this order. The accounts are the owner's to make. Checked on Google's own help pages 2026-12-27.

1. **Take the store out of hiding** ("Opening the store", above). Behind Coming Soon the gateway tells search engines to stay
   out: `X-Robots-Tag: noindex, nofollow` on every answer. The office, the API and the practice shop always keep it. While it is
   on, nothing below has any effect. `check.py` checks all of this; by hand:
   - `curl -sI https://sfmotostore.com/ar | grep -i robots` prints nothing; the same for `admin.` still prints `noindex`.
   - `https://sfmotostore.com/robots.txt` and `/sitemap.xml` open without the preview key, and the site map lists the products.
   - A product's page opened with a wrong address (`/en/p/nothing`) answers 404, not Coming Soon.
2. **`www` to the main name.** `www.sfmotostore.com` leads to `https://sfmotostore.com` for good (301 or 308), with the rest of
   the address kept. Two names for one shop share what each earns.
3. **Google Search Console** (search.google.com/search-console). Done 2026-12-31: domain proven, site map sent, `/en` and `/ar` asked for. How: add `sfmotostore.com` as a *domain*, which covers `www` and
   both languages, and prove it with the TXT record it gives, in Cloudflare's DNS. Keep the record. Then Sitemaps → send
   `https://sfmotostore.com/sitemap.xml`, and URL inspection → "Request indexing" for `/ar`, `/en` and the best sellers.
4. **Bing Webmaster Tools** (bing.com/webmasters): it can take the site over from Search Console. Send the same site map.
5. **Google Merchant Center** (free listings; Egypt and EGP are supported): add the shop, prove the address, and add two files
   as scheduled fetches, once a day: `https://sfmotostore.com/feeds/products-ar.xml` (Arabic, Egypt) and
   `https://sfmotostore.com/feeds/products-en.xml` (English, Egypt). No page of the store links to them.
   - It asks for a **return and refund policy** that is easy to find, saying what the buyer does, in how many days and when the
     money comes back. Ours waits for a lawyer (§24): finish it first, or the products may be refused.
   - Every product needs a photo, or it is left out of the files. Where a product names its maker, add a "Brand" row to its
     specifications («الماركة») in the office.
6. **Google Business Profile** (business.google.com): only for a business with a place that customers can visit, or that goes
   to its customers itself. A shop that only sells online and sends a courier does not appear to qualify. If there is a place
   buyers can come to, make one, with the same name and phone as the store.
7. **After a week, and then monthly:** Search Console → Pages (what was left out, and why), Performance (what people typed: a
   word that is searched and that no page says is the next guide to write), and Core Web Vitals.

---

## The old office on Vercel

Until 2026-12-23 the office ran on three Vercel projects with a Neon database, from the `master` branch. The projects
are paused, to be deleted. The Neon database is an old copy. **Never copy it over the server's database.** Commit
`c99dbc1b` removed the Vercel settings and storage code, `apps/storefront`, the nightly Neon backup and the
`ship-prod`, `prod-set-login` and `prod-reset-partners` scripts from `prod`. How it was deployed is in this file's git
history.
