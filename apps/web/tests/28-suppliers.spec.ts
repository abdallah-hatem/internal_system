/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Suppliers
 * ═══════════════════════════════════════════════════════════════════════
 *  The suppliers API existed from the start but nothing in the UI reached it:
 *  a supplier could only be picked on a purchase order, never added or edited.
 */
import { test, expect, Page } from '@playwright/test';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

async function token(request: any) {
  const auth = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  return (await auth.json()).data.accessToken;
}

/**
 * Find a supplier the way a person does once the list is longer than a page:
 * the search box. The list pages itself on screen (12 a page), and a full run
 * makes dozens of suppliers, so a seeded one is rarely on page one.
 */
const cardOf = (page: Page, name: string) => page.getByTestId('supplier-card').filter({ hasText: name });

async function findSupplier(page: Page, name: string) {
  const box = page.getByPlaceholder('Search by name, country or phone');
  await box.fill(name);
  await expect(box).toHaveValue(name);
}

test.describe('Suppliers', () => {
  test('TC-SUP-UI-01: the menu hides Suppliers and the direct link still lists seeded suppliers', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('link', { name: /suppliers/i })).toHaveCount(0);
    await page.goto(`${BASE}/en/suppliers`);
    await expect(page).toHaveURL(/\/en\/suppliers/);
    await expect(page.getByRole('heading', { name: 'Suppliers' })).toBeVisible();
    await findSupplier(page, 'Alibaba Supplier - Hangzhou Parts Co.');
    await expect(page.getByText('Alibaba Supplier - Hangzhou Parts Co.').filter({ visible: true }).first()).toBeVisible({ timeout: 10000 });
  });

  test('TC-SUP-UI-02: a supplier can be created, edited and deleted', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/suppliers`);

    // Create
    await page.getByRole('button', { name: /new supplier/i }).click();
    await page.locator('input[name="name"]').fill('Cairo Moto Imports');
    // Country is picked, never typed (§21, 2026-10-16): a card for the usual
    // three, the list of every ISO code behind Other (2026-12-24).
    await page.getByTestId('choice-countryCard').getByText('Other').click();
    await page.getByRole('combobox').filter({ hasText: 'Choose a country' }).click();
    await page.getByPlaceholder('Search by country name or code').fill('مصر');
    await page.getByRole('option', { name: 'Egypt' }).click();
    await page.locator('input[name="phone"]').fill('+20-2-5550100');
    await page.getByRole('button', { name: 'Add supplier' }).click();

    await findSupplier(page, 'Cairo Moto Imports');
    const card = cardOf(page, 'Cairo Moto Imports');
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card).toContainText('Egypt');
    await expect(card).toContainText('+20-2-5550100');

    // Edit — the contact lives in a free-form JSON column, so changing one key
    // must not drop the rest of the record.
    await card.getByTitle('Edit').click();
    // Egypt has a card of its own, so that is what it opens on.
    await expect(page.locator('input[type="hidden"][name="country"]')).toHaveValue('EG');
    await page.getByTestId('choice-countryCard').getByText('Other').click();
    await page.getByRole('combobox').filter({ hasText: 'Choose a country' }).click();
    await page.getByPlaceholder('Search by country name or code').fill('India');
    // Exactly India: "British Indian Ocean Territory" matches the search too.
    await page.getByRole('option', { name: 'India', exact: true }).click();
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(cardOf(page, 'Cairo Moto Imports')).toContainText('India', { timeout: 10000 });
    await expect(cardOf(page, 'Cairo Moto Imports')).toContainText('+20-2-5550100');

    // Delete
    await cardOf(page, 'Cairo Moto Imports').getByTitle('Delete').click();
    await page.getByRole('button', { name: /^delete$/i }).last().click();
    await expect(cardOf(page, 'Cairo Moto Imports')).toHaveCount(0, { timeout: 10000 });
  });

  test('TC-SUP-UI-03: a supplier with purchase orders is not deletable', async ({ page, request }) => {
    const h = { Authorization: `Bearer ${await token(request)}` };
    const suppliers = (await (await request.get(`${API}/suppliers?limit=200`, { headers: h })).json()).data;

    const pos = (await (await request.get(`${API}/purchases?limit=200`, { headers: h })).json()).data;
    const usedId = pos?.[0]?.supplierId;
    test.skip(!usedId, 'no purchase order to anchor on');
    const used = suppliers.find((s: any) => s.id === usedId);
    test.skip(!used, 'purchase order points at a supplier that is not listed');

    // The cost history of stock still on the shelf traces back through the
    // supplier, so the record is kept and the delete refused.
    const res = await request.delete(`${API}/suppliers/${usedId}`, { headers: h });
    expect(res.status()).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/purchase order/i);

    await login(page);
    await page.goto(`${BASE}/en/suppliers`);
    await findSupplier(page, used.name);
    await cardOf(page, used.name).first().getByTitle('Delete').click();
    await expect(page.getByText(/cannot be deleted/i)).toBeVisible();
  });
});
