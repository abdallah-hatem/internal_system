// node --test deploy/contabo/practice/gate.test.mjs — what the practice shop's private gate lets through with no pass.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';

const SHOP = 'shop.test', OFFICE = 'office.test', PASS = 'a'.repeat(40);
let up, gate;
const port = 18000 + (process.pid % 2000);
const ask = (path, headers = {}, method = 'GET') => new Promise((done, fail) => {
  http.request({ hostname: '127.0.0.1', port, path, method, headers: { host: SHOP, ...headers } }, (res) => { res.resume(); done(res.statusCode); }).on('error', fail).end();
});
before(async () => {
  up = http.createServer((_q, res) => res.end('ok'));
  await new Promise((d) => up.listen(0, '127.0.0.1', d));
  gate = spawn(process.execPath, [new URL('./gate.mjs', import.meta.url).pathname], { env: { PASS, SHOP_HOST: SHOP, OFFICE_HOST: OFFICE, GATE_PORT: port, UPSTREAM: up.address().port }, stdio: 'inherit' });
  for (let i = 0; i < 50; i++) if (await ask('/').then(() => true, () => new Promise((d) => setTimeout(() => d(false), 50)))) return;
});
after(() => { gate.kill(); up.close(); });

const WA = { 'user-agent': 'WhatsApp/2.24.1 A' };
test('WhatsApp reads the page behind the confirm link and its picture, to draw the card', async () => {
  for (const path of ['/en/confirm/SF-1234567', '/ar/confirm/SF-1234567', '/images/confirm-ar.jpg']) assert.equal(await ask(path, WA), 200, path);
});
test('nothing else opens for it, and the page does not open for anyone else', async () => {
  for (const path of ['/en', '/en/order/SF-1234567', '/en/confirm/SF-1/../../checkout', '/en/confirm/SF-1/x', '/images/hero-headset.png', '/api/v1/public/shop/orders/SF-1/confirmation/open']) assert.equal(await ask(path, WA), 403, path);
  assert.equal(await ask('/en/confirm/SF-1234567', WA, 'POST'), 403);
  assert.equal(await ask('/en/confirm/SF-1234567', { 'user-agent': 'Mozilla/5.0 WhatsApp/2.24' }), 403);
  assert.equal(await ask('/en/confirm/SF-1234567'), 403);
});

test('the practice office tells its shop of a save with no pass; the shop reads the signature itself', async () => {
  assert.equal(await ask('/api/refresh', {}, 'POST'), 200);
  assert.equal(await ask('/api/refresh'), 403);
  for (const path of ['/api/refresh/x', '/api/account/logout', '/api/refresh/../account/logout']) assert.equal(await ask(path, {}, 'POST'), 403, path);
});

test('a visit is counted with no pass, since the store sends it without cookies; nothing beside it opens', async () => {
  const visits = '/api/v1/public/shop/visits';
  assert.equal(await ask(visits, {}, 'POST'), 200);
  assert.equal(await ask(visits), 403);
  for (const path of [visits + '/x', '/api/v1/public/shop/orders', visits + '/../orders']) assert.equal(await ask(path, {}, 'POST'), 403, path);
  assert.equal(await ask(visits, { host: OFFICE }, 'POST'), 403);
});
