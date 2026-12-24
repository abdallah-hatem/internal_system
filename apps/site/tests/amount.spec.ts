import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

/** The amount to transfer is the one figure a buyer copies by eye: it is never cut by its box, however long. */
const API = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1/public/shop`;

for (const [width, locale] of [[320, 'ar'], [360, 'en'], [390, 'ar'], [900, 'en'], [1024, 'en'], [1024, 'ar'], [1280, 'en']] as const) {
  test(`a five-figure amount fits its box at ${width} px (${locale})`, async ({ page, request }, info) => {
    test.skip(info.project.name !== 'phone-390', 'the widths are set here');
    const [products, config] = await Promise.all(['products', 'config'].map(async (u) => (await (await request.get(`${API}/${u}`)).json()).data));
    const dear = products.filter((p: { stockBand: string }) => p.stockBand !== 'OUT_OF_STOCK').sort((a: { priceEgp: string }, b: { priceEgp: string }) => Number(b.priceEgp) - Number(a.priceEgp))[0];
    const placed = await request.post(`${API}/orders`, {
      data: { idempotencyKey: randomUUID(), locale: 'ar', lines: [{ productId: dear.id, qty: 10 }], paymentMethod: 'INSTAPAY', buyer: { name: 'Test Buyer', phone: '01012345678' }, address: { governorate: config.deliveryFees[0].governorate, city: 'Nasr City', line: '12 Test street, floor 3' } },
    });
    const order = (await placed.json()).data;
    expect(Number(order.totalEgp)).toBeGreaterThan(10_000);
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/${locale}/order/${order.number}`);
    await page.locator('#lk-phone').fill('01012345678');
    await page.locator('#lk-phone').press('Enter');
    await expect(page.locator('.amt .money')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const cut = await page.locator('.amt').evaluate((box) => {
      const b = box.getBoundingClientRect();
      return [...box.querySelectorAll('.money > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < b.left + 8 || r.right > b.right - 8; }).map((e) => e.textContent);
    });
    expect(cut).toEqual([]);
    // Nor do the prices of the order's own card stick out of it (2026-12-24: at 320 in Arabic, from 10,000 up).
    const out = await page.locator('.card:has(.sum)').evaluate((card) => {
      const b = card.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(card).paddingLeft);
      return [...card.querySelectorAll('.sum .money > *, .sum .free')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < b.left + pad - 1 || r.right > b.right - pad + 1; }).map((e) => e.textContent);
    });
    expect(out).toEqual([]);
  });
}
