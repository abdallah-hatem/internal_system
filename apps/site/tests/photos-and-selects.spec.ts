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
  await expect(page.locator('.sum .tot .money').filter({ visible: true })).toContainText('1,575.00');
});

/** Owner 2026-12-25: "pressing a dropdown again should close it not reopen it", "i dont want the focus ring in dropdowns". */
test('pressing an open dropdown closes it, by finger and by mouse, and it never has a ring', async ({ page, hasTouch }) => {
  await page.goto('/en/products');
  const sort = page.locator('#sort');
  const press = async (x?: number, y?: number) => {
    const b = (await sort.boundingBox())!;
    const [px, py] = [x ?? b.x + b.width / 2, y ?? b.y + b.height / 2];
    await (hasTouch ? page.touchscreen.tap(px, py) : page.mouse.click(px, py));
    // Long enough for a press to have closed the list and opened it again.
    await page.waitForTimeout(400);
  };
  const is = (state: string) => expect(sort).toHaveAttribute('data-state', state);
  const ring = () => sort.evaluate((e) => { const s = getComputedStyle(e); return [s.boxShadow, s.outlineStyle, s.borderTopColor].join(' '); });
  await expect(async () => { await press(); await is('open'); }).toPass();
  const open = await ring();
  await press();
  await is('closed');
  const shut = await ring();
  await press();
  await is('open');
  // Closed by a press elsewhere, the next press on it opens it at once.
  await press(8, 200);
  await is('closed');
  await press();
  await is('open');
  await page.getByRole('option', { name: 'Newest' }).click();
  await expect(sort).toContainText('Newest');
  await is('closed');
  const plain = await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); const s = getComputedStyle(document.querySelector('#sort')!); return [s.boxShadow, s.outlineStyle, s.borderTopColor].join(' '); });
  expect([open, shut]).toEqual([plain, plain]);
  // By keyboard its edge alone says where you are.
  await sort.focus();
  await page.keyboard.press('Enter');
  await is('open');
  await page.keyboard.press('Escape');
  await is('closed');
  await expect(sort).toBeFocused();
  expect(await sort.evaluate((e) => getComputedStyle(e).boxShadow)).toBe('none');
  expect(await ring()).not.toBe(plain);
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

/** Owner 2026-12-26: "some times in store when i open the Governorate dropdown it auto closes". On an iPhone its bar grows
 * and shrinks for a moment after every scroll, and each step changes the size of the window. */
test('an open dropdown stays open, and on its button, while the window changes size', async ({ page, hasTouch }) => {
  await page.goto('/en/products');
  const sort = page.locator('#sort');
  const list = page.getByRole('listbox');
  await expect(async () => {
    await (hasTouch ? sort.tap() : sort.click());
    await expect(sort).toHaveAttribute('data-state', 'open', { timeout: 1000 });
  }).toPass();
  const { width, height } = page.viewportSize()!;
  for (const less of [12, 40, 90, 0]) {
    await page.setViewportSize({ width, height: height - less });
    // The event itself, so that it is known to have come before we look.
    await page.evaluate(() => new Promise((done) => { window.dispatchEvent(new Event('resize')); requestAnimationFrame(() => requestAnimationFrame(done)); }));
    await expect(sort).toHaveAttribute('data-state', 'open');
    const [b, l] = [(await sort.boundingBox())!, (await list.boundingBox())!];
    expect(Math.min(Math.abs(l.y - b.y - b.height), Math.abs(b.y - l.y - l.height)), `${less} less`).toBeLessThan(9);
  }
  // It still closes for the reasons it should.
  await page.mouse.click(8, 200);
  await expect(sort).toHaveAttribute('data-state', 'closed');
});
