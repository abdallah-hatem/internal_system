/**
 * What happens to an online order after it is placed (BUSINESS_LOGIC §24,
 * 2026-12-27), reached as a partner reaches it: log in, Online orders in the
 * navigation, the order, its button. Numbers and refusals are tested against
 * the API in 34-business-invariants and in the shop's *.db.spec.ts files; here
 * is what only a browser can say: that the pop-ups fit, hold what was typed,
 * and leave the page saying what happened.
 */
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiCtx, stockedProduct } from './support/fixtures';
import { login, messages, openNav, type Locale } from './support/ui';

const phone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

type Headers = Record<string, string>;
async function act(request: APIRequestContext, headers: Headers, id: string, action: string, data: object) {
  const res = await request.post(`${API}/shop/orders/${id}/${action}`, { headers, data });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).data.order;
}

/** A cash order for `qty` of a product with stock, at `price` each, taken as far as `upTo`. */
async function codOrder(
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

async function openOrder(page: Page, locale: Locale, number: string) {
  await login(page, locale);
  await openNav(page, messages(locale).nav.onlineOrders);
  await page.getByPlaceholder(messages(locale).onlineOrders.search).fill(number);
  await page.getByTestId('online-order-row').filter({ hasText: number }).click();
  await expect(page.getByTestId('online-order-detail')).toBeVisible();
}
const press = (page: Page, action: string) => page.getByTestId('online-order-actions').locator(`button[data-action="${action}"]`).click();
/** Nothing of a pop-up is wider than it, or off the screen. */
async function fits(page: Page, testId: string) {
  const pop = page.getByTestId(testId);
  const box = (await pop.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width + 0.5);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height + 0.5);
  expect(await pop.evaluate((el) => [el, ...el.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'auto').length)).toBe(0);
}

for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  for (const locale of ['en', 'ar'] as const) {
    test.describe(`${size}, ${locale}`, () => {
      test.use({ viewport });
      const m = messages(locale).onlineOrders;

      test('Return: one of two came back damaged; the order stays delivered and says so', async ({ page, request }) => {
        const { order } = await codOrder(request, 'delivered');
        await openOrder(page, locale, order.number);
        await press(page, 'return');
        const pop = page.getByTestId('shop-return-dialog');
        await expect(pop.getByTestId('return-total')).toHaveCount(0);
        await pop.locator('input[data-condition="DAMAGED"]').fill('1');
        await pop.locator('[data-testid="choice-card"][data-value="no"]').click();
        await expect(pop.getByTestId('return-total')).toContainText('500.00');
        await fits(page, 'shop-return-dialog');
        await pop.getByRole('checkbox').check();
        await pop.locator('textarea').fill('Cracked visor');
        await pop.getByRole('button', { name: m.returning.record }).click();
        await expect(pop).toHaveCount(0);
        const detail = page.getByTestId('online-order-detail');
        await expect(detail.getByTestId('part-returned').first()).toHaveText(m.partReturned);
        await expect(detail.getByTestId('came-back-return')).toContainText(m.cameBack.condition.DAMAGED);
        await expect(detail.getByTestId('sent-back')).toContainText('500.00');
        // The one still with the buyer can come back later.
        await press(page, 'return');
        await pop.locator('[data-testid="choice-card"][data-value="GOOD"]').click();
        await expect(pop.getByRole('radio')).toHaveCount(6);
      });

      test('Refused at the door, faulty: no condition is assumed, and the pop-up fits', async ({ page, request }) => {
        const { order } = await codOrder(request, 'shipped');
        await openOrder(page, locale, order.number);
        await press(page, 'returned');
        const pop = page.getByTestId('shop-action-dialog');
        await expect(pop.locator('input[data-condition="GOOD"]')).toHaveValue('2');
        await pop.locator('[data-testid="choice-card"][data-value="NOT_OWED"]').click();
        await expect(pop.locator('input[data-condition="GOOD"]')).toHaveValue('');
        await pop.locator('textarea').fill('Broken in the box');
        await pop.getByRole('button', { name: m.action.returned }).click();
        await expect(pop.getByTestId('shop-action-error')).toHaveText(m.cameBack.required);
        await fits(page, 'shop-action-dialog');
        await pop.locator('input[data-condition="DAMAGED"]').fill('2');
        await pop.getByRole('button', { name: m.action.returned }).click();
        await expect(pop).toHaveCount(0);
        await expect(page.getByTestId('online-order-detail').getByTestId('shop-status').first()).toHaveText(m.returnedAs.REFUSED);
      });

      test('Edit details: a wrong number is refused, the right one is saved, and the message goes to it', async ({ page, request }) => {
        const { order, buyer } = await codOrder(request, 'placed');
        await openOrder(page, locale, order.number);
        const detail = page.getByTestId('online-order-detail');
        await detail.getByTestId('edit-details').click();
        const pop = page.getByTestId('edit-details-dialog');
        const phoneBox = pop.locator('input[name="phone"]');
        await phoneBox.fill('');
        // Typed as a person types: a letter and a twelfth digit are never entered.
        await phoneBox.pressSequentially('01x1000011119');
        await expect(phoneBox).toHaveValue('01100001111');
        await phoneBox.press('Backspace');
        await pop.getByRole('button', { name: m.editDetails.save }).click();
        await expect(pop).toContainText(m.editDetails.wrong.phone);
        await fits(page, 'edit-details-dialog');
        const next = phone();
        await phoneBox.fill(next);
        await expect(pop).toContainText(buyer);
        await pop.getByRole('button', { name: m.editDetails.save }).click();
        await expect(pop).toHaveCount(0);
        await expect(detail.getByTestId('details-saved')).toContainText(m.editDetails.saved);
        await expect(detail.getByTestId('call-buyer')).toContainText(next);
        await expect(detail.getByTestId('changed-from')).toContainText(buyer);
      });

      test('A phone that refused before: a mark on its row, a warning on the order, and pressing it lists that phone', async ({ page, request }) => {
        const { order: before, buyer, headers } = await codOrder(request, 'shipped');
        await act(request, headers, before.id, 'returned', { version: before.version, reason: 'Not at home', fee: 'NOT_PAID' });
        const { order } = await codOrder(request, 'placed', { buyer });
        await login(page, locale);
        await openNav(page, messages(locale).nav.onlineOrders);
        await page.getByPlaceholder(m.search).fill(order.number);
        const row = page.getByTestId('online-order-row').filter({ hasText: order.number });
        await expect(row.getByTestId('phone-past-mark')).toHaveText(m.phonePast.markRefused.replace('{count}', '1'));
        await row.click();
        const past = page.getByTestId('online-order-detail').getByTestId('phone-past');
        await expect(past).toHaveAttribute('data-warns', 'true');
        await expect(past).toContainText(m.phonePast.refused.replace('{count}', '1'));
        await past.click();
        await expect(page.getByTestId('online-order-detail')).toHaveCount(0);
        await expect(page.getByPlaceholder(m.search)).toHaveValue(buyer);
        await expect(page.getByTestId('online-order-row')).toHaveCount(2);
        await expect(page.getByTestId('online-order-row').filter({ hasText: before.number })).toBeVisible();
      });
    });
  }
}
