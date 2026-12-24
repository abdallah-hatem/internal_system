import { expect, test } from '@playwright/test';

/** Owner 2026-12-24: a search on the delivery map. The real services are never called from here. */
const place = (name: string, type: string, district: string, lng: number, lat: number) => ({ type: 'Feature', properties: { name, type, district, city: 'الإسكندرية', state: 'الإسكندرية', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [lng, lat] } });
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAnBQH/8K0rWQAAAABJRU5ErkJggg==', 'base64');

for (const [width, height] of [[0, 0], [390, 664], [320, 568]] as const) test(`a buyer in Alexandria finds their area, taps their building and confirms it${width ? ` (${width} px)` : ''}`, async ({ page }) => {
  if (width) await page.setViewportSize({ width, height });
  const tiles: string[] = [];
  const asked: URL[] = [];
  await page.route('https://tile.openstreetmap.org/**', (r) => { tiles.push(r.request().url()); return r.fulfill({ contentType: 'image/png', body: PIXEL }); });
  await page.route('https://photon.komoot.io/**', (r) => {
    asked.push(new URL(r.request().url()));
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { features: [place('سموحة', 'district', '', 29.95, 31.21), place('محطة سموحة', 'street', 'سموحة', 29.95, 31.215), place('شارع فوزي معاذ', 'street', 'سموحة', 29.952, 31.212), place('نادي سموحة', 'house', 'سموحة', 29.94, 31.22)] } });
  });
  await page.goto('/ar/p/y30-headset');
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.goto('/ar/checkout');
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'الإسكندرية', exact: true }).click();
  // Everything filled in: an Enter that reached the form would leave this step.
  await page.locator('#co-name').fill('أحمد علي');
  await page.locator('#co-phone').fill('01012345678');
  await page.locator('#co-city').fill('سموحة');
  await page.locator('#co-line').fill('12 شارع فوزي معاذ');
  await page.getByRole('button', { name: 'تحديد على الخريطة' }).click();
  // Zoom 11, column 1194: Alexandria. Cairo is 1201.
  await expect.poll(() => tiles.some((t) => /\/11\/119[34]\//.test(t))).toBe(true);

  const box = page.getByRole('combobox', { name: 'ابحث عن منطقتك أو شارعك' });
  await box.fill('سموحة');
  await expect(page.getByRole('option')).toHaveCount(4);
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

  // The last result, the furthest from the map: the list closes, and map and button are both on screen, clear of the bar.
  const pick = async () => {
    await box.fill('');
    await box.fill('سموحة');
    await page.getByRole('option').last().click();
    await expect(page.locator('.delivery-marker')).toBeInViewport();
  };
  await pick();
  const confirm = page.locator('#confirm-pin');
  // 664 is what Safari leaves of an iPhone's screen. The smallest phones cannot hold both.
  if (width !== 320) {
    await expect(confirm).toBeInViewport({ ratio: 1 });
    expect(await confirm.evaluate((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 3)); })).toBe(true);
  }
  // Moved away and picked again: the map comes back.
  const at = (await page.locator('.pin-map').boundingBox())!;
  await page.mouse.move(at.x + at.width - 12, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + 12, at.y + at.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.delivery-marker')).not.toBeInViewport();
  await pick();
  // Still at the first step: Enter in the search is not "continue", and not "place the order".
  await expect(page).toHaveURL(/\/ar\/checkout$/);
  await expect(box).toBeVisible();
});
