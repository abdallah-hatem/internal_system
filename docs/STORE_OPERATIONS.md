# S&F Moto Store operations

Updated 31 December 2026. The [store](https://sfmotostore.com) is open to everybody since 31 December 2026; ordering is still closed, with a countdown to 1 January 2027. The office's switch opens it, never the countdown: see [Opening the store](deployment.md#opening-the-store). The [office](https://admin.sfmotostore.com/) is live and opens with the ordinary office login. Both run on [our own server](CONTABO_REVIEW.md), whose database holds the real books since 2026-12-23. The old Vercel projects are paused, to be deleted.

The owner keeps the account directory, receipts, recovery notes and exact credential locations in `docs/STORE_ACCESS.local.md` on the setup Mac. Git excludes this file. A fresh clone will not contain it. Keep an encrypted backup of the private inventory and credentials separately.

## Who handles what

| Task | Where to manage it | Current setup |
|---|---|---|
| Renew or transfer `sfmotostore.com` | [Spaceship](https://www.spaceship.com/) | One-year registration from 20 December 2026. Auto-renew was on at purchase. Check the payment method and renewal price before December 2027. |
| Change nameservers or DNSSEC delegation | Spaceship domain settings | Delegated to Cloudflare. DNSSEC restored after migration. |
| Edit DNS records | [Cloudflare](https://dash.cloudflare.com/) → sfmotostore.com → DNS | Preserve incoming mail and Resend records when changing web hosting. |
| Receive customer replies | Cloudflare → Email Routing → Routing rules | Only `orders@sfmotostore.com` forwards to the verified business Gmail. Catch-all is off. The former personal destination is no longer on the rule. |
| Send order notifications | [Resend](https://resend.com/domains) → sfmotostore.com | API sends as `S&F Moto <orders@sfmotostore.com>`. Check [email events](https://resend.com/emails) for delivery or bounces. |
| Manage the logo | Business Google Account → Personal info | [S&F avatar](../apps/site/public/images/sf-email-avatar.png) uploaded and public. Google verified the orders address as an alternate sign-in. Gmail still showed a default sender image on the last test. |
| Manage buyer login | [Google Cloud](https://console.cloud.google.com/) and [Apple Developer](https://developer.apple.com/account/) | Both work. The Google app is "In production" since 31 December 2026: any Google account can sign in. Guest checkout remains available. See [store sign-in](../apps/site/AUTH.md). |
| Be found on Google | [Search Console](https://search.google.com/search-console) → `sfmotostore.com`, same business Google Account | Ownership proven 31 December 2026 by a TXT record in Cloudflare; keep the record. What else to send there: [Opening day](deployment.md#opening-day-being-found-on-google). |

The orders address is a forwarding alias with no separate inbox or password. Outgoing notifications use the API key. Replies written from Gmail may expose the Gmail address. Sending manually as the domain address has not been verified.

## DNS snapshot

Use the current provider dashboards when rebuilding. These are observed records, not a complete zone export.

| Name | Type | Observed value or purpose |
|---|---|---|
| @, www | A | The S&F Contabo VPS, "Proxied": through Cloudflare. |
| admin, api, practice, practice-admin | A | The same server, "DNS only": straight to it. |
| media | R2 | The public pictures' bucket. |
| @ | NS | `elisabeth.ns.cloudflare.com`, `mustafa.ns.cloudflare.com` |
| Parent delegation | DS | Published, key tag 2371, algorithm 13, digest type 2. Obtain current values from Cloudflare before changes. |
| @ | MX | 63 `route2.mx.cloudflare.net`, 76 `route3.mx.cloudflare.net`, 77 `route1.mx.cloudflare.net` |
| @ | TXT | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| @ | TXT | `google-site-verification=…` Google's proof of who owns the domain (31 December 2026). Removing it takes Search Console away. |
| send | CNAME | `send.forge.rmta.net` for Resend's return path. Its target supplies MX and SPF. |
| resend._domainkey | TXT | Resend DKIM public key. Copy the active record from Resend if needed. |
| _dmarc | TXT | `v=DMARC1; p=none;` monitoring policy |

To check delegation, query `dig +short NS sfmotostore.com` and `dig +short DS sfmotostore.com`. For mail, check the root MX and TXT, the send CNAME, DKIM and DMARC against this table. Avoid adding a second SPF policy at the same hostname.

## Runtime and launch

- The local demo uses [store](http://localhost:3142/en), [office](http://localhost:3143/en/login) and [API](http://localhost:3141/api/v1). Keep `SHOP_ORIGIN` and `STORE_ORIGIN` aligned. `NEXT_PUBLIC_API_URL` ends in `/api/v1`. Local links in test messages only work with the local server available.
- The [order service](../apps/api/src/modules/shop/shop-orders.service.ts) builds buyer updates. The [mail service](../apps/api/src/modules/shop/shop-email.service.ts) sends [HTML receipts](../apps/api/src/modules/shop/order-html.ts) plus plain text. Guests may omit email. The order remains valid if delivery fails. Check the office order and Resend separately.
- Coolify builds and runs the API, store and office from the `prod` branch, behind the gateway. The server releases each push to `prod` without waiting for CI (owner, 2026-12-22): see [deployment](deployment.md). Before ordering opens, test a guest and a signed-in purchase against the [pre-launch audit](build-log/notes/2026-12-20-store-office-prelaunch.md).
- Create a separate domain-restricted, sending-only Resend key for production. Set `SHOP_EMAIL_API_KEY` and `SHOP_EMAIL_FROM` on the API only. Restart and check one controlled order before retiring a replaced key. Keep test capture scripts off production.

## Delivery checks and incident history

1. **Outbound** — Place a controlled order with an approved test inbox. Check receipt, confirmation, shipping and delivery in Resend and in the mailbox. Confirm the sender, payment total, language and order link. All four messages reached Gmail during the local cash-on-delivery test.
2. **Inbound** — Send a unique subject from a different mailbox to `orders@sfmotostore.com`. In Cloudflare → Email Routing → Activity log, open the event and expand the forwarding action. Confirm the exact destination, then check the business inbox and Spam. Allow for reporting delay. A forwarded event alone does not prove inbox placement.
3. **Observed results** — Earlier Google verification messages hit Gmail's temporary rate limit `421 4.7.28`. A later link succeeded. After switching to the business inbox, the first test showed Forwarded but could not be located in Gmail. The second appeared in the business inbox and was opened. Monitor real replies for recurrence.
4. **Changing destinations** — Verify the replacement mailbox first, edit the existing orders rule, leave catch-all disabled, then repeat step 2. Any change also affects who receives Google verification mail. Confirm the owner has independent account recovery before changing routing.
