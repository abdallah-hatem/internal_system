import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { alive } from './alive';
import { advancePhone } from './checkout-steps';

/**
 * The store's own statistics in a real browser (BUSINESS_LOGIC §25). A browser driven by a program is not counted, so
 * these say it is an ordinary one.
 */
const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
type Call = { visit: string; visitor: string; ordered?: true; events: { name: string; page?: string; slug?: string; button?: string; words?: string; results?: number }[] };

const asPerson = (page: Page) => page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
const counted = async (request: APIRequestContext) => (await (await request.get(`${MOCK}/__mock/visits`)).json()).data as Call[];
const names = async (request: APIRequestContext) => (await counted(request)).flatMap((c) => c.events).map((e) => [e.name, e.button ?? e.page].filter(Boolean).join(' '));
/** Leaving the store is what sends the last of it. */
const leave = (page: Page) => page.goto('about:blank');

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__mock/reset`);
});

async function order(page: Page) {
  await page.getByLabel('Full name').fill('Ahmed Rider');
  await page.getByLabel('Mobile number').fill('01012345678');
  await page.getByRole('combobox', { name: 'Governorate' }).click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
  await page.locator('#co-city').fill('Nasr City');
  await page.locator('#co-line').fill('12 Abbas El Akkad St, floor 3');
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  await page.locator('button.place').click();
  await expect(page).toHaveURL(/\/en\/order\/SF-/);
}

test('from the first page to the order: every step in one visit, and nothing of who they are', async ({ page, request }) => {
  await asPerson(page);
  const bodies: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => r.url().endsWith('/public/shop/visits') && r.method() === 'POST' && bodies.push(r.postData() ?? ''));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/en?utm_source=facebook&utm_campaign=winter');
  await alive(page);
  await page.getByRole('link', { name: 'Y30 Headset', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/p\/y30-headset$/);
  await page.locator('.p-buy [data-stat=add_to_cart]').click();
  await page.getByTestId('cart-link').click();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await page.locator('a.place').click();
  await expect(page).toHaveURL(/\/en\/checkout$/);
  await order(page);
  await leave(page);

  await expect.poll(async () => (await names(request)).filter((n) => n.startsWith('page'))).toEqual(['page /', 'page /p', 'page /cart', 'page /checkout', 'page /order']);
  const calls = await counted(request);
  expect(new Set(calls.map((c) => c.visit)).size).toBe(1);
  expect(calls.filter((c) => c.ordered)).toHaveLength(1);
  const all = calls.flatMap((c) => c.events);
  expect(all.filter((e) => e.name === 'details')).toHaveLength(1);
  expect(all.filter((e) => e.name === 'button').map((e) => e.button)).toEqual(expect.arrayContaining(['open_product', 'add_to_cart', 'open_cart', 'go_to_checkout', 'place_order']));
  expect(all.some((e) => e.name === 'remove')).toBe(false);
  expect(bodies.join()).not.toMatch(/Ahmed|0101|Nasr|Abbas|SF-|CAI/);
  expect(errors).toEqual([]);
});

test('back, forward and a search count; the words only once they are left alone', async ({ page, request }) => {
  await asPerson(page);
  await page.goto('/en/products');
  await alive(page);
  await page.locator('input[type=search]:visible').first().pressSequentially('no-such-item', { delay: 60 });
  await expect(page).toHaveURL(/search=no-such-item/);
  await page.waitForTimeout(2500);
  await page.goto('/en/about');
  await alive(page);
  await page.goBack();
  await alive(page);
  await leave(page);
  await expect.poll(() => names(request)).toEqual(expect.arrayContaining(['search /products', 'page /about']));
  const all = (await counted(request)).flatMap((c) => c.events);
  expect(all.filter((e) => e.name === 'search').map((e) => [e.words, e.results])).toEqual([['no-such-item', 0]]);
  expect(all.filter((e) => e.name === 'page').map((e) => e.page)).toEqual(['/products', '/about', '/products']);
});

test('?count=off: said once, and this device is never counted again', async ({ page, request }) => {
  await asPerson(page);
  await page.goto('/en?count=off');
  await expect(page.getByText('Visits from this device are no longer counted.')).toBeVisible();
  await expect(page).toHaveURL(/\/en$/);
  await page.goto('/en/products');
  await page.locator('[data-stat=add_to_cart]').first().click();
  await leave(page);
  await page.goto('/ar?count=on');
  await expect(page.getByText('عادت زيارات هذا الجهاز تُحسب.')).toBeVisible();
  await leave(page);
  await expect.poll(async () => (await names(request)).filter((n) => n.startsWith('page'))).toEqual(['page /']);
  expect(await names(request)).not.toContain('button add_to_cart');
});

test('counting that cannot be reached is nobody’s problem: the order goes through', async ({ page, request }) => {
  await asPerson(page);
  await page.route('**/public/shop/visits', (r) => r.abort());
  await page.goto('/en/p/y30-headset');
  await page.locator('[data-stat=buy_now]').click();
  await expect(page).toHaveURL(/\/en\/checkout$/);
  await order(page);
  // The order still names its visit, so it is counted by the API that placed it.
  expect((await counted(request)).map((c) => c.ordered)).toEqual([true]);
});

test('a browser driven by a program is not a visitor', async ({ page, request }) => {
  await page.goto('/en');
  await page.goto('/en/products');
  await leave(page);
  await page.waitForTimeout(500);
  expect(await counted(request)).toEqual([]);
});
