import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { advancePhone } from '../checkout-steps';
import type { ShopStats, ShopStatsVisitStory } from '../../../../packages/shared/src/shop-stats';
import { newPhone, office, SLUG } from './support';

/**
 * The store's statistics from end to end (BUSINESS_LOGIC §25): a rider on the real site, the real API that counts them,
 * and what a partner then reads. The browser says it is an ordinary one; a program is not counted.
 *
 * Its name is set on the whole browser, not only the page: the page's own is gone by the time it is left, and the last
 * call would go out as HeadlessChrome — a robot, which the API does not count.
 */
const ORDINARY = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';
test.use({ userAgent: ORDINARY, launchOptions: { args: [`--user-agent=${ORDINARY}`] } });
test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })));

/** The visit this page is counted under, from the first call it makes. */
async function visitOf(page: Page) {
  const call = await page.waitForRequest((r) => r.url().endsWith('/public/shop/visits') && r.method() === 'POST', { timeout: 20_000 });
  return (call.postDataJSON() as { visit: string }).visit;
}
async function fillCart(page: Page) {
  await page.goto('/ar?utm_source=facebook&utm_campaign=real-store-check');
  const visit = visitOf(page);
  await page.getByRole('link', { name: 'سماعة Y30', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/ar/p/${SLUG.y30}$`));
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.getByTestId('cart-link').click();
  await page.getByRole('link', { name: 'متابعة الطلب' }).click();
  await expect(page).toHaveURL(/\/ar\/checkout$/);
  return visit;
}

test('a rider who orders is one visit that ordered, with the total and nothing of who they are', async ({ page, request }) => {
  const o = await office(request);
  const before = await o.get<ShopStats>('/shop/stats');
  const visit = await fillCart(page);
  const phone = newPhone();
  await page.getByLabel('الاسم بالكامل').fill('كريم سمير');
  await page.getByLabel('رقم الهاتف المحمول').pressSequentially(phone);
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'القاهرة', exact: true }).click();
  await page.getByLabel('المدينة / المنطقة').fill('مدينة نصر');
  await page.getByLabel('العنوان بالتفصيل').fill('12 شارع عباس العقاد، عمارة 4، الدور 3');
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  const number = page.url().split('/').pop()!;
  await page.goto('about:blank');
  try {
    const story = () => o.get<ShopStatsVisitStory>(`/shop/stats/visits/${visit}`);
    await expect.poll(async () => (await story()).events.filter((e) => e.name === 'page').map((e) => e.page)).toEqual(['/', '/p', '/cart', '/checkout', '/order']);
    const told = await story();
    expect([told.step, told.orders, told.orderTotalEgp, told.paymentMethod, told.source, told.campaign]).toEqual(['ordered', 1, '1575.00', 'INSTAPAY', 'facebook.com', 'real-store-check']);
    expect(told.events.filter((e) => e.name === 'order')).toHaveLength(1);
    const text = JSON.stringify(told);
    for (const secret of [phone, number, number.slice(3), 'كريم', 'عباس', 'نصر']) expect(text).not.toContain(secret);
    const after = await o.get<ShopStats>('/shop/stats');
    expect(after.now.visitsOrdered - before.now.visitsOrdered).toBe(1);
    expect(after.now.orders - before.now.orders).toBe(1);
  } finally {
    await o.cancelOpen(number);
  }
});

test('one who stops at checkout is told apart: the cart, its worth and the field that stopped them', async ({ page, request }) => {
  const o = await office(request);
  const visit = await fillCart(page);
  await page.getByRole('button', { name: /متابعة|تأكيد الطلب/ }).filter({ visible: true }).first().click();
  await page.waitForTimeout(300);
  await page.goto('about:blank');
  await expect.poll(async () => (await o.get<ShopStatsVisitStory>(`/shop/stats/visits/${visit}`)).lastStop).toMatchObject({ fields: expect.arrayContaining(['name', 'phone']) });
  const told = await o.get<ShopStatsVisitStory>(`/shop/stats/visits/${visit}`);
  expect([told.step, told.orders, told.cartEgp, told.cart.map((l) => l.qty)]).toEqual(['checkout', 0, '1500.00', [1]]);
});

test('counting switched off for a device: the partner opens the link once, and nothing of theirs is counted', async ({ page, request }) => {
  const o = await office(request);
  const before = await o.get<ShopStats>('/shop/stats');
  await page.goto('/ar?count=off');
  await expect(page).toHaveURL(/\/ar$/);
  await page.getByRole('link', { name: 'سماعة Y30', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/ar/p/${SLUG.y30}$`));
  await page.goto('about:blank');
  await page.waitForTimeout(1000);
  const after = await o.get<ShopStats>('/shop/stats');
  expect(after.now.visits).toBe(before.now.visits);
  // And a visit nobody made is not one.
  expect((await request.get(`${process.env.API_BASE}/shop/stats/visits/${randomUUID()}`, { headers: o.headers })).status()).toBe(404);
});
