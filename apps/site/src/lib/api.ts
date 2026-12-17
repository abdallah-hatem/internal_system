import type {
  CreateShopOrder,
  PaginatedResponse,
  PublicShopOrder,
  ShopCategory,
  ShopConfig,
  ShopProduct,
  ShopProductSort,
} from '@sf/shared';

/**
 * The one way the shop talks to the API: `/api/v1/public/shop/*` (plan §10).
 * Pointing the site at another API is only NEXT_PUBLIC_API_URL.
 *
 * Bodies: a list is `{ data, meta }`, one record is the record itself, and a
 * refusal is `{ error: { code, message, params } }` (CLAUDE.md §9).
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(/\/$/, '');

/** Seconds a server-rendered catalogue read may be reused before it is fetched again (ISR). */
export const CATALOGUE_REVALIDATE = 120;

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

async function request<T>(path: string, init: RequestInit & { next?: { revalidate?: number | false } } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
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
    const code = err?.code && /^[A-Z][A-Z0-9_]*$/.test(err.code) ? err.code : res.status === 429 ? 'TOO_MANY_REQUESTS' : 'ERROR';
    throw new ApiError(code, err?.message ?? `Request failed (${res.status})`, res.status, err?.params ?? {});
  }
  return body as T;
}

/** A single record may arrive bare or as `{ data }`; both read the same. */
function one<T>(body: T | { data: T }): T {
  if (body && typeof body === 'object' && 'data' in body && Object.keys(body).length === 1) return (body as { data: T }).data;
  return body as T;
}

function readInit(opts: ReadOpts = {}) {
  return opts.revalidate === undefined ? { cache: 'no-store' as const } : { next: { revalidate: opts.revalidate } };
}

export interface ProductListQuery {
  category?: string;
  search?: string;
  featured?: boolean;
  sort?: ShopProductSort;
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

export const api = {
  config: (opts?: ReadOpts) => request<ShopConfig | { data: ShopConfig }>('/public/shop/config', readInit(opts)).then(one),

  categories: async (opts?: ReadOpts) => {
    const body = await request<ShopCategory[] | { data: ShopCategory[] }>('/public/shop/categories', readInit(opts));
    return Array.isArray(body) ? body : body.data;
  },

  products: (q: ProductListQuery, opts?: ReadOpts) =>
    request<PaginatedResponse<ShopProduct>>(`/public/shop/products${productQueryString(q)}`, readInit(opts)),

  product: (slug: string, opts?: ReadOpts) =>
    request<ShopProduct | { data: ShopProduct }>(`/public/shop/products/${encodeURIComponent(slug)}`, readInit(opts)).then(one),

  placeOrder: (order: CreateShopOrder) =>
    request<PublicShopOrder | { data: PublicShopOrder }>('/public/shop/orders', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': order.idempotencyKey },
      body: JSON.stringify(order),
    }).then(one),

  order: (number: string, phone: string) =>
    request<PublicShopOrder | { data: PublicShopOrder }>(
      `/public/shop/orders/${encodeURIComponent(number)}?phone=${encodeURIComponent(phone)}`,
      { cache: 'no-store' },
    ).then(one),

  sendProof: (number: string, fields: { file: File; phone: string; reference?: string }) => {
    const form = new FormData();
    form.set('file', fields.file);
    form.set('phone', fields.phone);
    if (fields.reference?.trim()) form.set('reference', fields.reference.trim());
    return request<PublicShopOrder | { data: PublicShopOrder }>(
      `/public/shop/orders/${encodeURIComponent(number)}/payment-proof`,
      { method: 'POST', cache: 'no-store', body: form },
    ).then(one);
  },
};

/** For server pages: a 404 from the API means "not listable", which the page turns into notFound(). */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.code === 'NOT_FOUND');
}
