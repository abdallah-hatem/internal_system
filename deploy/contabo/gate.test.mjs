// node --test deploy/contabo/gate.test.mjs — the gateway against a stand-in for what is behind it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'gate-'));
const seen = [], from = [];
/** What each request told of where its visitor is. */
const places = [];
let up, gate, port, broken;
const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const ask = (host, path, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => {
  const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: { host, ...headers } }, async res => {
    let text = '';
    for await (const part of res) text += part;
    done({ status: res.statusCode, text, headers: res.headers });
  });
  req.on('error', fail);
  req.end(body);
});
const API = 'api.sfmotostore.com', ADMIN = 'admin.sfmotostore.com', STORE = 'sfmotostore.com';

before(async () => {
  for (const f of ['soon.html', 'sf-moto.svg', 'sf-email-avatar.png', 'hero.png']) writeFileSync(join(dir, f), f);
  up = http.createServer((req, res) => {
    seen.push(req.method + ' ' + req.url);
    from.push(req.headers['x-forwarded-for']);
    places.push(Object.fromEntries(Object.entries(req.headers).filter(([h]) => /^cf-(ip|region|metro|postal|timezone)/.test(h) && h !== 'cf-connecting-ip')));
    req.resume();
    // What the app says of its own page: a test asks for it in `x-test-says`.
    res.writeHead(req.url === broken ? 500 : req.headers['x-test-wrong'] ? 401 : 200, JSON.parse(req.headers['x-test-says'] || '{}')).end('behind');
  });
  const behind = await listen(up);
  const free = http.createServer();
  port = await listen(free);
  await new Promise(done => free.close(done));
  const key = 'a'.repeat(64);
  gate = spawn(process.execPath, [new URL('gate.mjs', import.meta.url).pathname], {
    stdio: 'inherit',
    env: { ...process.env, STORE_KEY: key, STAFF_KEY: 'b'.repeat(64), PREVIEW_DIR: dir, UPSTREAM: behind, GATE_PORT: port },
  });
  for (let i = 0; i < 50; i++) {
    try { await ask(API, '/'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw Error('the gateway did not start');
});
after(() => { gate?.kill(); up?.close(); rmSync(dir, { recursive: true }); });

test("Claude's own addresses go through on the API's name without a preview key", async () => {
  for (const [method, path] of [['POST', '/mcp'], ['GET', '/mcp'], ['DELETE', '/mcp'], ['GET', '/.well-known/oauth-protected-resource/mcp'],
    ['GET', '/.well-known/oauth-authorization-server'], ['POST', '/oauth/register'], ['GET', '/oauth/authorize?client_id=x'],
    ['POST', '/oauth/token'], ['POST', '/oauth/revoke']]) {
    assert.equal((await ask(API, path, { method })).text, 'behind', method + ' ' + path);
  }
});

test('nothing beside them does', async () => {
  for (const path of ['/', '/api/v1/customers', '/api/v1/public/shop/products', '/mcp/', '/mcp/x', '/MCP', '//mcp', '/mcp/../api/v1/customers',
    '/mcp%2f..%2fapi/v1/customers', '/oauth', '/oauth/', '/oauth/clients', '/.well-known/x', '/toString', '/__proto__', '/constructor']) {
    const before = seen.length;
    assert.equal((await ask(API, path)).status, 403, path);
    assert.equal(seen.length, before, path + ' reached the API');
  }
  assert.equal((await ask(API, '/mcp', { method: 'PUT' })).status, 405);
  assert.equal((await ask(API, '/oauth/token')).status, 405);
});

test('they are nowhere else: the shop still says Coming Soon', async () => {
  assert.equal((await ask(STORE, '/mcp')).text, 'soon.html');
  assert.equal((await ask(STORE, '/oauth/authorize', { method: 'POST' })).status, 403);
  assert.equal((await ask('evil.example', '/mcp')).status, 404);
});

test('ten wrong passwords on its sign-in page close it, and the office login with it, to that address', async () => {
  const from = { 'x-forwarded-for': '203.0.113.9' };
  for (let i = 0; i < 10; i++) {
    assert.equal((await ask(API, '/oauth/authorize', { method: 'POST', headers: { ...from, 'x-test-wrong': '1' } })).status, 401);
  }
  assert.equal((await ask(API, '/oauth/authorize', { method: 'POST', headers: from })).status, 429);
  assert.equal((await ask(ADMIN, '/api/v1/auth/login', { method: 'POST', headers: from })).status, 429);
  assert.equal((await ask(API, '/oauth/authorize', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.10' } })).status, 200);
});

test('registering is capped for everybody together', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await ask(API, '/oauth/register', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.' + i } });
  assert.equal(last.status, 429);
});

// Without it the API counts every buyer as one, and three wrong tries by one of them lock out the rest.
test('what is behind sees the visitor\'s own address, and only the one our proxy wrote', async () => {
  from.length = 0;
  await ask(API, '/mcp', { method: 'POST', headers: { 'x-forwarded-for': '198.51.100.7' } });
  await ask(API, '/mcp', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9, 198.51.100.8' } });
  assert.deepEqual(from, ['198.51.100.7', '198.51.100.8']);
});

test('behind Cloudflare the store sees the visitor Cloudflare names, and believes nobody else', async () => {
  const seenAs = async (host, path, headers) => { from.length = 0; await ask(host, path, { headers }); return from.at(-1); };
  const pass = { 'x-sf-preview': 'a'.repeat(64) };
  const cf = 'cf-connecting-ip';
  // Through Cloudflare, over both kinds of address.
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '172.70.1.2', [cf]: '41.33.1.9' }), '41.33.1.9');
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '1.1.1.1, 2606:4700::1', [cf]: '2a02:9b0::7' }), '2a02:9b0::7');
  // Straight to the server with a made-up name: his own address counts.
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '203.0.113.5', [cf]: '41.33.1.9' }), '203.0.113.5');
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '172.70.1.2, 203.0.113.5', [cf]: '41.33.1.9' }), '203.0.113.5');
  // Cloudflare's own address, but nothing that is an address in its header.
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '172.70.1.2', [cf]: 'me' }), '172.70.1.2');
  assert.equal(await seenAs(STORE, '/en', { ...pass, 'x-forwarded-for': '172.70.1.2' }), '172.70.1.2');
  // The API's name is not behind it, and its limits guard the logins.
  assert.equal(await seenAs(API, '/mcp', { 'x-forwarded-for': '172.70.1.2', [cf]: '41.33.1.9' }), '172.70.1.2');
});

test('where a visitor is: only from Cloudflare, only the country and the city', async () => {
  const pass = { 'x-sf-preview': 'a'.repeat(64) };
  const place = { 'cf-ipcountry': 'EG', 'cf-ipcity': 'Cairo', 'cf-iplatitude': '30.05', 'cf-iplongitude': '31.24', 'cf-postal-code': '11511', 'cf-region': 'Cairo', 'cf-timezone': 'Africa/Cairo' };
  const told = async (host, path, peer, extra = {}) => { places.length = 0; await ask(host, path, { headers: { ...extra, ...place, 'x-forwarded-for': peer } }); return places.at(-1); };
  assert.deepEqual(await told(STORE, '/en', '172.70.1.2', pass), { 'cf-ipcountry': 'EG', 'cf-ipcity': 'Cairo' });
  // Written by the visitor himself, straight to the server, or on a name that is not behind Cloudflare.
  assert.deepEqual(await told(STORE, '/en', '203.0.113.5', pass), {});
  assert.deepEqual(await told(STORE, '/en', '172.70.1.2, 203.0.113.5', pass), {});
  assert.deepEqual(await told(API, '/mcp', '172.70.1.2'), {});
});

test('/up answers for the store, the office and the API, and says which one is not', async () => {
  seen.length = 0;
  const all = await Promise.all([ask(STORE, '/up'), ask(STORE, '/up'), ask(STORE, '/up', { method: 'HEAD' })]);
  assert.deepEqual(all.map(a => a.status), [200, 200, 200]);
  assert.equal(all[0].text, 'store ok\noffice ok\napi ok');
  // Asked once for everybody, and kept: it cannot be used to load the server.
  assert.deepEqual(seen.sort(), ['GET /api/v1/public/shop/config', 'GET /en', 'GET /en/login']);
  assert.equal((await ask(STORE, '/up', { method: 'POST' })).status, 405);
  // Nowhere else, and nothing near it.
  assert.equal((await ask(STORE, '/up/x')).text, 'soon.html');
  assert.equal((await ask(API, '/up')).status, 403);
});

test('/up is 503 when one of them fails, once what was kept is old', { timeout: 40_000 }, async () => {
  broken = '/api/v1/public/shop/config';
  await new Promise(r => setTimeout(r, 20_500));
  const down = await ask(STORE, '/up');
  assert.deepEqual([down.status, down.text], [503, 'store ok\noffice ok\napi DOWN']);
  assert.equal((await ask(STORE, '/up', { method: 'HEAD' })).status, 503);
  broken = undefined;
});

// Owner 2026-12-31: the store open to everybody, its ordering another switch. One file on the server is the whole difference.
test('the open store', async t => {
  const shop = '/api/v1/public/shop/';
  const says = headers => ({ headers: { 'x-test-says': JSON.stringify(headers) } });
  assert.equal((await ask(STORE, '/en')).text, 'soon.html');
  assert.equal((await ask(STORE, shop + 'products')).status, 403);
  writeFileSync(join(dir, 'open'), '');

  await t.test('every page answers without a key, and nothing tells a search engine to stay out', async () => {
    for (const path of ['/', '/en', '/ar/products?q=y30', '/robots.txt', '/sitemap.xml', '/en/product-preview', '/en/account', '/coming-soon.png']) {
      const page = await ask(STORE, path);
      assert.deepEqual([page.status, page.text, page.headers['x-robots-tag']], [200, 'behind', undefined], path);
    }
    // … unless the page itself says so.
    assert.equal((await ask(STORE, '/feeds/products-en.xml', says({ 'x-robots-tag': 'noindex' }))).headers['x-robots-tag'], 'noindex');
    assert.equal((await ask(STORE, '/__preview')).headers.location, '/');
  });

  await t.test('a browser keeps what the app lets it keep, and never an old page', async () => {
    const kept = async (path, cache, headers = {}) => (await ask(STORE, path, { headers: { ...says(cache ? { 'cache-control': cache } : {}).headers, ...headers } })).headers['cache-control'];
    assert.equal(await kept('/_next/static/a.js', 'public, max-age=31536000, immutable'), 'public, max-age=31536000, immutable');
    assert.equal(await kept('/_next/static/gone.js', 'public, max-age=60', { 'x-test-wrong': '1' }), 'private, no-store');
    assert.equal(await kept('/images/hero.webp', 'public, max-age=14400'), 'public, max-age=14400');
    assert.equal(await kept('/en', 's-maxage=60, stale-while-revalidate=31535940'), 'private, no-cache');
    assert.equal(await kept('/en/checkout', 'private, no-cache, no-store, max-age=0, must-revalidate'), 'private, no-cache, no-store, max-age=0, must-revalidate');
    assert.equal(await kept('/en/account'), 'private, no-store');
    assert.equal(await kept(shop + 'products', 'public, s-maxage=60, stale-while-revalidate=120'), 'private, no-store');
  });

  await t.test('the logo is kept for a day, by Cloudflare too; not while the store is closed, and not in the office', async () => {
    const how = async (host, path, init) => { const r = await ask(host, path, init); return [r.status, r.text, r.headers['cache-control'], r.headers['x-robots-tag']]; };
    const files = [['/sf-moto.svg', 'sf-moto.svg'], ['/favicon.ico', 'sf-moto.svg'], ['/images/sf-email-avatar.png', 'sf-email-avatar.png']];
    for (const [path, file] of files) assert.deepEqual(await how(STORE, path), [200, file, 'public, max-age=86400', undefined], path);
    // Kept while closed, "stay out" would reach search engines for a day after opening.
    rmSync(join(dir, 'open'));
    for (const [path, file] of files) assert.deepEqual(await how(STORE, path), [200, file, 'private, no-store', 'noindex, nofollow'], path);
    writeFileSync(join(dir, 'open'), '');
    assert.equal((await ask(ADMIN, '/sf-moto.svg')).headers['cache-control'], 'private, no-store');
    // Only the file itself: a question mark or an unknown name is not handed out as the logo.
    assert.notEqual((await ask(STORE, '/sf-moto.svg?x=1')).text, 'sf-moto.svg');
    assert.equal((await ask(STORE, '/up')).headers['cache-control'], 'private, no-store');
  });

  await t.test('of the API only the shop, and only what a buyer does', async () => {
    for (const [method, path] of [['GET', 'products?limit=5'], ['GET', 'orders/SF-1/x'], ['POST', 'orders'], ['POST', 'visits'], ['POST', 'account/details'], ['POST', 'account/details/remove'], ['OPTIONS', 'orders']]) {
      assert.equal((await ask(STORE, shop + path, { method })).text, 'behind', method + ' ' + path);
    }
    for (const path of ['/api/v1/customers', '/api/v1/auth/login', '/api/v1/public/website', '/api/v1/public/shop', shop, '/uploads/a.png', '/api/v1/shop/orders',
      shop + '../../customers', shop + 'x/%2e%2e/%2E%2e/customers', shop + 'x%2f..%2fcustomers', shop + '/products', shop + 'x\\y', '/api/v1/PUBLIC/shop/products']) {
      const before = seen.length;
      for (const method of ['GET', 'POST']) assert.equal((await ask(STORE, path, { method })).status, 403, path);
      assert.equal(seen.length, before, path + ' reached the API');
    }
    for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await ask(STORE, shop + 'orders', { method })).status, 403, method);
  });

  await t.test('nobody else shows it in a frame, and it is always asked for over https', async () => {
    const { headers } = await ask(STORE, '/en');
    assert.equal(headers['content-security-policy'], "frame-ancestors 'self' https://admin.sfmotostore.com");
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.match(headers['strict-transport-security'], /^max-age=\d+$/);
  });

  await t.test('the office and the API stay as they were', async () => {
    assert.equal((await ask(ADMIN, '/en/login')).headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal((await ask(ADMIN, '/en/login', says({ 'cache-control': 'public, max-age=60' }))).headers['cache-control'], 'private, no-store');
    assert.equal((await ask(ADMIN, shop + 'products')).status, 403);
    assert.equal((await ask(ADMIN, shop + 'orders', { method: 'POST' })).status, 403);
    assert.equal((await ask(API, shop + 'products')).status, 403);
    assert.equal((await ask(API, shop + 'orders', { method: 'POST' })).status, 403);
    assert.equal((await ask('evil.example', '/')).status, 404);
  });

  rmSync(join(dir, 'open'));
  assert.equal((await ask(STORE, '/en')).text, 'soon.html');
  assert.equal((await ask(STORE, shop + 'orders', { method: 'POST' })).status, 403);
});
