import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/** An order on a small phone (2026-12-24): what the buyer must do next is on the first screen, above the tabs. */
const API = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const PHONE = '01012345678';

async function place(request: APIRequestContext, paymentMethod: 'INSTAPAY' | 'COD') {
  const [product] = (await (await request.get(`${API}/public/shop/products?sort=price_asc`)).json()).data;
  const placed = await request.post(`${API}/public/shop/orders`, {
    data: { idempotencyKey: randomUUID(), locale: 'ar', lines: [{ productId: product.id, qty: 1 }], paymentMethod, buyer: { name: 'Test Buyer', phone: PHONE }, address: { governorate: 'CAI', city: 'Nasr City', line: '12 Test street, floor 3' } },
  });
  return (await placed.json()).data.number as string;
}
const become = (request: APIRequestContext, number: string, status: string, more = {}) => request.post(`${API}/__mock/orders/${number}/status`, { data: { status, ...more } });

/** Opens it the way a buyer does: the number is in the link, the mobile is asked for. */
async function open(page: Page, locale: string, number: string) {
  await page.goto(`/${locale}/order/${number}`);
  await page.locator('#lk-phone').fill(PHONE);
  await page.locator('#lk-phone').press('Enter');
  await expect(page.locator('.order-page')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const edges = (page: Page, selector: string) => page.locator(selector).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY }; });
const tabsTop = (page: Page) => page.locator('.app-tabs').evaluate((e) => e.getBoundingClientRect().top);

test.beforeEach(({}, info) => test.skip(info.project.name !== 'phone-390', 'a phone'));

for (const locale of ['ar', 'en']) {
  test(`expired, and the picture is still taken (${locale}): the form is on the first screen, before "Order again"`, async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    const number = await place(request, 'INSTAPAY');
    await become(request, number, 'EXPIRED', { daysAgo: 1 });
    await open(page, locale, number);
    const drop = await edges(page, '.drop');
    expect(drop.bottom).toBeLessThanOrEqual(await tabsTop(page));
    expect((await edges(page, '.order-page a[href$="/products"]')).top).toBeGreaterThan(drop.bottom);
    // Sent, the page is at its top and no longer asks; the same on coming back to it.
    await page.locator('#proof-file').setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await page.locator('form.card button[type=submit]').click();
    await expect(page.locator('.drop, #proof-ref')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.reload();
    await expect(page.getByTestId('order-status')).toBeVisible();
    await expect(page.locator('.drop, #proof-ref')).toHaveCount(0);
  });

  test(`paying (${locale}): amount, address and their Copy on the first screen, the form on the second`, async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await open(page, locale, await place(request, 'INSTAPAY'));
    const tabs = await tabsTop(page);
    for (const selector of ['.amt .money', '.amt .copy', '.kv b', '.kv .copy']) expect((await edges(page, selector)).bottom, selector).toBeLessThanOrEqual(tabs);
    expect((await edges(page, '.drop')).top).toBeLessThan(2 * tabs);
  });

  test(`the order's number is never broken over two lines, at 320 (${locale})`, async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    // Safari parts a line at the number's dash; the Chrome of these tests does not. So the rule itself is read, wherever a number is.
    const breakable = () => page.evaluate(() => {
      const found: string[] = [];
      let seen = 0;
      const walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.parentElement!;
        if (!/SF-\d{7}/.test(n.textContent!) || !at.getClientRects().length) continue;
        seen += 1;
        if (getComputedStyle(at).whiteSpace !== 'nowrap') found.push(at.outerHTML);
      }
      return { found, seen: seen > 0 };
    });
    const instapay = await place(request, 'INSTAPAY');
    await page.goto(`/${locale}/order/${instapay}`);
    await expect(page.locator('.lookup-ref')).toBeVisible();
    expect(await breakable()).toEqual({ found: [], seen: true });
    await open(page, locale, instapay);
    expect(await breakable()).toEqual({ found: [], seen: true });
    const cash = await place(request, 'COD');
    await become(request, cash, 'CONFIRMED');
    await open(page, locale, cash);
    expect(await breakable()).toEqual({ found: [], seen: true });
    await page.goto(`/${locale}/track`);
    await expect(page.getByTestId('recent-orders')).toBeVisible();
    expect(await breakable()).toEqual({ found: [], seen: true });
  });
}
