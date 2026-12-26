import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { API, body, newPhone, office, orderBody, pastDeadline, placeViaApi, PNG, product, SLUG } from './support';

/**
 * Everything that can happen at the same moment (owner 2026-12-23): buyers
 * after the last piece, two partners on one order, the clock against a late
 * picture, the counter against the shop. Whatever the timing, stock is never
 * sold twice, money is recorded once, and nobody is answered with a 500.
 */

type Office = Awaited<ReturnType<typeof office>>;
type Order = Awaited<ReturnType<Office['orderByNumber']>>;

const open: string[] = [];
test.afterEach(async ({ request }) => {
  const o = await office(request);
  for (const n of open.splice(0)) await o.giveBack(n);
});

const code = async (r: APIResponse) => (await body<{ error?: { code?: string } }>(r)).error?.code;

async function place(request: APIRequestContext, over: Partial<Parameters<typeof orderBody>[0]> & { productId: string; email?: string; locale?: string }) {
  const data = { ...orderBody({ phone: newPhone(), ...over }), ...(over.locale && { locale: over.locale }) };
  if (over.email) Object.assign(data.buyer, { email: over.email });
  const res = await placeViaApi(request, data);
  if (res.status() < 300) {
    const number = (await body<{ data: { number: string } }>(res)).data.number;
    open.push(number);
    return { res, number, phone: data.buyer.phone };
  }
  return { res, number: null, phone: data.buyer.phone };
}

const proof = (request: APIRequestContext, number: string, phone: string) =>
  request.post(`${API}/public/shop/orders/${number}/payment-proof`, {
    multipart: { phone, file: { name: 'transfer.png', mimeType: 'image/png', buffer: PNG } },
  });

/** Pressed on a page opened at `at`: what a second partner, or a second tap, sends. */
const press = (request: APIRequestContext, o: Office, at: Order, action: string, extra: Record<string, unknown> = {}) =>
  request.post(`${API}/shop/orders/${at.id}/${action}`, { headers: o.headers, data: { version: at.version, ...extra } });

const wins = (rs: APIResponse[]) => rs.filter((r) => r.status() < 300).length;

/** One won; the others were refused in words, never by a crash. */
async function onlyOneWon(rs: APIResponse[], refusals: RegExp) {
  expect(wins(rs), (await Promise.all(rs.map(async (r) => `${r.status()} ${await r.text()}`))).join('\n').slice(0, 1500)).toBe(1);
  for (const r of rs) {
    if (r.status() < 300) continue;
    expect(r.status()).toBeLessThan(500);
    expect(await code(r)).toMatch(refusals);
  }
}

async function available(o: Office, productId: string) {
  const rows = await o.get<{ productId: string; availableStock: number }[]>(`/inventory?productId=${productId}`);
  return Number(rows.find((r) => r.productId === productId)!.availableStock);
}

const feeRows = async (o: Office, number: string) =>
  (await o.get<{ amount: string; reason: string; direction: string }[]>('/ledger?category=other_income&limit=100'))
    .filter((r) => r.reason.includes(number))
    .map((r) => `${r.direction} ${Number(r.amount)}`)
    .sort();

const saleOf = (o: Office, id: string) =>
  o.get<{ status: string; total: string; outstanding: string; customerId: string; paymentAllocations: { amount: string }[] }>(`/sales/orders/${id}`);

test('fifteen buyers at the same moment for the last pieces: exactly that many are sold', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  for (let round = 0; round < 3; round++) {
    const left = await available(o, q58.id);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(15);
    const all = await Promise.all(Array.from({ length: 15 }, (_, i) => place(request, { productId: q58.id, method: i % 2 ? 'COD' : 'INSTAPAY' })));
    expect(all.filter((x) => x.number)).toHaveLength(left);
    for (const x of all.filter((y) => !y.number)) {
      expect(x.res.status()).toBeLessThan(500);
      expect(await code(x.res)).toMatch(/NOT_ENOUGH_STOCK|STOCK_TAKEN_MEANWHILE/);
    }
    expect(await available(o, q58.id)).toBe(0);
    for (const n of open.splice(0)) await o.cancelOpen(n);
    expect(await available(o, q58.id)).toBe(left);
  }
});

test('two buyers who each want more than half: one gets all of theirs, the other nothing', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const want = Math.floor(left / 2) + 1;
  const both = await Promise.all([1, 2].map(() => place(request, { productId: q58.id, qty: want })));
  await onlyOneWon(both.map((b) => b.res), /NOT_ENOUGH_STOCK|STOCK_TAKEN_MEANWHILE/);
  expect(await available(o, q58.id)).toBe(left - want);
});

test('carts holding the same products in opposite order never block each other', async ({ request }) => {
  const [a, b] = await Promise.all([product(request, SLUG.y30), product(request, SLUG.screws)]);
  const all = await Promise.all(
    Array.from({ length: 12 }, (_, i) => {
      const lines = [{ productId: a.id, qty: 1 }, { productId: b.id, qty: 1 }];
      return place(request, { productId: a.id, lines: i % 2 ? lines : lines.reverse() });
    }),
  );
  expect(all.map((x) => x.res.status())).toEqual(Array(12).fill(201));
});

test('a cancelled order frees its pieces once, however many partners cancel it', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const { number } = await place(request, { productId: q58.id, qty: left });
  const at = await o.orderByNumber(number!);
  const tries = await Promise.all([1, 2, 3].map(() => press(request, o, at, 'cancel', { reason: 'changed their mind' })));
  await onlyOneWon(tries, /STALE_VERSION|ORDER_/);
  expect(await available(o, q58.id)).toBe(left);
});

test('two partners press Payment received at once: one sale, the money and the fee once', async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  const shelf = await o.stock(screws.id);
  const { number, phone } = await place(request, { productId: screws.id });
  expect((await proof(request, number!, phone)).status()).toBeLessThan(300);
  const at = await o.orderByNumber(number!);
  await onlyOneWon(await Promise.all([1, 2, 3].map(() => press(request, o, at, 'payment-received'))), /STALE_VERSION|ORDER_/);
  const paid = await o.orderByNumber(number!);
  const sale = await saleOf(o, paid.saleOrderId!);
  expect(Number(sale.outstanding)).toBe(0);
  expect(sale.paymentAllocations.map((x) => Number(x.amount))).toEqual([Number(sale.total)]);
  expect(await feeRows(o, number!)).toEqual([`INFLOW ${Number(paid.deliveryFeeEgp)}`]);
  expect(await o.stock(screws.id)).toBe(shelf - 1);
});

test('one partner approves while another cancels: one of them happens, whole', async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  for (let round = 0; round < 4; round++) {
    const shelf = await o.stock(screws.id);
    const { number, phone } = await place(request, { productId: screws.id });
    await proof(request, number!, phone);
    const at = await o.orderByNumber(number!);
    const tries = [
      () => press(request, o, at, 'payment-received'),
      () => press(request, o, at, 'cancel', { reason: 'no answer', moneyArrived: false }),
      () => press(request, o, at, 'payment-not-found', { reason: 'not in the bank' }),
    ];
    await onlyOneWon(await Promise.all((round % 2 ? tries : tries.reverse()).map((t) => t())), /STALE_VERSION|ORDER_|REFUND_REQUIRED/);
    const after = await o.orderByNumber(number!);
    expect(['PAID', 'CANCELLED', 'AWAITING_PAYMENT']).toContain(after.status);
    const sold = after.status === 'PAID';
    expect(Boolean(after.saleOrderId)).toBe(sold);
    expect(await o.stock(screws.id)).toBe(sold ? shelf - 1 : shelf);
    expect(await feeRows(o, number!)).toHaveLength(sold ? 1 : 0);
  }
});

test('Delivered pressed twice on a cash order takes the cash once', async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  const { number } = await place(request, { productId: screws.id, method: 'COD', qty: 2 });
  await o.act(number!, 'confirm');
  await o.act(number!, 'ship');
  const at = await o.orderByNumber(number!);
  await onlyOneWon(await Promise.all([1, 2, 3].map(() => press(request, o, at, 'deliver'))), /STALE_VERSION|ORDER_|SHOP_SALE/);
  const sale = await saleOf(o, at.saleOrderId!);
  expect(Number(sale.outstanding)).toBe(0);
  expect(sale.paymentAllocations.map((x) => Number(x.amount))).toEqual([Number(sale.total)]);
  expect(await feeRows(o, number!)).toHaveLength(1);
});

test('refused at the door while another partner marks it delivered: goods back or cash in, never both', async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  for (let round = 0; round < 3; round++) {
    const shelf = await o.stock(screws.id);
    const { number } = await place(request, { productId: screws.id, method: 'COD' });
    await o.act(number!, 'confirm');
    await o.act(number!, 'ship');
    const at = await o.orderByNumber(number!);
    await onlyOneWon(await Promise.all([press(request, o, at, 'deliver'), press(request, o, at, 'returned', { reason: 'refused', fee: 'NOT_PAID' })]), /STALE_VERSION|ORDER_/);
    const after = await o.orderByNumber(number!);
    const delivered = after.status === 'DELIVERED';
    expect(await o.stock(screws.id)).toBe(delivered ? shelf - 1 : shelf);
    expect(await feeRows(o, number!)).toHaveLength(delivered ? 1 : 0);
    expect(Number((await saleOf(o, at.saleOrderId!)).outstanding)).toBe(0);
  }
});

test('a paid order cancelled twice at once is refunded once: stock whole, fee handed back', async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  const shelf = await o.stock(screws.id);
  const { number, phone } = await place(request, { productId: screws.id, qty: 2 });
  await proof(request, number!, phone);
  await o.act(number!, 'payment-received');
  const at = await o.orderByNumber(number!);
  expect(await code(await press(request, o, at, 'cancel', { reason: 'no refund said' }))).toBe('REFUND_REQUIRED');
  await onlyOneWon(await Promise.all([1, 2, 3].map(() => press(request, o, at, 'cancel', { reason: 'buyer asked', refunded: true }))), /STALE_VERSION|ORDER_/);
  expect((await o.orderByNumber(number!)).status).toBe('CANCELLED');
  expect(await o.stock(screws.id)).toBe(shelf);
  expect(await feeRows(o, number!)).toEqual([`INFLOW ${Number(at.deliveryFeeEgp)}`, `OUTFLOW ${Number(at.deliveryFeeEgp)}`]);
});

test("one buyer's two orders approved at once make one customer", async ({ request }) => {
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  const phone = newPhone();
  const two = await Promise.all([1, 2].map(() => place(request, { productId: screws.id, phone, method: 'COD' })));
  const at = await Promise.all(two.map((x) => o.orderByNumber(x.number!)));
  const done = await Promise.all(at.map((x) => press(request, o, x, 'confirm')));
  expect(done.map((r) => r.status())).toEqual([200, 200]);
  const sales = await Promise.all(at.map(async (x) => saleOf(o, (await o.orderByNumber(x.number)).saleOrderId!)));
  expect(sales[0].customerId).toBe(sales[1].customerId);
});

test('the counter and the shop sell the last pieces at once: never more than there are', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const customer = (await body<{ data: { id: string } }>(
    await request.post(`${API}/customers`, { headers: o.headers, data: { type: 'B2C', displayName: `Counter ${Date.now()}`, phone: newPhone() } }),
  )).data;
  const counter = () =>
    request.post(`${API}/sales/orders`, {
      headers: o.headers,
      data: { customerId: customer.id, channel: 'B2C', currency: 'EGP', confirm: true, items: [{ productId: q58.id, quantity: left, unitPrice: 2000 }] },
    });
  const [shop, sale] = await Promise.all([place(request, { productId: q58.id, qty: left }), counter()]);
  await onlyOneWon([shop.res, sale], /STOCK/);
  expect(await available(o, q58.id)).toBe(0);
  if (sale.status() < 300) {
    const id = (await body<{ data: { id: string } }>(sale)).data.id;
    expect((await request.post(`${API}/sales/orders/${id}/cancel`, { headers: o.headers, data: {} })).status()).toBeLessThan(300);
  } else for (const n of open.splice(0)) await o.cancelOpen(n);
  expect(await available(o, q58.id)).toBe(left);
});

test('the picture sent twice at once is one picture', async ({ request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const { number, phone } = await place(request, { productId: y30.id });
  await onlyOneWon(await Promise.all([1, 2, 3].map(() => proof(request, number!, phone))), /ORDER_NOT_AWAITING_PAYMENT/);
  expect((await o.orderByNumber(number!)).proofs).toHaveLength(1);
});

test('a picture arriving as the time runs out: kept once as a late payment, and the pieces go to one buyer only', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const { number, phone } = await place(request, { productId: q58.id, qty: left });
  pastDeadline(number!);
  const sweep = () => request.get(`${API}/jobs/sweep-holds`, { headers: { Authorization: 'Bearer local-cron-secret' } });
  const [late, late2, swept, next] = await Promise.all([proof(request, number!, phone), proof(request, number!, phone), sweep(), place(request, { productId: q58.id, qty: left })]);
  expect(swept.status()).toBe(200);
  await onlyOneWon([late, late2], /ORDER_NOT_AWAITING_PAYMENT/);
  const at = await o.orderByNumber(number!);
  expect([at.status, at.paidLate, at.proofs.length]).toEqual(['PAYMENT_SUBMITTED', true, 1]);
  expect(at.history.map((h) => h.status)).toEqual(['AWAITING_PAYMENT', 'EXPIRED', 'PAYMENT_SUBMITTED']);
  // Set aside for it again, or sold to the next buyer: never both, never neither.
  expect(next.res.status() < 300, await next.res.text()).toBe(!at.unitsHeld);
  if (at.unitsHeld) expect(await code(next.res)).toMatch(/NOT_ENOUGH_STOCK/);
  expect(await available(o, q58.id)).toBe(0);
});

test('a late picture whose pieces were sold: kept, and "Payment received" says to send the money back', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const { number, phone } = await place(request, { productId: q58.id, qty: left });
  pastDeadline(number!);
  expect((await place(request, { productId: q58.id, qty: left })).res.status()).toBe(201);
  expect((await proof(request, number!, phone)).status()).toBe(200);
  const at = await o.orderByNumber(number!);
  expect([at.status, at.paidLate, at.unitsHeld]).toEqual(['PAYMENT_SUBMITTED', true, false]);
  expect(await code(await press(request, o, at, 'payment-received'))).toBe('SHOP_PAID_LATE_NO_STOCK');
  // Not found: expired again, not twenty more minutes.
  expect((await o.act(number!, 'payment-not-found', { reason: 'Nothing arrived' })).order.status).toBe('EXPIRED');
});

test('cancelling with a picture sent: the partner answers for the money, and the buyer is told on the page', async ({ request, page }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const { number, phone } = await place(request, { productId: y30.id });
  await proof(request, number!, phone);
  const at = await o.orderByNumber(number!);
  expect(await code(await press(request, o, at, 'cancel', { reason: 'Sold out' }))).toBe('SHOP_MONEY_ANSWER_REQUIRED');
  expect(await code(await press(request, o, at, 'cancel', { reason: 'Sold out', moneyArrived: true }))).toBe('REFUND_REQUIRED');
  await o.act(number!, 'cancel', { reason: 'Sold out', moneyArrived: false });
  await page.goto('/en/track');
  await page.locator('#lk-number').fill(number!);
  await page.locator('#lk-phone').pressSequentially(phone);
  await page.getByRole('button', { name: 'Show my order' }).click();
  await expect(page.getByTestId('order-status')).toContainText('If you already transferred, send us the order number on WhatsApp');
  await expect(page.getByTestId('order-status')).not.toContainText('Nothing more is needed');
});

test('a picture eight days late is refused, and says who to write to', async ({ request, page }) => {
  const y30 = await product(request, SLUG.y30);
  const { number, phone } = await place(request, { productId: y30.id });
  pastDeadline(number!, 8 * 24 * 60);
  expect(await code(await proof(request, number!, phone))).toBe('SHOP_ORDER_EXPIRED');
  await page.goto('/en/track');
  await page.locator('#lk-number').fill(number!);
  await page.locator('#lk-phone').pressSequentially(phone);
  await page.getByRole('button', { name: 'Show my order' }).click();
  await expect(page.getByTestId('order-status')).toContainText('send us the order number on WhatsApp');
  await expect(page.locator('#proof-file')).toHaveCount(0);
});

test('a picture sent in time keeps the pieces past the 20 minutes, until a partner decides', async ({ request }) => {
  const q58 = await product(request, SLUG.q58);
  const o = await office(request);
  const left = await available(o, q58.id);
  const { number, phone } = await place(request, { productId: q58.id, qty: left });
  await proof(request, number!, phone);
  await request.get(`${API}/jobs/sweep-holds`, { headers: { Authorization: 'Bearer local-cron-secret' } });
  expect((await o.orderByNumber(number!)).status).toBe('PAYMENT_SUBMITTED');
  expect(await code((await place(request, { productId: q58.id })).res)).toMatch(/NOT_ENOUGH_STOCK/);
});

test('nobody but a partner opens the payment picture', async ({ request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const { number, phone } = await place(request, { productId: y30.id });
  await proof(request, number!, phone);
  const at = await o.orderByNumber(number!);
  const url = `${API}/shop/orders/${at.id}/proofs/${at.proofs[0].id}`;
  const seen = await request.get(url, { headers: o.headers });
  expect(seen.status()).toBe(200);
  expect((await seen.body()).equals(PNG)).toBe(true);
  expect((await request.get(url)).status()).toBe(401);
  for (const email of ['investor@motoparts.com', 'shop.owner@example.com']) {
    const login = await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } });
    const token = login.ok() ? (await body<{ data: { accessToken: string } }>(login)).data.accessToken : 'none';
    expect([401, 403]).toContain((await request.get(url, { headers: { Authorization: `Bearer ${token}` } })).status());
  }
  // Another order's picture is not reached through this one.
  const other = await place(request, { productId: y30.id });
  const otherId = (await o.orderByNumber(other.number!)).id;
  expect((await request.get(`${API}/shop/orders/${otherId}/proofs/${at.proofs[0].id}`, { headers: o.headers })).status()).toBe(404);
});

// ── The emails, read from the fake inbox (fake-inbox.cjs) ────────────────

interface Mail { from: string; to: string[]; subject: string; text: string; html: string }
const inbox = (to: string): Mail[] =>
  readFileSync(process.env.FAKE_INBOX!, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Mail).filter((m) => m.to[0] === to);

for (const locale of ['ar', 'en'] as const) {
  test(`every step sends one email in the order's language (${locale})`, async ({ request }) => {
    test.skip(!process.env.FAKE_INBOX, 'needs the fake inbox');
    const screws = await product(request, SLUG.screws);
    const o = await office(request);
    const words = {
      ar: { pay: 'في انتظار الدفع', got: 'استلمنا صورة التحويل', paid: 'وصلنا المبلغ', ship: 'تم شحن', done: 'تم توصيل', cod: 'استلمنا طلبك', ok: 'تم تأكيد', back: 'عاد إلينا', cancel: 'إلغاء' },
      en: { pay: 'awaiting payment', got: 'payment proof', paid: 'Payment received', ship: 'has shipped', done: 'was delivered', cod: 'We received your order', ok: 'is confirmed', back: 'returned|came back', cancel: 'cancel' },
    }[locale];
    const check = async (email: string, number: string, subjects: string[]) => {
      await expect.poll(() => inbox(email).length).toBe(subjects.length);
      const mails = inbox(email);
      subjects.forEach((s, i) => expect(mails[i].subject).toMatch(new RegExp(s, 'i')));
      for (const m of mails) {
        expect(m.subject).toContain(number);
        expect(m.html).toContain(locale === 'ar' ? 'dir="rtl"' : 'dir="ltr"');
        expect(m.text).toContain(number);
        expect(m.html + m.text).not.toMatch(/undefined|\bnull\b|NaN|\[object/);
      }
      return mails;
    };

    const a = `instapay-${locale}-${Date.now()}@example.test`;
    const one = await place(request, { productId: screws.id, email: a, locale });
    await proof(request, one.number!, one.phone);
    await o.act(one.number!, 'payment-not-found', { reason: 'REASON-7' });
    await proof(request, one.number!, one.phone);
    for (const step of ['payment-received', 'ship', 'deliver']) await o.act(one.number!, step);
    const mails = await check(a, one.number!, [words.pay, words.got, words.pay, words.got, words.paid, words.ship, words.done]);
    expect(mails[2].text).toContain('REASON-7');

    const b = `cod-${locale}-${Date.now()}@example.test`;
    const two = await place(request, { productId: screws.id, method: 'COD', email: b, locale });
    for (const step of ['confirm', 'ship']) await o.act(two.number!, step);
    await o.act(two.number!, 'returned', { reason: 'refused', fee: 'NOT_PAID' });
    await check(b, two.number!, [words.cod, words.ok, words.ship, words.back]);

    const c = `cancel-${locale}-${Date.now()}@example.test`;
    const three = await place(request, { productId: screws.id, method: 'COD', email: c, locale });
    await o.act(three.number!, 'cancel', { reason: 'REASON-9' });
    const last = await check(c, three.number!, [words.cod, words.cancel]);
    expect(last[1].text).toContain('REASON-9');
    expect(last[1].text).not.toMatch(/InstaPay|إنستاباي/);

    // Cancelled with a transfer in it: told what happened to the money (2026-12-24).
    const d = `sent-back-${locale}-${Date.now()}@example.test`;
    const four = await place(request, { productId: screws.id, email: d, locale });
    await proof(request, four.number!, four.phone);
    await o.act(four.number!, 'cancel', { reason: 'REASON-11', moneyArrived: true, refunded: true });
    const back = await check(d, four.number!, [words.pay, words.got, words.cancel]);
    expect(back[2].text).toMatch(locale === 'ar' ? /أعدنا إليك المبلغ/ : /sent the money you transferred back to you/);
    expect(back[2].text + back[2].html).not.toContain('[money');
  });
}

test('an email that is refused or cannot be sent never stops the order', async ({ request }) => {
  test.skip(!process.env.FAKE_INBOX, 'needs the fake inbox');
  const screws = await product(request, SLUG.screws);
  const o = await office(request);
  for (const who of ['refused', 'down']) {
    const x = await place(request, { productId: screws.id, method: 'COD', email: `${who}-${Date.now()}@example.test` });
    expect(x.res.status()).toBe(201);
    const done = await o.act(x.number!, 'confirm');
    expect(done.order.status).toBe('CONFIRMED');
    expect(done.emailSent).toBe(false);
    await o.act(x.number!, 'cancel', { reason: 'test' });
  }
});

test('every active partner is told of a new order, once each', async ({ request }) => {
  const y30 = await product(request, SLUG.y30);
  const o = await office(request);
  const { number } = await place(request, { productId: y30.id });
  const id = (await o.orderByNumber(number!)).id;
  for (const who of ['abdallah', 'shady', 'fares']) {
    const login = await request.post(`${API}/auth/login`, { data: { email: `${who}@motoparts.com`, password: 'password123' } });
    const token = (await body<{ data: { accessToken: string } }>(login)).data.accessToken;
    const rows = (await body<{ data: { eventType: string; payloadJson: { shopOrderId?: string } | null }[] }>(
      await request.get(`${API}/notifications`, { headers: { Authorization: `Bearer ${token}` } }),
    )).data;
    expect(rows.filter((r) => r.payloadJson?.shopOrderId === id).map((r) => r.eventType)).toEqual(['SHOP_ORDER_PLACED']);
  }
});
