import type {
  CreateShopOrder,
  PaginatedResponse,
  PublicShopOrder,
  ShopCategory,
  ShopConfig,
  ShopConfirmAnswer,
  ShopConfirmView,
  ShopProduct,
  ShopProductSort,
  ShopSavedDetails,
} from '@sf/shared';
import type { SavedDelivery } from './shop-auth';
import { visitHeader } from './visit-id';

/**
 * The one way the shop talks to the API: `/api/v1/public/shop/*` (plan §10).
 * Pointing the site at another API is only NEXT_PUBLIC_API_URL.
 *
 * Bodies, as the API sends them: one record is `{ data }`, a list `{ data, meta }`,
 * and a refusal `{ error: { code, message, params } }` (CLAUDE.md §9).
 *
 * A refusal is told apart by its code, never by the HTTP status: the API sends
 * almost every refusal as 400 (SHOP_CLOSED and NOT_ENOUGH_STOCK included),
 * IDEMPOTENCY_KEY_REUSED as 409, TOO_MANY_REQUESTS as 429 and NOT_FOUND as
 * 404, and none of that is a promise. The status stays on ApiError for logs.
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(/\/$/, '');

/** Seconds a server-rendered catalogue read may be reused before it is fetched again (ISR). */
export const CATALOGUE_REVALIDATE = 120;

// Server-side requests can use the private Docker network. Keep rendered image URLs public.
export function requestBase() {
  return (typeof window === 'undefined' && process.env.INTERNAL_API_URL) || API_URL;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly params: Record<string, string | number | boolean | null> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type ReadOpts = { revalidate?: number | false };

/** Who is asking, good for one thing: this order, or the details kept in their account. */
async function accountTicket(sid: string, use: { order: string } | 'details'): Promise<string> {
  const res = await fetch('/api/account/ticket', {
    method: 'POST', cache: 'no-store',
    headers: { 'x-shop-session': sid, ...(use === 'details' ? { 'x-ticket-for': use } : { 'x-checkout-key': use.order }) },
  });
  if (!res.ok) throw new ApiError('SHOP_SESSION_EXPIRED', 'Please sign in again.', res.status);
  return (await res.json()).ticket;
}

async function request<T>(path: string, init: RequestInit & { next?: { revalidate?: number | false } } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${requestBase()}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError('NETWORK', 'Could not reach the shop. Check your connection and try again.', 0);
  }
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; params?: ApiError['params'] } } | null)?.error;
    // No code (a proxy's bare 502, an HTML error page): the generic message.
    const code = err?.code && /^[A-Z][A-Z0-9_]*$/.test(err.code) ? err.code : 'ERROR';
    throw new ApiError(code, err?.message ?? `Request failed (${res.status})`, res.status, err?.params ?? {});
  }
  return body as T;
}

/** Every success is `{ data }`. Anything else is not the shop API, and saying so beats rendering `undefined`. */
function data<T>(body: { data: T }): T {
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  throw new ApiError('ERROR', 'The shop API answered with something that is not { data }.', 200);
}

function readInit(opts: ReadOpts = {}) {
  return opts.revalidate === undefined ? { cache: 'no-store' as const } : { next: { revalidate: opts.revalidate } };
}

export interface ProductListQuery {
  category?: string;
  search?: string;
  featured?: boolean;
  sort?: ShopProductSort | 'best_sellers';
  page?: number;
  pageSize?: number;
}

export function productQueryString(q: ProductListQuery): string {
  const p = new URLSearchParams();
  if (q.category) p.set('category', q.category);
  if (q.search?.trim()) p.set('search', q.search.trim().slice(0, 80));
  if (q.featured) p.set('featured', 'true');
  if (q.sort) p.set('sort', q.sort);
  if (q.page && q.page > 1) p.set('page', String(q.page));
  if (q.pageSize) p.set('pageSize', String(q.pageSize));
  const s = p.toString();
  return s ? `?${s}` : '';
}

const confirmation = (number: string, step: '' | '/open', body: object) =>
  request<{ data: ShopConfirmView }>(`/public/shop/orders/${encodeURIComponent(number)}/confirmation${step}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(data);

const keptDetails = async (sid: string, step: '' | '/remove', body: object) =>
  request<{ data: SavedDelivery }>(`/public/shop/account/details${step}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'x-shop-ticket': await accountTicket(sid, 'details') },
    body: JSON.stringify(body),
  }).then(data);

export const api = {
  config: (opts?: ReadOpts) => request<{ data: ShopConfig }>('/public/shop/config', readInit(opts)).then(data),

  categories: (opts?: ReadOpts) => request<{ data: ShopCategory[] }>('/public/shop/categories', readInit(opts)).then(data),

  products: (q: ProductListQuery, opts?: ReadOpts) =>
    request<PaginatedResponse<ShopProduct>>(`/public/shop/products${productQueryString(q)}`, readInit(opts)),

  product: (slug: string, opts?: ReadOpts) =>
    request<{ data: ShopProduct }>(`/public/shop/products/${encodeURIComponent(slug)}`, readInit(opts)).then(data),

  placeOrder: async (order: CreateShopOrder, sid?: string) =>
    // The idempotency key travels in the body (the contract's CreateShopOrder), so the same tap twice is one order.
    request<{ data: PublicShopOrder }>('/public/shop/orders', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...visitHeader(),
        ...(sid && { 'x-shop-ticket': await accountTicket(sid, { order: order.idempotencyKey }) }),
      },
      body: JSON.stringify(order),
    }).then(data),

  order: (number: string, phone: string) =>
    request<{ data: PublicShopOrder }>(
      `/public/shop/orders/${encodeURIComponent(number)}?phone=${encodeURIComponent(phone)}`,
      { cache: 'no-store' },
    ).then(data),

  /** The order behind the link in our WhatsApp message. Its key is that link's own; opening changes nothing. */
  openConfirmation: (number: string, key: string) => confirmation(number, '/open', { key }),

  answerConfirmation: (number: string, answer: ShopConfirmAnswer) => confirmation(number, '', answer),

  /** Both answer with what the next checkout will open with. */
  saveDetails: (details: ShopSavedDetails, sid: string) => keptDetails(sid, '', details),

  removeDetails: (sid: string) => keptDetails(sid, '/remove', {}),

  sendProof: (number: string, fields: { file: File; phone: string; reference?: string }) => {
    const form = new FormData();
    form.set('file', fields.file);
    form.set('phone', fields.phone);
    if (fields.reference?.trim()) form.set('reference', fields.reference.trim());
    return request<{ data: PublicShopOrder }>(
      `/public/shop/orders/${encodeURIComponent(number)}/payment-proof`,
      { method: 'POST', cache: 'no-store', body: form },
    ).then(data);
  },
};

/** The API's NOT_FOUND: a product not listable, or an order whose number and phone do not match. By code, not status. */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'NOT_FOUND';
}
