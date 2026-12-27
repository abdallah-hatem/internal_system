import { expect, test } from '@playwright/test';
import { alive } from './alive';

test('home search suggests products without moving the hero or navigating', async ({ page }) => {
  await page.goto('/en');
  const queries: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/public/shop/products') && url.searchParams.has('search')) queries.push(url.searchParams.get('search')!);
  });
  const input = page.locator('input[type=search]:visible');
  await expect(input).toHaveCount(1);
  await expect(input).toHaveAttribute('id', page.viewportSize()!.width >= 900 ? 'search-header' : 'search-hero');
  const hero = page.locator('.hero');
  const before = await hero.boundingBox();
  await input.pressSequentially('Y30', { delay: 25 });
  await expect(page).toHaveURL(/\/en\?search=Y30$/);
  await expect(page.locator('.home-matches a bdi:not(.num)')).toHaveText(['Y30 Headset']);
  expect(queries).toEqual(['Y30']);
  expect((await hero.boundingBox())!.y).toBe(before!.y);
  await expect(page.locator('.hero')).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill('no-such-item');
  await expect(page.locator('.home-matches p')).toContainText('no-such-item');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/en\?search=no-such-item$/);
  await input.clear();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator('.home-matches')).toHaveCount(0);
  await input.fill('Y30');
  await input.press('Enter');
  const match = page.locator('.home-matches a');
  await expect(match).toBeVisible();
  await input.press('ArrowDown');
  await expect(match).toBeFocused();
  await match.press('Escape');
  await expect(match).toHaveCount(0);
  await input.click();
  await match.click();
  await expect(page).toHaveURL(/\/en\/p\/y30-headset$/);
});

test('Arabic search preserves category and sort, resets paging and stays compact', async ({ page }) => {
  await page.goto('/ar/c/headsets?sort=newest&page=2');
  // There is one page: the address leads back to it first.
  await expect(page).toHaveURL(/\/ar\/c\/headsets\?sort=newest$/);
  await alive(page);
  const input = page.locator('input[type=search]:visible');
  await input.fill('سماعة Y30');
  await expect(page.locator('.pc h3')).toHaveText(['سماعة Y30']);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/ar/c/headsets');
  expect(Object.fromEntries(url.searchParams)).toEqual({ sort: 'newest', search: 'سماعة Y30' });
  const sort = page.locator('#sort');
  await sort.click();
  await page.getByRole('option').last().click();
  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(input).toHaveValue('سماعة Y30');
  const box = await sort.boundingBox();
  expect(box!.width).toBeLessThan(190);
  expect(box!.height).toBeLessThanOrEqual(44);
});

test('changing sort while typing applies both choices together', async ({ page }) => {
  await page.goto('/en/products');
  const input = page.locator('input[type=search]:visible');
  await input.fill('Y30');
  await page.locator('#sort').click();
  await page.getByRole('option', { name: 'Newest' }).click();
  await expect(page.locator('.pc h3')).toHaveText(['Y30 Headset']);
  await expect(page).toHaveURL(/search=Y30&sort=newest/);
  await expect(input).toHaveValue('Y30');
});

test('Arabic home suggestions dismiss outside and link directly to the matching product', async ({ page }) => {
  await page.goto('/ar');
  const input = page.locator('input[type=search]:visible');
  await input.fill('سماعة Y30');
  const match = page.locator('.home-matches a');
  await expect(match).toContainText('سماعة Y30');
  await page.mouse.click(5, 155);
  await expect(match).toHaveCount(0);
  await input.click();
  if (page.viewportSize()!.width < 900) await match.tap();
  else await match.click();
  await expect(page).toHaveURL(/\/ar\/p\/y30-headset$/);
});
