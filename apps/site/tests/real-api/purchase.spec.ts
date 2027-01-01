import { advancePhone } from '../checkout-steps';
import { expect, test, type Page } from '@playwright/test';
import { API, body, office, PNG, product, SLUG } from './support';

/**
 * A rider buys on the real site against the real API, the way a person does —
 * tapping through from the home page, never jumping to a URL past it — and a
 * partner settles the order in the office API (BUSINESS_LOGIC §24).
 * SHOTS=<dir> saves a screenshot of each step.
 */

async function shot(page: Page, name: string, project: string) {
  if (!process.env.SHOTS) return;
  // Keep the sticky shop header above the form in full-page captures.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: `${process.env.SHOTS}/real-${project}-${name}.png`, fullPage: true, caret: 'initial' });
}

/** Home → Y30 → add → cart → checkout, filled in for `phone`. Leaves the page on checkout. */
async function toCheckout(page: Page, phone: string, project: string, prefix: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/ar');
  await expect(page).toHaveURL(/\/ar$/);
  await shot(page, `${prefix}-1-home`, project);
  await page.getByRole('link', { name: 'سماعة Y30', exact: true }).first().click();
  await expect(page).toHaveURL(/\/ar\/p\/y30-headset$/);
  await expect(page.locator('.p-price .money')).toContainText('1,500.00');
  await shot(page, `${prefix}-2-product`, project);
  await page.getByRole('button', { name: 'أضف للسلة' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.getByTestId('cart-link').click();
  await expect(page).toHaveURL(/\/ar\/cart$/);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await shot(page, `${prefix}-3-cart`, project);
  await page.getByRole('link', { name: 'متابعة الطلب' }).click();
  await expect(page).toHaveURL(/\/ar\/checkout$/);
  await page.getByLabel('الاسم بالكامل').fill('كريم سمير');
  await page.getByLabel('رقم الهاتف المحمول').pressSequentially(phone);
  await page.getByRole('combobox', { name: 'المحافظة' }).click();
  await page.getByRole('option', { name: 'القاهرة', exact: true }).click();
  await page.getByLabel('المدينة / المنطقة').fill('مدينة نصر');
  await page.getByLabel('العنوان بالتفصيل').fill('12 شارع عباس العقاد، عمارة 4، الدور 3');
  // Cairo's seeded fee is 75; nothing is free below the (unset) threshold.
  await expect(page.locator('.sum .tot .money').filter({ visible: true })).toContainText('1,575.00');
}

// Check the partner's actual inbox, including the id the bell uses to open the order.
async function orderAlerts(o: Awaited<ReturnType<typeof office>>, id: string) {
  const alerts = await o.get<{ eventType: string; payloadJson: { shopOrderId?: string } | null }[]>('/notifications');
  return alerts.filter((alert) => alert.payloadJson?.shopOrderId === id).map((alert) => alert.eventType).sort();
}

const placed: string[] = [];
test.afterEach(async ({ request }) => {
  const o = await office(request);
  for (const n of placed.splice(0)) await o.cancelOpen(n);
});

test('InstaPay: a rider orders, sends the transfer screenshot, and the office takes the money', async ({ page, request }, info) => {
  const p = info.project.name;
  const phone = `010${String(Date.now()).slice(-8)}`;
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const shelfBefore = await o.stock(y30.id);

  await toCheckout(page, phone, p, 'instapay');
  await advancePhone(page, 0);
  await expect(page.getByRole('radio', { name: /إنستاباي/ })).toBeChecked();
  await shot(page, 'instapay-4-checkout', p);
  await advancePhone(page, 1);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();

  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  const number = decodeURIComponent(page.url().split('/').pop()!);
  placed.push(number);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('حوّل عبر إنستاباي');
  await expect(page.locator('.amt .money')).toContainText('1,575.00');
  await expect(page.getByText(number).filter({ visible: true }).first()).toBeVisible();
  expect((await o.orderByNumber(number)).status).toBe('AWAITING_PAYMENT');
  await shot(page, 'instapay-5-pay', p);

  await page.locator('#proof-file').setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'أرسل إثبات الدفع' }).click();
  await expect(page.getByTestId('order-status')).toContainText('قيد مراجعة التحويل');
  await shot(page, 'instapay-6-proof-sent', p);

  const submitted = await o.orderByNumber(number);
  expect(submitted.status).toBe('PAYMENT_SUBMITTED');
  expect(submitted.proofs).toHaveLength(1);
  expect(await orderAlerts(o, submitted.id)).toEqual(['SHOP_ORDER_PLACED', 'SHOP_PAYMENT_PROOF_SENT']);
  // A hold takes nothing off the shelf; only the sale does.
  expect(await o.stock(y30.id)).toBe(shelfBefore);

  // The partner checked the bank: payment received.
  const { order: paid } = await o.act(number, 'payment-received');
  expect(paid.status).toBe('PAID');
  expect(paid.saleOrderId).toBeTruthy();
  const sale = await o.get<{ status: string; total: string; outstanding: string; paymentAllocations: { amount: string; payment: { method: string } }[] }>(`/sales/orders/${paid.saleOrderId}`);
  expect(Number(sale.total)).toBe(1500);
  expect(Number(sale.outstanding)).toBe(0);
  expect(sale.status).toBe('PAID');
  expect(sale.paymentAllocations.map((a) => [a.payment.method, Number(a.amount)])).toEqual([['INSTAPAY', 1500]]);
  // The fee is other income beside the sale: goods + fee = what the buyer sent.
  const fee = await o.get<{ amount: string; reason: string; direction: string }[]>(`/ledger?category=delivery_fee&limit=100`);
  expect(fee.filter((r) => r.reason.includes(number)).map((r) => [r.direction, Number(r.amount)])).toEqual([['INFLOW', 75]]);
  expect(await o.stock(y30.id)).toBe(shelfBefore - 1);

  // The rider's page, opened again, says so.
  await page.reload();
  await expect(page.getByTestId('order-status')).toContainText('تم الدفع، قيد التجهيز');
  await shot(page, 'instapay-7-paid', p);
});

test('Cash on delivery: the buyer confirms from our WhatsApp link, on another device, with the address corrected', async ({ page, browser, request }, info) => {
  const p = info.project.name;
  const phone = `010${String(Date.now()).slice(-8)}`;
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const shelfBefore = await o.stock(y30.id);

  await toCheckout(page, phone, p, 'link');
  await advancePhone(page, 0);
  await page.getByRole('radio', { name: /الدفع عند الاستلام/ }).check();
  await advancePhone(page, 1);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  const number = decodeURIComponent(page.url().split('/').pop()!);
  placed.push(number);

  const before = await o.orderByNumber(number);
  await o.act(number, 'confirm-asked');
  expect((await o.orderByNumber(number)).confirmAskedAt).toBeTruthy();
  const other = await browser.newContext({ locale: 'ar-EG', viewport: page.viewportSize() });
  const buyer = await other.newPage();
  await buyer.goto(await o.confirmLink(number));
  // WhatsApp's preview opens it too: nothing is confirmed by looking.
  await expect(buyer.getByTestId('confirm-order')).toBeVisible();
  expect((await o.orderByNumber(number)).status).toBe('AWAITING_CONFIRMATION');
  await buyer.getByRole('button', { name: 'تعديل العنوان' }).click();
  await buyer.getByLabel(/العنوان بالتفصيل/).fill('٧ شارع مكرم عبيد، الدور الثاني');
  await buyer.getByTestId('confirm-order').click();
  await expect(buyer.getByTestId('confirm-done')).toBeVisible();
  await other.close();

  const after = await o.orderByNumber(number);
  expect([after.status, after.addressLine, after.totalEgp]).toEqual(['CONFIRMED', '٧ شارع مكرم عبيد، الدور الثاني', before.totalEgp]);
  expect(after.deliveryPin ?? null).toBeNull();
  expect((await orderAlerts(o, after.id)).sort()).toEqual(['SHOP_ORDER_CONFIRMED_BY_BUYER', 'SHOP_ORDER_PLACED']);
  expect(await o.stock(y30.id)).toBe(shelfBefore - 1);
  // The office pressing Confirm now is refused: there is one sale.
  const again = await request.post(`${API}/shop/orders/${after.id}/confirm`, { headers: o.headers, data: { version: after.version } });
  expect(again.status()).toBeGreaterThanOrEqual(400);
  expect(await o.stock(y30.id)).toBe(shelfBefore - 1);
  await o.giveBack(number);
  expect(await o.stock(y30.id)).toBe(shelfBefore);
});

test('Cash on delivery: placed, confirmed by phone, shipped, delivered — cash equals the goods, the fee is other income', async ({ page, request }, info) => {
  const p = info.project.name;
  const phone = `011${String(Date.now()).slice(-8)}`;
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const shelfBefore = await o.stock(y30.id);

  await toCheckout(page, phone, p, 'cod');
  await advancePhone(page, 0);
  await page.getByRole('radio', { name: /الدفع عند الاستلام/ }).check();
  await shot(page, 'cod-4-checkout', p);
  await advancePhone(page, 1);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(page).toHaveURL(/\/ar\/order\/SF-\d{7}$/);
  const number = decodeURIComponent(page.url().split('/').pop()!);
  placed.push(number);
  await expect(page.getByTestId('order-status')).toContainText('في انتظار تأكيدك');
  await shot(page, 'cod-5-placed', p);

  const { order: confirmed } = await o.act(number, 'confirm');
  expect(confirmed.status).toBe('CONFIRMED');
  expect(await orderAlerts(o, confirmed.id)).toEqual(['SHOP_ORDER_PLACED']);
  const unpaid = await o.get<{ total: string; outstanding: string }>(`/sales/orders/${confirmed.saleOrderId}`);
  expect([Number(unpaid.total), Number(unpaid.outstanding)]).toEqual([1500, 1500]);
  expect(await o.stock(y30.id)).toBe(shelfBefore - 1);

  expect((await o.act(number, 'ship')).order.status).toBe('SHIPPED');
  const { order: delivered } = await o.act(number, 'deliver');
  expect(delivered.status).toBe('DELIVERED');

  const sale = await o.get<{ status: string; outstanding: string; paymentAllocations: { amount: string; payment: { method: string } }[] }>(`/sales/orders/${confirmed.saleOrderId}`);
  expect(sale.status).toBe('PAID');
  expect(Number(sale.outstanding)).toBe(0);
  expect(sale.paymentAllocations.map((a) => [a.payment.method, Number(a.amount)])).toEqual([['CASH', 1500]]);
  const fee = await o.get<{ amount: string; reason: string; direction: string }[]>(`/ledger?category=delivery_fee&limit=100`);
  expect(fee.filter((r) => r.reason.includes(number)).map((r) => [r.direction, Number(r.amount)])).toEqual([['INFLOW', 75]]);

  // Delivering twice records nothing more.
  const again = await request.post(`${process.env.API_BASE}/shop/orders/${delivered.id}/deliver`, { headers: o.headers, data: { version: delivered.version } });
  expect(again.status()).toBe(400);
  expect((await body<{ error: { code: string } }>(again)).error.code).toBe('SHOP_ORDER_WRONG_STATUS');

  await page.reload();
  await expect(page.getByTestId('order-status')).toContainText('تم التوصيل');
  await shot(page, 'cod-6-delivered', p);
});
