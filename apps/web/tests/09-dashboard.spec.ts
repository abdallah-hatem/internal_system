/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Dashboard & Analytics
 * ═══════════════════════════════════════════════════════════════════════
 *  Tests: dashboard KPIs, charts, top products, cycle profitability
 */
import { test, expect } from '@playwright/test';
import { WEB as BASE } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function login(page: any) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

test.describe('Dashboard & Analytics Flow', () => {

  test('TC-DASH-01: Dashboard loads with KPI cards', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/dashboard`);
    // Headed by a greeting since 2026-12-22 (the briefing).
    await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)/ })).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveTitle('S&F Office');
    for (const key of ['cashFromSales', 'receivables', 'netProfit', 'stock', 'activeCycles', 'revenue', 'collected', 'expenses']) {
      await expect(page.getByTestId(`tile-${key}`)).toBeVisible();
    }
    // An open cycle is the business running as normal, not something to act on (owner 2026-12-22).
    await expect(page.getByTestId('dashboard-right-now').getByTestId('tile-activeCycles')).toBeVisible();
  });

  test('TC-DASH-02: on a desktop the two sides of the briefing end level, with no gap', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);
    await page.goto(`${BASE}/en/dashboard`);
    await expect(page.getByTestId('tile-revenue')).toBeVisible();
    const box = (id: string) => page.getByTestId(id).boundingBox();
    await expect
      .poll(async () => {
        const [attention, collect, figures] = [await box('needs-attention'), await box('to-collect'), await box('dashboard-figures')];
        if (!attention || !collect || !figures) return 'not drawn';
        const gap = Math.round(collect.y - (attention.y + attention.height));
        const uneven = Math.round(Math.abs(collect.y + collect.height - (figures.y + figures.height)));
        return `gap ${gap}, uneven ${uneven}`;
      })
      .toBe('gap 16, uneven 0');
  });

  test('TC-DASH-03: Dashboard shows top products section', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/dashboard`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Top|Products|Product/i);
  });

  test('TC-DASH-04: Analytics page loads', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/analytics`);
    // The page's own title: the section headings are on screen from the first paint now, over their skeletons.
    await expect(page.getByRole('heading', { name: /Analytics|Revenue/i, level: 1 })).toBeVisible({ timeout: 10000 });
  });

  test('TC-DASH-05: Analytics shows revenue data', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/analytics`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Revenue|Monthly|Chart|Revenue by Month/i);
  });

  test('TC-DASH-06: Analytics shows top products', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/analytics`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Top Products|Top products|Products/i);
  });

  test('TC-DASH-07: Analytics shows cycle profitability', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/analytics`);
    await page.waitForTimeout(2000);
    const body = await page.textContent('body');
    expect(body).toMatch(/Cycle|Profitability|Profit|cycle/i);
  });

  test('TC-DASH-08: Dashboard data cards have numeric values', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/dashboard`);
    await page.waitForTimeout(3000);
    // Should have some numeric KPI values
    const body = await page.textContent('body');
    expect(body).toMatch(/\d+/);
  });
});
