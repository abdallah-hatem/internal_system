/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: What made a profit and loss bar (owner 2026-10-28)
 * ═══════════════════════════════════════════════════════════════════════
 *  Clicking a bar of Analytics' profit and loss opens its breakdown: the
 *  bar's own figures, by order, expense and repayment, each row a link.
 *  Since 2026-12-01 ("Where the money went") the bars are the period's tiles
 *  and the waterfall's lines open the whole period.
 *  BUSINESS_LOGIC §12 "What made a bar". Written 2026-10-28, NOT run (owner:
 *  e2e not for now); the database suite is
 *  apps/api/src/modules/analytics/profit-breakdown.db.spec.ts.
 */
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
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

async function token(request: APIRequestContext) {
  const auth = await request.post(`${API}/auth/login`, { data: { email: EMAIL, password: PASSWORD } });
  return (await auth.json()).data.accessToken;
}

/** The Saturday that starts a day's week (the API's and `pnl-weeks.ts`'s week, Saturday to Friday). */
function saturdayOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  const back = (new Date(t).getUTCDay() - 6 + 7) % 7;
  return new Date(t - back * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Open one API bucket's breakdown as a person does. Days are tiles of their
 * week on every screen (2026-12-01): the week's tile, then the day in it.
 * Weeks and months past twelve fold behind "Show all (N)".
 */
async function openBucket(page: Page, pnl: { granularity: string; buckets: { from: string }[] }, key: string) {
  const tiles = page.getByTestId('pnl-buckets');
  await expect(tiles).toBeVisible();
  if (pnl.granularity === 'day') {
    await tiles.locator(`[data-bucket="${saturdayOf(key)}"]`).click();
    await page.getByTestId('pnl-week').locator(`li[data-day="${key}"] button`).click();
    return;
  }
  if (pnl.buckets.length > 12) await page.getByTestId('pnl-buckets-more').click();
  await tiles.locator(`[data-bucket="${key}"]`).click();
}

test.describe('What made a bar', () => {
  test('TC-PNLBD-01: clicking a bar with sales opens its breakdown, whose net profit is the bar’s', async ({ page, request }) => {
    const h = { Authorization: `Bearer ${await token(request)}` };
    const pnl = (await (await request.get(`${API}/analytics/profit-and-loss`, { headers: h })).json()).data;
    const bar = [...pnl.buckets].reverse().find((b: { salesEgp: number }) => b.salesEgp !== 0);
    test.skip(!bar, 'nothing sold yet');

    await login(page);
    // Reached the way a person does: the menu, then All time.
    await page.getByRole('link', { name: 'Analytics' }).first().click();
    await page.getByTestId('pnl-period').getByRole('button', { name: 'All time' }).click();
    await openBucket(page, pnl, bar.key);
    const popup = page.getByTestId('pnl-breakdown');
    await expect(popup).toBeVisible();
    await expect(popup.getByTestId('pnl-breakdown-totals')).toBeVisible();
    const net = popup.getByTestId('pnl-breakdown-totals').locator('[data-line="net"] dd');
    const shown = Number((await net.innerText()).replace(/[^\d.-]/g, ''));
    expect(shown).toBeCloseTo(bar.netProfitEgp, 2);
    await expect(popup.getByTestId('pnl-breakdown-orders')).toBeVisible();
  });

  test('TC-PNLBD-02: an order row opens that order on Sales', async ({ page, request }) => {
    const h = { Authorization: `Bearer ${await token(request)}` };
    const pnl = (await (await request.get(`${API}/analytics/profit-and-loss`, { headers: h })).json()).data;
    const bar = [...pnl.buckets].reverse().find((b: { salesEgp: number }) => b.salesEgp !== 0);
    test.skip(!bar, 'nothing sold yet');

    await login(page);
    await page.goto(`${BASE}/en/analytics?period=all`);
    await openBucket(page, pnl, bar.key);
    const row = page.getByTestId('pnl-breakdown-orders').locator('li[data-order]').first();
    const orderNo = await row.getByRole('link').first().innerText();
    await row.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/sales\?order=/);
    await expect(page.getByRole('dialog')).toContainText(orderNo);
  });

  test('TC-PNLBD-03: a quiet period says so, with no row of zero bars and nothing to open', async ({ page }) => {
    await login(page);
    // A custom range long before anything was recorded: one quiet day.
    // Since 2026-12-01 the section answers it with one calm line, not a tile
    // of zeros (the breakdown's own "nothing recorded" is pnl-breakdown.test.tsx's).
    await page.goto(`${BASE}/en/analytics?period=custom&from=2001-03-14&to=2001-03-14`);
    await expect(page.getByTestId('pnl-empty')).toHaveText('Nothing was sold, spent or recorded in this period.');
    await expect(page.getByTestId('pnl-waterfall')).toHaveCount(0);
    await expect(page.getByTestId('pnl-buckets')).toHaveCount(0);
  });

  test('TC-PNLBD-04: a line of the waterfall opens what made the whole month so far', async ({ page, request }) => {
    const h = { Authorization: `Bearer ${await token(request)}` };
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    const from = `${today.slice(0, 8)}01`;
    const pnl = (await (await request.get(`${API}/analytics/profit-and-loss`, { headers: h, params: { from, to: today } })).json()).data;
    test.skip(pnl.salesEgp === 0 && pnl.expensesEgp === 0 && pnl.netProfitEgp === 0, 'nothing this month yet');

    await login(page);
    await page.getByRole('link', { name: 'Analytics' }).first().click();
    const net = page.getByTestId('pnl-waterfall').locator('[data-line="net"]');
    await net.click();
    const popup = page.getByTestId('pnl-breakdown');
    await expect(popup).toHaveAttribute('data-from', pnl.from);
    await expect(popup).toHaveAttribute('data-to', pnl.to);
    const shown = popup.getByTestId('pnl-breakdown-totals').locator('[data-line="net"] dd');
    await expect(shown).toBeVisible();
    expect(Number((await shown.innerText()).replace(/[^\d.-]/g, ''))).toBeCloseTo(pnl.netProfitEgp, 2);
  });
});
