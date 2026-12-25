import { paginatedSchema } from './contract.ts';
import { publicShopOrderSchema, shopCategorySchema, shopConfigSchema, shopPriceChangedSchema, shopProductSchema } from '@sf/shared';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, CONFIG, PRODUCTS } from './data.ts';
import { createMockApi } from './server.ts';

/** The mock must speak the contract: if packages/shared/src/shop.ts changes and the mock does not, this fails. */
describe('mock API data matches the shop contract', () => {
  it('config, categories and products parse with the shared schemas', () => {
    expect(() => shopConfigSchema.parse(CONFIG)).not.toThrow();
    for (const c of CATEGORIES) expect(() => shopCategorySchema.parse(c)).not.toThrow();
    for (const p of PRODUCTS) expect(() => shopProductSchema.parse(p)).not.toThrow();
  });

  it('an order the mock places parses as a PublicShopOrder', async () => {
    const mock = createMockApi();
    const res = await mock.handle(
      new Request('http://mock/api/v1/public/shop/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: '2b0e4b1c-1d6f-4a51-9d6c-7f2a1c3b5e00',
          locale: 'ar',
          buyer: { name: 'أحمد مصطفى', phone: '01012345678' },
          address: { governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' },
          paymentMethod: 'INSTAPAY',
          lines: [{ productId: PRODUCTS[1]!.id, qty: 1 }],
        }),
      }),
    );
    expect(res.status).toBe(201);
    expect(() => publicShopOrderSchema.parse((res.body as { data: unknown }).data)).not.toThrow();
  });

  it('a product list parses as Paginated<ShopProduct>', async () => {
    const res = await createMockApi().handle(new Request('http://mock/api/v1/public/shop/products?pageSize=2'));
    expect(() => paginatedSchema(shopProductSchema).parse(res.body)).not.toThrow();
  });

  it('one record comes as { data }, as the API sends it', async () => {
    const mock = createMockApi();
    for (const path of ['config', 'categories', 'products/y30-headset']) {
      const res = await mock.handle(new Request(`http://mock/api/v1/public/shop/${path}`));
      expect(Object.keys(res.body as object)).toEqual(['data']);
    }
  });
});

it("a category's picture is its first product's in the shop's order, as the API chooses it", async () => {
  const mock = createMockApi();
  const post = (path: string, body: object) => mock.handle(new Request(`http://mock/api/v1/__mock/${path}`, { method: 'POST', body: JSON.stringify(body) }));
  const headsets = async () => {
    const res = await mock.handle(new Request('http://mock/api/v1/public/shop/categories'));
    return (res.body as { data: { slug: string; imageUrl: string | null }[] }).data.find((c) => c.slug === 'headsets')!.imageUrl;
  };
  expect(await headsets()).toBeNull();
  await post('products/y30-headset', { images: ['http://x/y30.webp'] });
  expect(await headsets()).toBe('http://x/y30.webp');
  await post('products/q58-max-headset', { images: ['http://x/q58.webp'] });
  expect(await headsets()).toBe('http://x/q58.webp');
  await post('products/q58-max-headset', { stockBand: 'OUT_OF_STOCK' });
  expect(await headsets()).toBe('http://x/y30.webp');
});

/** The statuses the real API uses (apps/api/src/modules/shop); the parity spec checks them against it. */
describe('mock API refuses as the real API does', () => {
  const order = (over: Record<string, unknown> = {}) =>
    new Request('http://mock/api/v1/public/shop/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: crypto.randomUUID(),
        locale: 'ar',
        buyer: { name: 'أحمد مصطفى', phone: '01012345678' },
        address: { governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' },
        paymentMethod: 'INSTAPAY',
        lines: [{ productId: PRODUCTS[1]!.id, qty: 1 }],
        ...over,
      }),
    });
  const refusal = async (mock: ReturnType<typeof createMockApi>, req: Request) => {
    const res = await mock.handle(req);
    return { status: res.status, code: (res.body as { error?: { code: string } }).error?.code };
  };

  it('a closed shop, a sold-out product and an unknown product are 400s', async () => {
    const mock = createMockApi();
    const soldOut = PRODUCTS.find((p) => p.stockBand === 'OUT_OF_STOCK')!;
    expect(await refusal(mock, order({ lines: [{ productId: soldOut.id, qty: 1 }] }))).toEqual({ status: 400, code: 'NOT_ENOUGH_STOCK' });
    expect(await refusal(mock, order({ lines: [{ productId: crypto.randomUUID(), qty: 1 }] }))).toEqual({ status: 400, code: 'PRODUCT_UNAVAILABLE' });
    expect(await refusal(mock, order({ lines: [{ productId: PRODUCTS[1]!.id, qty: 6 }, { productId: PRODUCTS[1]!.id, qty: 6 }] }))).toEqual({ status: 400, code: 'SHOP_QTY_LIMIT' });
    await mock.handle(new Request('http://mock/api/v1/__mock/config', { method: 'POST', body: JSON.stringify({ ordersOpen: false }) }));
    expect(await refusal(mock, order())).toEqual({ status: 400, code: 'SHOP_CLOSED' });
  });

  it('a key placed by one phone is a 409 for another, and the same order for the same phone', async () => {
    const mock = createMockApi();
    const idempotencyKey = crypto.randomUUID();
    expect((await mock.handle(order({ idempotencyKey }))).status).toBe(201);
    expect((await mock.handle(order({ idempotencyKey }))).status).toBe(200);
    expect(await refusal(mock, order({ idempotencyKey, buyer: { name: 'منى علي', phone: '01112345678' } }))).toEqual({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('a total that is not the one the buyer saw is a 400 with the new figures, and the same key then orders', async () => {
    const mock = createMockApi();
    const idempotencyKey = crypto.randomUUID();
    const res = await mock.handle(order({ idempotencyKey, seenTotalEgp: '1.00' }));
    expect(res.status).toBe(400);
    const { code, params } = (res.body as { error: { code: string; params: unknown } }).error;
    expect(code).toBe('PRICE_CHANGED');
    const { totalEgp } = shopPriceChangedSchema.parse(params);
    expect((await mock.handle(order({ idempotencyKey, seenTotalEgp: totalEgp }))).status).toBe(201);
    // Placed: it comes back whatever total is sent.
    expect((await mock.handle(order({ idempotencyKey, seenTotalEgp: '1.00' }))).status).toBe(200);
  });

  it('a proof for an order not awaiting payment is a 400', async () => {
    const mock = createMockApi();
    const placed = (await mock.handle(order())).body as { data: { number: string } };
    // Multipart written out by hand: jsdom's FormData is not one Node's Request can read.
    const send = () => {
      const b = 'mockboundary';
      const body = [`--${b}`, 'Content-Disposition: form-data; name="phone"', '', '01012345678', `--${b}`, 'Content-Disposition: form-data; name="file"; filename="p.pdf"', 'Content-Type: application/pdf', '', '%PDF-1.4', `--${b}--`, ''].join('\r\n');
      return new Request(`http://mock/api/v1/public/shop/orders/${placed.data.number}/payment-proof`, { method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${b}` }, body });
    };
    expect((await mock.handle(send())).status).toBe(200);
    expect(await refusal(mock, send())).toEqual({ status: 400, code: 'ORDER_NOT_AWAITING_PAYMENT' });

    // Late (2026-12-24): taken for 7 days, said to be late, and not after.
    const move = (body: unknown) => mock.handle(new Request(`http://mock/api/v1/__mock/orders/${placed.data.number}/status`, { method: 'POST', body: JSON.stringify(body) }));
    expect((await move({ status: 'EXPIRED', daysAgo: 6 })).body).toMatchObject({ status: 'EXPIRED', lateProofUntil: expect.any(String) });
    const late = await mock.handle(send());
    expect(late.status).toBe(200);
    expect(publicShopOrderSchema.parse((late.body as { data: unknown }).data)).toMatchObject({ status: 'PAYMENT_SUBMITTED', paidLate: true, lateProofUntil: null });
    await move({ status: 'EXPIRED', daysAgo: 7 });
    expect(await refusal(mock, send())).toEqual({ status: 400, code: 'SHOP_ORDER_EXPIRED' });
    const cancelled = await move({ status: 'CANCELLED' });
    expect(publicShopOrderSchema.parse(cancelled.body)).toMatchObject({ cancelMoney: 'IF_SENT' });
    expect((await move({ status: 'CANCELLED', moneySentBack: true })).body).toMatchObject({ cancelMoney: 'SENT_BACK' });
    expect(await refusal(mock, send())).toEqual({ status: 400, code: 'ORDER_NOT_AWAITING_PAYMENT' });
    await move({ status: 'PAID' });
    expect((await move({ status: 'CANCELLED' })).body).toMatchObject({ cancelMoney: 'REFUNDED' });
  });
});
