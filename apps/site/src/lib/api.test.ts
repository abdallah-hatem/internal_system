import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, isNotFound, productQueryString } from './api';
import { describeError } from './errors';

const reply = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body === undefined ? '' : JSON.stringify(body), { status }));

afterEach(() => vi.restoreAllMocks());

describe('the shop API client reads the code, never the status', () => {
  it.each([
    // As the real API sends them (apps/api/src/modules/shop): every refusal 400 but these.
    [400, 'SHOP_CLOSED'],
    [400, 'NOT_ENOUGH_STOCK'],
    [400, 'ORDER_NOT_AWAITING_PAYMENT'],
    [400, 'PRODUCT_UNAVAILABLE'],
    [409, 'IDEMPOTENCY_KEY_REUSED'],
    [429, 'TOO_MANY_REQUESTS'],
    [404, 'NOT_FOUND'],
  ])('HTTP %s with %s is that refusal, and the site knows how to say it', async (status, code) => {
    reply(status, { error: { code, message: 'English', params: {} } });
    const err = await api.config().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe(code);
    expect(describeError(err).key).toBe(code);
  });

  it('a 404 without the NOT_FOUND code is not "not found" (a proxy page, a wrong path)', async () => {
    reply(404, undefined);
    const err = await api.product('y30-headset').catch((e: unknown) => e);
    expect(isNotFound(err)).toBe(false);
    expect((err as ApiError).code).toBe('ERROR');
  });

  it('NOT_FOUND is "not found" whatever status it came with', () => {
    expect(isNotFound(new ApiError('NOT_FOUND', 'x', 400))).toBe(true);
    expect(isNotFound(new ApiError('PRODUCT_UNAVAILABLE', 'x', 404))).toBe(false);
  });

  it('a 429 with no body is the generic message, not a guess from the status', async () => {
    reply(429, undefined);
    const err = await api.config().catch((e: unknown) => e);
    expect((err as ApiError).code).toBe('ERROR');
  });

  it('reads one record from { data } and refuses a bare body', async () => {
    reply(200, { data: { slug: 'y30-headset' } });
    await expect(api.product('y30-headset')).resolves.toEqual({ slug: 'y30-headset' });
    reply(200, { slug: 'y30-headset' });
    await expect(api.product('y30-headset')).rejects.toBeInstanceOf(ApiError);
  });

  it('reads categories from { data }', async () => {
    reply(200, { data: [{ slug: 'bags' }] });
    await expect(api.categories()).resolves.toEqual([{ slug: 'bags' }]);
  });

  it('places an order with the key in the body and no extra header', async () => {
    const spy = reply(201, { data: { number: 'SF-1234567' } });
    await api.placeOrder({ idempotencyKey: 'k' } as never);
    const init = spy.mock.calls[0]![1]!;
    expect(JSON.parse(String(init.body)).idempotencyKey).toBe('k');
    expect(init.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' });
  });
});

describe('product list query', () => {
  // The contract's z.coerce.boolean reads "false" as true: the site must never send it.
  it('never sends featured=false', () => {
    expect(productQueryString({ featured: false })).toBe('');
    expect(productQueryString({ featured: true })).toBe('?featured=true');
  });
});
