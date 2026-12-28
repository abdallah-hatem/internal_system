import { advancePhone } from '../checkout-steps';
import { expect, test, type Page } from '@playwright/test';
import type { PublicShopOrder } from '@sf/shared';
import { API, body, newPhone, office, orderBody, pastDeadline, placeViaApi, PNG, product, SLUG } from './support';

/**
 * Trying to break the shop from the outside (CLAUDE.md §0–§1): each rule tried
 * through the site the way a buyer would, and straight at the API, because a
 * guard that lives only in a form is a suggestion (§3).
 */

type Refusal = { error: { code: string; params?: Record<string, string | number> } };

const placed: string[] = [];
test.afterEach(async ({ request }) => {
  const o = await office(request);
  for (const n of placed.splice(0)) await o.cancelOpen(n);
});

/** One Y30 in the cart, and the checkout filled in as a buyer fills it. */
async function fillCheckout(page: Page, phone: string) {
  await page.goto(`/ar/p/${SLUG.y30}`);
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await page.getByTestId('cart-link').click();
  await page.getByRole('link', { name: 'متابعة الطلب' }).click();
  await page.getByLabel('الاسم بالكامل').fill('كريم سمير');
  await page.getByLabel('رقم الهاتف المحمول').pressSequentially(phone);
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'الجيزة', exact: true }).click();
  await page.getByLabel('المدينة / المنطقة').fill('الدقي');
  await page.getByLabel('العنوان بالتفصيل').fill('5 شارع التحرير، الدور 2');
}

test('a double tap on Place order makes exactly one order, and so do two requests with the same key', async ({ page, request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);

  // Straight at the API: the same key, twice at once.
  const phone = newPhone();
  const data = orderBody({ productId: y30.id, phone });
  const [a, b] = await Promise.all([placeViaApi(request, data), placeViaApi(request, data)]);
  expect([a.status(), b.status()].sort()).toEqual([200, 201]);
  const [na, nb] = [(await body<{ data: PublicShopOrder }>(a)).data.number, (await body<{ data: PublicShopOrder }>(b)).data.number];
  placed.push(na);
  expect(nb).toBe(na);
  expect((await o.ordersFor(phone)).map((x) => x.number)).toEqual([na]);
  // A third time, later: still that order.
  const c = await placeViaApi(request, data);
  expect(c.status()).toBe(200);
  expect((await body<{ data: PublicShopOrder }>(c)).data.number).toBe(na);
  // The key is the checkout's secret: another phone gets a refusal, never the first buyer's order.
  const other = await placeViaApi(request, { ...data, buyer: { ...data.buyer, phone: newPhone() } });
  expect(other.status()).toBe(409);
  expect((await body<Refusal>(other)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');

  // Through the site: a double tap on the button.
  const uiPhone = newPhone();
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/public/shop/orders')) posts.push(r.postDataJSON().idempotencyKey);
  });
  await fillCheckout(page, uiPhone);
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  // Two taps landing before the screen updates (a slow phone): Playwright's dblclick is too polite — its second
  // click finds the button already disabled — so both submits are sent in the same tick, as such taps arrive.
  await expect(page.getByRole('button', { name: 'تأكيد الطلب' })).toBeEnabled();
  await page.locator('form.co').evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  const mine = await o.ordersFor(uiPhone);
  placed.push(...mine.map((x) => x.number));
  expect(mine).toHaveLength(1);
  expect(new Set(posts).size).toBe(1);
});

test('an order cannot be read with the wrong phone: the site and the API both say not found', async ({ page, request }) => {
  const y30 = await product(request, SLUG.y30);
  const phone = newPhone();
  const res = await placeViaApi(request, orderBody({ productId: y30.id, phone }));
  expect(res.status()).toBe(201);
  const { number } = (await body<{ data: PublicShopOrder }>(res)).data;
  placed.push(number);

  const wrong = phone.replace(/.$/, (d) => String((Number(d) + 1) % 10));
  const api404 = await request.get(`${API}/public/shop/orders/${number}?phone=${wrong}`);
  expect(api404.status()).toBe(404);
  expect((await body<Refusal>(api404)).error.code).toBe('NOT_FOUND');
  const right = await request.get(`${API}/public/shop/orders/${number.toLowerCase()}?phone=%2B20${phone.slice(1)}`);
  expect(right.status()).toBe(200);
  // The answer for a wrong phone gives nothing away.
  expect(await api404.text()).not.toContain('كريم');

  await page.goto('/ar/track');
  await page.getByLabel('رقم الطلب').fill(number);
  await page.getByLabel('رقم الهاتف المحمول').pressSequentially(wrong);
  await page.getByRole('button', { name: 'اعرض طلبي' }).click();
  await expect(page.getByText('لا يوجد طلب بهذا الرقم ورقم الهاتف هذا. راجعهما وحاول مرة أخرى.')).toBeVisible();
  await expect(page.getByText('مدينة نصر')).toHaveCount(0);
});

test('more than 10 of one product: the page stops at 10, and the API refuses it however it is sent', async ({ page, request }) => {
  const y30 = await product(request, SLUG.y30);
  await page.goto(`/ar/p/${SLUG.y30}`);
  const more = page.getByRole('button', { name: 'زيادة الكمية' });
  for (let i = 0; i < 12 && (await more.isEnabled()); i++) await more.click();
  await expect(page.locator('.p-buy output')).toHaveText('10');
  await expect(more).toBeDisabled();
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('10');
  // Adding again does not take the line past 10.
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('10');

  const phone = newPhone();
  const eleven = await placeViaApi(request, orderBody({ productId: y30.id, qty: 11, phone }));
  expect(eleven.status()).toBe(400);
  expect((await body<Refusal>(eleven)).error.code).toBe('VALIDATION_FAILED');
  // Split over two lines it is still 12 of one product.
  const split = await placeViaApi(request, orderBody({ productId: y30.id, phone, lines: [{ productId: y30.id, qty: 6 }, { productId: y30.id, qty: 6 }] }));
  expect(split.status()).toBe(400);
  const refusal = await body<Refusal>(split);
  expect(refusal.error.code).toBe('SHOP_QTY_LIMIT');
  expect(refusal.error.params?.max).toBe(10);
  expect(await (await office(request)).ordersFor(phone)).toHaveLength(0);
});

test('a fourth order while three wait: the buyer is told, shown the way to them, and orders once one is over', async ({ page, request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const phone = newPhone();
  for (const method of ['INSTAPAY', 'COD', 'INSTAPAY'] as const) {
    const res = await placeViaApi(request, orderBody({ productId: y30.id, phone, method }));
    expect(res.status(), await res.text()).toBe(201);
    placed.push((await body<{ data: PublicShopOrder }>(res)).data.number);
  }
  await fillCheckout(page, phone);
  await advancePhone(page, 0);
  await advancePhone(page, 1);
  const place = page.getByRole('button', { name: 'تأكيد الطلب' });
  await place.click();
  const why = page.locator('#co-api-error');
  await expect(why).toContainText('لدى هذا الرقم 3 طلبات لم تكتمل بعد');
  await expect(why.getByRole('link', { name: 'عرض طلباتي' })).toHaveAttribute('href', '/ar/track');
  expect(await o.ordersFor(phone)).toHaveLength(3);
  await o.cancelOpen(placed[0]!);
  await place.click();
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  placed.push(page.url().split('/').at(-1)!);
});

test('a phone that refused two parcels: cash is not offered, never said why, and InstaPay is one press away', async ({ page, request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const phone = newPhone();
  for (const fee of ['NOT_PAID', 'PAID']) {
    const res = await placeViaApi(request, orderBody({ productId: y30.id, phone, method: 'COD' }));
    expect(res.status(), await res.text()).toBe(201);
    const { number } = (await body<{ data: PublicShopOrder }>(res)).data;
    await o.act(number, 'confirm');
    await o.act(number, 'ship');
    await o.act(number, 'returned', { reason: 'e2e', fee });
  }
  await fillCheckout(page, phone);
  await advancePhone(page, 0);
  const pay = (method: 'COD' | 'INSTAPAY') => page.locator(`input[type="radio"][value="${method}"]`);
  await page.locator('label').filter({ has: pay('COD') }).click();
  await advancePhone(page, 1);
  const place = page.getByRole('button', { name: 'تأكيد الطلب' });
  await place.click();
  const why = page.locator('#co-api-error');
  await expect(why).toHaveText('الدفع عند الاستلام غير متاح لهذا الطلب. يُرجى الدفع عبر إنستاباي.');
  await expect(pay('COD')).toBeDisabled();
  await expect(pay('INSTAPAY')).toBeChecked();
  // On a phone they are back at the ways to pay, where it can be changed.
  await advancePhone(page, 1);
  await place.click();
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  placed.push(page.url().split('/').at(-1)!);
  expect((await o.orderByNumber(placed.at(-1)!)).paymentMethod).toBe('INSTAPAY');
});

test('a sold-out product cannot be bought: not from its page, not from an old cart, not from the API', async ({ page, request }) => {
  const bag = await product(request, SLUG.soldOut);
  expect(bag.stockBand).toBe('OUT_OF_STOCK');
  await page.goto(`/ar/p/${SLUG.soldOut}`);
  await expect(page.getByRole('button', { name: 'نفدت' })).toBeDisabled();
  // Nothing on the page offers to buy it: no quantity, no Buy now, no per-order limit.
  await expect(page.getByRole('group', { name: 'الكمية' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'اشترِ الآن' })).toHaveCount(0);
  await expect(page.getByText('حتى 10 قطع من المنتج الواحد في الطلب.')).toHaveCount(0);

  // A cart from before it sold out: checkout will not place it.
  await page.evaluate((id) => localStorage.setItem('sf-cart', JSON.stringify({ state: { lines: [{ productId: id, slug: 'hard-waist-bag', qty: 1 }] }, version: 1 })), bag.id);
  await page.goto('/ar/checkout');
  await expect(page.getByRole('link', { name: 'حقيبة خصر صلبة' }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('.checkout-action button:visible')).toBeDisabled();

  const phone = newPhone();
  const res = await placeViaApi(request, orderBody({ productId: bag.id, phone }));
  expect(res.status()).toBe(400);
  const refusal = await body<Refusal>(res);
  expect(refusal.error.code).toBe('NOT_ENOUGH_STOCK');
  expect(refusal.error.params?.product).toBe('Hard motorcycle bag (waist bag)');
  expect(JSON.stringify(refusal)).not.toMatch(/"available"|remaining/);
  expect(await (await office(request)).ordersFor(phone)).toHaveLength(0);
});

test('a governorate switched off in the CMS cannot be chosen at checkout, and the API refuses it', async ({ page, request }) => {
  const o = await office(request);
  const before = await o.settings();
  const y30 = await product(request, SLUG.y30);
  try {
    await o.putSettings({ ...before, deliveryFees: before.deliveryFees.map((f) => (f.governorate === 'ALX' ? { ...f, enabled: false } : f)) });

    const config = (await body<{ data: { deliveryFees: { governorate: string }[] } }>(await request.get(`${API}/public/shop/config`))).data;
    expect(config.deliveryFees.map((f) => f.governorate)).not.toContain('ALX');

    await page.goto(`/ar/p/${SLUG.y30}`);
    await page.getByRole('button', { name: 'أضف للسلة' }).click();
    await page.getByTestId('cart-link').click();
    await page.getByRole('link', { name: 'متابعة الطلب' }).click();
    await page.locator('#co-governorate').click();
    await expect(page.getByRole('option', { name: 'القاهرة', exact: true })).toBeVisible();
    await expect(page.getByRole('option', { name: 'الإسكندرية', exact: true })).toHaveCount(0);

    const phone = newPhone();
    const res = await placeViaApi(request, orderBody({ productId: y30.id, phone, governorate: 'ALX' }));
    expect(res.status()).toBe(400);
    expect((await body<Refusal>(res)).error.code).toBe('GOVERNORATE_NOT_DELIVERED');
    expect(await o.ordersFor(phone)).toHaveLength(0);
  } finally {
    await o.putSettings(before);
  }
});

test('an InstaPay order with no proof expires 20 minutes after it is placed, and its units go back', async ({ page, request }) => {
  // The Q58 has only a few: the order takes every one left, so nobody else can order it while it holds them.
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await o.stock(q58.id);
  expect(left, 'the Q58 needs stock: npm run db:seed:shop').toBeGreaterThan(0);
  const phone = newPhone();
  const res = await placeViaApi(request, orderBody({ productId: q58.id, qty: Math.min(left, 10), phone }));
  expect(res.status(), await res.text()).toBe(201);
  const order = (await body<{ data: PublicShopOrder }>(res)).data;
  placed.push(order.number);
  // Twenty minutes to pay (owner 2026-12-17), not a day.
  const minutes = (Date.parse(order.holdExpiresAt!) - Date.now()) / 60_000;
  expect(minutes).toBeGreaterThan(19);
  expect(minutes).toBeLessThanOrEqual(20.05);
  const blocked = await placeViaApi(request, orderBody({ productId: q58.id, qty: 1, phone: newPhone() }));
  expect((await body<Refusal>(blocked)).error.code).toBe('NOT_ENOUGH_STOCK');

  // The rider's page counts it down in minutes and seconds, and never says anything is held.
  await page.goto('/ar/track');
  await page.getByLabel('رقم الطلب').fill(order.number);
  await page.getByLabel('رقم الهاتف المحمول').pressSequentially(phone);
  await page.getByRole('button', { name: 'اعرض طلبي' }).click();
  await expect(page.getByRole('timer').first()).toHaveText(/^(19|20):\d\d$/);
  await expect(page.locator('main')).not.toContainText(/محجوز|حجز/);

  // Twenty minutes pass with no proof (the deadline wound back; the API reads it).
  pastDeadline(order.number);
  await page.reload();
  await expect(page.getByTestId('order-status')).toContainText('انتهت المهلة');
  await expect(page.getByTestId('order-status')).toContainText('هل حوّلت المبلغ؟ لا تدفع مرة أخرى');
  await expect(page.locator('.amt')).toHaveCount(0);
  expect((await o.orderByNumber(order.number)).status).toBe('EXPIRED');
  // The units are free again: someone else takes one.
  const again = await placeViaApi(request, orderBody({ productId: q58.id, qty: 1, phone: newPhone() }));
  expect(again.status(), await again.text()).toBe(201);
  placed.push((await body<{ data: PublicShopOrder }>(again)).data.number);
  // The picture is still taken, and the rider is told it is late and not to pay again (2026-12-24).
  await page.locator('#proof-file').setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'أرسل إثبات الدفع' }).click();
  await expect(page.getByTestId('order-status')).toContainText('وصلتنا الصورة بعد انتهاء مهلة الدفع');
  const seen = await o.orderByNumber(order.number);
  // Fewer than it asked for are left, so none are set aside for it.
  expect([seen.status, seen.paidLate, seen.unitsHeld]).toEqual(['PAYMENT_SUBMITTED', true, false]);
});

test('an address the shop does not have answers 404, not 200, in both languages', async ({ page }) => {
  const scriptErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /script tag/i.test(m.text())) scriptErrors.push(m.text());
  });
  for (const path of ['/ar/no-such-page-here', '/en/no-such-page-here', '/ar/a/b/c', `/ar/p/no-such-product-${Date.now()}`, `/en/c/no-such-category-${Date.now()}`]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(404);
    await expect(page.locator('.center-page .big'), path).toHaveText('404');
  }
  // Outside a language: sent to /en first (the default since 2026-12-28), then the same 404.
  const res = await page.goto('/no-such-page-here');
  expect(page.url()).toMatch(/\/en\/no-such-page-here$/);
  expect(res?.status()).toBe(404);
  expect(scriptErrors).toEqual([]);
});
