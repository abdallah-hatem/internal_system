import { expect, test, type Locator } from '@playwright/test';

/** Loaded is not yet awake: until React has taken the link over, a tap is a plain visit that nothing marks. */
const awake = (link: Locator) =>
  expect.poll(() => link.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps')))).toBe(true);

/** Owner 2026-12-23: a tap answers at once, however slow the server is. */
test('a tapped page is marked before the server answers', async ({ page }, info) => {
  await page.goto('/en');
  await page.waitForLoadState('load');
  await page.route(/_rsc=/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue().catch(() => undefined);
  });
  const menu = page.locator(info.project.name.startsWith('phone') ? '.app-tabs' : '.hd-nav');
  const track = menu.locator('a[href="/en/track"]');
  await awake(track);
  await track.click();
  await expect(track).toHaveAttribute('aria-current', 'page', { timeout: 1000 });
  await expect(page).toHaveURL(/\/en\/track/, { timeout: 20_000 });
  await expect(page.getByTestId('tap-line')).toHaveCount(0);

  await page.goto('/en/products');
  await page.waitForLoadState('load');
  const product = page.locator('.pc h3 a').first();
  await awake(product);
  await product.click();
  await expect(page.getByTestId('tap-line')).toHaveCount(1, { timeout: 1000 });
  await expect(page).toHaveURL(/\/en\/p\//, { timeout: 20_000 });
  await expect(page.getByTestId('tap-line')).toHaveCount(0);
});
