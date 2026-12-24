import { expect, test } from '@playwright/test';

/** Owner 2026-12-24: a search on the delivery map. The real services are never called from here. */
const place = (name: string, type: string, district: string, lng: number, lat: number) => ({ type: 'Feature', properties: { name, type, district, city: 'الإسكندرية', state: 'الإسكندرية', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [lng, lat] } });
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAnBQH/8K0rWQAAAABJRU5ErkJggg==', 'base64');

test('a buyer in Alexandria finds their area, taps their building and confirms it', async ({ page }) => {
  const tiles: string[] = [];
  const asked: URL[] = [];
  await page.route('https://tile.openstreetmap.org/**', (r) => { tiles.push(r.request().url()); return r.fulfill({ contentType: 'image/png', body: PIXEL }); });
  await page.route('https://photon.komoot.io/**', (r) => {
    asked.push(new URL(r.request().url()));
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { features: [place('سموحة', 'district', '', 29.95, 31.21), place('نادي سموحة', 'house', 'سموحة', 29.94, 31.22)] } });
  });
  await page.goto('/ar/p/y30-headset');
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.goto('/ar/checkout');
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'الإسكندرية', exact: true }).click();
  await page.getByRole('button', { name: 'تحديد على الخريطة' }).click();
  // Zoom 11, column 1194: Alexandria. Cairo is 1201.
  await expect.poll(() => tiles.some((t) => /\/11\/119[34]\//.test(t))).toBe(true);

  const box = page.getByRole('combobox', { name: 'ابحث عن منطقتك أو شارعك' });
  await box.fill('سموحة');
  await expect(page.getByRole('option')).toHaveCount(2);
  expect(asked).toHaveLength(1);
  expect(asked[0]!.searchParams.get('lat')).toBe('31.2001');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.locator('.delivery-map').screenshot({ path: `${process.env.SHOTS}/places-${page.viewportSize()!.width}.png` });
  await box.press('Enter');
  await expect(page.getByText('اضغط الآن على مبناك على الخريطة.')).toBeVisible();
  await expect(page.locator('.delivery-marker')).toHaveCount(0);
  await expect.poll(() => tiles.some((t) => /\/14\//.test(t))).toBe(true);

  await page.locator('.pin-map').click();
  await expect(page.locator('.delivery-marker')).toBeVisible();
  await page.getByRole('button', { name: 'تأكيد الموقع' }).click();
  await expect(page.getByText('تم تأكيد الموقع')).toBeVisible();
  // Still at checkout: Enter in the search is not "place the order".
  await expect(page).toHaveURL(/\/ar\/checkout$/);
});
