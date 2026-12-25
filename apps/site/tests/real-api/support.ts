import { execFileSync } from 'node:child_process';
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import type { OfficeShopActionResult, OfficeShopOrder, PublicShopOrder, ShopProduct, ShopSettings } from '@sf/shared';

/**
 * Where this run's API and site are, and the office calls a partner makes.
 *
 * API_BASE and STORE_URL come from `eval "$(scripts/agent-env.sh <name>)"`, the
 * same exports apps/web's e2e reads. A run never touches the developer's own
 * stack: ports 3000–3003 are refused, and so is anything not on this machine
 * (CLAUDE.md §6). The database needs the shop seed: `cd apps/api && npm run
 * db:seed:shop`.
 */
export const API = (process.env.API_BASE ?? '').replace(/\/$/, '');
export const STORE = (process.env.STORE_URL ?? '').replace(/\/$/, '');

export function assertOwnStack() {
  for (const [name, url] of [
    ['API_BASE', API],
    ['STORE_URL', STORE],
  ] as const) {
    if (!url) throw new Error(`${name} is not set. Run: eval "$(scripts/agent-env.sh <name>)" and scripts/agent-servers.sh <name> start`);
    const u = new URL(url);
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) throw new Error(`${name}=${url} is not this machine. The real-API e2e writes orders; it runs on an agent's own stack only.`);
    if (['3000', '3001', '3002', '3003'].includes(u.port)) throw new Error(`${name}=${url} is the developer's own stack (CLAUDE.md §6). Use an agent slot.`);
  }
}

/** The seeded catalogue (apps/api/prisma/seeds/shop-catalogue.ts). */
export const SLUG = { y30: 'y30-headset', q58: 'q58-max-headset', soldOut: 'hard-waist-bag', screws: 'universal-screws-177' } as const;

/** A fresh Egyptian mobile for each test, so counting one buyer's orders is never confused by another test's. */
export function newPhone(): string {
  return `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
}

/** A real 1×1 PNG: the API recognises a proof by its first bytes. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export async function body<T = unknown>(res: APIResponse): Promise<T> {
  return (await res.json()) as T;
}

export async function product(request: APIRequestContext, slug: string): Promise<ShopProduct> {
  const res = await request.get(`${API}/public/shop/products/${slug}`);
  expect(res.status(), `${slug} must be on the shop — run npm run db:seed:shop`).toBe(200);
  return (await body<{ data: ShopProduct }>(res)).data;
}

export function orderBody(over: { productId: string; qty?: number; phone: string; key?: string; governorate?: string; method?: 'INSTAPAY' | 'COD'; lines?: { productId: string; qty: number }[] }) {
  return {
    idempotencyKey: over.key ?? crypto.randomUUID(),
    locale: 'ar',
    buyer: { name: 'كريم سمير', phone: over.phone },
    address: { governorate: over.governorate ?? 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد، عمارة 4' },
    paymentMethod: over.method ?? 'INSTAPAY',
    lines: over.lines ?? [{ productId: over.productId, qty: over.qty ?? 1 }],
  };
}

export async function placeViaApi(request: APIRequestContext, data: ReturnType<typeof orderBody>) {
  return request.post(`${API}/public/shop/orders`, { data });
}

// ── The office, as a core partner ────────────────────────────────────────

let token: string | null = null;
export async function office(request: APIRequestContext) {
  if (!token) {
    const res = await request.post(`${API}/auth/login`, { data: { email: 'abdallah@motoparts.com', password: process.env.E2E_PARTNER_PASSWORD ?? 'password123' } });
    expect(res.ok(), 'core partner login (seed: abdallah@motoparts.com)').toBe(true);
    const b = await body<{ data?: { accessToken: string }; accessToken?: string }>(res);
    token = (b.data ?? b).accessToken!;
  }
  const headers = { Authorization: `Bearer ${token}` };
  const get = async <T>(path: string) => {
    const res = await request.get(`${API}${path}`, { headers });
    expect(res.status(), `GET ${path}: ${await res.text()}`).toBe(200);
    return (await body<{ data: T }>(res)).data;
  };
  const act = async (number: string, action: string, extra: Record<string, unknown> = {}) => {
    const o = await orderByNumber(number);
    const res = await request.post(`${API}/shop/orders/${o.id}/${action}`, { headers, data: { version: o.version, ...extra } });
    expect(res.status(), `${action} on ${number}: ${await res.text()}`).toBeLessThan(300);
    return (await body<{ data: OfficeShopActionResult }>(res)).data;
  };
  const ordersFor = (search: string) => get<OfficeShopOrder[]>(`/shop/orders?search=${encodeURIComponent(search)}&pageSize=50`);
  const orderByNumber = async (number: string) => {
    const hit = (await ordersFor(number)).find((o) => o.number === number);
    expect(hit, `office cannot see ${number}`).toBeTruthy();
    return get<OfficeShopOrder>(`/shop/orders/${hit!.id}`);
  };
  /** The private link in the message the office sends a cash order's buyer, as the partner would copy it. */
  const confirmLink = async (number: string) => {
    const link = (await orderByNumber(number)).confirmAsk?.text.match(/https?:\/\/\S+/)?.[0];
    expect(link, `no link to confirm ${number} (SHOP_TICKET_SECRET and STORE_ORIGIN on the API?)`).toBeTruthy();
    return link!;
  };
  const confirmKey = async (number: string) => (await confirmLink(number)).split('#')[1]!;
  /** Units on the shelf (batches' remaining): a sale takes them, a hold does not. */
  const stock = async (productId: string) => {
    const rows = await get<{ productId: string; totalStock: number }[]>(`/inventory?productId=${productId}`);
    return Number(rows.find((r) => r.productId === productId)?.totalStock ?? 0);
  };
  const settings = () => get<ShopSettings>('/website/shop-settings');
  const putSettings = async (s: ShopSettings) => {
    const res = await request.put(`${API}/website/shop-settings`, { headers, data: s });
    expect(res.status(), `PUT shop-settings: ${await res.text()}`).toBe(200);
  };
  /** Releases what a test left held, so the next run's stock is not eaten by yesterday's unpaid orders. */
  const cancelOpen = async (number: string) => {
    const o = await orderByNumber(number);
    if (['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'PAYMENT_SUBMITTED'].includes(o.status)) {
      // With a picture sent, cancelling asks whether the money arrived (2026-12-24). It never does here.
      await act(number, 'cancel', { reason: 'e2e clean-up', ...(o.proofsSent > 0 && { moneyArrived: false }) });
    }
  };
  /** Undoes an order wherever it got to, the way a partner would, so a run leaves the shelf as it found it. */
  const giveBack = async (number: string) => {
    const o = await orderByNumber(number);
    const reason = 'e2e clean-up';
    if (o.status === 'SHIPPED' && o.paymentMethod === 'COD') await act(number, 'returned', { reason });
    else if (o.status === 'PAID') await act(number, 'cancel', { reason, refunded: true });
    else if (o.status === 'CONFIRMED') await act(number, 'cancel', { reason });
    else if (o.status === 'DELIVERED') {
      const sale = await get<{ items: { id: string; quantity: string }[] }>(`/sales/orders/${o.saleOrderId}`);
      const res = await request.post(`${API}/returns`, {
        headers,
        data: { saleOrderId: o.saleOrderId, reason, refundMethod: 'CASH', items: sale.items.map((i) => ({ saleItemId: i.id, qty: Number(i.quantity) })) },
      });
      expect(res.status(), `return ${number}: ${await res.text()}`).toBeLessThan(300);
    } else await cancelOpen(number);
  };
  return { get, act, ordersFor, orderByNumber, confirmLink, confirmKey, stock, settings, putSettings, cancelOpen, giveBack, headers };
}

export type PlacedOrder = PublicShopOrder;

/**
 * The test's clock: move an order's deadline — and its holds' — `minutes` into
 * the past, as if that long had gone by since it ran out. The API is another
 * process, so its clock cannot be wound; the deadline it reads can. Only on
 * this run's own database (an agent's `motorcycle_parts_<name>`), never the
 * developer's or the owner's.
 */
export function pastDeadline(number: string, minutes = 1) {
  const db = new URL(process.env.DATABASE_URL ?? 'postgresql://x/none').pathname.slice(1);
  if (!/^motorcycle_parts_[a-z0-9_]+$/.test(db) || db === 'motorcycle_parts_v2' || db === 'motorcycle_parts_template') {
    throw new Error(`DATABASE_URL names ${db || 'nothing'}: winding an order's clock runs on an agent's own database only.`);
  }
  if (!/^SF-\d{7}$/.test(number)) throw new Error(`not an order number: ${number}`);
  const sql = `UPDATE shop_orders SET hold_expires_at = now() - interval '${minutes} minutes' WHERE number = '${number}';
UPDATE inventory_reservations SET expires_at = now() - interval '${minutes} minutes'
 WHERE shop_order_id = (SELECT id FROM shop_orders WHERE number = '${number}') AND status = 'ACTIVE';`;
  execFileSync('docker', ['exec', '-i', process.env.DB_CONTAINER ?? 'motorcycle_parts_db', 'psql', '-U', 'postgres', '-d', db, '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: sql,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}
