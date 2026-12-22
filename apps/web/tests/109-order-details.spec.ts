/**
 * The order pop-up, money first (owner's pick 2026-12-22): total, paid and
 * still owed on top, items beside what happened, one main button, the rest
 * under More. Reached by clicking the order in Sales, as a person does.
 */
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiCtx, stockedProduct } from './support/fixtures';
import { login, messages, openNav, showAllSales, type Locale } from './support/ui';

const en = messages('en');

async function open(page: Page, orderNo: string, locale: Locale = 'en') {
  const m = messages(locale);
  await openNav(page, m.nav.sales);
  await showAllSales(page, locale);
  await page.getByPlaceholder(m.sales.search).fill(orderNo);
  await page.locator(`[data-testid="sale-row"][data-order-no="${orderNo}"]`).filter({ visible: true }).first().click();
  const dialog = page.getByTestId('order-details');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('order-history')).toBeVisible();
  return dialog;
}

async function setup(request: APIRequestContext, label: string) {
  const { headers, mk } = await apiCtx(request);
  const s = `${label} ${Date.now()}`;
  const { product } = await stockedProduct(request, headers, mk, `${s} Helmet`, 20);
  const shop = await mk('customers', { displayName: `${s} Shop`, type: 'B2B' });
  const sell = (over: object = {}) =>
    mk('sales/orders', {
      customerId: shop.id, channel: 'B2B', currency: 'EGP', confirm: true,
      items: [{ productId: product.id, quantity: 4, unitPrice: 1000 }],
      ...over,
    });
  const read = async (id: string) => (await (await request.get(`${API}/sales/orders/${id}`, { headers })).json()).data;
  const history = async (id: string) =>
    (await (await request.get(`${API}/sales/orders/${id}/history`, { headers })).json()).data as {
      events: { kind: string; owes: string }[]; owes: string; replayedOwes: string;
    };
  return { headers, mk, product, shop, sell, read, history };
}

test.describe('Order details, money first (§4)', () => {
  test('TC-OD-01: paid, returned and cut: the three figures are the server\'s, and a payment taken from here moves them at once', async ({ page, request }) => {
    const { mk, product, shop, sell, read } = await setup(request, 'OD01');
    const order = await sell();
    // A reversed payment counts for nothing.
    const bounced = await mk('payments', { customerId: shop.id, amount: 700, currency: 'EGP', orderId: order.id });
    await mk(`payments/${bounced.id}/reverse`, { reason: 'bounced' });
    await mk('payments', { customerId: shop.id, amount: 500, currency: 'EGP', orderId: order.id });
    const item = (await read(order.id)).items[0];
    await mk('returns', { saleOrderId: order.id, reason: 'one back', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 1 }] });

    await login(page);
    const dialog = await open(page, order.orderNo);
    await expect(dialog.getByTestId('order-worth')).toContainText('3,000.00');
    await expect(dialog.getByTestId('order-paid')).toContainText('500.00');
    await expect(dialog.getByTestId('order-paid')).not.toContainText('1,200');
    await expect(dialog.getByTestId('outstanding')).toContainText('2,500.00');
    await expect(dialog.getByTestId('sold-at')).toContainText('4,000.00');
    await expect(dialog.getByTestId('history-mismatch')).toHaveCount(0);

    // The item opens on what the shop holds and the batch it came from.
    await dialog.getByRole('button', { name: product.name }).click();
    await expect(dialog.getByTestId('item-returned')).toHaveText('1');
    await expect(dialog.getByTestId('item-holds')).toHaveText('3');
    await expect(dialog.getByTestId('allocation-row').first()).toBeVisible();

    // Money came in, so More offers a return and never a cancel; Escape shuts the menu alone.
    await dialog.getByTestId('order-more').click();
    const menu = page.getByTestId('order-more-menu');
    await expect(menu.getByTestId('order-return')).toBeVisible();
    await expect(menu.getByTestId('order-cancel')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('order-record-payment').click();
    const pay = page.locator('[data-record-payment-dialog]');
    await pay.locator('#payment-amount').fill('1000');
    await pay.getByRole('button', { name: en.payments.goes.savePayment }).click();
    await expect(pay).toHaveCount(0);
    await expect(dialog.getByTestId('order-paid')).toContainText('1,500.00');
    await expect(dialog.getByTestId('outstanding')).toContainText('1,500.00');
    await expect(dialog.getByTestId('history-owes')).toContainText('1,500.00');
  });

  test('TC-OD-02: money taken in the confirm\'s own step comes after it in the history: a paid order never seems to owe', async ({ page, request }) => {
    const { mk, sell, product, history } = await setup(request, 'OD02');
    const walkIn = await mk('sales/orders', {
      walkIn: true, channel: 'B2C', currency: 'EGP', confirm: true, payment: { method: 'CASH' },
      items: [{ productId: product.id, quantity: 1, unitPrice: 900 }],
    });
    const atOnce = await sell({ paid: true });
    const draft = await sell({ confirm: undefined });
    await mk(`sales/orders/${draft.id}/confirm-and-pay`, { version: draft.version ?? 1 });

    for (const o of [walkIn, atOnce, draft]) {
      const h = await history(o.id);
      expect(h.events.map((e) => e.kind), o.orderNo).toEqual(['CREATED', 'CONFIRMED', 'PAYMENT']);
      expect(h.events.map((e) => Number(e.owes)), o.orderNo).toEqual([0, o === walkIn ? 900 : 4000, 0]);
      expect(Number(h.replayedOwes), o.orderNo).toBe(Number(h.owes));
    }
    await login(page);
    const dialog = await open(page, walkIn.orderNo);
    await expect(dialog.getByTestId('outstanding')).toContainText(en.sales.walkInNoBalance);
    await expect(dialog.getByTestId('history-mismatch')).toHaveCount(0);
  });

  test('TC-OD-03: at 320px in Arabic nothing runs off the sheet, and Cancel is under More and still asks first', async ({ page, request }) => {
    const { sell, read } = await setup(request, 'OD03');
    const order = await sell();
    await login(page, 'ar');
    const dialog = await open(page, order.orderNo, 'ar');
    await page.setViewportSize({ width: 320, height: 640 });
    await dialog.getByTestId('order-item-toggle').click();
    const wide = await dialog.evaluate((d) =>
      [...d.querySelectorAll('*')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && !e.closest('.sr-only') && (b.left < -1 || b.right > window.innerWidth + 1);
      }).length,
    );
    expect(wide).toBe(0);
    for (const id of ['order-worth', 'order-paid', 'outstanding']) {
      const [scroll, client] = await dialog.getByTestId(id).evaluate((e) => [e.scrollWidth, e.clientWidth]);
      expect(scroll, id).toBeLessThanOrEqual(client);
    }
    await dialog.getByTestId('order-more').click();
    await page.getByTestId('order-cancel').click();
    await expect(page.getByRole('dialog')).toHaveCount(2);
    expect((await read(order.id)).status).toBe('CONFIRMED');
  });
});
