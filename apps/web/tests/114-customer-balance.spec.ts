/**
 * A customer's balance with us (BUSINESS_LOGIC §7c, owner 2026-12-30), through
 * the screens as a partner uses it. The case it was built for comes first: a
 * merchant holds pieces left on two days with no price agreed, and pays 100,000
 * before buying any of them.
 *
 * The rules themselves, and every attempt to break them, are in apps/api
 * `customer-balance.db.spec.ts`; here it is whether the screens say the same,
 * above all on the second visit, moving through the app without a reload.
 */
import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import en from '../src/i18n/locales/en.json';
import ar from '../src/i18n/locales/ar.json';
import { apiCtx, API, daysAgo, owedOrder, refusedCallers, stockedProduct } from './support/fixtures';
import { login, openCustomer, pickCard } from './support/ui';

type Ctx = Awaited<ReturnType<typeof apiCtx>>;
const stamp = () => `${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1000)}`;
const field = (row: Locator, name: string) => row.locator(`[data-field="${name}"]:not([type="hidden"])`);

/** Three products in one cycle at 800 a piece, on the shelf since six days ago, so they could be left anywhere since. */
async function threeProducts({ headers, mk }: Ctx, request: APIRequestContext, s: string) {
  const products = [];
  for (const letter of ['A', 'B', 'C']) products.push(await mk('products', { name: `Bal ${s} Headset ${letter}`, minStock: 0 }));
  const supplier = await mk('suppliers', { name: `Bal ${s} Supplier`, country: 'AE' });
  const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
  await mk(`cycles/${cycle.id}/purchases`, {
    supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: daysAgo(60),
    items: products.map((p) => ({ productId: p.id, orderedQty: 60, unitPrice: 800 })),
  });
  await mk(`cycles/${cycle.id}/shipping-legs`, {
    sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', provider: `Bal ${s} Freight`,
    costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1, departedOn: daysAgo(20), arrivedOn: daysAgo(6),
  });
  for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
    await mk(`cycles/${cycle.id}/transition`, { status });
  }
  const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  const items = (full.data ?? full).purchaseOrders[0].items as { id: string; productId: string }[];
  await mk('receipts/verify', {
    cycleId: cycle.id,
    receivedOn: daysAgo(6),
    items: items.map((i) => ({ purchaseOrderItemId: i.id, productId: i.productId, receivedQty: 60 })),
  });
  return products as { id: string; name: string }[];
}

const shop = (ctx: Ctx, s: string) => ctx.mk('customers', { displayName: `Bal ${s} Shop`, type: 'B2B' }) as Promise<{ id: string; displayName: string }>;
const leave = (ctx: Ctx, customerId: string, day: string, items: { productId: string; quantity: number }[]) =>
  ctx.mk('sales/orders', { samples: true, customerId, channel: 'B2B', currency: 'EGP', orderedOn: day, items });
const downPayment = (ctx: Ctx, customerId: string, amount: number) =>
  ctx.mk('payments', { customerId, amount, currency: 'EGP', method: 'CASH', keepExtra: true });
async function balanceOf(ctx: Ctx, request: APIRequestContext, customerId: string) {
  const res = await request.get(`${API}/customers/${customerId}/balance`, { headers: ctx.headers });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { data } = await res.json();
  return { balance: data.balance as string, owes: data.owes as string, units: data.samples.units as number };
}

/** On his page: the button, the form, Save. */
async function addDownPayment(page: Page, amount: string, note?: string) {
  await page.getByTestId('add-down-payment').click();
  const dialog = page.getByTestId('down-payment-dialog');
  await dialog.locator('#down-payment-amount').fill(amount);
  await pickCard(page, 'method', 'INSTAPAY');
  if (note) await dialog.locator('#down-payment-note').fill(note);
  await page.getByTestId('down-payment-save').click();
  await expect(dialog).toBeHidden();
}

test('TC-BAL-01: pieces left on two days, 100,000 before any price, then he buys the first lot: his balance pays, and he owes the rest', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const s = stamp();
  const [a, b, c] = await threeProducts(ctx, request, s);
  const him = await shop(ctx, s);
  const first = await leave(ctx, him.id, daysAgo(5), [{ productId: a.id, quantity: 30 }, { productId: b.id, quantity: 49 }]);
  await leave(ctx, him.id, daysAgo(2), [{ productId: c.id, quantity: 39 }]);

  await login(page);
  await openCustomer(page, him.displayName);
  // 118 pieces at 800, and nothing of his with us yet.
  await expect(page.getByTestId('customer-samples')).toContainText('118 pieces');
  await expect(page.getByTestId('customer-samples')).toContainText('94,400.00 EGP, more than his balance');
  await addDownPayment(page, '100000', 'for about 400 headsets');

  await expect(page.getByTestId('customer-credit')).toContainText('100,000.00');
  await expect(page.getByTestId('customer-balance')).toContainText('0.00');
  await expect(page.getByTestId('customer-samples')).not.toContainText('more than');
  await expect(page.getByTestId('down-payment-line')).toContainText('for about 400 headsets');

  // They agree on 1,500 for the first lot: 79 pieces, 118,500.
  await page.locator('[data-testid="customer-order-row"]').filter({ hasText: first.orderNo }).click();
  await page.getByTestId('samples-buying').click();
  const form = page.getByTestId('sale-order-form');
  await expect(form.getByTestId('sale-line')).toHaveCount(2);
  for (const i of [0, 1]) await field(form.getByTestId('sale-line').nth(i), 'unitPrice').fill('1500');
  await expect(form.getByTestId('balance-order-total')).toContainText('118,500.00');
  await expect(form.getByTestId('balance-pays')).toContainText('100,000.00');
  await expect(form.getByTestId('balance-still-owes')).toContainText('18,500.00');
  await form.getByTestId('sale-submit').click();
  await expect(form).toBeHidden();

  await openCustomer(page, him.displayName);
  await expect(page.getByTestId('customer-balance')).toContainText('18,500.00');
  await expect(page.getByTestId('customer-samples')).toContainText('39 pieces');
  await expect(page.getByTestId('down-payment-line')).toContainText('0.00 EGP still with us');
  expect(await balanceOf(ctx, request, him.id)).toEqual({ balance: '0.00', owes: '18500.00', units: 39 });
});

test('TC-BAL-02: money added a moment ago is offered on the next order without a reload; switched off, it is not used', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const s = stamp();
  const { product } = await stockedProduct(request, ctx.headers, ctx.mk, `Bal ${s}`, 20);
  const him = await shop(ctx, s);
  await login(page);

  /** From his page to a new order for him, one piece at 700. */
  const order = async () => {
    await page.getByRole('main').getByRole('button', { name: en.sales.create }).first().click();
    const form = page.getByTestId('sale-order-form');
    await form.getByTestId('sale-product-search').fill(product.name);
    await page.getByRole('option', { name: new RegExp(product.name) }).first().click();
    await field(form.getByTestId('sale-line').first(), 'unitPrice').fill('700');
    return form;
  };
  // The first visit reads him with nothing, and keeps that in the cache.
  await openCustomer(page, him.displayName);
  let form = await order();
  await expect(form.getByTestId('pay-from-balance')).toHaveCount(0);
  await form.getByRole('button', { name: en.sales.createAndConfirm }).click();
  await expect(form).toBeHidden();

  await openCustomer(page, him.displayName);
  // 700 of it pays that order; 1,000 is kept.
  await addDownPayment(page, '1700');
  await expect(page.getByTestId('customer-credit')).toContainText('1,000.00');
  await expect(page.getByTestId('customer-balance')).toContainText('0.00');

  form = await order();
  await expect(form.getByTestId('balance-left')).toContainText('300.00');
  await form.getByTestId('pay-from-balance-switch').click();
  await form.getByRole('button', { name: en.sales.createAndConfirm }).click();
  await expect(form).toBeHidden();
  expect(await balanceOf(ctx, request, him.id)).toMatchObject({ balance: '1000.00', owes: '700.00' });

  // He both owes and has money with us: it can be used now.
  await openCustomer(page, him.displayName);
  await page.getByTestId('use-balance').click();
  await expect(page.getByTestId('use-balance-dialog')).toContainText('700.00 EGP from his balance');
  await page.getByTestId('use-balance-confirm').click();
  await expect(page.getByTestId('use-balance')).toHaveCount(0);
  await expect(page.getByTestId('customer-credit')).toContainText('300.00');
  await expect(page.getByTestId('customer-balance')).toContainText('0.00');
});

test('TC-BAL-03: giving money back never goes past his balance, and undoing it makes it his again', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const him = await shop(ctx, stamp());
  await downPayment(ctx, him.id, 500);
  await login(page);
  await openCustomer(page, him.displayName);

  await page.getByTestId('give-back').click();
  const dialog = page.getByTestId('give-back-dialog');
  await dialog.locator('#give-back-amount').fill('500.01');
  await expect(page.getByTestId('give-back-save')).toBeDisabled();
  await dialog.locator('#give-back-amount').fill('200');
  await expect(page.getByTestId('give-back-left')).toContainText('300.00');
  await page.getByTestId('give-back-save').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('customer-credit')).toContainText('300.00');

  await page.getByTestId('give-back-undo').click();
  await page.getByTestId('undo-give-back-reason').fill('Entered by mistake');
  await page.getByTestId('undo-give-back-confirm').click();
  await expect(page.getByTestId('customer-credit')).toContainText('500.00');
  await expect(page.getByTestId('given-back-line')).toContainText(en.customerBalance.undone);
  await expect(page.getByTestId('give-back-undo')).toHaveCount(0);
});

test('TC-BAL-04: Record payment asks before keeping more than he owes, and keeps nothing unasked', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const s = stamp();
  const { product } = await stockedProduct(request, ctx.headers, ctx.mk, `Bal ${s}`, 5);
  const him = await shop(ctx, s);
  await owedOrder(ctx.mk, him.id, product.id, 1000);
  await login(page);
  await openCustomer(page, him.displayName);
  await page.getByRole('main').getByRole('button', { name: en.payments.create }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#payment-amount').fill('1500');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog.getByTestId('payment-refusal')).toBeVisible();
  expect(await balanceOf(ctx, request, him.id)).toMatchObject({ balance: '0.00', owes: '1000.00' });

  await expect(dialog.getByTestId('payment-keep-extra')).toContainText('500.00 EGP as his balance');
  await dialog.getByTestId('payment-keep-extra-switch').click();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('customer-credit')).toContainText('500.00');
  await expect(page.getByTestId('customer-balance')).toContainText('0.00');
});

test('TC-BAL-05: an order his balance paid is cancelled, and the money is his balance again', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const s = stamp();
  const { product } = await stockedProduct(request, ctx.headers, ctx.mk, `Bal ${s}`, 5);
  const him = await shop(ctx, s);
  await downPayment(ctx, him.id, 900);
  const order = await ctx.mk('sales/orders', {
    customerId: him.id, channel: 'B2B', currency: 'EGP', confirm: true, payFromBalance: true,
    items: [{ productId: product.id, quantity: 1, unitPrice: 800, discount: 0 }],
  });
  await login(page);
  await openCustomer(page, him.displayName);
  await expect(page.getByTestId('customer-credit')).toContainText('100.00');
  await page.locator('[data-testid="customer-order-row"]').filter({ hasText: order.orderNo }).click();
  await expect(page.getByTestId('order-from-balance')).toContainText('800.00');
  const cancel = page.getByTestId('order-cancel');
  if (!(await cancel.isVisible())) await page.getByTestId('order-more').click();
  await cancel.click();
  const ask = page.getByRole('dialog').filter({ has: page.getByTestId('cancel-to-balance') });
  await expect(ask.getByTestId('cancel-to-balance')).toContainText('800.00');
  await ask.getByRole('button', { name: en.sales.cancel, exact: true }).click();
  await expect(page.getByTestId('cancel-to-balance')).toHaveCount(0);

  await openCustomer(page, him.displayName);
  await expect(page.getByTestId('customer-credit')).toContainText('900.00');
});

test('TC-BAL-06: only who may record payments sees or touches his balance', async ({ request }) => {
  const ctx = await apiCtx(request);
  const him = await shop(ctx, stamp());
  await downPayment(ctx, him.id, 100);
  const url = `${API}/customers/${him.id}/balance`;
  for (const { who, headers, code } of await refusedCallers(request, 'customer-balance')) {
    for (const [what, res] of [
      ['read', await request.get(url, { headers })],
      ['use', await request.post(`${url}/use`, { headers, data: {} })],
      ['give back', await request.post(`${url}/give-back`, { headers, data: { amount: 1 } })],
    ] as const) {
      expect(res.status(), `${who} ${what}`).toBe(403);
      expect((await res.json()).error.code, `${who} ${what}`).toBe(code);
    }
  }
  expect(await balanceOf(ctx, request, him.id)).toMatchObject({ balance: '100.00' });
});

test('TC-BAL-07: in Arabic on a phone, his money and its pop-up fit the screen', async ({ page, request }) => {
  const ctx = await apiCtx(request);
  const him = await shop(ctx, stamp());
  await downPayment(ctx, him.id, 1234567.89);
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'ar');
  await openCustomer(page, him.displayName, 'ar');
  await expect(page.getByTestId('customer-credit')).toContainText(ar.customerBalance.withUs);
  await expect(page.getByTestId('customer-credit')).toContainText('1,234,567.89');
  await expect(page.getByTestId('down-payment-line')).toContainText(ar.customerBalance.downPayment);
  await page.getByTestId('add-down-payment').click();
  await expect(page.getByTestId('down-payment-dialog')).toBeVisible();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways).toBeLessThanOrEqual(0);
});
