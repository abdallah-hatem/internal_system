# Storefront sign-in

Guest checkout and phone-based order tracking work without any provider settings. The account page is at `/en/account` or `/ar/account`. A missing provider is disabled.

## Contabo review · 21 December 2026

The Google project SF Store has separate local and HTTPS clients. The latter is **SF Store - sfmotostore.com** with the exact redirect `https://sfmotostore.com/api/account/google`. The app is **In production** since 31 December 2026 (External): any Google account can sign in. It asks for `openid`, `email` and `profile` only, so Google asks for no review of the data. Its branding page holds the name S&F Moto, the home page, `/en/privacy`, `/en/terms` and the domain. Google checked the name and the logo the same day, once the store was open, and shows both to buyers. A new name or logo needs that check again: Branding → Save → Verify branding → Publish branding. The S&F business account signed in through Edge, reached empty order history, stayed signed in across reload and signed out. No orders were placed.

Run `python3 deploy/contabo/check-login.py` from the repository root with the review key file available. It checks Google redirects and cancelled sign-ins in English and Arabic. Both providers are configured on the review server. On 21 December 2026 Apple accepted the web callback, loaded the signed-in account and empty order history in Edge, and the session persisted across reload. Use `python3 deploy/contabo/check-login.py google apple` and complete a real sign-in for each provider in a browser. A cancellation test alone cannot establish successful authentication.

## Apple registration status

The store has its own primary App ID, **SF Moto** (`com.sfmotostore.app`), and its Services ID, also named SF Moto (`com.abdallahhatem.sfstore.web`), belongs to it since 23 December 2026. Until then it sat under another app, and Apple showed that app's name to buyers. The registered domain is `sfmotostore.com` and the return URL is `https://sfmotostore.com/api/account/apple`. The signing key belongs to this App ID only; its file and ID stay in the private settings. Apple does not allow "&" in these names. Apple shows the primary app's icon only once an app with an icon exists; until then it shows a plain one.

## Configure the servers

1. Apply the API migrations, including `20261219200000_shop_identity`, and regenerate the Prisma client. Deploy the updated API before enabling the storefront providers.
2. Set the storefront variables in `.env.local` for development or in the server environment for deployment. See [.env.example](.env.example). Generate two independent secrets with `openssl rand -hex 32`. Use the same `SHOP_TICKET_SECRET` on the API and storefront. Keep `SHOP_SESSION_SECRET` on the storefront only. Never use public variables for secrets.
3. Set `SHOP_ORIGIN` to the exact browser origin. Set the API's `STORE_ORIGIN` to match and the shop's `NEXT_PUBLIC_API_URL` to the API base ending in `/api/v1`. Use HTTPS in production.
4. For [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), register a web client and the exact redirect URI `http://localhost:3002/api/account/google` for the default development server, `http://localhost:3142/api/account/google` for the local shop demo, or `https://sfmotostore.com/api/account/google` for deployment. Set the Google client ID and secret.
5. For [Sign in with Apple](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/), associate a Services ID with the primary App ID, register the HTTPS domain and return URL `https://sfmotostore.com/api/account/apple`, and provide the team ID, key ID and private key. Use a registered HTTPS development domain for Apple testing. Allow the form POST to this callback.
6. Restart both servers. Test each login from checkout and account, cancellation, logout, and checkout as a guest. Clear saved credentials by signing out before changing users on a shared device.

Sessions expire after seven days. Each provider subject has separate order history, including when email addresses match. The account shows the newest 50 orders and fills in the most recent delivery details. Orders placed as a guest stay accessible through the existing order number and phone lookup.

## Order emails

Checkout starts with the verified Google or Apple email, falling back to the previous delivery email if the provider supplies none. A signed-in buyer must confirm a valid address by completing the email field. Guests can leave it empty. Editing the delivery email never changes which account owns the order.

On the API server set `SHOP_EMAIL_API_KEY` to a sending-only Resend key restricted to `sfmotostore.com` and `SHOP_EMAIL_FROM` to `S&F Moto <orders@sfmotostore.com>`. Use a separate key for production. Set `STORE_ORIGIN` to the storefront URL that recipients can open. For Apple Hide My Email, [register the sender with Apple and configure SPF or DKIM](https://developer.apple.com/help/account/capabilities/configure-private-email-relay-service/). Test a relay address and a regular inbox before launch.

Every status change triggers an email attempt in the checkout language when the order has a recipient and sending is configured. A failed send leaves the order intact. The office can still contact the buyer manually and buyers can always track with order number and phone.
