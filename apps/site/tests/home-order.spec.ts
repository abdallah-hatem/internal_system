import { expect, test } from '@playwright/test';

const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}`;
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const banner = (n: number, over = {}) => ({ id: `b${n}`, kind: 'category', slug: '', targetId: `t${n}`, imageId: `i${n}`, titleEn: `Banner ${n}`, titleAr: `لافتة ${n}`, tone: n % 2 ? 'dark' : 'red', visible: true, priceEgp: null, ...over });
const set = (banners: unknown[]) => fetch(`${MOCK}/__mock/config`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ banners }) });

test.beforeEach(async ({ page }) => {
  await page.route('**/public/shop/banners/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }));
});
test.afterAll(() => fetch(`${MOCK}/__mock/reset`, { method: 'POST' }));

/** Owner 2026-12-24, "A for all go": on a phone the banners are one row, and the products come right after it. */
for (const locale of ['ar', 'en']) {
  test(`${locale}: the banners swipe in one row on a phone, products next, and a computer keeps its order`, async ({ page }, info) => {
    await set([1, 2, 3, 4].map((n) => banner(n)));
    // The page is kept for a minute: ask until it carries the banners.
    await expect(async () => {
      await page.goto(`/${locale}`);
      await expect(page.locator('.promo')).toHaveCount(8, { timeout: 1500 });
    }).toPass({ timeout: 90_000 });
    const phone = info.project.name.startsWith('phone');
    await expect(page.locator('.promo:visible')).toHaveCount(4);
    const top = (sel: string) => page.locator(`${sel}:visible`).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const [banners, best, cats] = [await top('.promo'), await top('.home-best'), await top('[aria-labelledby="cats-h"]')];
    if (!phone) return expect(banners < cats && cats < best).toBe(true);
    expect(banners < best && best < cats).toBe(true);
    expect(await top('.home-best .pc')).toBeLessThan(640);

    const row = page.locator('.promos-swipe .promo-grid');
    const last = page.locator('.promos-swipe .promo').last();
    await expect(last).not.toBeInViewport();
    await row.evaluate((r) => r.scrollTo({ left: getComputedStyle(r).direction === 'rtl' ? -r.scrollWidth : r.scrollWidth, behavior: 'instant' }));
    await expect(last).toBeInViewport({ ratio: 0.95 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
