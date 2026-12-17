/**
 * A small stand-in for the shop API (plan §10), for development and tests
 * only. Same paths, bodies and refusal codes as the contract; state in memory.
 *
 *   node mock/server.ts            # http://localhost:3011/api/v1
 *   MOCK_PORT=4000 node mock/server.ts
 *
 * Test hooks (never in the real API): POST /__mock/reset, POST /__mock/config
 * (merge into config), POST /__mock/orders/:number/status { status, reason? },
 * POST /__mock/products/:slug { stockBand?, priceEgp?, gone? }.
 */
import http from 'node:http';
import {
  createShopOrderSchema,
  EGYPT_GOVERNORATES,
  SHOP_HOLD_HOURS,
  SHOP_PROOF_MAX_BYTES,
  SHOP_PROOF_TYPES,
  type PublicShopOrder,
  type ShopConfig,
  type ShopOrderStatus,
  type ShopProduct,
} from '@sf/shared';
import { CATEGORIES, CONFIG, PRODUCTS } from './data.ts';

type Body = unknown;
export interface MockResponse {
  status: number;
  body: Body;
}

const refuse = (status: number, code: string, message: string, params: Record<string, string | number> = {}): MockResponse => ({
  status,
  body: { error: { code, message, params } },
});

const piastres = (s: string) => Math.round(Number(s) * 100);
const money = (p: number) => (p / 100).toFixed(2);

export function createMockApi() {
  let config: ShopConfig = structuredClone(CONFIG);
  let products: ShopProduct[] = structuredClone(PRODUCTS);
  let gone = new Set<string>();
  let orders = new Map<string, PublicShopOrder & { phone: string; key: string }>();
  let byKey = new Map<string, string>();
  let seq = 10426;

  const listable = () => products.filter((p) => !gone.has(p.slug));

  function reset() {
    config = structuredClone(CONFIG);
    products = structuredClone(PRODUCTS);
    gone = new Set();
    orders = new Map();
    byKey = new Map();
    seq = 10426;
  }

  function publicOrder(o: PublicShopOrder & { phone: string; key: string }): PublicShopOrder {
    const rest: Partial<typeof o> = { ...o };
    delete rest.phone;
    delete rest.key;
    return rest as PublicShopOrder;
  }

  async function handle(req: Request): Promise<MockResponse> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = req.method.toUpperCase();
    let m: RegExpMatchArray | null;

    // ── test hooks ──
    if (method === 'POST' && path === '/__mock/reset') {
      reset();
      return { status: 200, body: { ok: true } };
    }
    if (method === 'POST' && path === '/__mock/config') {
      config = { ...config, ...((await req.json()) as Partial<ShopConfig>) };
      return { status: 200, body: config };
    }
    if (method === 'POST' && (m = path.match(/^\/__mock\/products\/([^/]+)$/))) {
      const patch = (await req.json()) as Partial<ShopProduct> & { gone?: boolean };
      if (patch.gone) gone.add(m[1]!);
      else gone.delete(m[1]!);
      products = products.map((p) => (p.slug === m![1] ? { ...p, ...patch } : p));
      return { status: 200, body: { ok: true } };
    }
    if (method === 'POST' && (m = path.match(/^\/__mock\/orders\/([^/]+)\/status$/))) {
      const o = orders.get(decodeURIComponent(m[1]!));
      if (!o) return refuse(404, 'NOT_FOUND', 'Shop order not found', { entity: 'shopOrder' });
      const { status, reason } = (await req.json()) as { status: ShopOrderStatus; reason?: string };
      o.status = status;
      o.reason = reason ?? null;
      o.timeline.push({ status, at: new Date().toISOString() });
      o.holdExpiresAt = status === 'AWAITING_PAYMENT' || status === 'AWAITING_CONFIRMATION' ? new Date(Date.now() + SHOP_HOLD_HOURS * 3600e3).toISOString() : null;
      return { status: 200, body: publicOrder(o) };
    }

    // ── public shop ──
    if (method === 'GET' && path === '/public/shop/config') return { status: 200, body: config };
    if (method === 'GET' && path === '/public/shop/categories') {
      const items = CATEGORIES.map((c) => ({ ...c, productCount: listable().filter((p) => p.category?.slug === c.slug).length })).filter((c) => c.productCount > 0);
      return { status: 200, body: items };
    }
    if (method === 'GET' && path === '/public/shop/products') {
      const q = url.searchParams;
      let items = listable();
      const category = q.get('category');
      if (category) items = items.filter((p) => p.category?.slug === category || p.category?.id === category);
      const search = q.get('search')?.trim().toLowerCase();
      if (search) items = items.filter((p) => `${p.name} ${p.nameAr ?? ''} ${p.sku}`.toLowerCase().includes(search));
      if (q.get('featured') === 'true') items = items.filter((p) => p.featured);
      const sort = q.get('sort') ?? 'featured';
      items = [...items].sort((a, b) => {
        if (sort === 'price_asc') return piastres(a.priceEgp) - piastres(b.priceEgp);
        if (sort === 'price_desc') return piastres(b.priceEgp) - piastres(a.priceEgp);
        if (sort === 'newest') return b.createdAt.localeCompare(a.createdAt);
        return Number(b.featured) - Number(a.featured);
      });
      const pageSize = Math.min(48, Math.max(1, Number(q.get('pageSize') ?? 24) || 24));
      const page = Math.max(1, Number(q.get('page') ?? 1) || 1);
      const total = items.length;
      return {
        status: 200,
        body: { data: items.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } },
      };
    }
    if (method === 'GET' && (m = path.match(/^\/public\/shop\/products\/([^/]+)$/))) {
      const p = listable().find((x) => x.slug === decodeURIComponent(m![1]!));
      return p ? { status: 200, body: p } : refuse(404, 'NOT_FOUND', 'Product not found', { entity: 'product' });
    }
    if (method === 'POST' && path === '/public/shop/orders') {
      if (!config.ordersOpen || config.maintenanceMode) return refuse(409, 'SHOP_CLOSED', 'The shop is not taking orders right now.');
      const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (raw && typeof raw.website === 'string' && raw.website.length > 0) return refuse(400, 'SPAM', 'Refused.');
      const parsed = createShopOrderSchema.safeParse(raw);
      if (!parsed.success) {
        const phoneBad = parsed.error.issues.some((i) => i.message === 'PHONE_INVALID');
        return phoneBad
          ? refuse(400, 'PHONE_INVALID', 'Not an Egyptian mobile.')
          : refuse(400, 'VALIDATION_FAILED', 'Some of the values sent are not valid.', { fields: parsed.error.issues.map((i) => i.path.join('.')).join(', ') });
      }
      const body = parsed.data;
      const existing = byKey.get(body.idempotencyKey);
      if (existing) return { status: 200, body: publicOrder(orders.get(existing)!) };
      const fee = config.deliveryFees.find((f) => f.governorate === body.address.governorate);
      if (!fee) return refuse(400, 'GOVERNORATE_NOT_DELIVERED', 'We do not deliver there.');
      const lines = [];
      for (const l of body.lines) {
        const p = listable().find((x) => x.id === l.productId);
        if (!p) return refuse(404, 'NOT_FOUND', 'Product not found', { entity: 'product' });
        if (p.stockBand === 'OUT_OF_STOCK') return refuse(409, 'NOT_ENOUGH_STOCK', `Not enough ${p.name} in stock.`, { product: body.locale === 'ar' ? (p.nameAr ?? p.name) : p.name });
        lines.push({ productId: p.id, slug: p.slug, name: p.name, nameAr: p.nameAr, image: p.images[0] ?? null, qty: l.qty, unitPriceEgp: p.priceEgp, lineTotalEgp: money(piastres(p.priceEgp) * l.qty) });
      }
      const subtotal = lines.reduce((s, l) => s + piastres(l.lineTotalEgp), 0);
      const free = config.freeDeliveryFromEgp !== null && subtotal >= piastres(config.freeDeliveryFromEgp);
      const deliveryFee = free ? 0 : piastres(fee.feeEgp);
      const total = subtotal + deliveryFee;
      if (body.paymentMethod === 'INSTAPAY' && !config.instapay) return refuse(400, 'INSTAPAY_UNAVAILABLE', 'InstaPay is not set up.');
      if (body.paymentMethod === 'COD') {
        if (!config.codEnabled) return refuse(400, 'COD_DISABLED', 'Cash on delivery is off.');
        if (config.codMaxTotalEgp !== null && total > piastres(config.codMaxTotalEgp)) return refuse(400, 'COD_LIMIT', 'Over the cash on delivery limit.', { max: config.codMaxTotalEgp });
      }
      const now = new Date();
      const status: ShopOrderStatus = body.paymentMethod === 'INSTAPAY' ? 'AWAITING_PAYMENT' : 'AWAITING_CONFIRMATION';
      const number = `SF-${++seq}`;
      const order = {
        number,
        status,
        paymentMethod: body.paymentMethod,
        createdAt: now.toISOString(),
        holdExpiresAt: new Date(now.getTime() + SHOP_HOLD_HOURS * 3600e3).toISOString(),
        buyerName: body.buyer.name,
        governorate: body.address.governorate,
        city: body.address.city,
        lines,
        subtotalEgp: money(subtotal),
        deliveryFeeEgp: money(deliveryFee),
        totalEgp: money(total),
        reason: null,
        proofsSent: 0,
        timeline: [{ status, at: now.toISOString() }],
        phone: body.buyer.phone,
        key: body.idempotencyKey,
      };
      orders.set(number, order);
      byKey.set(body.idempotencyKey, number);
      return { status: 201, body: publicOrder(order) };
    }
    if (method === 'GET' && (m = path.match(/^\/public\/shop\/orders\/([^/]+)$/))) {
      const o = orders.get(decodeURIComponent(m[1]!));
      const phone = url.searchParams.get('phone') ?? '';
      if (!o || o.phone !== phone) return refuse(404, 'NOT_FOUND', 'Shop order not found', { entity: 'shopOrder' });
      return { status: 200, body: publicOrder(o) };
    }
    if (method === 'POST' && (m = path.match(/^\/public\/shop\/orders\/([^/]+)\/payment-proof$/))) {
      const o = orders.get(decodeURIComponent(m[1]!));
      const form = await req.formData();
      if (!o || o.phone !== String(form.get('phone') ?? '')) return refuse(404, 'NOT_FOUND', 'Shop order not found', { entity: 'shopOrder' });
      if (o.status !== 'AWAITING_PAYMENT') return refuse(409, 'ORDER_NOT_AWAITING_PAYMENT', 'This order is not waiting for a payment.');
      const file = form.get('file');
      if (!(file instanceof File)) return refuse(400, 'PROOF_EMPTY', 'No file.');
      if (!(SHOP_PROOF_TYPES as readonly string[]).includes(file.type)) return refuse(400, 'PROOF_TYPE', 'Not an image or PDF.');
      if (file.size > SHOP_PROOF_MAX_BYTES) return refuse(400, 'PROOF_TOO_LARGE', 'Too large.', { mb: SHOP_PROOF_MAX_BYTES / 1048576 });
      o.status = 'PAYMENT_SUBMITTED';
      o.proofsSent += 1;
      o.holdExpiresAt = null;
      o.timeline.push({ status: 'PAYMENT_SUBMITTED', at: new Date().toISOString() });
      return { status: 200, body: publicOrder(o) };
    }
    return refuse(404, 'NOT_FOUND', `No route ${method} ${path}`);
  }

  return { handle, reset, governorates: EGYPT_GOVERNORATES.length };
}

async function serve(port: number) {
  const mock = createMockApi();
  const server = http.createServer((req, res) => void respond(req, res));
  async function respond(req: http.IncomingMessage, res: http.ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
    });
    try {
      const out = await mock.handle(request);
      // A little latency so loading states are real in development.
      if (process.env.MOCK_DELAY_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_DELAY_MS)));
      res.writeHead(out.status, { 'Content-Type': 'application/json', ...cors }).end(JSON.stringify(out.body));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json', ...cors }).end(JSON.stringify({ error: { code: 'ERROR', message: String(err) } }));
    }
  }
  server.listen(port, () => console.log(`mock shop API on http://localhost:${port}/api/v1`));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void serve(Number(process.env.MOCK_PORT ?? 3011));
}
