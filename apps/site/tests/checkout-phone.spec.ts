import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRODUCTS } from '../mock/data.ts';

/**
 * Owner 2026-12-24, the phone audit: what a buyer on a phone can see and reach at checkout. A real browser, because each of
 * these is about scrolling, the Back button or what the fixed bars cover.
 */
const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const Y30 = PRODUCTS.find((p) => p.slug === 'y30-headset')!;
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAnBQH/8K0rWQAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page, request }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, 'the phone’s checkout');
  await page.setViewportSize({ width: 390, height: 664 });
  await request.post(`${MOCK}/__mock/reset`);
  await page.addInitScript((line) => {
    if (!localStorage.getItem('sf-cart')) localStorage.setItem('sf-cart', JSON.stringify({ state: { lines: [line] }, version: 1 }));
  }, { productId: Y30.id, slug: Y30.slug, qty: 1 });
  await page.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { features: [1, 2, 3, 4, 5].map((n) => ({ type: 'Feature', properties: { name: `Nasr City ${n}`, type: 'district', city: 'Cairo', state: 'Cairo', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [31.3 + n / 100, 30.05] } })) },
  }));
});

const form = (page: Page) => page.locator('form.co');
const step = (page: Page, n: number) => expect(form(page)).toHaveAttribute('data-step', String(n));
const next = (page: Page) => page.locator('.checkout-action .advance');
const place = (page: Page) => page.locator('.checkout-action .place');
const typed = { 'co-name': 'Ahmed Mostafa', 'co-phone': '01012345678', 'co-city': 'Nasr City', 'co-line': '12 شارع عباس العقاد، عمارة 4' };

async function fill(page: Page) {
  for (const [id, value] of Object.entries(typed)) await page.locator(`#${id}`).fill(value);
  await page.locator('#co-governorate').click();
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
}
/** Opened by its address, and answering: before that, what is typed is not taken. */
async function open(page: Page, lang = 'en') {
  await page.goto(`/${lang}/checkout`);
  await expect(page.locator('.checkout-action button:visible').first()).toBeEnabled();
}
async function toReview(page: Page) {
  await open(page);
  await fill(page);
  await next(page).click();
  await step(page, 1);
  await next(page).click();
  await step(page, 2);
}
async function kept(page: Page) {
  for (const [id, value] of Object.entries(typed)) await expect(page.locator(`#${id}`)).toHaveValue(value);
}
/** On screen and under nothing: not what is fixed at the top, not the bar at the bottom. */
async function seen(part: Locator, page: Page) {
  await expect(part).toBeVisible();
  await expect.poll(() => part.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = Math.max(0, ...[...document.querySelectorAll('.hd, .checkout-top')].map((h) => h.getBoundingClientRect().bottom));
    const bar = document.querySelector('.checkout-action');
    const foot = bar && !bar.contains(el) ? bar.getBoundingClientRect().top : innerHeight;
    return r.top >= top - 1 && r.bottom <= foot + 1 ? 'seen' : `${Math.round(r.top)}-${Math.round(r.bottom)} of ${Math.round(top)}-${Math.round(foot)}`;
  })).toBe('seen');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

for (const [width, height] of [[390, 664], [320, 568]] as const) {
  test(`a refused order says why right above the button, with no scrolling (${width}x${height})`, async ({ page }) => {
    await page.route('**/public/shop/orders', (r) => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: { code: 'NOT_ENOUGH_STOCK', message: 'x', params: { product: Y30.name } } } }));
    await page.setViewportSize({ width, height });
    await toReview(page);
    await page.waitForTimeout(200);
    const at = await page.evaluate(() => scrollY);
    await place(page).click();
    const why = page.locator('#co-api-error');
    await seen(why, page);
    expect(await page.evaluate(() => scrollY)).toBe(at);
    const [reason, button] = [(await why.boundingBox())!, (await place(page).boundingBox())!];
    expect(button.y - (reason.y + reason.height)).toBeGreaterThanOrEqual(0);
    expect(button.y - (reason.y + reason.height)).toBeLessThan(24);
    // The end of the page can still be read above the taller bar.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => document.querySelector('form.co')!.lastElementChild!.closest('main')!.getBoundingClientRect().bottom - document.querySelector('.checkout-action')!.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  });
}

test('Back goes one step at a time, Forward works, and what was typed stays until the order is placed', async ({ page }) => {
  let sent = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/public/shop/orders')) sent += 1; });
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && /hydrat/i.test(m.text())) problems.push(m.text()); });
  await page.goto('/en/cart');
  await page.getByRole('link', { name: 'Continue to checkout' }).click();
  await fill(page);
  await next(page).click();
  await step(page, 1);
  await page.locator('[data-testid="pay-COD"]').click();
  await next(page).click();
  await step(page, 2);

  await page.goBack();
  await step(page, 1);
  await expect(page.locator('[data-testid="pay-COD"] input')).toBeChecked();
  await page.goBack();
  await step(page, 0);
  await kept(page);
  await page.goForward();
  await step(page, 1);
  await page.goForward();
  await step(page, 2);

  // The page's own ways back use the same stops: after Edit, one Back is the cart.
  await page.locator('.review-details button').first().click();
  await step(page, 0);
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await page.goForward();
  await step(page, 0);
  await kept(page);
  await next(page).click();
  await step(page, 1);
  await next(page).click();
  await step(page, 2);
  await page.locator('.step-back').click();
  await step(page, 1);
  await page.locator('.step-back').click();
  await step(page, 0);
  await page.goForward();
  await step(page, 1);
  await page.goForward();
  await step(page, 2);

  // A refresh stays on the step, sends nothing, and the steps before it are still there.
  await page.reload();
  await step(page, 2);
  await expect(page.locator('.review-details')).toContainText('Ahmed Mostafa');
  await expect(page.locator('.review-details')).toContainText('Cash on delivery');
  await page.goBack();
  await step(page, 1);
  await page.goBack();
  await step(page, 0);
  await kept(page);

  // Another page of the shop, and the other language.
  await page.goto('/en');
  await open(page, 'ar');
  await kept(page);
  await open(page);
  await kept(page);
  expect(sent).toBe(0);

  await next(page).click();
  await step(page, 1);
  await next(page).click();
  await step(page, 2);
  await place(page).click();
  await expect(page).toHaveURL(/\/en\/order\/SF-\d+$/);
  expect(sent).toBe(1);
  // One Back from the order is a checkout with nothing left in it; the next leaves it. Nothing is sent again.
  await page.goBack();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/en\/order\/SF-\d+$/);
  await page.goBack();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/ar\/checkout$/);
  expect(sent).toBe(1);
  // Only the device's copy for the next order is left (§24, 2026-12-27), not the tab's half-typed form.
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('Ahmed Mostafa');
  expect(problems).toEqual([]);
});

test('a refresh or Forward never lands past details that are not right', async ({ page }) => {
  await toReview(page);
  // Nothing was kept (storage was cleared, or blocked): the form is empty, so it starts at the first step.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await step(page, 0);
  await expect(page.locator('#co-name')).toHaveValue('');
  await expect(next(page)).toBeEnabled();
  await fill(page);
  await next(page).click();
  await step(page, 1);
  await page.goBack();
  await step(page, 0);
  await page.locator('#co-name').fill('');
  await page.goForward();
  await seen(page.locator('#co-name-err'), page);
  await page.waitForTimeout(300);
  await step(page, 0);
  await page.locator('#co-name').fill('Ahmed Mostafa');
  await next(page).click();
  await step(page, 1);
});

for (const [width, height] of [[390, 664], [320, 568], [390, 340]] as const) {
  test(`the first mistake and its message are above the bar (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await fill(page);
    for (const [id, wrong] of [['co-name', 'A'], ['co-phone', '0101234567'], ['co-city', ''], ['co-line', 'x']] as const) {
      await page.locator(`#${id}`).fill(wrong);
      for (const from of [0, 100_000]) {
        await page.evaluate((y) => window.scrollTo(0, y), from);
        await next(page).click();
        await seen(page.locator(`#${id}-err`), page);
        await expect(page.locator(`#${id}`)).toBeFocused();
        // The field itself: at least its lower part, on a screen too short for all of it.
        expect(await page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().bottom - Math.max(0, ...[...document.querySelectorAll('.hd, .checkout-top')].map((h) => h.getBoundingClientRect().bottom)))).toBeGreaterThan(30);
      }
      await page.locator(`#${id}`).fill(typed[id]);
    }
  });
}

test('a closed shop says so first and has no form; what was typed is still there when it opens', async ({ page, request }) => {
  await toReview(page);
  await request.post(`${MOCK}/__mock/config`, { data: { ordersOpen: false } });
  await place(page).click();
  const says = page.getByText('We are not taking orders right now. You can still browse, and your cart is kept.');
  await expect(form(page)).toHaveCount(0);
  await seen(says, page);
  await expect(page.locator('#main').getByRole('link', { name: 'Browse products' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#main').getByRole('link', { name: 'WhatsApp us' })).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(form(page)).toHaveCount(0);
  await seen(says, page);
  await request.post(`${MOCK}/__mock/config`, { data: { ordersOpen: true } });
  await page.reload();
  await step(page, 0);
  await kept(page);
});

for (const [width, height] of [[390, 664], [320, 568]] as const) {
  test(`the map opens under the header, its results fit above the bar, and closing it moves nothing (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const card = page.locator('.delivery-map');
    const toggle = card.locator('.pin-row button').first();
    // The row low on the screen, just above the bar.
    await toggle.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - document.querySelector('.checkout-action')!.getBoundingClientRect().top + 12));
    await toggle.click();
    const gap = () => card.evaluate((el) => Math.round(el.getBoundingClientRect().top - Math.max(0, ...[...document.querySelectorAll('.hd, .checkout-top')].map((h) => h.getBoundingClientRect().bottom))));
    await expect.poll(gap).toBeLessThanOrEqual(24);
    expect(await gap()).toBeGreaterThanOrEqual(0);
    await card.getByRole('combobox').fill('nasr');
    await expect(card.getByRole('option')).toHaveCount(5);
    await seen(card.getByRole('listbox'), page);
    await seen(card.getByRole('combobox'), page);
    await card.getByRole('option').first().click();
    await seen(page.getByText('Now tap your building on the map.'), page);
    for (const zoom of await card.locator('.leaflet-control-zoom a').all()) {
      const box = (await zoom.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await toggle.scrollIntoViewIfNeeded();
    const before = (await toggle.boundingBox())!.y;
    await toggle.click();
    await expect(card.locator('.pin-map')).toHaveCount(0);
    // It stays where it was, unless the shorter page ends before that.
    const moved = (await toggle.boundingBox())!.y - before;
    const atTheEnd = await page.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 1);
    expect(moved).toBeGreaterThanOrEqual(-1);
    expect(atTheEnd ? 0 : moved).toBeLessThanOrEqual(1);
    await seen(toggle, page);
  });
}
