import { expect, test, type Page } from '@playwright/test';

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test('catalogue and category keep search, clear empty results and return to browsing', async ({ page }) => {
  await page.goto('/en/products');
  await expect(page.locator('.catalogue-head h1')).toContainText(/all products/i);
  await page.locator('.chips a[href$="/headsets"]').click();
  await expect(page.locator('.catalogue-head h1')).toContainText(/headsets/i);
  await expect(page.locator('.chips a[aria-current]')).toHaveText('Headsets');
  await page.locator('input[type=search]:visible').fill('missing-gear');
  await expect(page.locator('.shop-empty')).toContainText('No matches');
  await fits(page);
  await page.locator('.shop-empty a').click();
  await expect(page).toHaveURL(/\/en\/c\/headsets$/);
  await expect(page.locator('.pc h3').first()).toBeVisible();
  await expect(page.locator('input[type=search]:visible')).toHaveValue('');
});

test('phone lookup protects the receipt, then shows COD confirmation, shipping and delivery', async ({ page }) => {
  const number = 'SF-90871';
  const phone = '01012345678';
  const at = '2026-12-17T10:00:00.000Z';
  const history = ['AWAITING_CONFIRMATION'];
  await page.route('**/public/shop/orders/' + number + '?*', route => {
    if (new URL(route.request().url()).searchParams.get('phone') !== phone) {
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
    }
    return route.fulfill({ json: { data: {
      number, paymentMethod: 'COD', status: history.at(-1), createdAt: at, buyerName: 'Test Rider',
      governorate: 'CAI', city: 'Cairo', totalEgp: '1575.00', deliveryFeeEgp: '75.00', subtotalEgp: '1500.00',
      lines: [{ productId: '1', name: 'Y30 Headset', qty: 1, lineTotalEgp: '1500.00' }],
      timeline: history.map(status => ({ status, at })),
    } } });
  });
  await page.goto('/en/order/' + number);
  await expect(page.locator('.lookup-ref')).toContainText(number);
  await expect(page.locator('.status-card')).toHaveCount(0);
  await page.goto('/en/track');
  await page.fill('#lk-number', number);
  await page.fill('#lk-phone', '01012345677');
  await page.locator('.lookup-form button').click();
  await expect(page.locator('.lookup-form').getByRole('alert')).toBeVisible();
  await page.fill('#lk-phone', phone);
  await page.locator('.lookup-form button').click();
  await expect(page).toHaveURL(/\/en\/order\/SF-90871$/);
  await expect(page.getByTestId('order-status')).toContainText('Awaiting your confirmation');
  if (page.viewportSize()!.width < 900) {
    await expect(page.locator('.tracking-title')).toContainText('Order received');
    await expect(page.locator('.order-balance')).toContainText('1,575.00');
  }
  await fits(page);
  history.push('CONFIRMED', 'SHIPPED');
  await page.locator('.status-card button').click();
  await expect(page.locator('.hist li').first()).toContainText('Shipped');
  history.push('DELIVERED');
  await page.locator('.status-card button').click();
  await expect(page.locator('.hist li').first()).toContainText('Delivered');
  await expect(page.locator('.status-card button')).toHaveCount(0);
});

test('an empty cart offers the same way back from checkout', async ({ page }) => {
  for (const path of ['/en/cart', '/en/checkout']) {
    await page.goto(path);
    await expect(page.locator('.shop-empty')).toContainText('Your cart is empty.');
    await expect(page.locator('.shop-empty a')).toHaveAttribute('href', '/en/products');
  }
});
