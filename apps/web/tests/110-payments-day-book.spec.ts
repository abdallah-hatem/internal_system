import { test, expect } from '@playwright/test';
import { API, apiCtx, investorSession, outstandingOf, owedOrder, stockedProduct } from './support/fixtures';
import { login, messages } from './support/ui';

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST: Payments as a day book, contracts as progress cards
 *  (owner 2026-12-22, Payments B)
 *
 *  A day's total is the whole day's on every page it is read on; the chosen
 *  payment opens beside the book (in a dialog on a phone); reversing it takes it
 *  out of the day's total at once; a contract is paid from its own card.
 * ═══════════════════════════════════════════════════════════════════════
 */
const en = messages('en');
const day = (n: number) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
};

test.describe('Payments, the day book', () => {
  test('TC-DAY-01: a day split over two pages totals the whole day on both; reversing one takes it out of the total and stays listed', async ({ page, request }) => {
    const { headers, mk } = await apiCtx(request);
    const name = `Day book ${Date.now()}`;
    const shop = await mk('customers', { displayName: name, type: 'B2B' });
    const { product } = await stockedProduct(request, headers, mk, name, 2);
    const order = await owedOrder(mk, shop.id, product.id, 5000);
    for (let i = 0; i < 12; i++) {
      await mk('payments', { customerId: shop.id, amount: 100, currency: 'EGP', method: 'CASH', reference: `R${i}`, orderId: order.id });
    }

    await login(page);
    await page.goto('/en/payments');
    await page.getByPlaceholder(en.payments.search).fill(name);
    const rows = page.getByTestId('payment-row');
    const total = page.getByTestId('payment-day-total');
    await expect(rows).toHaveCount(10);
    await expect(total).toContainText('12 payments');
    await expect(total).toContainText('1,200.00');

    // The first is open beside the book, on the order it paid.
    const pane = page.getByTestId('payment-pane');
    await expect(pane).toContainText('R11');
    await expect(page.getByTestId('payment-applied')).toContainText(order.orderNo);

    await page.getByRole('button', { name: '2', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect(total).toContainText('12 payments');
    await expect(total).toContainText('1,200.00');

    await rows.nth(1).getByTestId('payment-open').click();
    await expect(pane).toContainText('R0');
    await pane.getByRole('button', { name: en.payments.reverse }).click();
    await page.locator('#payments-2-form textarea').fill('Entered twice');
    await page.getByRole('dialog').getByRole('button', { name: en.payments.reverse }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rows.nth(1)).toHaveAttribute('data-status', 'REVERSED');
    await expect(total).toContainText('12 payments');
    await expect(total).toContainText('1,100.00');
    await expect(pane).toContainText(en.payments.appliedReversed);
    await expect(pane.getByRole('button')).toHaveCount(0);
  });

  test('TC-DAY-02: on a phone a payment opens in a dialog, and the customer’s name still opens the customer', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { headers, mk } = await apiCtx(request);
    const name = `Phone book ${Date.now()}`;
    const shop = await mk('customers', { displayName: name, type: 'B2B' });
    const { product } = await stockedProduct(request, headers, mk, name, 2);
    const order = await owedOrder(mk, shop.id, product.id, 500);
    await mk('payments', { customerId: shop.id, amount: 100, currency: 'EGP', method: 'CASH', orderId: order.id });
    await login(page);
    await page.goto('/en/payments');
    await page.getByPlaceholder(en.payments.search).fill(name);
    const row = page.getByTestId('payment-row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(page.getByTestId('payment-pane')).toHaveCount(0);
    await row.getByTestId('payment-open').click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole('dialog').getByTestId('payment-pane')).toContainText(order.orderNo);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await row.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`/en/customers/${shop.id}`));
  });

  test('TC-DAY-03: a contract is paid from its card, on its own sale; the figures over the cards follow; an investor is refused them', async ({ page, request }) => {
    const { headers, mk } = await apiCtx(request);
    const name = `Contract card ${Date.now()}`;
    const shop = await mk('customers', { displayName: name, type: 'B2B' });
    const { product } = await stockedProduct(request, headers, mk, name, 4);
    // An older sale owes too: money for the contract must not go to it.
    const older = await owedOrder(mk, shop.id, product.id, 700);
    const sale = await owedOrder(mk, shop.id, product.id, 1000);
    await mk(`sales/orders/${sale.id}/contract-plan`, { instalments: [{ dueOn: day(7), amount: 400 }, { dueOn: day(40), amount: 600 }] });
    const summary = async () => (await (await request.get(`${API}/payment-plans/summary`, { headers })).json()).data;
    const before = await summary();

    await login(page);
    await page.goto('/en/payments?view=contracts');
    const card = page.getByTestId('contract-card').filter({ hasText: name });
    await expect(card.getByTestId('contract-marks').locator('> *')).toHaveCount(2);
    await card.getByRole('button', { name: en.contracts.recordPayment }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(sale.orderNo);
    await dialog.locator('#payment-amount').fill('400');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    await expect(card.getByTestId('contract-marks').locator('[data-state="PAID"]')).toHaveCount(1);
    await expect(card).toContainText('40%');

    const after = await summary();
    expect(Number(before.remainingEgp) - Number(after.remainingEgp)).toBeCloseTo(400);
    expect(Number(before.dueSoonEgp) - Number(after.dueSoonEgp)).toBeCloseTo(400);
    expect(await outstandingOf(request, headers, older.id)).toBe(700);

    const { headers: investor } = await investorSession(request, 'day');
    for (const path of ['payment-plans/summary', 'analytics/payment-summary']) {
      const res = await request.get(`${API}/${path}`, { headers: investor });
      expect([path, res.status()]).toEqual([path, 403]);
      expect((await res.json()).error.code).toBe('ROLE_NOT_ALLOWED');
    }
  });
});
