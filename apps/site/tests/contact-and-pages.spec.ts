import { expect, test } from '@playwright/test';

/** The ways to reach the shop, the information pages and what else can be ordered (§24, 2026-12-24). */
test('the footer opens the phone, the mail app and each social page the office set', async ({ page }) => {
  await page.goto('/en');
  const footer = page.getByRole('contentinfo');
  await expect(footer.locator('a[href^="tel:"]')).toHaveCount(1);
  await expect(footer.locator('a[href^="mailto:"]')).toHaveCount(1);
  await expect(footer.getByRole('link', { name: 'S&F on Facebook' })).toHaveAttribute('target', '_blank');
  // Not set, so not there: never an icon that leads nowhere.
  await expect(footer.getByRole('link', { name: 'S&F on TikTok' })).toHaveCount(0);
});

test('a page nobody wrote still says how to ask, and never overflows a phone', async ({ page }) => {
  for (const locale of ['en', 'ar']) {
    for (const route of ['terms', 'delivery-returns', 'about', 'privacy']) {
      await page.goto(`/${locale}/${route}`);
      await expect(page.locator('main a[href^="tel:"]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  }
});

test('under a product: others that can be ordered, never itself or a sold-out one', async ({ page }) => {
  await page.goto('/en/products');
  const first = page.locator('.board article.pc a').first();
  const name = await first.innerText();
  await first.click();
  const related = page.getByRole('region', { name: 'You may also like' });
  await expect(related.locator('article.pc').first()).toBeVisible();
  await expect(related.locator('.is-out')).toHaveCount(0);
  await expect(related.getByRole('link', { name, exact: true })).toHaveCount(0);
  expect(await related.locator('article.pc').count()).toBeLessThanOrEqual(4);
});

test('a product says it can be tried at the door and has a month of warranty, and leads to the rules', async ({ page }) => {
  for (const [locale, line] of [['en', 'Try it at the door. One-month warranty'], ['ar', 'جرّبه عند الاستلام، وعليه ضمان شهر']] as const) {
    await page.goto(`/${locale}/products`);
    await page.locator('.board article.pc a').first().click();
    const promise = page.locator('.promises').getByRole('link', { name: line });
    await expect(promise).toBeVisible();
    // Until 2026-12-26 it promised 14 days to send an item back.
    await expect(page.locator('.promises')).not.toContainText('14');
    await promise.click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/delivery-returns$`));
    await expect(page.locator('main')).not.toContainText('14');
  }
});
