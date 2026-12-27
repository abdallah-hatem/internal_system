import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { EncryptJWT } from 'jose';
import { SHOP_SESSION_SECRET } from '../playwright.config';
import { alive } from './alive';

/**
 * Owner 2026-12-24: "when i tried to signout it showed me session expires". The gateway in front of the live shop tells the
 * browser to send no referrer, but on Account and Checkout. Reached by a tap, Account is still the page first opened: the
 * browser then calls the form's origin "null", and the shop refused its own button.
 */
let gateway: http.Server;
let shop: string;

/** The live gateway's referrer rule (deploy/contabo/gate.mjs), in front of the shop under test. */
test.beforeAll(async ({}, info) => {
  const site = new URL(info.project.use.baseURL!);
  const pass = (req: http.IncomingMessage) => {
    const headers = { ...req.headers, host: site.host };
    if (headers.origin === shop) headers.origin = site.origin;
    return http.request({ hostname: site.hostname, port: site.port, method: req.method, path: req.url, headers });
  };
  gateway = http.createServer((req, res) => {
    const own = /^\/(en|ar)\/(account|checkout)$/.test(req.url!.split('?')[0]!);
    const up = pass(req).on('error', () => res.destroy()).on('response', (r) => {
      const headers = { ...r.headers, 'referrer-policy': own ? 'same-origin' : 'no-referrer' };
      if (headers.location) headers.location = headers.location.replace(site.origin, shop);
      res.writeHead(r.statusCode!, headers);
      r.pipe(res);
    });
    req.pipe(up);
  });
  // next dev starts the page's code only once its own socket is open.
  gateway.on('upgrade', (req, socket) => {
    pass(req).on('error', () => socket.destroy()).on('upgrade', (r, up, first) => {
      socket.on('error', () => up.destroy());
      up.on('error', () => socket.destroy());
      const lines = Object.entries(r.headers).map(([k, v]) => `${k}: ${String(v)}`);
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
      // What came in the same packet as the answer: next dev's first message, without which the page's code never starts.
      if (first.length) socket.write(first);
      up.pipe(socket).pipe(up);
    }).end();
  });
  await new Promise<void>((done) => gateway.listen(0, 'localhost', done));
  shop = `http://localhost:${(gateway.address() as AddressInfo).port}`;
});
test.afterAll(() => {
  gateway.closeAllConnections();
  gateway.close();
});

test.beforeEach(async ({ context }) => {
  const session = await new EncryptJWT({ provider: 'google', sub: 'a'.repeat(64), sid: 'browser-test', email: 'rider@example.com', name: 'Rider' })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setAudience('session').setExpirationTime('1h')
    .encrypt(createHash('sha256').update(SHOP_SESSION_SECRET).digest());
  await context.addCookies([{ name: 'sf-shopper', value: session, url: shop, httpOnly: true, sameSite: 'Lax' }]);
});

for (const from of ['/en', '/en/account']) {
  test(`signing out works when the shop was opened on ${from}`, async ({ page, context }) => {
    await page.goto(shop + from);
    if (from !== '/en/account') {
      const account = page.locator('a[href="/en/account"]:visible').first();
      // Before React has the link, a tap loads the page whole, which always worked.
      await alive(page, 'a[href="/en/account"]:visible');
      await page.evaluate(() => { document.documentElement.dataset.first = 'yes'; });
      await account.click();
      await expect(page).toHaveURL(/\/en\/account$/);
      expect(await page.evaluate(() => document.documentElement.dataset.first)).toBe('yes');
    }
    await expect(page).toHaveURL(/\/en\/account$/);
    await page.locator('button:visible', { hasText: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: /Google/ })).toBeVisible();
    await expect(page).toHaveURL(/\/en\/account$/);
    expect((await context.cookies()).filter((c) => c.name === 'sf-shopper')).toEqual([]);
  });
}

test('the address of sign-out, opened by itself, leads back to the account and signs nobody out', async ({ page, context }) => {
  await page.goto(`${shop}/api/account/logout?locale=en`);
  await expect(page).toHaveURL(/\/en\/account$/);
  await expect(page.locator('button:visible', { hasText: 'Sign out' })).toBeVisible();
  expect((await context.cookies()).filter((c) => c.name === 'sf-shopper')).toHaveLength(1);
});
