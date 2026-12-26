import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API, newPhone, office, pastDeadline, PNG } from './support';

/**
 * The mock (mock/server.ts) must answer as the real API does, or the site's
 * own tests pass on behaviour that is not there. The mock is started as the
 * site's tests start it (`node mock/server.ts`, on a free port), and each
 * request below goes to both over HTTP; status, refusal code and body shape
 * must be the same. The mock's
 * config is set to the real one first, and its catalogue shares the seeded
 * slugs (apps/api/prisma/seeds/shop-catalogue.ts), so ids are looked up per side.
 */

type Shape = { status: number; code: string | null; keys: string[]; params: Record<string, unknown> | null; data: unknown };
type Call = { method: 'GET' | 'POST'; path: string; json?: unknown; form?: { phone?: string; file?: { name: string; bytes: Buffer } } };

interface Side {
  call(c: Call): Promise<Shape>;
  id(slug: string): Promise<string>;
}

function shape(status: number, b: unknown): Shape {
  const obj = (b ?? {}) as { error?: { code?: string; params?: Record<string, unknown> }; data?: unknown };
  return { status, code: obj.error?.code ?? null, keys: Object.keys(obj).sort(), params: obj.error?.params ?? null, data: obj.data };
}

function httpSide(request: APIRequestContext, base: string): Side {
  return {
    async call(c) {
      const url = `${base}${c.path}`;
      const res =
        c.method === 'GET'
          ? await request.get(url)
          : c.form
            ? await request.post(url, {
                multipart: {
                  ...(c.form.phone !== undefined ? { phone: c.form.phone } : {}),
                  ...(c.form.file ? { file: { name: c.form.file.name, mimeType: 'application/octet-stream', buffer: c.form.file.bytes } } : {}),
                },
              })
            : await request.post(url, { data: c.json });
      const b = await res.json().catch(() => null);
      // Nest adds these to every refusal; the site reads neither.
      if (b?.error) for (const k of ['details', 'correlationId']) delete b.error[k];
      return shape(res.status(), b);
    },
    async id(slug) {
      // Read loosely, so a side that answers in the wrong shape is reported in the diff below, not as a crash here.
      const b = (await (await request.get(`${base}/public/shop/products/${slug}`)).json()) as { data?: { id: string }; id?: string };
      return (b.data ?? b).id!;
    },
  };
}

let mockProc: ChildProcess | null = null;
let MOCK = '';
test.beforeAll(async () => {
  const port = await new Promise<number>((resolve) => {
    const srv = net.createServer().listen(0, () => {
      const p = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(p));
    });
  });
  mockProc = spawn(process.execPath, ['mock/server.ts'], { cwd: path.resolve(__dirname, '../..'), env: { ...process.env, MOCK_PORT: String(port) }, stdio: 'ignore' });
  MOCK = `http://localhost:${port}/api/v1`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${MOCK}/public/shop/config`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the mock did not start');
});
test.afterAll(() => {
  mockProc?.kill();
});

const order = (productId: string, phone: string, over: Record<string, unknown> = {}) => ({
  idempotencyKey: (over.key as string) ?? crypto.randomUUID(),
  locale: 'ar',
  buyer: { name: 'كريم سمير', phone },
  address: { governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' },
  paymentMethod: 'INSTAPAY',
  lines: [{ productId, qty: 1 }],
  ...over,
});

test('the mock answers every public shop request as the real API does', async ({ request }) => {
  const realConfig = (await (await request.get(`${API}/public/shop/config`)).json()).data;
  await request.post(`${MOCK}/__mock/reset`);
  await request.post(`${MOCK}/__mock/config`, { data: realConfig });
  const sides = { real: httpSide(request, API), mock: httpSide(request, MOCK) };
  const created: string[] = [];
  const diffs: string[] = [];

  /** Runs one scenario on both sides; compares everything but the data itself, which `check` may look at. */
  async function both(name: string, build: (s: Side, state: Record<string, string>) => Promise<Call>, state: Record<'real' | 'mock', Record<string, string>>, check?: (s: Shape, side: 'real' | 'mock') => void) {
    const out: Record<string, Shape> = {};
    for (const side of ['real', 'mock'] as const) {
      out[side] = await sides[side].call(await build(sides[side], state[side]));
      try {
        check?.(out[side], side);
      } catch (e) {
        diffs.push(`${name} (${side}): ${(e as Error).message.split('\n')[0]}`);
      }
    }
    const strip = (s: Shape) => ({ status: s.status, code: s.code, keys: s.keys, paramKeys: s.params ? Object.keys(s.params).sort() : null });
    const [r, m] = [strip(out.real!), strip(out.mock!)];
    if (JSON.stringify(r) !== JSON.stringify(m)) diffs.push(`${name}: real ${JSON.stringify(r)} ≠ mock ${JSON.stringify(m)}`);
    return out as Record<'real' | 'mock', Shape>;
  }

  const st = { real: {} as Record<string, string>, mock: {} as Record<string, string> };
  for (const side of ['real', 'mock'] as const) {
    st[side].y30 = await sides[side].id('y30-headset');
    st[side].bag = await sides[side].id('hard-waist-bag');
  }
  const phone = newPhone();
  const sameKey = crypto.randomUUID();

  await both('config', async () => ({ method: 'GET', path: '/public/shop/config' }), st);
  await both('categories', async () => ({ method: 'GET', path: '/public/shop/categories' }), st, (s) => expect(Array.isArray(s.data)).toBe(true));
  const lists = await both('products featured', async () => ({ method: 'GET', path: '/public/shop/products?featured=true' }), st);
  expect((lists.mock.data as { slug: string }[]).map((p) => p.slug).sort()).toEqual((lists.real.data as { slug: string }[]).map((p) => p.slug).sort());
  await both('products featured=false is no filter', async () => ({ method: 'GET', path: '/public/shop/products?featured=false&pageSize=48' }), st, (s) => expect((s.data as unknown[]).length).toBe(6));
  await both('products pageSize too big', async () => ({ method: 'GET', path: '/public/shop/products?pageSize=49' }), st);
  await both('product not listable', async () => ({ method: 'GET', path: '/public/shop/products/no-such-thing' }), st, (s) => expect(s.params).toEqual({ entity: 'product' }));
  await both('unknown route', async () => ({ method: 'GET', path: '/public/shop/nothing-here' }), st);

  const visits = (over: object = {}) => ({ method: 'POST' as const, path: '/public/shop/visits', json: { visitor: crypto.randomUUID(), visit: crypto.randomUUID(), language: 'en', theme: 'dark', events: [{ id: crypto.randomUUID(), ago: 0, name: 'page', page: '/' }], ...over } });
  await both('visits', async () => visits(), st);
  await both('visits: an unknown event is dropped alone', async () => visits({ events: [{ name: 'x' }] }), st);
  await both('visits: nothing in it', async () => visits({ events: [] }), st);
  await both('visits: no visit named', async () => visits({ visit: 'SF-1234567' }), st);

  await both('order: bad phone', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, '0123') }), st);
  await both('order: honeypot', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { website: 'http://spam' }) }), st);
  await both('order: missing address', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { address: undefined }) }), st);
  await both('order: unknown product', async () => ({ method: 'POST', path: '/public/shop/orders', json: order('11111111-1111-4111-8111-111111111111', phone) }), st, (s) =>
    expect(s.params).toEqual({ product: '11111111-1111-4111-8111-111111111111' }),
  );
  await both('order: sold out', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.bag!, phone) }), st, (s) => expect(s.params).toEqual({ product: 'Hard motorcycle bag (waist bag)' }));
  await both('order: 11 of one', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { lines: [{ productId: x.y30, qty: 11 }] }) }), st);
  await both('order: 6 + 6 of one', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { lines: [{ productId: x.y30, qty: 6 }, { productId: x.y30, qty: 6 }] }) }), st);
  await both('order: unknown governorate', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { address: { governorate: 'XXX', city: 'مدينة نصر', line: '12 شارع عباس العقاد' } }) }), st);

  await both('order: not the total the buyer saw', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { key: sameKey, seenTotalEgp: '1.00' }) }), st, (s) => {
    expect(s.code).toBe('PRICE_CHANGED');
    expect(s.params).toMatchObject({ subtotalEgp: '1500.00' });
  });

  const first = await both('order: placed', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { key: sameKey }) }), st, (s) => {
    expect((s.data as { status: string }).status).toBe('AWAITING_PAYMENT');
    expect((s.data as { number: string }).number).toMatch(/^SF-\d{7}$/);
  });
  st.real.number = (first.real.data as { number: string }).number;
  st.mock.number = ((first.mock.data ?? {}) as { number?: string }).number ?? 'SF-0000000';
  created.push(st.real.number);
  await both('order: same key, same phone', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { key: sameKey }) }), st, (s) => expect(s.status).toBe(200));
  await both('order: same key, other phone', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, newPhone(), { key: sameKey }) }), st);
  await both('read: wrong phone', async (_s, x) => ({ method: 'GET', path: `/public/shop/orders/${x.number}?phone=01099999999` }), st);
  await both('read: the seven digits alone', async (_s, x) => ({ method: 'GET', path: `/public/shop/orders/${x.number!.slice(3)}?phone=${phone}` }), st, (s) => expect(s.status).toBe(200));
  await both('read: right phone as +20, number in lower case', async (_s, x) => ({ method: 'GET', path: `/public/shop/orders/${x.number!.toLowerCase()}?phone=%2B20${phone.slice(1)}` }), st);

  const proof = (x: Record<string, string>, form: Call['form']): Call => ({ method: 'POST', path: `/public/shop/orders/${x.number}/payment-proof`, form });
  await both('proof: bad phone', async (_s, x) => proof(x, { phone: '12', file: { name: 'a.png', bytes: PNG } }), st);
  await both('proof: wrong phone', async (_s, x) => proof(x, { phone: '01099999999', file: { name: 'a.png', bytes: PNG } }), st);
  await both('proof: no file', async (_s, x) => proof(x, { phone }), st);
  await both('proof: a text file called .png', async (_s, x) => proof(x, { phone, file: { name: 'a.png', bytes: Buffer.from('hello, not an image') } }), st);
  await both('proof: sent', async (_s, x) => proof(x, { phone, file: { name: 'a.png', bytes: PNG } }), st, (s) => expect((s.data as { status: string }).status).toBe('PAYMENT_SUBMITTED'));
  await both('proof: sent again', async (_s, x) => proof(x, { phone, file: { name: 'a.png', bytes: PNG } }), st);

  // Late (2026-12-24): the time to pay ran out, a minute ago and then over a week ago.
  const late = await both('order: a second one', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone) }), st);
  const [realNo, mockNo] = [late.real, late.mock].map((s) => (s.data as { number: string }).number) as [string, string];
  created.push(realNo);
  const at = { real: { number: realNo }, mock: { number: mockNo } };
  const expire = async (daysAgo: number) => {
    pastDeadline(realNo, daysAgo * 24 * 60 + 1);
    await request.post(`${MOCK}/__mock/orders/${mockNo}/status`, { data: { status: 'EXPIRED', daysAgo } });
  };
  const read = async (_s: Side, x: Record<string, string>): Promise<Call> => ({ method: 'GET', path: `/public/shop/orders/${x.number}?phone=${phone}` });
  const send = async (_s: Side, x: Record<string, string>) => proof(x, { phone, file: { name: 'a.png', bytes: PNG } });
  const said = (s: Shape) => {
    const d = s.data as { status: string; paidLate: boolean; lateProofUntil: string | null };
    return [d.status, d.paidLate, d.lateProofUntil !== null];
  };
  await expire(8);
  await both('read: expired over a week ago', read, at, (s) => expect(said(s)).toEqual(['EXPIRED', false, false]));
  await both('proof: over a week late', send, at);
  await expire(0);
  await both('read: expired just now', read, at, (s) => expect(said(s)).toEqual(['EXPIRED', false, true]));
  await both('proof: late', send, at, (s) => expect(said(s)).toEqual(['PAYMENT_SUBMITTED', true, false]));

  const o = await office(request);

  // A cash order's private link (2026-12-25): the key is in the office's message, and in nothing a buyer is sent back.
  const cod = await both('order: cash', async (_s, x) => ({ method: 'POST', path: '/public/shop/orders', json: order(x.y30!, phone, { paymentMethod: 'COD' }) }), st, (s) => expect(JSON.stringify(s.data)).not.toMatch(/confirm\/|[0-9a-f]{32}/));
  const [realCod, mockCod] = [cod.real, cod.mock].map((s) => (s.data as { number: string }).number) as [string, string];
  created.push(realCod);
  const linked = {
    real: { number: realCod, key: await o.confirmKey(realCod) },
    mock: { number: mockCod, key: createHash('sha256').update(mockCod).digest('base64url').replace(/[-_]/g, '').slice(0, 16) },
  };
  const link = (tail: string, json: (x: Record<string, string>) => unknown) => async (_s: Side, x: Record<string, string>): Promise<Call> => ({ method: 'POST', path: `/public/shop/orders/${x.number}/confirmation${tail}`, json: json(x) });
  const stands = (s: Shape) => (s.data as { order: { status: string } }).order.status;
  const viewKeys = (s: Shape) => Object.keys(s.data as object).sort();
  await both('link: no key', link('/open', () => ({})), linked);
  await both('link: a key that is not one', link('/open', () => ({ key: 'abc' })), linked);
  await both('link: a wrong key', link('/open', () => ({ key: 'f'.repeat(32) })), linked);
  await both('link: opens', link('/open', (x) => ({ key: x.key })), linked, (s) => {
    expect(stands(s)).toBe('AWAITING_CONFIRMATION');
    expect(viewKeys(s)).toEqual(['delivery', 'missed', 'order']);
  });
  await both('link: neither yes nor no', link('', (x) => ({ key: x.key, answer: 'MAYBE' })), linked);
  await both('link: an address too short', link('', (x) => ({ key: x.key, answer: 'CONFIRM', address: { city: 'x', line: 'y' } })), linked);
  await both('link: cancels', link('', (x) => ({ key: x.key, answer: 'CANCEL' })), linked, (s) => expect(stands(s)).toBe('CANCELLED'));
  await both('link: confirms what was cancelled', link('', (x) => ({ key: x.key, answer: 'CONFIRM' })), linked, (s) => expect(stands(s)).toBe('CANCELLED'));

  for (const n of created) await o.cancelOpen(n);
  expect(diffs, 'the mock differs from the real API').toEqual([]);
});
