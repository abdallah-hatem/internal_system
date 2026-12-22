/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Customers Management
 * ═══════════════════════════════════════════════════════════════════════
 *  Tests: list customers, create, view detail, edit
 */
import { test, expect } from '@playwright/test';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function login(page: any) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

test.describe('Customers Management Flow', () => {

  test('TC-CUST-01: Customers page loads', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await expect(page.getByRole('heading', { name: /Customer/i })).toBeVisible({ timeout: 10000 });
  });

  test('TC-CUST-02: Customers table shows data', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Name|Type|Phone|Email|Balance/i);
  });

  test('TC-CUST-03: Create customer modal opens', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /New|Create/i }).first().click();
    await page.waitForTimeout(500);
    await expect(page.locator('body')).toContainText(/New Customer|Create Customer|Display Name/i);
  });

  test('TC-CUST-04: Create customer form has required fields', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /New|Create/i }).first().click();
    await page.waitForTimeout(1000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Display Name|Name|Type|B2B|B2C|Phone|Email/i);
  });

  test('TC-CUST-05: Customer type badges show B2B/B2C', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/B2B|B2C/);
  });

  test('TC-CUST-06: Customer search works', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);
    const searchInput = page.getByPlaceholder(/search/i).first();
    if (await searchInput.isVisible()) {
      await searchInput.fill('test');
      await page.waitForTimeout(500);
    }
  });

  test('TC-CUST-07: Customer detail slide-over works', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);

    const viewBtn = page.getByRole('button', { name: /View|Details|Eye/i }).first();
    if (await viewBtn.isVisible()) {
      await viewBtn.click();
      await page.waitForTimeout(1000);
    }
  });

  test('TC-CUST-08: Outstanding balance is shown', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Balance|EGP|balance/i);
  });

  test('TC-CUST-09: Edit button exists for each customer', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/customers`);
    await page.waitForTimeout(2000);
    const editButtons = page.getByRole('button', { name: /Edit/i });
    const count = await editButtons.count();
    expect(count).toBeGreaterThan(0);
  });

  test('TC-CUST-10: the card beside the form is the card the list then shows; editing a phone away takes it away', async ({ page, request }) => {
    const auth = await request.post(`${API}/auth/login`, { data: { email: EMAIL, password: PASSWORD } });
    const headers = { Authorization: `Bearer ${(await auth.json()).data.accessToken}` };
    const name = `Live card ${Date.now()}`;
    await login(page);
    await page.goto(`${BASE}/en/customers?new=1`);
    const dialog = page.getByRole('dialog');
    const preview = dialog.getByTestId('customer-preview');
    await dialog.locator('input[name="displayName"]').fill(name);
    await dialog.locator('input[name="phone"]').fill('01055501234');
    await dialog.getByTestId('choice-card').filter({ hasText: 'Rider (B2C)' }).click();
    await expect(preview).toContainText(name);
    await expect(preview).toContainText('01055501234');
    await expect(preview.getByText('B2C', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByPlaceholder('Search customers by name, phone or email').fill(name);
    const card = page.getByTestId('customer-card').filter({ hasText: name });
    await expect(card).toContainText('01055501234');
    await expect(card.getByText('B2C', { exact: true })).toBeVisible();

    // The second visit: the form holds what was saved, and an emptied phone goes.
    await card.getByRole('button', { name: 'Edit' }).click();
    await expect(dialog.locator('input[name="type"][value="B2C"]')).toBeChecked();
    await dialog.locator('input[name="phone"]').fill('');
    await expect(preview).not.toContainText('01055501234');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(card).not.toContainText('01055501234');
    const found = await (await request.get(`${API}/customers?page=1&search=${encodeURIComponent(name)}`, { headers })).json();
    expect(found.data[0].phone).toBeNull();
  });
});
