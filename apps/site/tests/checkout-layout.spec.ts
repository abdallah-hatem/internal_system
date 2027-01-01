import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { EncryptJWT } from 'jose';
import { PRODUCTS } from '../mock/data.ts';
import { SHOP_SESSION_SECRET } from '../playwright.config';

/** Owner 2026-12-24, "A for all go": on a phone the checkout has one line at the top, and the form starts right under it. */
const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const Y30 = PRODUCTS.find((p) => p.slug === 'y30-headset')!;
const PIN = { lat: 30.0444, lng: 31.2357 };
const saved = { name: 'أحمد مصطفى', phone: '01012345678', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد، الدور 3', pin: null as typeof PIN | null };

test.beforeEach(async ({ page, request }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, 'the phone’s checkout');
  await page.setViewportSize({ width: 390, height: 664 });
  await request.post(`${MOCK}/__mock/reset`);
  await page.addInitScript((line) => {
    if (!localStorage.getItem('sf-cart')) localStorage.setItem('sf-cart', JSON.stringify({ state: { lines: [line] }, version: 1 }));
  }, { productId: Y30.id, slug: Y30.slug, qty: 1 });
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort());
  await page.route('https://photon.komoot.io/**', (r) => r.abort());
});

async function signIn(context: BrowserContext, url: string) {
  const value = await new EncryptJWT({ provider: 'google', sub: 'a'.repeat(64), sid: 'browser-test', email: 'rider@example.com', name: 'Rider' })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setAudience('session').setExpirationTime('1h')
    .encrypt(createHash('sha256').update(SHOP_SESSION_SECRET).digest());
  await context.addCookies([{ name: 'sf-shopper', value, url, httpOnly: true, sameSite: 'Lax' }]);
}
const step = (page: Page, n: number) => expect(page.locator('form.co')).toHaveAttribute('data-step', String(n));
const next = (page: Page) => page.locator('.checkout-action .advance');
const cart = (page: Page) => page.locator('.checkout-cart');
async function open(page: Page) {
  await page.goto('/en/checkout');
  await expect(page.locator('.checkout-action button:visible').first()).toBeEnabled();
}
async function fill(page: Page) {
  for (const [id, value] of [['name', 'Ahmed'], ['phone', '01012345678'], ['city', 'Nasr City'], ['line', '12 Abbas El Akkad']]) await page.fill(`#co-${id}`, value!);
  await page.locator('#co-governorate').click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
}
const screens = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight / innerHeight);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test('the first field is on the first screen, and nothing but the checkout is in the way', async ({ page }) => {
  await open(page);
  await expect(page.locator('.app-tabs')).toBeHidden();
  await expect(page.locator('.hd')).toBeHidden();
  await expect(page.locator('.ft')).toBeHidden();
  await expect(page.locator('.checkout-top')).toContainText('Delivery details');
  await expect(page.locator('.checkout-top')).toContainText('Step 1 of 3');
  // The products come first, open (owner 2027-01-01). Folded, the form is right under the line.
  await expect(cart(page).getByTestId('cart-line')).toBeInViewport({ ratio: 1 });
  await cart(page).getByRole('button', { name: /1 product/ }).click();
  expect((await page.locator('#co-name').boundingBox())!.y).toBeLessThan(240);
  expect(await screens(page)).toBeLessThan(2);
  await expect(page.getByText('Ordering as a guest')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/en/account?next=checkout');
  const [gov, city] = [(await page.locator('#co-governorate').boundingBox())!, (await page.locator('#co-city').boundingBox())!];
  expect(Math.abs(gov.y - city.y)).toBeLessThan(6);
  await page.evaluate(() => window.scrollTo(0, 500));
  expect((await page.locator('.checkout-top').boundingBox())!.y).toBe(0);
  await fill(page);
  await next(page).click();
  await step(page, 1);
  await expect(page.locator('.checkout-top')).toContainText('Step 2 of 3');
  await expect(page.locator('.review-details')).toContainText('12 Abbas El Akkad');
  expect(await screens(page)).toBeLessThan(1.5);
  await page.setViewportSize({ width: 320, height: 568 });
  await fits(page);
  await page.goBack();
  await step(page, 0);
  await fits(page);
  const [narrow, below] = [(await page.locator('#co-governorate').boundingBox())!, (await page.locator('#co-city').boundingBox())!];
  expect(below.y).toBeGreaterThan(narrow.y + narrow.height);
});

test('the arrow goes one step back, and from the first step to the cart, without opening the cart twice', async ({ page }) => {
  await page.goto('/en/products');
  await page.goto('/en/cart');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await fill(page);
  await next(page).click();
  await step(page, 1);
  const arrow = page.locator('.checkout-top').getByRole('button', { name: 'Back' });
  const box = (await arrow.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await arrow.click();
  await step(page, 0);
  await arrow.click();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await expect(page.locator('.app-tabs')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/products$/);
  // Opened by its address there is no cart behind it, and the arrow still leads there.
  await open(page);
  await arrow.click();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
});

test('the tabs never flash, whether checkout is opened by a tap or by its address', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { flashes: string[] };
    w.flashes = [];
    const look = () => {
      const tabs = document.querySelector('.app-tabs');
      if (/\/checkout$/.test(location.pathname) && tabs && tabs.getClientRects().length) w.flashes.push(document.querySelector('#main')?.textContent?.slice(0, 60) ?? '');
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const flashes = () => page.evaluate(() => (window as unknown as { flashes: string[] }).flashes);
  await open(page);
  expect(await flashes()).toEqual([]);
  await page.goto('/en/cart');
  // Slow enough for the page's placeholder to be on screen.
  await page.route('**/en/checkout?_rsc=*', async (r) => {
    await new Promise((done) => setTimeout(done, 600));
    await r.continue();
  });
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await step(page, 0);
  await expect(next(page)).toBeEnabled();
  expect(await flashes()).toEqual([]);
});

test('the products are open from the start, with the totals, and fold to one line', async ({ page }) => {
  // The way he came: from the cart, by its button.
  await page.goto('/en/cart');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await step(page, 0);
  const line = cart(page).getByRole('button', { name: /1 product/ });
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(line).toContainText('1,500.00');
  await expect(cart(page).getByTestId('cart-line')).toBeInViewport({ ratio: 1 });
  await cart(page).getByRole('button', { name: 'One more' }).click();
  await expect(line).toContainText('3,000.00');
  await fill(page);
  // 3,000 is where the mock's delivery becomes free.
  await expect(cart(page).locator('.sum')).toContainText('Free');
  await cart(page).getByRole('button', { name: 'One less' }).click();
  await expect(cart(page).locator('.tot')).toContainText('1,575.00');
  await next(page).click();
  await step(page, 1);
  // One line beside the ways to pay, which stay on the first screen; open again one step back, unless they folded it.
  await expect(cart(page).getByTestId('cart-line')).toHaveCount(0);
  await expect(page.locator('.pays')).toBeInViewport({ ratio: 1 });
  await page.goBack();
  await step(page, 0);
  await expect(cart(page).getByTestId('cart-line')).toHaveCount(1);
  await line.click();
  await expect(cart(page).getByTestId('cart-line')).toHaveCount(0);
  await next(page).click();
  await step(page, 1);
  await next(page).click();
  await step(page, 2);
  await expect(page.locator('.sum:visible .tot')).toContainText('1,575.00');
});

test('folded, it says by itself what is sold out or what changed price', async ({ page, request }) => {
  await request.post(`${MOCK}/__mock/products/y30-headset`, { data: { stockBand: 'OUT_OF_STOCK' } });
  await page.goto('/en/checkout');
  await expect(cart(page).getByText('Sold out since you added it. Remove it to continue.')).toBeVisible();
  await expect(next(page)).toBeDisabled();
  await expect(page.locator('.checkout-action')).toContainText('Remove the sold-out products to continue.');
  await request.post(`${MOCK}/__mock/products/y30-headset`, { data: { stockBand: 'IN_STOCK' } });
  await open(page);
  await cart(page).getByRole('button', { name: /1 product/ }).click();
  await expect(cart(page).getByTestId('cart-line')).toHaveCount(0);
  await fill(page);
  await next(page).click();
  await step(page, 1);
  await next(page).click();
  await step(page, 2);
  await request.post(`${MOCK}/__mock/products/y30-headset`, { data: { priceEgp: '1600.00' } });
  await page.locator('.checkout-action .place').click();
  await expect(page.locator('#co-price-changed')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.checkout-items').getByRole('button', { name: 'One more' })).toBeVisible();
  await expect(page.locator('.checkout-action .place')).toHaveText('Accept & order');
});

test('the note and the e-mail are one line each until they are wanted, or hold something', async ({ page }) => {
  await open(page);
  const note = page.getByRole('button', { name: /Note for the courier/ });
  const email = page.getByRole('button', { name: /Email for order updates/ });
  await expect(page.locator('#co-notes')).toBeHidden();
  await expect(page.locator('#co-email')).toBeHidden();
  await note.click();
  await expect(page.locator('#co-notes')).toBeFocused();
  await page.keyboard.type('Call');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Backspace');
  // Emptied by hand: it does not close under the finger.
  await expect(page.locator('#co-notes')).toBeFocused();
  await page.keyboard.type('Call first');
  await email.click();
  await page.keyboard.type('not an email');
  await page.reload();
  await expect(page.locator('#co-notes')).toHaveValue('Call first');
  await expect(page.locator('#co-notes')).toBeVisible();
  await fill(page);
  await next(page).click();
  await expect(page.locator('#co-email')).toBeFocused();
  await expect(page.locator('#co-email-err')).toBeInViewport({ ratio: 1 });
  await page.fill('#co-email', '');
  await next(page).click();
  await step(page, 1);
});

test('a signed-in buyer whose details are complete starts at the payment, and Change opens them', async ({ page, request, context, baseURL }) => {
  await signIn(context, baseURL!);
  await request.post(`${MOCK}/__mock/account`, { data: { delivery: saved, orders: [] } });
  await page.goto('/en/cart');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await step(page, 1);
  await expect(page.locator('.checkout-top')).toContainText('Step 2 of 3');
  const card = page.locator('.review-details');
  await expect(card).toContainText('01012345678');
  await expect(card).toContainText('12 شارع عباس العقاد');
  await expect(page.getByText('rider@example.com').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Sign out/ })).toBeVisible();
  // The payment is where they arrive, so the products are open here (owner 2027-01-01).
  await expect(cart(page).getByTestId('cart-line')).toBeInViewport({ ratio: 1 });
  await cart(page).getByRole('button', { name: /1 product/ }).click();
  expect(await screens(page)).toBeLessThan(1.5);
  await card.getByRole('button').first().click();
  await step(page, 0);
  await page.fill('#co-city', 'Maadi');
  // Back to the payment on the same stop, so one more Back is the cart.
  await next(page).click();
  await step(page, 1);
  await expect(card).toContainText('Maadi');
  await page.reload();
  await step(page, 1);
  await expect(card).toContainText('Maadi');
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/cart$/);
});

test('the pin of their last order is asked about there, and only a confirmed one is sent', async ({ page, request, context, baseURL }) => {
  await signIn(context, baseURL!);
  await request.post(`${MOCK}/__mock/account`, { data: { delivery: { ...saved, pin: PIN }, orders: [] } });
  const sent: { address: { pin?: unknown } }[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/public/shop/orders')) sent.push(r.postDataJSON()); });
  await page.goto('/en/checkout');
  await step(page, 1);
  const confirm = page.getByRole('button', { name: 'Confirm pin' });
  await expect(confirm).toBeVisible();
  const why = page.locator('.checkout-action').getByRole('alert');
  await expect(why).toHaveCount(0);
  // Twice, with the button on screen already: said beside the button he pressed both times (owner 2027-01-01).
  for (let i = 0; i < 2; i += 1) {
    await next(page).click();
    await expect(confirm).toBeFocused();
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await expect(why).toHaveText('Confirm or remove the pin to continue.');
    await expect(why).toBeInViewport({ ratio: 1 });
    await step(page, 1);
  }
  await confirm.click();
  await expect(why).toHaveCount(0);
  await next(page).click();
  await step(page, 2);
  await expect(page.locator('.review-details')).toContainText('Pin confirmed');
  await page.locator('.checkout-action .place').click();
  await expect(page).toHaveURL(/\/en\/order\/SF-\d+$/);
  expect(sent.map((o) => o.address.pin)).toEqual([PIN]);
});

for (const [what, delivery, config] of [
  ['no saved details', null, {}],
  ['no city', { ...saved, city: '' }, {}],
  ['a number that is not a mobile', { ...saved, phone: '123' }, {}],
  ['a governorate we no longer deliver to', saved, { deliveryFees: [{ governorate: 'GIZ', nameEn: 'Giza', nameAr: 'الجيزة', feeEgp: '75.00' }] }],
] as const) {
  test(`a signed-in buyer with ${what} starts at the delivery details`, async ({ page, request, context, baseURL }) => {
    await signIn(context, baseURL!);
    await request.post(`${MOCK}/__mock/account`, { data: { delivery, orders: [] } });
    await request.post(`${MOCK}/__mock/config`, { data: config });
    await page.goto('/en/checkout');
    await expect(page.locator('#co-name')).toBeVisible();
    await step(page, 0);
    await expect(page.locator('.checkout-top')).toContainText('Step 1 of 3');
  });
}

test('an empty cart and a closed shop keep the header and the tabs', async ({ page, request }) => {
  await request.post(`${MOCK}/__mock/config`, { data: { ordersOpen: false } });
  await page.goto('/en/checkout');
  await expect(page.locator('#main').getByRole('alert')).toBeVisible();
  await expect(page.locator('.hd')).toBeVisible();
  await expect(page.locator('.app-tabs')).toBeVisible();
  await expect(page.getByText('Ordering as a guest')).toBeHidden();
  await request.post(`${MOCK}/__mock/config`, { data: { ordersOpen: true } });
  await open(page);
  await cart(page).getByRole('button', { name: /Remove/ }).click();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await expect(page.locator('.hd')).toBeVisible();
  await expect(page.locator('.app-tabs')).toBeVisible();
});
