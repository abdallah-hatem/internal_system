/**
 * A small stand-in for the shop API (plan §10), for development and tests
 * only. State in memory.
 *
 *   node mock/server.ts            # http://localhost:3011/api/v1
 *   MOCK_PORT=4000 node mock/server.ts
 *
 * It answers as apps/api/src/modules/shop does — the same bodies, codes,
 * statuses and order of checks — so a site test cannot pass here on behaviour
 * the real API does not have. `tests/real-api/mock-parity.spec.ts` sends the
 * same requests to both and fails on any difference. In short:
 *
 *   - success: one record `{ data }`, a list `{ data, meta }`;
 *   - refusal: `{ error: { code, message, params } }`, HTTP 400 for every
 *     code except NOT_FOUND (404), IDEMPOTENCY_KEY_REUSED and
 *     STOCK_TAKEN_MEANWHILE (409) and TOO_MANY_REQUESTS (429);
 *   - a product named in a refusal is named in English (`params.product`), or
 *     by its id when it does not exist.
 *
 * Test hooks (never in the real API): POST /__mock/reset, POST /__mock/config
 * (merge into config), POST /__mock/orders/:number/status { status, reason?, daysAgo?, moneySentBack? }
 * (`daysAgo`: an EXPIRED order's time to pay ran out that long ago; `moneySentBack`: a CANCELLED one's transfer went back),
 * POST /__mock/products/:slug { stockBand?, priceEgp?, images?, gone? }, POST /__mock/products ShopProduct (one more; a page of
 * an address never asked for before is not one the shop kept), POST /__mock/down { down } (answers 503 to the shop), POST /__mock/categories [ShopCategory…] (answered as
 * they are, null goes back to the products'; the mock cannot look inside a photo, so its own never say where the product is), POST /__mock/account { delivery, kept?, orders } (what a signed-in
 * shopper's history answers; the ticket itself is not checked here).
 * The key of a cash order's WhatsApp link is `confirmKeyOf(number)` here; the real one is made from the order's id and a secret.
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import {
  createShopOrderSchema,
  shopSavedDetailsSchema,
  EGYPT_GOVERNORATES,
  normaliseEgMobile,
  normaliseShopOrderNumber,
  SHOP_HOLD_MINUTES,
  SHOP_LATE_PROOF_DAYS,
  SHOP_MAX_QTY_PER_LINE,
  SHOP_PROOF_MAX_BYTES,
  shopConfirmAnswerSchema,
  shopConfirmOpenSchema,
  shopPaymentProofFieldsSchema,
  shopProductQuerySchema,
  type PublicShopOrder,
  type ShopCategory,
  type ShopConfig,
  type ShopConfirmAnswer,
  type ShopConfirmView,
  type ShopOrderStatus,
  type ShopPriceChanged,
  type ShopProduct,
} from '@sf/shared';
import { shopVisitBatchSchema, shopVisitEventSchema, type ShopVisitEvent } from '@sf/shared/shop-stats';
import { CATEGORIES, CONFIG, PRODUCTS } from './data.ts';

type Body = unknown;
type Account = { delivery: Record<string, unknown> | null; kept: boolean; orders: unknown[] };
export interface MockResponse {
  status: number;
  body: Body;
}

/** The status the real API sends each code with. Anything not listed is 400. */
const STATUS_OF: Record<string, number> = { SHOP_SESSION_EXPIRED: 401, NOT_FOUND: 404, IDEMPOTENCY_KEY_REUSED: 409, STOCK_TAKEN_MEANWHILE: 409, TOO_MANY_REQUESTS: 429 };

const refuse = (code: string, message: string, params?: Record<string, string | number>): MockResponse => ({
  status: STATUS_OF[code] ?? 400,
  body: { error: { code, message, ...(params ? { params } : {}) } },
});
const notFound = (entity: string, message: string) => refuse('NOT_FOUND', message, { entity });
const ok = (data: unknown, status = 200): MockResponse => ({ status, body: { data } });

/** As `parseOrRefuse` in the API: PHONE_INVALID when the phone is what is wrong, else VALIDATION_FAILED with the fields. */
function zodRefusal(issues: { path: PropertyKey[]; message: string }[]): MockResponse {
  if (issues.some((i) => i.message === 'PHONE_INVALID')) return refuse('PHONE_INVALID', 'That is not an Egyptian mobile number (010, 011, 012 or 015 and eight digits).');
  const fields = [...new Set(issues.map((i) => i.path.join('.') || 'body'))];
  return refuse('VALIDATION_FAILED', issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), { fields: fields.join(', ') });
}

/** What the file is, from its first bytes — never its name or its stated type (as the API's `sniffProof`). */
function sniff(b: Uint8Array): string | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70) && /^(heic|heix|mif1|msf1|heim|heis)$/.test(String.fromCharCode(...b.slice(8, 12)))) return 'image/heic';
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  return null;
}

const piastres = (s: string) => Math.round(Number(s) * 100);
const money = (p: number) => (p / 100).toFixed(2);

/** What the API works out as it answers is worked out here too, never stored. */
type Derived = 'readAt' | 'paidLate' | 'lateProofUntil' | 'cancelMoney';
type MockOrder = Omit<PublicShopOrder, Derived> & { phone: string; line: string; notes: string | null; key: string; expiredAt: number | null; moneySentBack: boolean };

const confirmKeyOf = (number: string) => createHash('sha256').update(number).digest('base64url').replace(/[-_]/g, '').slice(0, 16);

/** As the API's `lateProofUntil`: until when an expired InstaPay order still takes the picture of its transfer. */
function lateProofUntil(o: MockOrder): string | null {
  if (o.status !== 'EXPIRED' || o.paymentMethod !== 'INSTAPAY' || o.expiredAt === null) return null;
  const until = o.expiredAt + SHOP_LATE_PROOF_DAYS * 86_400_000;
  return until > Date.now() ? new Date(until).toISOString() : null;
}

function paidLate(o: MockOrder): boolean {
  const expired = o.timeline.findIndex((e) => e.status === 'EXPIRED');
  return expired >= 0 && o.timeline.slice(expired).some((e) => e.status === 'PAYMENT_SUBMITTED');
}

/** As the API's `cancelMoney`: what the buyer of a cancelled InstaPay order is told about their transfer. */
function cancelMoney(o: MockOrder): PublicShopOrder['cancelMoney'] {
  if (o.status !== 'CANCELLED' || o.paymentMethod !== 'INSTAPAY') return null;
  if (o.timeline.some((e) => e.status === 'PAID')) return 'REFUNDED';
  return o.moneySentBack ? 'SENT_BACK' : 'IF_SENT';
}

/** As the API's shop order: what is sold out goes last, then the starred first. */
const shopOrder = (a: ShopProduct, b: ShopProduct) =>
  Number(a.stockBand === 'OUT_OF_STOCK') - Number(b.stockBand === 'OUT_OF_STOCK') || Number(b.featured) - Number(a.featured);

/** One dot. */
const PICTURE = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

export function createMockApi() {
  let config: ShopConfig = structuredClone(CONFIG);
  let products: ShopProduct[] = structuredClone(PRODUCTS);
  let gone = new Set<string>();
  let categories: ShopCategory[] | null = null;
  let orders = new Map<string, MockOrder>();
  let byKey = new Map<string, string>();
  let seq = 1010426;
  /** What was counted, for a test to read: `GET /__mock/visits`. */
  let visits: { visit: string; visitor: string; events: ShopVisitEvent[]; ordered?: true }[] = [];
  const nobody: Account = { delivery: null, kept: false, orders: [] };
  let account = nobody;
  let down = false;

  const listable = () => products.filter((p) => !gone.has(p.slug));

  function reset() {
    config = structuredClone(CONFIG);
    products = structuredClone(PRODUCTS);
    gone = new Set();
    categories = null;
    orders = new Map();
    byKey = new Map();
    seq = 1010426;
    visits = [];
    account = nobody;
    down = false;
  }

  function publicOrder(o: MockOrder): PublicShopOrder {
    const rest: Partial<MockOrder> = { ...o };
    delete rest.phone;
    delete rest.line;
    delete rest.notes;
    delete rest.key;
    delete rest.expiredAt;
    delete rest.moneySentBack;
    return { ...rest, readAt: new Date().toISOString(), paidLate: paidLate(o), lateProofUntil: lateProofUntil(o), cancelMoney: cancelMoney(o) } as PublicShopOrder;
  }

  const findOrder = (number: string, rawPhone: unknown) => {
    const phone = typeof rawPhone === 'string' ? normaliseEgMobile(rawPhone.trim()) : '';
    const o = orders.get(normaliseShopOrderNumber(decodeURIComponent(number)));
    return o && phone && o.phone === phone ? o : null;
  };

  /** As ShopConfirmService: the phone and the address only while the order waits for its buyer. */
  const confirmView = (o: MockOrder): Omit<ShopConfirmView, 'missed'> => ({
    order: publicOrder(o),
    delivery: o.status === 'AWAITING_CONFIRMATION' ? { phone: o.phone, line: o.line, notes: o.notes } : null,
  });

  const missedOf = (o: MockOrder, { answer, address }: ShopConfirmAnswer): ShopConfirmView['missed'] => {
    if (o.status === 'CANCELLED') return null;
    if (answer === 'CANCEL') return 'CANCEL';
    return !address || (address.city === o.city && address.line === o.line && (address.notes || null) === o.notes) ? null : 'ADDRESS';
  };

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
    if (method === 'POST' && path === '/__mock/categories') {
      categories = (await req.json()) as ShopCategory[] | null;
      return { status: 200, body: { ok: true } };
    }
    if (method === 'POST' && path === '/__mock/account') {
      account = { ...nobody, ...((await req.json()) as Partial<Account>) };
      return { status: 200, body: { ok: true } };
    }
    if (method === 'POST' && path === '/__mock/down') {
      down = Boolean(((await req.json()) as { down?: boolean }).down);
      return { status: 200, body: { ok: true } };
    }
    if (method === 'POST' && path === '/__mock/products') {
      products = [...products, (await req.json()) as ShopProduct];
      return { status: 200, body: { ok: true } };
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
      if (!o) return notFound('shopOrder', 'Shop order not found');
      const { status, reason, daysAgo = 0, moneySentBack = false, returnedAs = null, cameBack = null } = (await req.json()) as {
        status: ShopOrderStatus;
        reason?: string;
        daysAgo?: number;
        moneySentBack?: boolean;
      } & Pick<PublicShopOrder, 'returnedAs' | 'cameBack'>;
      o.status = status;
      o.returnedAs = status === 'RETURNED' ? (returnedAs ?? 'REFUSED') : null;
      o.cameBack = cameBack;
      o.moneySentBack = moneySentBack;
      o.expiredAt = status === 'EXPIRED' ? Date.now() - daysAgo * 86_400_000 : null;
      o.reason = reason ?? null;
      o.timeline.push({ status, at: new Date().toISOString() });
      // As the API: only an InstaPay order awaiting payment shows a deadline; a cash order waits for the buyer's yes.
      o.holdExpiresAt = status === 'AWAITING_PAYMENT' ? new Date(Date.now() + SHOP_HOLD_MINUTES * 60e3).toISOString() : null;
      return { status: 200, body: publicOrder(o) };
    }

    if (method === 'GET' && path === '/__mock/visits') return ok(visits);

    if (down) return { status: 503, body: { error: { code: 'ERROR', message: 'The API is down (a test asked for it).' } } };

    // ── public shop ──
    if (method === 'POST' && path === '/public/shop/visits') {
      const parsed = shopVisitBatchSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return zodRefusal(parsed.error.issues);
      const { visit, visitor } = parsed.data;
      const events = parsed.data.events.map((e) => shopVisitEventSchema.safeParse(e)).filter((e) => e.success).map((e) => e.data);
      visits.push({ visit, visitor, events });
      return { status: 202, body: { data: { counted: events.length } } };
    }
    if (method === 'GET' && path === '/public/shop/config') return ok(config);
    if (method === 'GET' && path === '/public/shop/account') return req.headers.get('x-shop-ticket') ? ok(account) : refuse('SHOP_SESSION_EXPIRED', 'Please sign in again.');
    if (method === 'POST' && /^\/public\/shop\/account\/details(\/remove)?$/.test(path)) {
      if (!req.headers.get('x-shop-ticket')) return refuse('SHOP_SESSION_EXPIRED', 'Please sign in again.');
      if (path.endsWith('/remove')) account = { ...account, delivery: null, kept: false };
      else {
        const parsed = shopSavedDetailsSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return zodRefusal(parsed.error.issues);
        const { buyer, address } = parsed.data;
        if (!config.deliveryFees.some((f) => f.governorate === address.governorate)) return refuse('GOVERNORATE_NOT_DELIVERED', `We do not deliver to ${address.governorate} yet.`, { governorate: address.governorate });
        account = { ...account, kept: true, delivery: { ...buyer, ...address, email: '', notes: address.notes ?? '', pin: address.pin ?? null } };
      }
      return ok({ delivery: account.delivery, kept: account.kept });
    }
    if (method === 'GET' && path === '/public/shop/categories') {
      const items = CATEGORIES.map((c) => {
        const listed = listable().filter((p) => p.category?.slug === c.slug).sort(shopOrder);
        return { ...c, productCount: listed.length, imageUrl: listed.find((p) => p.images[0])?.images[0] ?? null };
      }).filter((c) => c.productCount > 0);
      return ok(categories ?? items);
    }
    if (method === 'GET' && path === '/public/shop/products') {
      const raw: Record<string, string> = Object.fromEntries(url.searchParams);
      // The API drops featured=false before the contract's z.coerce.boolean turns it into true.
      if (raw.featured === 'false' || raw.featured === '') delete raw.featured;
      const parsed = shopProductQuerySchema.safeParse(raw);
      if (!parsed.success) return zodRefusal(parsed.error.issues);
      const q = parsed.data;
      let items = listable();
      if (q.category) items = items.filter((p) => p.category?.slug === q.category);
      const search = q.search?.toLowerCase();
      if (search) items = items.filter((p) => `${p.name} ${p.nameAr ?? ''} ${p.sku}`.toLowerCase().includes(search));
      if (q.featured) items = items.filter((p) => p.featured);
      items = [...items].sort((a, b) => {
        if (q.sort === 'price_asc') return piastres(a.priceEgp) - piastres(b.priceEgp);
        if (q.sort === 'price_desc') return piastres(b.priceEgp) - piastres(a.priceEgp);
        if (q.sort === 'newest') return b.createdAt.localeCompare(a.createdAt);
        if (q.sort === 'best_sellers') return Number(b.featured) - Number(a.featured) || shopOrder(a, b);
        return shopOrder(a, b);
      });
      const total = items.length;
      return {
        status: 200,
        body: { data: items.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) } },
      };
    }
    if (method === 'GET' && (m = path.match(/^\/public\/shop\/products\/([^/]+)$/))) {
      const p = listable().find((x) => x.slug === decodeURIComponent(m![1]!));
      return p ? ok(p) : notFound('product', 'Product not found');
    }
    if (method === 'POST' && path === '/public/shop/orders') {
      const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      // The checks, in the API's order (ShopOrdersService.place).
      if (raw && raw.website !== undefined && raw.website !== '') return refuse('SPAM', 'This order looks automated and was refused.');
      const parsed = createShopOrderSchema.safeParse(raw);
      if (!parsed.success) return zodRefusal(parsed.error.issues);
      const body = parsed.data;
      const existing = byKey.get(body.idempotencyKey);
      if (existing) {
        const o = orders.get(existing)!;
        if (o.phone !== body.buyer.phone) return refuse('IDEMPOTENCY_KEY_REUSED', 'This checkout was already used for another order. Reload the page and try again.');
        return ok(publicOrder(o));
      }
      if (config.maintenanceMode) return refuse('MAINTENANCE', 'The shop is down for maintenance. Try again a little later.');
      if (!config.ordersOpen) return refuse('SHOP_CLOSED', 'The shop is not taking orders right now.');
      if (body.paymentMethod === 'COD' && !config.codEnabled) return refuse('COD_DISABLED', 'Cash on delivery is not offered right now.');
      if (body.paymentMethod === 'INSTAPAY' && !config.instapay) return refuse('INSTAPAY_UNAVAILABLE', 'InstaPay is not set up yet; choose cash on delivery.');
      const fee = config.deliveryFees.find((f) => f.governorate === body.address.governorate);
      if (!fee) return refuse('GOVERNORATE_NOT_DELIVERED', `We do not deliver to ${body.address.governorate} yet.`, { governorate: body.address.governorate });
      const wanted = new Map<string, number>();
      for (const l of body.lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.qty);
      for (const qty of wanted.values()) {
        if (qty > SHOP_MAX_QTY_PER_LINE) return refuse('SHOP_QTY_LIMIT', `At most ${SHOP_MAX_QTY_PER_LINE} of one product per order.`, { max: SHOP_MAX_QTY_PER_LINE });
      }
      const picked: ShopProduct[] = [];
      for (const id of wanted.keys()) {
        const p = listable().find((x) => x.id === id);
        if (!p) {
          const known = products.find((x) => x.id === id);
          return refuse('PRODUCT_UNAVAILABLE', `${known?.name ?? 'A product in the cart'} is not for sale on the shop.`, { product: known?.name ?? id });
        }
        picked.push(p);
      }
      const lines = picked.map((p) => {
        const qty = wanted.get(p.id)!;
        return { productId: p.id, slug: p.slug, name: p.name, nameAr: p.nameAr, image: p.images[0] ?? null, qty, unitPriceEgp: p.priceEgp, lineTotalEgp: money(piastres(p.priceEgp) * qty) };
      });
      const subtotal = lines.reduce((s, l) => s + piastres(l.lineTotalEgp), 0);
      const free = config.freeDeliveryFromEgp !== null && subtotal >= piastres(config.freeDeliveryFromEgp);
      const deliveryFee = free ? 0 : piastres(fee.feeEgp);
      const total = subtotal + deliveryFee;
      if (body.seenTotalEgp !== undefined && piastres(body.seenTotalEgp) !== total) {
        return refuse('PRICE_CHANGED', `The total is now ${money(total)} EGP, not the ${body.seenTotalEgp} EGP the buyer saw; nothing was ordered.`, {
          subtotalEgp: money(subtotal),
          deliveryFeeEgp: money(deliveryFee),
          totalEgp: money(total),
        } satisfies ShopPriceChanged);
      }
      for (const p of picked) {
        if (p.stockBand === 'OUT_OF_STOCK') return refuse('NOT_ENOUGH_STOCK', `There is not enough of ${p.name} for this order.`, { product: p.name });
      }
      if (body.paymentMethod === 'COD' && config.codMaxTotalEgp !== null && total > piastres(config.codMaxTotalEgp)) {
        return refuse('COD_LIMIT', `Cash on delivery is for orders up to ${config.codMaxTotalEgp} EGP; pay by InstaPay instead.`, { max: config.codMaxTotalEgp });
      }
      const now = new Date();
      const status: ShopOrderStatus = body.paymentMethod === 'INSTAPAY' ? 'AWAITING_PAYMENT' : 'AWAITING_CONFIRMATION';
      const number = `SF-${++seq}`;
      const order: MockOrder = {
        number,
        status,
        paymentMethod: body.paymentMethod,
        createdAt: now.toISOString(),
        holdExpiresAt: status === 'AWAITING_PAYMENT' ? new Date(now.getTime() + SHOP_HOLD_MINUTES * 60e3).toISOString() : null,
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
        line: body.address.line,
        notes: body.address.notes ?? null,
        key: body.idempotencyKey,
        expiredAt: null, moneySentBack: false,
      };
      const visit = req.headers.get('x-shop-visit');
      if (visit) visits.push({ visit, visitor: '', events: [], ordered: true });
      orders.set(number, order);
      byKey.set(body.idempotencyKey, number);
      return ok(publicOrder(order), 201);
    }
    if (method === 'GET' && (m = path.match(/^\/public\/shop\/orders\/([^/]+)$/))) {
      const o = findOrder(m[1]!, url.searchParams.get('phone'));
      return o ? ok(publicOrder(o)) : notFound('shopOrder', 'Shop order not found');
    }
    if (method === 'POST' && (m = path.match(/^\/public\/shop\/orders\/([^/]+)\/payment-proof$/))) {
      const form = await req.formData();
      const fields = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));
      const f = shopPaymentProofFieldsSchema.safeParse(fields);
      if (!f.success) return zodRefusal(f.error.issues);
      const o = findOrder(m[1]!, f.data.phone);
      if (!o) return notFound('shopOrder', 'Shop order not found');
      const file = form.get('file');
      // Duck-typed: under jsdom the File class is not the one the Request made.
      const bytes = file && typeof file !== 'string' ? new Uint8Array(await (file as Blob).arrayBuffer()) : new Uint8Array();
      if (bytes.length === 0) return refuse('PROOF_EMPTY', 'No file was sent.');
      if (bytes.length > SHOP_PROOF_MAX_BYTES) return refuse('PROOF_TOO_LARGE', 'The file is larger than 5 MB.', { mb: SHOP_PROOF_MAX_BYTES / 1048576 });
      if (!sniff(bytes)) return refuse('PROOF_TYPE', 'Send a photo (JPEG, PNG, WebP, HEIC) or a PDF of the transfer.');
      // Late, an InstaPay order still takes it for SHOP_LATE_PROOF_DAYS (2026-12-24); past that, not here.
      const late = lateProofUntil(o) !== null;
      if (o.status === 'EXPIRED' && o.paymentMethod === 'INSTAPAY' && !late) return refuse('SHOP_ORDER_EXPIRED', `Order ${o.number} expired more than ${SHOP_LATE_PROOF_DAYS} days ago, so a picture is no longer taken for it here.`, { order: o.number });
      if (o.status !== 'AWAITING_PAYMENT' && !late) return refuse('ORDER_NOT_AWAITING_PAYMENT', `Order ${o.number} is ${o.status}, so a payment proof cannot be sent for it.`, { order: o.number, status: o.status });
      o.status = 'PAYMENT_SUBMITTED';
      o.proofsSent += 1;
      o.holdExpiresAt = null;
      o.timeline.push({ status: 'PAYMENT_SUBMITTED', at: new Date().toISOString() });
      return ok(publicOrder(o));
    }
    if (method === 'POST' && (m = path.match(/^\/public\/shop\/orders\/([^/]+)\/confirmation(\/open)?$/))) {
      const raw: unknown = await req.json().catch(() => null);
      const answering = !m[2];
      const parsed = answering ? shopConfirmAnswerSchema.safeParse(raw) : shopConfirmOpenSchema.safeParse(raw);
      if (!parsed.success) return zodRefusal(parsed.error.issues);
      const o = orders.get(normaliseShopOrderNumber(decodeURIComponent(m[1]!)));
      if (!o || o.paymentMethod !== 'COD' || parsed.data.key !== confirmKeyOf(o.number)) return notFound('shopOrder', 'Shop order not found');
      if (answering && o.status === 'AWAITING_CONFIRMATION') {
        const { answer, address } = parsed.data as ShopConfirmAnswer;
        const sold = o.lines.find((l) => products.find((p) => p.id === l.productId)?.stockBand === 'OUT_OF_STOCK');
        if (answer === 'CONFIRM' && sold) return refuse('SHOP_CONFIRM_SOLD_OUT', `${sold.name} sold out before order ${o.number} was confirmed.`, { product: sold.name });
        if (answer === 'CONFIRM' && address) Object.assign(o, { city: address.city, line: address.line, notes: address.notes ?? null });
        o.status = answer === 'CONFIRM' ? 'CONFIRMED' : 'CANCELLED';
        o.timeline.push({ status: o.status, at: new Date().toISOString() });
      }
      return ok({ ...confirmView(o), missed: answering ? missedOf(o, parsed.data as ShopConfirmAnswer) : null });
    }
    // Nest's own 404 for a path with no route: no shop code, which the site reads as the generic error.
    return { status: 404, body: { error: { code: 'Not Found', message: `Cannot ${method} /api/v1${path}` } } };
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
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key, X-Shop-Ticket, X-Shop-Visit', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }
    // A product given pictures by one test stays on a kept page for two minutes, and the next test asks for them.
    if (req.method === 'GET' && /\/pictures\/[^/]+\.webp$/.test(req.url ?? '')) {
      res.writeHead(200, { 'Content-Type': 'image/webp', ...cors }).end(PICTURE);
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
