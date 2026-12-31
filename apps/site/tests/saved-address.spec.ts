import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { EncryptJWT } from 'jose';
import { PRODUCTS } from '../mock/data.ts';
import { SHOP_SESSION_SECRET } from '../playwright.config';

/** Owner 2026-12-31: a signed-in buyer enters their address on the account page, not at the checkout. */
const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const Y30 = PRODUCTS.find((p) => p.slug === 'y30-headset')!;
const card = (page: Page) => page.locator('.saved-address');

async function signIn(context: BrowserContext, url: string, sid = 'browser-test') {
  const value = await new EncryptJWT({ provider: 'google', sub: 'a'.repeat(64), sid, email: 'rider@example.com', name: 'Rider' })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setAudience('session').setExpirationTime('1h')
    .encrypt(createHash('sha256').update(SHOP_SESSION_SECRET).digest());
  await context.addCookies([{ name: 'sf-shopper', value, url, httpOnly: true, sameSite: 'Lax' }]);
}

test.beforeEach(async ({ page, request, context, baseURL }) => {
  await request.post(`${MOCK}/__mock/reset`);
  await signIn(context, baseURL!);
  await page.addInitScript((line) => {
    if (!localStorage.getItem('sf-cart')) localStorage.setItem('sf-cart', JSON.stringify({ state: { lines: [line] }, version: 1 }));
  }, { productId: Y30.id, slug: Y30.slug, qty: 1 });
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort());
  await page.route('https://photon.komoot.io/**', (r) => r.abort());
});

async function add(page: Page) {
  await card(page).getByRole('button', { name: 'Add address' }).click();
  await expect(page.locator('#my-name')).toHaveValue('Rider');
  await page.fill('#my-phone', '01012345678');
  await page.fill('#my-city', 'Nasr City');
  await page.fill('#my-line', '12 Abbas El Akkad');
  await page.locator('#my-governorate').click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
  await card(page).getByRole('button', { name: 'Save address' }).click();
  await expect(card(page)).toContainText('12 Abbas El Akkad, Nasr City, Cairo');
}
const checkoutHas = async (page: Page, line: string) => {
  await expect(page.locator('#co-line')).toHaveValue(line);
  await expect(page.locator('form.co')).toHaveAttribute('data-step', line ? '1' : '0');
};

test('an address saved in the account fills the first checkout, and still does after a refresh', async ({ page }) => {
  await page.goto('/en/account');
  await add(page);
  await page.reload();
  await expect(card(page)).toContainText('12 Abbas El Akkad');
  await page.goto('/en/cart');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await checkoutHas(page, '12 Abbas El Akkad');
});

test('changed after the checkout was opened, the checkout has the new one and no word of the old', async ({ page }) => {
  await page.goto('/en/checkout');
  await expect(page.locator('#co-city')).toBeVisible();
  await page.fill('#co-city', 'Dokki');
  await page.goto('/en/account');
  await add(page);
  await page.goto('/en/checkout');
  await expect(page.locator('#co-city')).toHaveValue('Nasr City');
  await checkoutHas(page, '12 Abbas El Akkad');
});

test('removed after a yes, the checkout asks again', async ({ page }) => {
  await page.goto('/en/account');
  await add(page);
  await card(page).getByRole('button', { name: 'Remove' }).click();
  await card(page).getByRole('button', { name: 'Yes, remove' }).click();
  await expect(card(page).getByRole('button', { name: 'Add address' })).toBeVisible();
  await page.goto('/en/checkout');
  await expect(page.locator('#co-line')).toBeVisible();
  await checkoutHas(page, '');
});

test('signed out in another tab, nothing is saved and the words typed stay', async ({ page, context, baseURL }) => {
  await page.goto('/en/account');
  await card(page).getByRole('button', { name: 'Add address' }).click();
  await signIn(context, baseURL!, 'somebody-else');
  await page.fill('#my-phone', '01012345678');
  await page.fill('#my-city', 'Nasr City');
  await page.fill('#my-line', '12 Abbas El Akkad');
  await page.locator('#my-governorate').click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
  await card(page).getByRole('button', { name: 'Save address' }).click();
  await expect(card(page).getByRole('alert')).toContainText('Reload the page');
  await expect(page.locator('#my-line')).toHaveValue('12 Abbas El Akkad');
});

for (const [locale, width] of [['en', 320], ['ar', 390], ['ar', 1280]] as const) {
  test(`nothing goes past the side of the page (${locale}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/${locale}/account`);
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await wide()).toBeLessThanOrEqual(0);
    await card(page).getByRole('button').first().click();
    await card(page).locator('button[type=submit]').click();
    await expect(page.locator('#my-phone')).toHaveAttribute('aria-invalid', 'true');
    expect(await wide()).toBeLessThanOrEqual(0);
  });
}
