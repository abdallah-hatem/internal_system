import { expect, test } from '@playwright/test';

test('phone navigation stays in view and keeps the cart when switching tabs', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 750 });
  await page.goto('/en');
  const tabs = page.locator('.app-tabs');
  await expect(tabs.locator('a:visible')).toHaveCount(5);
  await page.locator('.pc .add:enabled').first().click();
  await expect(tabs.getByTestId('cart-count')).toHaveText('1');
  for (const [index, path] of [[1, 'products'], [3, 'track'], [4, 'account'], [2, 'cart']] as const) {
    await tabs.locator('a').nth(index).click();
    await expect(page).toHaveURL(new RegExp('/en/' + path + '$'));
    await expect(tabs.locator('a[aria-current=page]')).toHaveCount(1);
    await expect(tabs.locator('a').nth(index)).toHaveAttribute('aria-current', 'page');
    await expect(tabs).toBeInViewport({ ratio: 1 });
  }
  await expect(page.locator('.cart-view .place')).toBeInViewport();
  await page.locator('.cart-view .rm').click();
  await expect(tabs.getByTestId('cart-count')).toHaveCount(0);
  await expect(page.locator('.cart-view .place')).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 750 });
  await expect(tabs.locator('a:visible')).toHaveCount(1);
  await expect(tabs.getByTestId('cart-link')).toBeVisible();
});

test('product tabs and review edits preserve a guest order until explicit submission', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto('/en/p/y30-headset');
  const posts: string[] = [];
  page.on('request', r => {
    if (r.method() === 'POST' && r.url().endsWith('/orders')) posts.push(r.url());
  });
  await page.locator('.info-tabs button').nth(1).click();
  await expect(page.locator('.part-code')).toBeVisible();
  // What delivery costs is said at checkout only (owner 2026-12-26).
  await expect(page.locator('.info-tabs')).not.toContainText('Delivery');
  await expect(page.locator('.performance-product, .product-details').filter({ hasText: '75.00' })).toHaveCount(0);
  await page.locator('.p-buy .qty button').last().click();
  await expect(page.locator('.buy-action')).toContainText('3,000.00');
  await page.locator('.p-buy .btn-ghost').click();
  await page.locator('.advance').click();
  await expect(page.locator('#co-name')).toBeFocused();
  await page.fill('#co-name', 'Test Rider');
  await page.fill('#co-phone', '01012345678');
  await page.click('#co-governorate');
  await page.getByRole('option', { name: 'Cairo', exact: true }).click();
  await page.fill('#co-city', 'Nasr City');
  await page.fill('#co-line', '12 Abbas El Akkad');
  await page.locator('.advance').click();
  await page.getByRole('radio', { name: /Cash on delivery/ }).check();
  await page.locator('.advance').click();
  await expect(page.locator('.review-details')).toContainText('Cash on delivery');
  await page.locator('.review-details button').first().click();
  await expect(page.locator('#co-name')).toHaveValue('Test Rider');
  await page.fill('#co-city', 'Maadi');
  await page.locator('.advance').click();
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toBeChecked();
  await page.locator('.advance').click();
  await expect(page.locator('.review-details')).toContainText('Maadi');
  await page.locator('.step-back').click();
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toBeChecked();
  expect(posts).toEqual([]);
});
