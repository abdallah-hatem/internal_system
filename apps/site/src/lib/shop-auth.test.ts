// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { NextRequest } from 'next/server';

const local = vi.hoisted(() => ({ publicKey: null as CryptoKey | null }));
vi.mock('jose', async (load) => ({
  ...await load<typeof import('jose')>(),
  createRemoteJWKSet: () => async () => local.publicKey,
}));

let signing: CryptoKey;
const host = 'https://shop.example.com';
const request = (action: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) =>
  new NextRequest(host + '/api/account/' + action, init);
const context = (action: string) => ({ params: Promise.resolve({ action }) });

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  local.publicKey = pair.publicKey;
  signing = pair.privateKey;
  const ec = await generateKeyPair('ES256', { extractable: true });
  vi.stubEnv('APPLE_PRIVATE_KEY', await exportPKCS8(ec.privateKey));
  vi.stubEnv('SHOP_ORIGIN', host);
  for (const name of ['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_SERVICE_ID', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
    vi.stubEnv(name, name);
  }
  vi.stubEnv('SHOP_SESSION_SECRET', 's'.repeat(40));
  vi.stubEnv('SHOP_TICKET_SECRET', 't'.repeat(40));
});

beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => vi.unstubAllGlobals());

async function idToken(google: boolean, nonce: string, audience?: string) {
  return new SignJWT({ nonce, email: 'rider@example.com', email_verified: true })
    .setProtectedHeader({ alg: 'RS256' }).setSubject('same-subject')
    .setIssuer(google ? 'https://accounts.google.com' : 'https://appleid.apple.com')
    .setAudience(audience ?? (google ? 'GOOGLE_CLIENT_ID' : 'APPLE_SERVICE_ID'))
    .setIssuedAt().setExpirationTime('5m').sign(signing);
}

describe('shop sign-in with simulated identity providers', () => {
  it.each(['google', 'apple'] as const)('checks the %s callback and returns to Arabic checkout', async (provider) => {
    const { GET, POST } = await import('@/app/api/account/[action]/route');
    const { flowName, sessionName, unseal } = await import('./shop-auth');
    const google = provider === 'google';
    const start = await POST(request('start?provider=' + provider + '&next=checkout&locale=ar',
      { method: 'POST', headers: { origin: host } }), context('start'));
    const url = new URL(start.headers.get('location')!);
    const flow = start.cookies.get(flowName)!;
    expect(flow.httpOnly && flow.secure).toBe(true);
    expect(flow.sameSite).toBe(google ? 'lax' : 'none');
    expect(url.searchParams.get('redirect_uri')).toBe(host + '/api/account/' + provider);
    expect(url.searchParams.get(google ? 'code_challenge_method' : 'response_mode')).toBe(google ? 'S256' : 'form_post');
    const id_token = await idToken(google, url.searchParams.get('nonce')!);
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ id_token }));
    const values = new URLSearchParams({ code: 'one-use', state: url.searchParams.get('state')! });
    const headers = { cookie: flowName + '=' + flow.value };
    const response = google
      ? await GET(request(provider + '?' + values, { headers }), context(provider))
      : await POST(request(provider, { method: 'POST', headers, body: values }), context(provider));
    expect(response.headers.get('location')).toBe(host + '/ar/checkout');
    const session = response.cookies.get(sessionName)!;
    expect(session.httpOnly && session.secure).toBe(true);
    expect(await unseal(session.value, 'session')).toMatchObject({ provider, email: 'rider@example.com' });
    expect(await unseal(flow.value, 'session')).toBeNull();
    expect(await unseal(session.value + 'x', 'session')).toBeNull();
    expect(response.cookies.get(flowName)?.maxAge).toBe(0);
    const logout = await POST(request('logout?locale=en', { method: 'POST', headers: { origin: host } }), context('logout'));
    expect(logout.cookies.get(sessionName)?.maxAge).toBe(0);
  });

  it('rejects state, provider, nonce, audience and expired cookies', async () => {
    const { begin, finish, seal, unseal } = await import('./shop-auth');
    const { flow } = begin('google', 'en', false);
    await expect(finish(flow, 'google', 'other', 'code')).rejects.toThrow();
    await expect(finish(flow, 'apple', flow.state, 'code')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    for (const id_token of [await idToken(true, 'wrong'), await idToken(true, flow.nonce, 'other'), await idToken(false, flow.nonce)]) {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ id_token }));
      await expect(finish(flow, 'google', flow.state, 'code')).rejects.toThrow();
    }
    expect(await unseal(await seal(flow, 'login', -2), 'login')).toBeNull();
  });

  it.each([
    ['opened by its address', 'GET', undefined],
    ['sent by another site', 'POST', 'https://other.example.com'],
    ['sent by a page that hides where it is', 'POST', 'null'],
  ])('sign-out and sign-in %s: back to the account, nothing done, and never a page of code', async (_what, method, from) => {
    const route = await import('@/app/api/account/[action]/route');
    const go = (action: string) => route[method as 'GET' | 'POST'](request(action, { method, headers: from ? { origin: from } : {} }), context(action.split('?')[0]!));
    const out = await go('logout?locale=en');
    expect([out.status, out.headers.get('location')]).toEqual([303, host + '/en/account']);
    const start = await go('start?provider=google&locale=ar&next=checkout');
    expect([start.status, start.headers.get('location')]).toEqual([303, host + '/ar/account?error=login&next=checkout']);
    const apple = await route.GET(request('apple'), context('apple'));
    expect(apple.headers.get('location')).toBe(host + '/ar/account?error=login');
    for (const r of [out, start, apple]) expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('binds checkout to the active session, browser origin and order key', async () => {
    const { seal, sessionName } = await import('./shop-auth');
    const { POST } = await import('@/app/api/account/[action]/route');
    const who = { provider: 'apple', email: 'x@relay.test', name: '' };
    const token = await seal({ sid: 'one', sub: 'b'.repeat(64), ...who }, 'session', 60);
    const key = crypto.randomUUID();
    const send = (sid: string, origin: string) => POST(request('ticket', { method: 'POST', headers: {
      cookie: sessionName + '=' + token, origin, 'x-shop-session': sid, 'x-checkout-key': key,
    } }), context('ticket'));
    expect((await send('two', host)).status).toBe(403);
    expect((await send('one', 'https://other.example.com')).status).toBe(403);
    const { ticket } = await (await send('one', host)).json();
    const signed = await jwtVerify(ticket, new TextEncoder().encode(process.env.SHOP_TICKET_SECRET));
    expect(signed.payload.aud).toBe('checkout:' + key);
    // The office keeps who signed in and with what (BUSINESS_LOGIC §24).
    expect(signed.payload).toMatchObject(who);
  });

  it('gives a ticket for the details kept in an account, to the same person only, good for that alone', async () => {
    const { seal, sessionName } = await import('./shop-auth');
    const { POST } = await import('@/app/api/account/[action]/route');
    const token = await seal({ sid: 'one', sub: 'b'.repeat(64), provider: 'google', email: 'a@b.test', name: 'A' }, 'session', 60);
    const send = (sid: string, origin: string, use: string, cookie = token) => POST(request('ticket', { method: 'POST', headers: {
      cookie: sessionName + '=' + cookie, origin, 'x-shop-session': sid, 'x-ticket-for': use,
    } }), context('ticket'));
    expect((await send('two', host, 'details')).status).toBe(403);
    expect((await send('one', 'https://other.example.com', 'details')).status).toBe(403);
    expect((await send('one', host, 'details', 'rubbish')).status).toBe(403);
    // Nobody asks for a purpose of their own.
    for (const use of ['history', 'checkout:x', '', 'DETAILS']) expect((await send('one', host, use)).status, use).toBe(403);
    const { ticket } = await (await send('one', host, 'details')).json();
    const { payload } = await jwtVerify(ticket, new TextEncoder().encode(process.env.SHOP_TICKET_SECRET));
    expect(payload).toMatchObject({ aud: 'details', sub: 'b'.repeat(64) });
  });
});

describe('local Google sign-in', () => {
  it.each([
    ['http://localhost:3142', 'development', true],
    ['http://localhost:3002', 'development', true],
    ['http://localhost:3142', 'production', false],
    ['http://localhost.example.org:3142', 'development', false],
  ] as const)('checks %s in %s', async (site, mode, enabled) => {
    vi.resetModules();
    vi.stubEnv('SHOP_ORIGIN', site);
    vi.stubEnv('NODE_ENV', mode);
    try {
      const { available, begin } = await import('./shop-auth');
      expect(available('google')).toBe(enabled);
      expect(available('apple')).toBe(false);
      if (enabled) {
        const { url } = begin('google', 'en', false);
        expect(new URL(url).searchParams.get('redirect_uri')).toBe(site + '/api/account/google');
      }
    } finally {
      vi.stubEnv('SHOP_ORIGIN', host);
      vi.stubEnv('NODE_ENV', 'test');
      vi.resetModules();
    }
  });
});
