/**
 * A stand-in for the email service, for the shop's real-API tests only.
 *
 *   NODE_OPTIONS="--require <this file>" FAKE_INBOX=<file> SHOP_EMAIL_API_KEY=fake SHOP_EMAIL_FROM="Shop <shop@example.test>"
 *
 * Every email the API would hand to Resend is written to FAKE_INBOX, one JSON
 * line each, and nothing leaves the machine. An address starting `refused` is
 * answered 422 and one starting `down` fails to connect, so a test can see
 * that an order never depends on its email.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded by node --require, before anything is compiled
const fs = require('node:fs');

const file = process.env.FAKE_INBOX;
const real = globalThis.fetch;
if (file && real) {
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (!/^https:\/\/api\.resend\.com\//.test(url)) return real(input, init);
    const mail = JSON.parse(init.body);
    const to = mail.to[0];
    if (to.startsWith('down')) throw new TypeError('fetch failed');
    if (to.startsWith('refused')) return new Response('{"message":"refused"}', { status: 422 });
    fs.appendFileSync(file, `${JSON.stringify(mail)}\n`);
    return new Response('{"id":"fake"}', { status: 200 });
  };
}
