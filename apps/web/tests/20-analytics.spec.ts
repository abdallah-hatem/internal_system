/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Analytics
 * ═══════════════════════════════════════════════════════════════════════
 *  Regressions for an Analytics page that read as empty: draft orders were
 *  counted, the month series disagreed with the dashboard, cycle comparison
 *  was restricted to closed cycles, and the one bar with data was scrolled
 *  out of view.
 */
import { test, expect, Page } from '@playwright/test';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function token(request: any) {
  const auth = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  return (await auth.json()).data.accessToken;
}

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

test.describe('Analytics figures', () => {
  test('TC-ANA-01: monthly revenue sums to the dashboard total', async ({ request }) => {
    const t = await token(request);
    const h = { Authorization: `Bearer ${t}` };

    const dash = (await (await request.get(`${API}/analytics/dashboard`, { headers: h })).json()).data;
    const months = (await (await request.get(`${API}/analytics/revenue-by-month`, { headers: h })).json()).data;

    const summed = months.reduce((s: number, m: any) => s + Number(m.revenue), 0);
    // These read from the same sales but once used different status filters,
    // so a partially paid order counted on one page and not the other.
    expect(summed).toBeCloseTo(Number(dash.totalRevenue), 2);
  });

  test('TC-ANA-08: items in stock is every unit on the shelf, the sum the inventory page shows', async ({ request }) => {
    const t = await token(request);
    const h = { Authorization: `Bearer ${t}` };

    const dash = (await (await request.get(`${API}/analytics/dashboard`, { headers: h })).json()).data;
    const body = (await (await request.get(`${API}/inventory?limit=1000`, { headers: h })).json()) as {
      data?: { totalStock?: number | string }[];
    };
    const shelf = (body.data ?? []).reduce((s, p) => s + Number(p.totalStock ?? 0), 0);

    // Units, all products together — not how many products exist (owner, 2026-10-11).
    expect(dash.unitsInStock).toBeDefined();
    expect(Number(dash.unitsInStock)).toBeCloseTo(shelf, 3);
  });

  test('TC-ANA-02: draft orders are excluded from top products', async ({ request }) => {
    const t = await token(request);
    const h = { Authorization: `Bearer ${t}` };

    const before = (await (await request.get(`${API}/analytics/top-products`, { headers: h })).json()).data;
    const target = before[0];
    test.skip(!target, 'no products with sales');

    // A draft is a quote that has reserved nothing; counting it once reported
    // three million units sold.
    //
    // The quantity used to be 500,000, chosen to be conspicuous in the totals.
    // e67dbdc made an order for more stock than exists refuse outright, so the
    // draft was never created and this sat red — testing the refusal by
    // accident instead of the thing it is named after. A small quantity still
    // moves the figure if drafts are counted, and is a draft that can exist.
    const draft = await request.post(`${API}/sales/orders`, {
      headers: h,
      data: {
        customerId: '00000000-0000-4000-8000-000000000050',
        channel: 'B2B',
        currency: 'EGP',
        items: [{ productId: target.productId, quantity: 1, unitPrice: 1 }],
      },
    });
    expect(draft.ok(), `draft create: ${await draft.text()}`).toBeTruthy();

    const after = (await (await request.get(`${API}/analytics/top-products`, { headers: h })).json()).data;
    const same = after.find((p: any) => p.productId === target.productId);
    expect(same.totalQuantitySold).toBe(target.totalQuantitySold);
  });

  test('TC-ANA-03: cycle profitability reports cycles that are still running', async ({ request }) => {
    const t = await token(request);
    const h = { Authorization: `Bearer ${t}` };

    const cycles = (await (await request.get(`${API}/analytics/cycle-profitability`, { headers: h })).json()).data;
    // Restricting this to CLOSED cycles made the comparison permanently empty.
    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles.some((c: any) => c.status !== 'CLOSED')).toBeTruthy();

    for (const c of cycles) {
      // Profit is revenue less the cost of what sold, plus anything a supplier
      // gave back — a refund recovers cost without re-pricing any batch — less
      // goods lost and samples written off (§2, §4), expenses charged to the
      // cycle, plus other income credited to it (L6), less the exchange
      // difference on repaying a friend (§18). Each figure is in the response.
      const n = (v: unknown) => Number(v ?? 0);
      expect(Number(c.profit), c.cycleCode).toBeCloseTo(
        n(c.totalRevenue) - n(c.totalCost) + n(c.supplierRefundsEgp) - n(c.lossesEgp)
          - n(c.expensesEgp) + n(c.otherIncomeEgp) - n(c.exchangeDifferenceEgp),
        2,
      );
    }
  });

  test('TC-ANA-04: cycle revenue and cost reconcile with the dashboard', async ({ request }) => {
    const t = await token(request);
    const h = { Authorization: `Bearer ${t}` };

    const dash = (await (await request.get(`${API}/analytics/dashboard`, { headers: h })).json()).data;
    const cycles = (await (await request.get(`${API}/analytics/cycle-profitability`, { headers: h })).json()).data;

    const revenue = cycles.reduce((s: number, c: any) => s + Number(c.totalRevenue), 0);
    const cogs = cycles.reduce((s: number, c: any) => s + Number(c.totalCost), 0);

    expect(revenue).toBeCloseTo(Number(dash.totalRevenue), 2);
    expect(cogs).toBeCloseTo(Number(dash.totalCogs), 2);
  });
});

/** The Saturday that starts a day's week (the API's and `pnl-weeks.ts`'s week, Saturday to Friday). */
function saturdayOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  const back = (new Date(t).getUTCDay() - 6 + 7) % 7;
  return new Date(t - back * 86_400_000).toISOString().slice(0, 10);
}

test.describe('Analytics page', () => {
  test('TC-ANA-05: the profit and loss section never scrolls sideways; every bucket has a whole tile, the rest one click away', async ({ page, request }) => {
    const h = { Authorization: `Bearer ${await token(request)}` };
    const pnl = (await (await request.get(`${API}/analytics/profit-and-loss`, { headers: h })).json()).data;
    test.skip(pnl.buckets.length === 0, 'nothing recorded yet');
    await login(page);
    // All time: the layout is the point, and this month may hold nothing yet.
    await page.goto(`${BASE}/en/analytics?period=all`);

    // The old Revenue by month strip scrolled, and its one bar with data sat
    // past the right edge; the first "By period" strip (2026-12-01) clipped
    // its tiles at the card's edge with nothing saying it scrolled. The tiles
    // now wrap in a grid: nothing scrolls sideways, and past twelve the rest
    // open with "Show all (N)". Days come as Saturday–Friday weeks on every
    // screen, so a by-day period is a tile per week and never folds.
    const tilesExpected = pnl.granularity === 'day' ? new Set(pnl.buckets.map((b: { from: string }) => saturdayOf(b.from))).size : pnl.buckets.length;
    const section = page.getByTestId('pnl');
    const strip = page.getByTestId('pnl-buckets');
    await expect(strip).toBeVisible({ timeout: 10000 });
    const more = page.getByTestId('pnl-buckets-more');
    if (tilesExpected > 12) {
      await expect(strip.locator('[data-bucket]')).toHaveCount(12);
      await more.click();
    } else {
      await expect(more).toHaveCount(0);
    }
    await expect(strip.locator('[data-bucket]')).toHaveCount(tilesExpected);
    expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // Every tile lies wholly inside the strip: none cut at its edge.
    const box = (await strip.boundingBox())!;
    for (const tile of await strip.locator('[data-bucket]').all()) {
      const b = (await tile.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
  });

  test('TC-ANA-06: the bars in Where the money went have width, not just labels', async ({ page, request }) => {
    // v2 (2026-12-17) shows sales-to-net as ledger rows; the bars live in
    // "Where the money went", cost of goods first.
    const h = { Authorization: `Bearer ${await token(request)}` };
    const pnl = (await (await request.get(`${API}/analytics/profit-and-loss`, { headers: h })).json()).data;
    test.skip(pnl.cogsEgp === 0, 'nothing sold yet');
    await login(page);
    await page.goto(`${BASE}/en/analytics?period=all`);
    const bar = page.getByTestId('pnl-where-money-went').getByTestId('pnl-cogs-bar');
    await expect(bar).toBeAttached({ timeout: 10000 });

    // A percentage width inside a track with no width of its own collapses to
    // nothing, which once drew a chart as a row of labels with no bars at all.
    const [width, track] = await bar.evaluate((e) => [
      e.getBoundingClientRect().width,
      (e.parentElement as HTMLElement).getBoundingClientRect().width,
    ]);
    expect(track).toBeGreaterThan(100);
    expect(width).toBeGreaterThanOrEqual(track * 0.03 - 1);
  });

  test('TC-ANA-09: Profit and loss opens on This month; an address naming a period still wins', async ({ page }) => {
    // Owner 2026-10-19: it opened on All time.
    await login(page);
    await page.getByRole('link', { name: /^analytics$/i }).first().click();
    await expect(page).toHaveURL(/\/en\/analytics/, { timeout: 15000 });
    const periods = page.getByTestId('pnl-period');
    await expect(periods.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
    await expect(periods.getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'false');

    await periods.getByRole('button', { name: 'All time' }).click();
    await expect(page).toHaveURL(/period=all/);
    await page.reload();
    await expect(page.getByTestId('pnl-period').getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });

    await page.goto(`${BASE}/en/analytics?period=year`);
    await expect(page.getByTestId('pnl-period').getByRole('button', { name: 'This year' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
  });

  test('TC-ANA-07: products show money, not only unit counts', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/analytics`);

    const products = page.locator('section', { hasText: 'Top Products' });
    await expect(products).toBeVisible({ timeout: 10000 });
    await expect(products.getByText(/EGP/).first()).toBeVisible();
    await expect(products.getByText(/%/).first()).toBeVisible();
  });
});
