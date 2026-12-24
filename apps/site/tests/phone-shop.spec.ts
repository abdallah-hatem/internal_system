import { expect, test, type Page } from '@playwright/test';
import { openCart } from './checkout-steps';

/** What only a real browser shows: what covers what, what is in view, and what the Back button does. */
const API = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const PHOTOS = 'su8-headset'; // no other spec opens its page, so its made-up pictures reach nobody else
const box = (page: Page, selector: string) => page.locator(selector).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, page: r.top + scrollY, height: r.height }; });
const toast = '.toast-in';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'phone-390', 'phones only: the sizes are set here'));
test.afterAll(async ({ request }) => {
  for (const [slug, data] of [[PHOTOS, { images: [] }], ['tactical-knight-leg-bag', { stockBand: 'IN_STOCK' }]] as const) await request.post(`${API}/__mock/products/${slug}`, { data });
});

async function fillCart(page: Page, lines: [string, number][]) {
  const all: { id: string; slug: string }[] = (await (await page.request.get(`${API}/public/shop/products`)).json()).data;
  const state = { lines: lines.map(([slug, qty]) => ({ productId: all.find((p) => p.slug === slug)!.id, slug, qty })) };
  await page.addInitScript((cart) => { if (!sessionStorage.getItem('filled')) { sessionStorage.setItem('filled', '1'); localStorage.setItem('sf-cart', cart); } }, JSON.stringify({ state, version: 1 }));
}

test('a message sits above whatever bar is fixed at the bottom, and nothing says Added at the limit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fillCart(page, [['y30-headset', 10], ['q58-max-headset', 1]]);
  const above = async (bar: string) => {
    await expect(page.locator(toast)).toBeVisible();
    await expect.poll(async () => (await box(page, bar)).top - (await box(page, toast)).bottom).toBeGreaterThanOrEqual(6);
  };
  await page.goto('/en/p/y30-headset');
  await page.locator('.buy-action .btn').click();
  await expect(page.locator('.buy-action .btn')).toHaveText('Add to cart');
  await above('.buy-action');
  await page.goto('/en/products');
  await page.locator('.pc').filter({ hasText: 'Y30' }).locator('.add').click();
  await above('.app-tabs');
  await page.goto('/en/cart');
  await page.locator('.rm').first().click();
  await above('.cart-action');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('cart-line').first()).toContainText('Y30');
  await page.goto('/en/checkout');
  await openCart(page);
  await page.locator('.rm:visible').first().click();
  await above('.checkout-action');
});

test('the cart’s button brings the sold-out product between the header and the bar', async ({ page, request }) => {
  await request.post(`${API}/__mock/products/tactical-knight-leg-bag`, { data: { stockBand: 'OUT_OF_STOCK' } });
  await fillCart(page, [['y30-headset', 1], ['q58-max-headset', 1], ['universal-screws-177', 1], ['tactical-knight-leg-bag', 1]]);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/ar/cart');
  const out = page.locator('.line[data-out="true"]');
  await expect(out).not.toBeInViewport();
  await page.getByRole('button', { name: 'أزل المنتج الذي نفد' }).click();
  await expect.poll(async () => (await box(page, '.cart-action')).top - (await box(page, '.line[data-out="true"]')).bottom).toBeGreaterThan(0);
  expect((await box(page, '.line[data-out="true"]')).top).toBeGreaterThan((await box(page, '.hd')).bottom);
  await out.locator('.rm').click();
  await expect(page.locator('.cart-action a')).toHaveAttribute('href', '/ar/checkout');
});

for (const locale of ['ar', 'en']) {
  test(`the chosen category is in view when its page opens (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/${locale}/c/screws-tools`);
    const chip = '.chips [aria-current="page"]';
    await expect.poll(async () => { const [row, c] = [await box(page, '.chips'), await box(page, chip)]; return Math.min(c.left - row.left, row.right - c.right); }).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    // It is the last one: nothing is hidden past it, so only the other edge fades.
    const fades = () => page.locator('.chips').evaluate((e: HTMLElement) => [e.style.getPropertyValue('--fade-l'), e.style.getPropertyValue('--fade-r')]);
    await expect.poll(fades).toEqual(locale === 'ar' ? ['0px', '40px'] : ['40px', '0px']);
    await page.setViewportSize({ width: 800, height: 800 });
    await expect.poll(fades).toEqual(['0px', '0px']);
  });
}

test.describe('a product’s pictures', () => {
  test.beforeEach(async ({ page, request }) => {
    await request.post(`${API}/__mock/products/${PHOTOS}`, { data: { images: ['a', 'b', 'c'].map((n) => `${API}/pictures/${n}-card.webp`) } });
    await page.route('**/pictures/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><rect width="1600" height="1600" fill="#345"/></svg>' }));
  });
  const state = (page: Page) => page.evaluate(() => ({ full: document.querySelectorAll('.photo-viewer').length, y: scrollY, path: location.pathname, on: document.activeElement?.className }));

  test('the picture has its full height from the start, so the row of small ones never moves', async ({ page }) => {
    for (const [width, height] of [[390, 664], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`/en/p/${PHOTOS}`);
      await expect(page.locator('.thumbs button')).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      const [row, stage] = [await box(page, '.thumbs'), await box(page, '.stage')];
      expect(Math.abs(stage.height - (stage.right - stage.left))).toBeLessThanOrEqual(1);
      for (const n of [1, 2, 0, 2]) {
        await page.locator('.thumbs button').nth(n).dispatchEvent('click');
        await expect(page.locator('.stage .photo[data-waiting="false"]')).toBeVisible();
        expect((await box(page, '.thumbs')).page).toBe(row.page);
        expect((await box(page, '.stage')).height).toBe(stage.height);
      }
    }
  });

  test('full screen: the page behind stays put, Back closes it, and one more Back leaves the page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/en/products');
    await page.locator('.pc h3 a').filter({ hasText: 'SU8' }).click();
    await expect(page).toHaveURL(new RegExp(PHOTOS));
    await page.evaluate(() => scrollTo(0, 80));
    const before = await state(page);
    expect(before.y).toBe(80);
    for (const close of ['back', 'escape', 'button']) {
      await page.locator('.stage-full').click();
      await expect(page.locator('.photo-viewer')).toBeVisible();
      await page.mouse.move(200, 300);
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => scrollY)).toBe(80);
      if (close === 'back') await page.goBack();
      if (close === 'escape') await page.keyboard.press('Escape');
      if (close === 'button') await page.getByRole('button', { name: 'Close' }).click();
      await expect.poll(() => state(page)).toEqual({ ...before, full: 0, on: 'stage-full' });
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/products$/);
  });

  test('a finger turns them the Arabic way, and two fingers zoom', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(`/ar/p/${PHOTOS}`);
    await page.locator('.stage-full').click();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: 320, id })) });
    const swipe = async (from: number, to: number) => { await touch('touchStart', from); for (let k = 1; k <= 4; k++) await touch('touchMove', from + ((to - from) * k) / 4); await touch('touchEnd'); };
    const count = page.locator('.pv-turn bdi');
    await swipe(100, 260);
    await expect(count).toHaveText('2 / 3');
    await swipe(260, 100);
    await expect(count).toHaveText('1 / 3');
    await swipe(260, 100); // nothing before the first
    await expect(count).toHaveText('1 / 3');
    await touch('touchStart', 150, 240);
    await touch('touchMove', 105, 285);
    await touch('touchEnd');
    const zoom = () => page.locator('.pv-stage').evaluate((e: HTMLElement) => Number(e.style.getPropertyValue('--z')));
    await expect.poll(zoom).toBeCloseTo(2, 1);
    await swipe(100, 260); // drags the zoomed picture
    await expect(count).toHaveText('1 / 3');
    expect(await zoom()).toBeCloseTo(2, 1);
  });
});
