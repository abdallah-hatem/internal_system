/**
 * Store customers (BUSINESS_LOGIC §24, owner 2026-12-31), reached as a partner reaches it: from the menu, by a phone, and
 * from an order. Who is who and what they spent is tested against the database in shop-customers.db.spec.ts; nobody can
 * sign in with Google or Apple here, so everyone in this file is a guest.
 */
import { test, expect } from '@playwright/test';
import { API, apiCtx, investorSession } from './support/fixtures';
import { codOrder, phone } from './support/shop-orders';
import { login, messages, openNav } from './support/ui';

for (const [size, viewport, locale] of [
  ['computer', { width: 1440, height: 900 }, 'en'],
  ['phone', { width: 390, height: 844 }, 'ar'],
] as const) {
  test.describe(size, () => {
    test.use({ viewport });
    const m = messages(locale);

    test(`TC-SC-01 (${size}): two orders with one phone are one guest, found by it, and only what was bought is counted`, async ({ page, request }) => {
      const buyer = phone();
      await codOrder(request, 'delivered', { qty: 2, price: 500, buyer });
      const { order } = await codOrder(request, 'placed', { qty: 1, price: 300, buyer });
      await login(page, locale);
      await openNav(page, m.nav.storeCustomers);
      await page.getByPlaceholder(m.storeCustomers.search).fill(`+20 ${buyer.slice(1)}`);
      const row = page.getByTestId('store-customer-row');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('1,000.00');
      await expect(row.getByTestId('kind-mark')).toHaveText(m.storeCustomers.kind.GUEST);
      await row.click();
      const person = page.getByTestId('store-customer');
      await expect(person.getByTestId('store-customer-orders').getByRole('link')).toHaveCount(2);
      const box = (await person.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(await page.evaluate(() => document.querySelector('main')!.scrollWidth - document.querySelector('main')!.clientWidth)).toBe(0);
      await person.getByRole('link', { name: m.storeCustomers.openOrder.replace('{number}', order.number) }).click();
      await expect(page.getByTestId('online-order-detail')).toContainText(order.number);
      // And back to them from the order.
      await page.getByTestId('online-order-detail').getByRole('link', { name: m.storeCustomers.see }).click();
      await expect(page.getByTestId('store-customer')).toContainText(buyer);
      expect(new URL(page.url()).search).not.toContain(buyer);
    });
  });
}

test('TC-SC-02: names, phones and addresses are for core partners only', async ({ request }) => {
  const { order } = await codOrder(request, 'placed');
  const investor = await investorSession(request, 'store-customers');
  for (const path of ['/shop/customers', `/shop/customers/${order.id}`]) {
    const refused = await request.get(`${API}${path}`, { headers: investor.headers });
    expect(refused.status(), path).toBe(403);
    expect((await refused.json()).error.code, path).toBe('ROLE_NOT_ALLOWED');
    expect((await request.get(`${API}${path}`)).status(), path).toBe(401);
    const { headers } = await apiCtx(request);
    expect((await request.get(`${API}${path}`, { headers })).status(), path).toBe(200);
  }
});
