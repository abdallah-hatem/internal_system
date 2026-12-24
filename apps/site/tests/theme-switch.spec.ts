import { expect, test, type Page } from '@playwright/test';

/** Owner 2026-12-24: the store was stuck dark after he had picked white, however often he pressed the button. */
const shown = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const button = (page: Page) => page.getByTestId('theme-switch');

test('white stays white through a change of language, with no dark frame between', async ({ page }) => {
  await page.goto('/en');
  await button(page).click();
  await expect.poll(() => shown(page)).toBe('light');
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { __seen: string[] }).__seen = []);
    const look = () => { seen.push(document.documentElement.dataset.theme ?? 'none'); requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  for (const to of ['ar', 'en']) {
    await page.locator('.hd .lang').getByRole('link').click();
    await expect(page.locator('html')).toHaveAttribute('lang', to);
    await page.waitForTimeout(400);
    expect(await shown(page)).toBe('light');
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  }
  expect(new Set(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen))).toEqual(new Set(['light']));
  await button(page).click();
  expect(await shown(page)).toBe('dark');
});

test('the button works before the page’s own code has arrived, and once it has, one press is one change', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route(/\/_next\/static\/.*\.js/, async (route) => { await held; await route.continue().catch(() => {}); });
  await page.goto('/en', { waitUntil: 'commit' });
  await expect(button(page)).toBeVisible();
  await button(page).click();
  expect(await shown(page)).toBe('light');
  release();
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await shown(page)).toBe('light');
  await button(page).click();
  expect(await shown(page)).toBe('dark');
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
});

/** A page that is not found arrives without the script: Next builds it in the browser. */
for (const path of ['/ar/p/no-such-product', '/en/no-such-page', '/index.html']) {
  test(`white, and the button, work on a page that is not found (${path}) and after leaving it`, async ({ page }) => {
    await page.addInitScript(() => { if (!localStorage.getItem('sf-theme')) localStorage.setItem('sf-theme', 'light'); });
    expect((await page.goto(path))!.status()).toBe(404);
    await expect.poll(() => shown(page)).toBe('light');
    await page.locator('main a.btn').first().click();
    await expect(page).toHaveURL(/\/(ar|en)(\/products)?$/);
    await expect.poll(() => shown(page)).toBe('light');
    await button(page).click();
    await expect.poll(() => shown(page)).toBe('dark');
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
  });
}
