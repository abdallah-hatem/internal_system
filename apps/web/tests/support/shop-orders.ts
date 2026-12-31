import { expect, type APIRequestContext } from '@playwright/test';
import { API, apiCtx, stockedProduct } from './fixtures';

/** A phone nobody else in the suite has. */
export const phone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

type Headers = Record<string, string>;
export async function act(request: APIRequestContext, headers: Headers, id: string, action: string, data: object) {
  const res = await request.post(`${API}/shop/orders/${id}/${action}`, { headers, data });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).data.order;
}

/** A cash order for `qty` of a product with stock, at `price` each, taken as far as `upTo`. */
export async function codOrder(
  request: APIRequestContext,
  upTo: 'placed' | 'confirmed' | 'shipped' | 'delivered',
  { qty = 2, price = 500, buyer = phone() } = {},
) {
  const { headers, mk } = await apiCtx(request);
  const { product } = await stockedProduct(request, headers, mk, `Aftercare ${Date.now()}`, qty + 3);
  await mk(`products/${product.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: price });
  expect((await request.put(`${API}/website/products/${product.id}`, { headers, data: { publishedOnWebsite: true } })).ok()).toBeTruthy();
  const placed = await request.post(`${API}/public/shop/orders`, {
    data: {
      idempotencyKey: crypto.randomUUID(),
      locale: 'en',
      buyer: { name: 'Aftercare Rider', phone: buyer },
      address: { governorate: 'CAI', city: 'Nasr City', line: '12 Test St' },
      paymentMethod: 'COD',
      lines: [{ productId: product.id, qty }],
    },
  });
  expect(placed.ok(), await placed.text()).toBeTruthy();
  const { number } = (await placed.json()).data;
  let order = (await (await request.get(`${API}/shop/orders?search=${number}`, { headers })).json()).data[0];
  for (const [step, action] of [['confirmed', 'confirm'], ['shipped', 'ship'], ['delivered', 'deliver']] as const) {
    if (['placed', 'confirmed', 'shipped', 'delivered'].indexOf(upTo) < ['placed', 'confirmed', 'shipped', 'delivered'].indexOf(step)) break;
    order = await act(request, headers, order.id, action, { version: order.version });
  }
  return { headers, order, product, buyer };
}
