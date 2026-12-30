# The S&F Moto server (Contabo) • updated 23 December 2026

## Scope

This server is production. It began on 21 December 2026 as a review copy of the old office, and its database holds the real books since 2026-12-23 (owner). Many names still say "review" (`sf-review-db`, `sf-review-postgres`, the `sf-review` network): they are the live ones. Never reset, seed or replace that database. The old Vercel projects are paused, to be deleted, and their Neon database is an old copy: never copy it over this one. How to ship is in [deployment](deployment.md). EGOH was a local documentation and source reference only. It has no infrastructure, secrets or DNS shared with S&F.

| Address | Without a preview key | Intended reviewer |
| --- | --- | --- |
| https://sfmotostore.com | Bilingual Coming Soon page, until the file `/opt/sf/preview/open` opens it to everybody ([Opening the store](deployment.md#opening-the-store)) | Store key |
| https://admin.sfmotostore.com | Ordinary office sign-in (owner, 2026-12-22) | No key |
| https://api.sfmotostore.com | HTTP 403, except Claude's connection (`/mcp`, `/oauth/*`, `/.well-known/oauth-*`), which asks for a partner's own login (owner, 2026-12-23) | Staff key and normal endpoint authorization |
| http://127.0.0.1:18000 | Requires local SSH tunnel | Coolify owner |

Cloudflare holds three DNS-only A records pointing at the S&F Contabo VPS. The previous proxied apex addresses were 54.149.79.189 and 34.216.117.25. Mail and DNSSEC were not changed. Traefik terminates HTTPS for each name with Let's Encrypt HTTP validation. Keep ports 80 and 443 available for renewal.

## Access and isolation

The office has no preview key since 2026-12-22: its own login is the lock, and the gateway closes that login to an address for 15 minutes after ten wrong passwords. The public catalogue endpoints stay refused there. The store and API addresses still need a key: open /__preview on that hostname and enter it. The form issues a signed host-only Secure, HttpOnly, SameSite=Strict cookie for 24 hours. For automated checks use X-SF-Preview on each request. Never use keys in URLs, screenshots or shared logs. Clear site data to end access early. Rotate the relevant key in gate.env and recreate the gateway to invalidate existing cookies. Keep the staff key private even when sharing storefront access.

The gateway answers every page and API response with `no-store` (an open store: its pages with `no-cache`, and what else the app allows). The exception is built code: a successful `/_next/static/` response is sent as `private, max-age=31536000, immutable`, so a browser keeps it and does not download the office again on every opening (owner, 2026-12-23). The file names carry their contents, so a release brings new names. `check.py` checks both rules.

The local, ignored CONTABO.local.md records the tunnel command and credential locations. The Coolify owner signed in through Edge. Registration and management ports are private. The dedicated SSH key is pinned to the Contabo host. Password SSH is disabled in /etc/ssh/sshd_config.d/00-sf.conf. The sf-ingress systemd unit loads /etc/sf-ingress.nft before Docker. It permits inbound TCP 22/80/443 and UDP 443 plus address configuration and established traffic. Preserve console recovery before changing network or SSH rules.

Coolify 4.7.13 and Docker run on Ubuntu 24.04. Coolify project SF Moto contains sf-gateway (named sf-review until 2026-12-22; the Docker network, database and volume keep that name). Its default environment label is production, and it is the real one. The separate sf-review-db PostgreSQL 18 container uses sf-review-postgres mounted at /var/lib/postgresql on the sf-review network with no published port. Restart policy is unless-stopped. Preserve this volume independently of the app service.

On 21 December the public schema was copied with pg_dump custom format and restored in a transaction with ownership and ACLs omitted. OAuth clients, OAuth refresh tokens, session refresh tokens, used nonces and push subscriptions were excluded from the data. Baseline counts were 19 products and 139 financial transactions. The database contains confidential business records and password hashes. The private dump of that day is not an off-site backup; the [nightly backup](CONTABO_BACKUPS.md) is. No production blob credentials, email, push, AI or social sign-in keys were provisioned with the copy. Migrations through 20261220204000_home_banners_delivery_pin succeeded on the copy. The file_assets table had zero rows. The default shop_orders_open flag was verified false. Checkout stays closed until the owner opens the shop.

Phone alerts need `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `/opt/sf/api.env`. This server has had its own pair since 2026-12-22 (owner). Without them only the bell rings. An alert set up in the old office does not carry over: each partner turns alerts on again, in the app installed from admin.sfmotostore.com. Changing the pair ends every registration, so keep it.

## Git and deployments

The VPS checks the public GitHub repository every three minutes with `sf-release.timer`. Since 2026-12-22 (owner) a push is released as soon as it is built, without waiting for CI, while `/opt/sf/release-now` exists; a CI run that has already failed still stops it. Delete that file to wait for CI again. GitHub holds no VPS key. Keep write access to this branch limited to trusted maintainers. The service uses the Coolify-generated Compose project. PostgreSQL and the uploads volume persist across releases.

Install the reviewed release.sh and check.py from deploy/contabo in /opt/sf, and both sf-release unit files in /etc/systemd/system. Run systemctl daemon-reload and systemctl enable --now sf-release.timer. Changes to these installed scripts and Compose infrastructure need separate review and installation. Run bash /opt/sf/release.sh --check for CI status. Inspect journalctl -u sf-release and /opt/sf/deployed.sha for results. Pause with /opt/sf/paused and remove that file to resume.

The script compares migration names with the live database before building, and stops when one is missing. Review and apply a new migration separately, before its release (Redeployment, step 4). Coolify builds each application at the released commit. A failed build or HTTP check returns the applications to the previous commit and restores the gateway files. Inspect failed-<commit> before retrying. Restarts can briefly interrupt the office. The script and `check.py` also require checkout to be closed: change those checks deliberately when the shop opens, or releases stop.

### Builds in Coolify

Coolify builds and runs `sf-api`, `sf-shop` and `sf-office` as applications in SF Moto, from the `prod` branch. Each has its own Deployments page with status, live log and history. The `sf-gateway` service keeps only the preview gateway. `release.sh` still decides when to release: it checks CI (with `/opt/sf/release-now` present, the owner's default since 2026-12-22, it does not wait for a run still going, but a failed run stops it), checks that checkout is closed and that no migration is missing, then queues the three deployments one after another and runs `check.py`. If anything fails it returns every app it touched to the previous commit. After a release passes, older images are deleted, so going back later rebuilds the earlier commit.

- Auto deploy is off and the applications have no domain. The gateway reaches them on the `sf-review` network as `sf-api`, `sf-site` and `sf-web`. Never add a domain to them: that would bypass the preview lock.
- The Deploy button in Coolify skips the CI, checkout and migration checks. Let the release timer deploy.
- The apps switch one at a time, so for some minutes a new API can serve the previous store and office. Keep API changes compatible with the release before.
- Secrets stay in `/opt/sf/*.env` and are mounted at `/run/keys`. Coolify stores only the public build settings.
- `coolify-apps.php` creates or updates the applications. `coolify-deploy.php` queues one deployment. Install both, `health.mjs` and `release.sh` in /opt/sf.
- Server CPU and memory graphs are under Servers, localhost, Metrics. They keep seven days.

## Image storage

The store shows product photos straight from the media domain, which Cloudflare caches, at the stored size that fits (thumb 200, card 800, original 1600: `apps/site/src/lib/photo-loader.ts`; owner 2026-12-23). Its own server resizes only the hero picture and the InstaPay code.

Only generated product and banner WebP files go to sfmoto-media. Both interfaces use https://media.sfmotostore.com. Public image links work even during preview, so keep proofs and customer requests on private storage. New uploads get unique names. Cache lifetimes are one day in browsers and seven days on Cloudflare. Purge deleted objects separately when immediate removal is required. Set NEXT_PUBLIC_MEDIA_URL in both frontend builds and supply the five R2 settings only to the API. Keep uploads backed up separately. The media bucket must never contain database backups.

### Private files

Buyers' payment screenshots and shops' request photos go to a second bucket, `sfmoto-private`, with no public address (`apps/api/src/modules/files/r2-private.ts`). They open only through the API's guarded routes. It uses `R2_ACCOUNT_ID` plus `R2_PRIVATE_BUCKET`, `R2_PRIVATE_ACCESS_KEY_ID` and `R2_PRIVATE_SECRET_ACCESS_KEY`, in the API's settings only. Its key must open that bucket and nothing else. Never enable r2.dev or a custom domain on it.

- The API does not start on half of these settings, or when the private bucket is the public one. With none of them it keeps such files on the server's disk, which the nightly backup does not cover: set them before orders open.
- A failed save is an error to the buyer, never a quiet copy on disk. Nothing in the app deletes a payment screenshot.
- The 54 product photos left in the `sf-uploads` volume were deleted on 2026-12-22 (owner), after each was compared byte for byte with its copy in R2. The volume is empty. Keep it until the private bucket is in use.

## Redeployment

1. Use the S&F host guard in the local notes. Keep /opt/sf private. db.env belongs to PostgreSQL. api.env, site.env and gate.env are read-only container mounts. Keep the ticket secret identical only between API and site. Use independent signing keys for all other purposes.
2. Sync only the allowlisted source under /opt/sf/build. Include the site mock/data.ts file for fixture type checking. The Dockerfile ignore list excludes environment files, private notes and keys. Build from the repository root with deploy/contabo/Dockerfile. Use target api, and target ui with APP=site or APP=web. Set NEXT_PUBLIC_SITE_URL=https://sfmotostore.com and NEXT_PUBLIC_API_URL to the corresponding frontend origin plus /api/v1 at build time. SSR uses the internal API hostname. Do not publish these images.
3. Use a new immutable local tag per release. Since 2026-12-22 the images are built by the Coolify applications (Builds in Coolify, above), and deploy/contabo/compose.yaml holds only the gateway. Review build logs in /opt/sf. The following manual procedure is for recovery.
4. This is the live database: have a fresh verified backup first. Run Prisma migrate deploy only in an API container on sf-review with /opt/sf/api.env, from an image that holds the new migration. Verify the default site_settings row exists with shop_orders_open=false before switching routes. Never run seed or reset.
5. Mount deploy/contabo/gate.mjs and soon.html under /opt/sf/preview with apps/site/public/images/hero-headset.png copied as hero.png. Copy apps/site/public/sf-moto.svg and apps/site/public/images/sf-email-avatar.png into that directory too. The gateway serves the tab and touch icons even when the store is closed. Use the Coolify service compose definition and the external networks in deploy/contabo/compose.yaml. Keep all app ports unpublished. Apply deploy/contabo/routes.yaml under /data/coolify/proxy/dynamic/sf-review.yaml only after verifying the gateway.
6. Check HTTP redirects, trusted HTTPS, the public page, a deep link, missing and invalid keys, preview access, office login page, catalog data and checkout closure. Review logs without printing secrets or customer data.

## Rollback and launch

To suspend previews, route traffic to an isolated Coming Soon gateway without the app network. The server keeps only the three running images (owner 2026-12-22): a release that fails its checks puts the old ones back by itself, and once it passes they are deleted, so going back later means releasing the earlier commit again, and only if the database schema still suits it. Never put an old snapshot over the live database to go back. Undoing the approved DNS change would take the live office offline, so do it only with the owner's word: restore the two original proxied apex records and remove only the newly added admin and api records. Preserve all mail records.

"Launch" here means opening the shop to the public; the office is already live, and its data is already here. Before it, obtain owner approval, take a fresh backup and test restore, configure the shop's integrations, test orders and notifications, and prepare a separate public routing policy. Never simply remove the preview gate.

## Records of the set-up, 21 December 2026

The sections from here to "Checkout and media regression checks" are history, written while this was still a review copy. Where they differ from the sections above, the ones above are right.

### Verification record

Coolify showed Running in Edge for sf-review. The four containers sf-gate, sf-site, sf-web and sf-api ran with no published host ports. The database remains outside the Coolify lifecycle. The temporary Coming Soon container was removed after switching Traefik to sf-gate. The temporary Coolify setup token was revoked and deleted, and the management API was disabled again. Use the dashboard for future service operations.

The review images carry the 20261221 tag. Run python3 deploy/contabo/check.py on the owner's Mac after DNS resolves. Verified the three TLS certificates at the intended IP, HTTP redirect, public Coming Soon and tab logo, hidden catalog and staff endpoints, invalid keys, cross-role rejection, header access and signed cookie access to /en and /en/login. The first cold request during startup failed before Nest was ready. It succeeded before switching public traffic. Coolify reports process state only. Check the HTTP responses after each deployment.

During initial DNS propagation the Mac's router resolver returned no A answers for the two new subdomains, including after a cache flush. Edge showed DNS_PROBE_FINISHED_NXDOMAIN. Cloudflare and Google public DNS both returned the correct addresses. HTTPS checks used the VPS IP with the original hostnames and certificate validation. No system DNS overrides were installed.

The snapshot has 19 products with slugs, zero published and two otherwise eligible at current B2C prices. The catalog correctly returns an empty list. No publishing flags were changed. The admin hostname later resolved on the Mac. The root now redirects locked visitors to `/__preview`, while protected routes still return 403 without staff access. After resetting only the review owner’s password, Edge reached the authenticated dashboard. No real checkout was attempted.

### Ledger reconciliation on 21 December 2026

The initial snapshot had 139 ledger entries. A read-only comparison of transaction IDs against the live office found one subsequent server expense and no review-only entries. A single transaction on `sf-review-db` copied the expense, one partner credit, two cycle allocations and one audit event with their original IDs. The review ledger reached 140 entries. Both the credit and the combined allocations matched the expense. The review password was verified unchanged. Private reconciliation details are in the ignored local Contabo notes.

This was a one-time transfer. Later live entries need a new comparison by ID. Check linked records and totals before importing anything. Restoring the original snapshot would lose the reconciliation and the review password reset.

### Review release and product media • 21 December 2026

The store, admin and API ran revision `3fda2ef2` on the isolated Contabo environment. The owner approved a one-time review deployment after builds, unit tests and a targeted upload check. The [full CI run](https://github.com/abdallah-hatem/internal_system/actions/runs/50701199949) continued independently. It finished with 195 end-to-end failures and 20 visual failures. All 215 were also listed in the [earlier v2 run](https://github.com/abdallah-hatem/internal_system/actions/runs/50633198046). One additional refresh test passed on retry. The normal `sf-release.timer` still checks the full CI result for the latest `prod` commit before deploying. Keep checkout closed and review the remaining browser failures before launch.

The public media domain is `media.sfmotostore.com` on Cloudflare R2. Keep the bucket restricted to public product and banner images. Payment proofs, customer files and backups must stay private. The reviewed catalog has 18 primary product photos and 54 image records. The white 177-piece kit has no verified photo and stays blank.

For a repeat check, add a temporary secondary photo to a review product with a known primary. Confirm the original, card and thumbnail WebP objects match the authenticated downloads and the CDN, including a cache hit on a repeat request. Remove only the temporary upload and verify the three objects are gone at the origin and the previous primary remains. The candidate API and deployed admin API both passed this check. Deletion at origin does not demonstrate immediate CDN eviction. The local browser test TC-CAT-07 covers the file chooser, reload, image decoding, deletion and the empty state using a disposable product.

### Preview sign-in · 21 December 2026

The review VPS runs the updated gateway and the store has the HTTPS Google client in its private runtime file. Only the store and gateway were restarted. No changes to checkout, the API, admin or database were needed. Include the gateway change in the next approved prod push so future releases retain it.

The main preview cookie stays SameSite=Strict. Account and checkout use a same-origin referrer policy so form submissions include their origin; since 2026-12-24 every store page says the same of itself (`referrer` in `apps/site/src/app/[locale]/layout.tsx`), because Account reached by a tap still runs under the policy of the page first opened. On a permitted sign-in start, the gateway issues a signed HttpOnly Secure SameSite=None return cookie for ten minutes, valid only for the chosen provider callback and its expected method. A successful or cancelled callback redirect replaces it with a 30-second cookie limited to the destination account or checkout page. It is cleared on arrival. The site verifies the separate login flow and provider identity. No public route exemption was added. Recheck the public gate with check.py and provider returns with check-login.py after changes. Never log callback query strings, cookies or form bodies.

To disable Google, remove only GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from the private site environment, preserve its ownership and mode, and recreate the storefront service. Confirm the button is disabled and the public gate checks pass. Keep the separate local client intact.

## Checkout and media regression checks

- Keep the server's own checkout closed and customer mail disabled. Use only a disposable copy with a consenting test recipient for a real notification test. Check the receiving mailbox, including Spam, separately from the provider delivery event.
- The store image optimizer evaluates the allowed domains at startup. Supply the same public media and API origins when building and running the UI. In the running site, pipe `deploy/contabo/check-thumbnail.mjs` into `node --env-file=/run/keys --input-type=module - "$PUBLIC_CARD_URL"` with a public product card URL. Check WebP responses for widths 128 and 640. Never use payment proofs for this check.
- Use transparent PNG or WebP catalog inputs. Check original, card and thumb against dark and light surfaces. Use fresh keys for every version so immutable caches can retain earlier files. Keep the rollback key manifest private. The store and admin read the same file records. Emails never embed these files.
- Only Leaflet tile requests disclose the site origin. Keep the restrictive default for other requests. Check Cairo streets at default zoom, choose and confirm a pin, then check coordinates on the office order.
- Gmail marked Apple-forwarded tests as Spam even with authentication passing. Keep the relay address private. Never substitute a customer's real email automatically. Check reputation and actual inbox placement again before launch.
