// @vitest-environment node
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Until it opens, the live store answers visitors with Coming Soon, and the product editor
 * shows the store in a frame (owner 2026-12-22: "the store preview in the
 * product edit is the coming soon page"). The real gateway runs here in front
 * of a stand-in for the API and the store.
 */
const ROOT = path.resolve(__dirname, '../../../../..');
const STORE = 'sfmotostore.com';
const ADMIN = `admin.${STORE}`;
const PAGE = '/en/product-preview?slug=b35-headset';

let gate: ChildProcess;
let upstream: http.Server;
let port = 0;
let dir = '';
const profileCalls: string[] = [];

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
const ask = (host: string, url: string, { method = 'GET', headers = {} }: { method?: string; headers?: Record<string, string> } = {}) =>
  new Promise<Reply>((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: url, method, headers: { ...headers, host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
const ticketFor = async (login: string) => ask(ADMIN, '/__store-ticket', { method: 'POST', headers: { authorization: `Bearer ${login}` } });
const enter = (ticket: string, to = PAGE) => ask(STORE, `/__office?${new URLSearchParams({ ticket, to })}`);

beforeAll(async () => {
  const roles: Record<string, string> = { partner: 'CORE_PARTNER', support: 'ADMIN_SUPPORT', investor: 'TEMPORARY_INVESTOR' };
  upstream = http.createServer((req, res) => {
    if (req.url === '/api/v1/auth/profile') {
      const role = roles[(req.headers.authorization ?? '').replace('Bearer ', '')];
      profileCalls.push(req.headers.authorization ?? '');
      res.writeHead(role ? 200 : 401, { 'content-type': 'application/json' });
      res.end(JSON.stringify(role ? { data: { role } } : { error: { code: 'UNAUTHORIZED' } }));
    } else res.end(`STORE ${req.url}`);
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  const spare = http.createServer();
  await new Promise<void>((r) => spare.listen(0, '127.0.0.1', r));
  port = (spare.address() as AddressInfo).port;
  await new Promise((r) => spare.close(r));

  dir = mkdtempSync(path.join(tmpdir(), 'sf-gate-'));
  copyFileSync(path.join(ROOT, 'deploy/contabo/soon.html'), path.join(dir, 'soon.html'));
  for (const f of ['sf-moto.svg', 'sf-email-avatar.png', 'hero.png']) writeFileSync(path.join(dir, f), 'x');
  gate = spawn(process.execPath, [path.join(ROOT, 'deploy/contabo/gate.mjs')], {
    env: {
      ...process.env,
      STORE_KEY: 'a'.repeat(64),
      STAFF_KEY: 'b'.repeat(64),
      PREVIEW_DIR: dir,
      UPSTREAM: String((upstream.address() as AddressInfo).port),
      GATE_PORT: String(port),
    },
    stdio: 'inherit',
  });
  for (let i = 0; i < 100; i++) {
    if (await ask(STORE, '/').then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('the gateway did not start');
});
afterAll(() => {
  gate?.kill();
  upstream?.close();
});

describe('the store preview through the gateway', () => {
  it('a visitor sees Coming Soon, on the preview page too', async () => {
    for (const url of ['/', '/en/products', PAGE]) expect((await ask(STORE, url)).body).toContain('COMING');
  });

  it.each(['partner', 'support'])('%s: the office login becomes a ticket, the ticket a pass, and the frame shows the store', async (who) => {
    const got = await ticketFor(who);
    expect(got.status).toBe(200);
    const inside = await enter(JSON.parse(got.body).ticket);
    expect([inside.status, inside.headers.location]).toEqual([303, PAGE]);
    const [cookie] = inside.headers['set-cookie']!;
    expect(cookie).toMatch(/; Secure; HttpOnly; SameSite=Strict; Path=\/;/);
    expect((await ask(STORE, PAGE, { headers: { cookie: cookie.split(';')[0] } })).body).toBe(`STORE ${PAGE}`);
  });

  it('the open store shows the frame the same page, with a ticket or without', async () => {
    writeFileSync(path.join(dir, 'open'), '');
    try {
      const inside = await enter(JSON.parse((await ticketFor('partner')).body).ticket);
      expect([inside.status, inside.headers.location]).toEqual([303, PAGE]);
      expect((await enter('0.x')).headers.location).toBe(PAGE);
      const page = await ask(STORE, PAGE);
      expect(page.body).toBe(`STORE ${PAGE}`);
      expect(page.headers['content-security-policy']).toContain(`https://${ADMIN}`);
    } finally {
      rmSync(path.join(dir, 'open'));
    }
  });

  it('no login, a dead one, an investor, or a plain GET gets no ticket', async () => {
    const before = profileCalls.length;
    expect((await ask(ADMIN, '/__store-ticket', { method: 'POST' })).status).toBe(401);
    expect(profileCalls).toHaveLength(before);
    // 401 and not 403: the office renews its login on it and asks again.
    expect((await ticketFor('expired')).status).toBe(401);
    const investor = await ticketFor('investor');
    expect([investor.status, investor.body]).toEqual([403, '']);
    expect((await ask(ADMIN, '/__store-ticket', { headers: { authorization: 'Bearer partner' } })).status).toBe(405);
  });

  it('the store itself never hands out a ticket', async () => {
    const res = await ask(STORE, '/__store-ticket', { method: 'POST', headers: { authorization: 'Bearer partner' } });
    expect([res.status, res.body]).toEqual([403, '']);
  });

  it('a made-up, altered, longer-lived or expired ticket opens nothing', async () => {
    const good = JSON.parse((await ticketFor('partner')).body).ticket as string;
    const [until, proof] = good.split('.');
    expect(Number(until) - Date.now() / 1000).toBeLessThanOrEqual(60);
    for (const bad of ['', '.', 'x.y', `${until}.${'0'.repeat(64)}`, `${Number(until) + 86_400}.${proof}`, `1.${proof}`]) {
      const res = await enter(bad);
      expect([bad, res.status, res.headers['set-cookie']]).toEqual([bad, 303, undefined]);
    }
    // Nor does the ticket pass for the day pass it is swapped for.
    expect((await ask(STORE, PAGE, { headers: { cookie: `__Host-sf_preview=${good}` } })).body).toContain('COMING');
  });

  it('a ticket leads only to the preview page, never to another site or page', async () => {
    const ticket = JSON.parse((await ticketFor('partner')).body).ticket as string;
    for (const to of ['', 'https://evil.example/', '//evil.example', '/en/checkout', '/en/product-preview/../account', `${PAGE}&next=//evil.example`, '/en/product-preview?slug=a\r\nSet-Cookie: x=1', '/en/product-preview?slug=خوذة']) {
      const res = await enter(ticket, to);
      expect([to, res.status, res.headers.location, res.headers['set-cookie']]).toEqual([to, 400, undefined, undefined]);
    }
    expect((await enter(ticket, `/ar/product-preview?slug=${encodeURIComponent('خوذة')}`)).status).toBe(303);
    expect((await enter(ticket, '/ar/product-preview')).status).toBe(303);
  });
});
