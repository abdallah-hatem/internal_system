import { paginatedSchema } from './contract.ts';
import { publicShopOrderSchema, shopCategorySchema, shopConfigSchema, shopProductSchema } from '@sf/shared';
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
    expect(() => publicShopOrderSchema.parse(res.body)).not.toThrow();
  });

  it('a product list parses as Paginated<ShopProduct>', async () => {
    const res = await createMockApi().handle(new Request('http://mock/api/v1/public/shop/products?pageSize=2'));
    expect(() => paginatedSchema(shopProductSchema).parse(res.body)).not.toThrow();
  });
});
