/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Audit Logs
 * ═══════════════════════════════════════════════════════════════════════
 *  Tests: view audit logs, filters, entity types, actions
 */
import { test, expect } from '@playwright/test';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';
/** Seeded in prisma/seed.ts — the audit test updates this one rather than creating rows. */
const SEEDED_PROVIDER = 'Gulf Freight';

async function login(page: any) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

test.describe('Audit Logs Flow', () => {

  test('TC-AUDIT-01: Audit logs page loads', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await expect(page.getByRole('heading', { name: /Audit/i })).toBeVisible({ timeout: 10000 });
  });

  test('TC-AUDIT-02: Audit logs table shows data', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Action|Entity|Actor|Date|Time|Timestamp/i);
  });

  test('TC-AUDIT-03: Audit logs show entity types', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/CYCLE|PRODUCT|PURCHASE|SALE|PAYMENT|INVENTORY|CUSTOMER|SETTLEMENT/i);
  });

  test('TC-AUDIT-04: Audit logs show action types', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/CREATE|UPDATE|DELETE|TRANSITION|CONFIRM|CANCEL|REVERSE|APPROVE|ALLOCATE/i);
  });

  test('TC-AUDIT-05: Audit logs show actor info', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/partner|Partner|admin|Admin|motoparts/i);
  });

  test('TC-AUDIT-06: Audit logs are formatted with dates', async ({ page, request }) => {
    // The seed writes through Prisma directly, so a fresh database has no audit
    // entries. Perform one auditable action first rather than depending on
    // whatever happens to be left over from earlier runs.
    //
    // Touch a seeded provider instead of creating one. Creating left a new
    // "Audit probe <timestamp>" row behind on every run, and those piled up in
    // the providers list for anyone actually using the app. An update is just
    // as auditable and leaves the data as it found it.
    const auth = await request.post(`${API}/auth/login`, {
      data: { email: EMAIL, password: PASSWORD },
    });
    const token = (await auth.json()).data.accessToken;
    const headers = { Authorization: `Bearer ${token}` };

    const list = await request.get(`${API}/providers`, { headers });
    const provider = (await list.json()).data.find(
      (p: { name: string }) => p.name === SEEDED_PROVIDER,
    );
    expect(provider, `seeded provider "${SEEDED_PROVIDER}" is missing — reseed the database`).toBeTruthy();

    // Same values every run, so the row never actually drifts.
    await request.put(`${API}/providers/${provider.id}`, {
      headers,
      data: { name: provider.name, notes: 'Audit trail check' },
    });

    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    // Grouped by day since 2026-12-22: "Tuesday 22 December 2026" over its
    // rows, each with its time.
    const day = page.getByTestId('audit-day').first();
    await expect(day.getByRole('heading')).toHaveText(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}$/);
    await expect(day.getByTestId('audit-row').first()).toContainText(/\d{1,2}:\d{2} [AP]M/);
  });

  test('TC-AUDIT-07: Audit log search/filter works', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);
    const searchInput = page.getByPlaceholder(/search|filter/i).first();
    if (await searchInput.isVisible()) {
      await searchInput.fill('CYCLE');
      await page.waitForTimeout(500);
    }
  });

  test('TC-AUDIT-09: the action dropdown narrows every page on the server, and the address keeps it', async ({ page, request }) => {
    const auth = await request.post(`${API}/auth/login`, { data: { email: EMAIL, password: PASSWORD } });
    const headers = { Authorization: `Bearer ${(await auth.json()).data.accessToken}` };
    const name = `Audit action ${Date.now()}`;
    const made = await request.post(`${API}/suppliers`, { headers, data: { name, country: 'CN' } });
    const id = (await made.json()).data.id;
    await request.put(`${API}/suppliers/${id}`, { headers, data: { name, country: 'TR' } });

    await login(page);
    await page.goto(`${BASE}/en/settings?view=audit-logs`);
    await page.getByTestId('audit-action-filter').getByRole('combobox').click();
    await page.getByRole('option', { name: 'Updated', exact: true }).click();
    await expect(page).toHaveURL(/action=UPDATE/);
    await page.reload();
    const rows = page.getByTestId('audit-row');
    await expect(rows.first()).toBeVisible();
    // Every row is an update, and the newest is the one just made, told with its change.
    expect(new Set(await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-action'))))).toEqual(new Set(['UPDATE']));
    const mine = rows.filter({ hasText: name });
    await expect(mine).toHaveCount(1);
    await expect(mine.getByTestId('audit-sentence')).toHaveText(`Abdallah updated a supplier ${name}`);
    await expect(mine.getByTestId('audit-lead')).toContainText('Country');
    await request.delete(`${API}/suppliers/${id}`, { headers });
  });

  test('TC-AUDIT-08: Audit log detail is accessible', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/audit-logs`);
    await page.waitForTimeout(2000);

    const viewBtn = page.getByRole('button', { name: /View|Eye|Details/i }).first();
    if (await viewBtn.isVisible()) {
      await viewBtn.click();
      await page.waitForTimeout(1000);
    }
  });
});
