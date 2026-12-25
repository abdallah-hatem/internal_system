import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

/**
 * The page behind our WhatsApp message (§24, owner 2026-12-25), reached as a buyer does: the link, from outside the shop.
 */
/** As the mock makes it (mock/server.ts). */
const confirmKeyOf = (number: string) => createHash('sha256').update(number).digest('base64url').replace(/[-_]/g, '').slice(0, 16);
const API = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;

test.beforeEach(async ({ request }) => { await request.post(`${API}/__mock/reset`); });

async function placed(page: Page, method: 'COD' | 'INSTAPAY' = 'COD') {
  const products = (await (await page.request.get(`${API}/public/shop/products`)).json()) as { data: { id: string; stockBand: string }[] };
  const product = products.data.find((p) => p.stockBand !== 'OUT_OF_STOCK')!;
  const res = await page.request.post(`${API}/public/shop/orders`, {
    data: {
      idempotencyKey: crypto.randomUUID(), locale: 'en', paymentMethod: method, website: '',
      buyer: { name: 'Karim', phone: '01012345678', email: '' },
      address: { governorate: 'CAI', city: 'Nasr City', line: '12 Abbas El Akkad St, floor 3', notes: 'Call before you arrive' },
      lines: [{ productId: product.id, qty: 1 }],
    },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { data: { number: string } }).data.number;
}
const status = async (page: Page, number: string) =>
  ((await (await page.request.get(`${API}/public/shop/orders/${number}?phone=01012345678`)).json()) as { data: { status: string } }).data.status;

test('open the link, correct the address, confirm; the order page then opens without asking who they are', async ({ page }) => {
  const number = await placed(page);
  await page.goto(`/en/confirm/${number}#${confirmKeyOf(number)}`);
  await expect(page.getByTestId('confirm-title')).toHaveText('Confirm your order');
  await expect(page.getByTestId('confirm-address')).toContainText('12 Abbas El Akkad St, floor 3');
  expect(await status(page, number)).toBe('AWAITING_CONFIRMATION');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Change the address' }).click();
  await page.getByLabel(/Full address/).fill('9 Road 9, flat 2');
  await page.getByTestId('confirm-order').click();
  await expect(page.getByTestId('confirm-title')).toHaveText('Order confirmed');
  await expect(page.getByTestId('confirm-title')).toBeInViewport();
  expect(await status(page, number)).toBe('CONFIRMED');

  await page.getByRole('link', { name: 'See my order' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/order/${number}$`));
  await expect(page.getByTestId('order-status')).toContainText('Confirmed');
});

test('changing the language keeps the order open, though the address loses its key', async ({ page }) => {
  const number = await placed(page);
  await page.goto(`/en/confirm/${number}#${confirmKeyOf(number)}`);
  await expect(page.getByTestId('confirm-order')).toBeVisible();
  await page.locator('.lang a:visible').first().click();
  await expect(page).toHaveURL(/\/ar\/confirm\//);
  await expect(page.getByTestId('confirm-order')).toHaveText('تأكيد الطلب');
});

test('the key of one order opens no other, an InstaPay order has no such link, and the key is never sent in an address', async ({ page }) => {
  const [mine, other, transfer] = [await placed(page), await placed(page), await placed(page, 'INSTAPAY')];
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  for (const number of [other, transfer]) {
    await page.goto(`/en/confirm/${number}#${confirmKeyOf(mine)}`);
    await expect(page.getByText('This link does not open an order.')).toBeVisible();
    await expect(page.getByTestId('confirm-order')).toHaveCount(0);
  }
  await page.goto(`/en/confirm/${mine}#${confirmKeyOf(mine)}`);
  await expect(page.getByTestId('confirm-order')).toBeVisible();
  expect(asked.filter((u) => u.split('#')[0]!.includes(confirmKeyOf(mine)))).toEqual([]);
});

test('cancelling an order we had already confirmed: it says so, and has the message to us ready', async ({ page }) => {
  const number = await placed(page);
  await page.goto(`/en/confirm/${number}#${confirmKeyOf(number)}`);
  await page.getByRole('button', { name: 'Cancel this order' }).click();
  await page.request.post(`${API}/__mock/orders/${number}/status`, { data: { status: 'CONFIRMED' } });
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByTestId('confirm-missed')).toContainText('was not cancelled');
  const href = await page.getByTestId('confirm-missed').getByRole('link', { name: 'Write to us on WhatsApp' }).getAttribute('href');
  expect(new URL(href!).searchParams.get('text')).toBe(`Hello S&F, please cancel my order ${number}`);
});

test('cancel asks once more, in the page', async ({ page }) => {
  const number = await placed(page);
  await page.goto(`/en/confirm/${number}#${confirmKeyOf(number)}`);
  await page.getByRole('button', { name: 'Cancel this order' }).click();
  expect(await status(page, number)).toBe('AWAITING_CONFIRMATION');
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByTestId('confirm-title')).toHaveText('Order cancelled');
  expect(await status(page, number)).toBe('CANCELLED');
});

/** WhatsApp reads the page's head to draw the link as a card (owner 2026-12-25: "the link as well more beautiful"). */
for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: the link is drawn as a card with the button to press, and says nothing about the order`, async ({ page }) => {
    const number = await placed(page);
    const res = await page.request.get(`/${locale}/confirm/${number}`, { headers: { 'user-agent': 'WhatsApp/2.24.1 A' } });
    const head = (await res.text()).split('</head>')[0]!;
    const meta = Object.fromEntries([...head.matchAll(/<meta property="og:([\w:]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    expect(meta.title).toBe(locale === 'en' ? 'Confirm your order' : 'تأكيد طلبك');
    expect(meta.description).toContain(locale === 'en' ? 'press Confirm' : 'تأكيد الطلب');
    // A page address here would open without the key, on a phone that follows it.
    expect(meta.url).toBeUndefined();
    expect(head).not.toMatch(/rel="(canonical|alternate)"/);
    for (const secret of [number, 'Karim', '01012345678', 'Abbas']) expect(JSON.stringify(meta)).not.toContain(secret);

    // Pictures over 300 KB, or not twice as wide as high, are drawn small or not at all.
    const picture = await page.request.get(new URL(meta.image!).pathname);
    expect(picture.headers()['content-type']).toBe('image/jpeg');
    expect((await picture.body()).length).toBeLessThan(300_000);
    expect([meta['image:width'], meta['image:height']]).toEqual(['1200', '630']);
  });
}
