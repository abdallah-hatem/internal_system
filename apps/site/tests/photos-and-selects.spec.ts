import { expect, test } from '@playwright/test';

test('missing photos and catalog sorting', async ({ page }, info) => {
  await page.goto('/en/products');
  await expect(page.locator('.pc .no-photo').first()).toHaveText('No photo');
  const sort = page.locator('#sort');
  await expect(sort).toHaveRole('combobox');
  await sort.click();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  await expect(list.getByRole('option', { selected: true })).toContainText('Featured');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/sort-' + info.project.name + '.png' });
  await page.keyboard.press('Escape');
  await expect(sort).toBeFocused();
  await sort.click();
  await page.getByRole('option', { name: 'Price: low to high' }).click();
  await expect(page).toHaveURL(/sort=price_asc/);
  await expect(sort).toContainText('Price: low to high');
  await page.goto('/ar/p/y30-headset');
  await expect(page.locator('.stage .no-photo')).toHaveText('لا توجد صورة');
  await expect(page.locator('.pdp-gal .thumbs, .stage .view, .stage img')).toHaveCount(0);
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.getByTestId('cart-link').click();
  await expect(page.locator('.line .no-photo')).toHaveText('لا توجد صورة');
  await page.getByRole('link', { name: 'متابعة الطلب' }).click();
  const area = page.getByRole('combobox', { name: 'المحافظة' });
  await area.click();
  await expect(list).toBeVisible();
  await expect(list).toHaveAttribute('dir', 'rtl');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/governorate-' + info.project.name + '.png' });
  await page.getByRole('option', { name: 'القاهرة', exact: true }).click();
  await expect(area).toContainText('القاهرة');
  await expect(page.locator('.sum .tot .money')).toContainText('1,575.00');
});

test('product cards align text, stock, price and actions across rows', async ({ page }) => {
  for (const locale of ['en', 'ar']) {
    await page.goto('/' + locale + '/products');
    // The loading placeholders reuse the card grid. Measure the loaded products.
    const cards = page.locator('.board article.pc');
    await expect(cards.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const layouts = await cards.evaluateAll((items) => items.map((card) => {
      const box = card.getBoundingClientRect();
      return ['.pc-art', 'h3', 'p', '.stock', '.money', '.add'].map((selector) => {
        const rect = card.querySelector(selector)?.getBoundingClientRect();
        return rect?.height ? [Math.round(rect.top - box.top), Math.round(rect.height)] : null;
      });
    }));
    expect(layouts.length).toBeGreaterThan(1);
    for (const layout of layouts) expect(layout).toEqual(layouts[0]);
  }
});
