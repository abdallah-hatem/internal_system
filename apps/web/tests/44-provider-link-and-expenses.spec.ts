/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Legs point at their provider, and the dashboard adds up
 * ═══════════════════════════════════════════════════════════════════════
 *  Two things that were quietly wrong and looked fine.
 *
 *  Every shipping-leg picker in the app carried the provider's NAME, so
 *  `providerId` was null on every leg the UI ever created. The leg still showed
 *  the right name, so nothing looked broken — but a provider's shipments could
 *  not be found from the provider, and the delete guard counts through exactly
 *  that relation. It reported every provider as unused, however many legs were
 *  riding on it, and deleting one left those legs naming a record that no longer
 *  existed.
 *
 *  And the dashboard subtracted operating expenses from net profit without ever
 *  showing them, so Revenue − COGS did not equal Net Profit and nothing on the
 *  page accounted for the gap.
 */
import { test, expect, Page } from '@playwright/test';
import { apiCtx, API, daysAgo } from './support/fixtures';
import { WEB as BASE } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

const num = (v: any) => Number(v ?? 0);
const stamp = () => `${Date.now()}${Math.floor(performance.now() % 1000)}`;

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

const pickerFor = (page: Page, name: string) =>
  page.locator(`input[type="hidden"][name="${name}"]`).locator('..').getByRole('combobox');

test.describe('Shipping legs and their provider', () => {
  test('TC-LINK-01: a leg made through the wizard points at the provider record', async ({
    page,
    request,
  }) => {
    const { headers, mk } = await apiCtx(request);
    const tag = stamp();
    const provider = await mk('providers', { name: `Linked Freight ${tag}` });
    const supplier = await mk('suppliers', { name: `Linked Supplier ${tag}`, country: 'AE' });
    const product = await mk('products', { name: `Linked Part ${tag}`, minStock: 0 });

    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: daysAgo(60),
      items: [{ productId: product.id, orderedQty: 5, unitPrice: 10 }],
    });

    await login(page);
    await page.goto(`${BASE}/en/cycles/${cycle.id}`);

    // Step 3 carries the provider picker.
    await expect(pickerFor(page, 'leg1_providerId')).toBeVisible({ timeout: 20000 });
    await pickerFor(page, 'leg1_providerId').click();
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: provider.name })
      .first()
      .click();

    // The form carries the id, not the name. That is the whole fix: the name
    // alone left the leg unlinked while still displaying correctly.
    await expect(page.locator('input[type="hidden"][name="leg1_providerId"]')).toHaveValue(
      provider.id,
    );
  });

  test('TC-LINK-02: the API stores the link, and the name alongside it', async ({
    request,
  }) => {
    const { headers, mk } = await apiCtx(request);
    const tag = stamp();
    const provider = await mk('providers', { name: `Stored Freight ${tag}` });
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });

    await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      providerId: provider.id, provider: provider.name,
      // No dates: this cycle ordered nothing, and nothing can leave that was
      // never ordered (L8). The link is what this test is about.
      costBasis: 'FLAT', amount: 100, currency: 'EGP', fxRateToEgp: 1,
    });

    const detail = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const leg = (detail.data ?? detail).shippingLegs[0];

    expect(leg.providerId).toBe(provider.id);
    // The name is kept too — it is what the tables render, and it has to
    // survive the provider being renamed or removed.
    expect(leg.provider).toBe(provider.name);
  });

  test('TC-LINK-03: a provider carrying shipments cannot be deleted', async ({
    request,
  }) => {
    // The consequence of the bug, stated directly. With providerId null the
    // guard counted zero and let the provider go, leaving legs naming a record
    // that no longer existed.
    const { headers, mk } = await apiCtx(request);
    const tag = stamp();
    const provider = await mk('providers', { name: `Busy Freight ${tag}` });
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });

    await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      providerId: provider.id, provider: provider.name,
      costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
    });

    const deleted = await request.delete(`${API}/providers/${provider.id}`, { headers });
    expect(deleted.status()).toBe(400);
    expect((await deleted.json()).error.code).toBe('PROVIDER_IN_USE');
  });

  test('TC-LINK-04: an unused provider can still be deleted', async ({ request }) => {
    // The other direction. A guard that refuses everything is not a guard —
    // the provider created by mistake still has to be removable.
    const { headers, mk } = await apiCtx(request);
    const provider = await mk('providers', { name: `Idle Freight ${stamp()}` });

    const deleted = await request.delete(`${API}/providers/${provider.id}`, { headers });
    expect(deleted.ok(), `delete: ${await deleted.text()}`).toBeTruthy();
  });
});

test.describe('The dashboard adds up', () => {
  test('TC-DASH-01: revenue less cost less expenses is the profit shown', async ({
    request,
  }) => {
    const { headers } = await apiCtx(request);
    // Other income is part of profit (§9, L6) and is not revenue: record some,
    // so the sum is checked with every term in it whatever earlier specs left.
    // Comparing against revenue − cost − expenses alone held only while no
    // spec before this one had recorded a refund or other income — a fresh
    // seed — and was 2,183.50 off in a full run (CI, 2026-11-02).
    const income = await request.post(`${API}/ledger`, {
      headers,
      data: { kind: 'OTHER_INCOME', category: 'interest', amount: 75, currency: 'EGP', note: `TC-DASH-01 ${Date.now()}` },
    });
    expect(income.status(), await income.text()).toBe(201);
    const body = await (
      await request.get(`${API}/analytics/dashboard`, { headers })
    ).json();
    const d = body.data ?? body;
    expect(num(d.totalOtherIncomeEgp)).toBeGreaterThan(0);

    // Net profit (§6, §9, §18): revenue less cost of goods less expenses, plus
    // refunds recovered, other income and delivery fees, less the exchange difference on
    // repaying friends.
    expect(num(d.netProfit)).toBeCloseTo(
      num(d.totalRevenue) -
        num(d.totalCogs) -
        num(d.totalExpenses) +
        num(d.totalRecoveredEgp) +
        num(d.totalOtherIncomeEgp) +
        num(d.totalDeliveryFeesEgp) -
        num(d.exchangeDifferenceEgp),
      2,
    );
  });

  test('TC-DASH-02: This month shows the figures its profit is made of, and leads to the account', async ({
    page,
    request,
  }) => {
    // Net profit subtracted expenses and the card was never rendered, so the
    // arithmetic could not be followed and the difference looked like an error.
    // Since 2026-10-23 (owner) the dashboard's money figures are this month's,
    // and the full account — cost of goods sold included — is Analytics'
    // Profit and loss, one link away.
    const { headers } = await apiCtx(request);
    const d = (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;

    await login(page);
    const month = page.getByTestId('dashboard-this-month');
    await expect(month).toBeVisible({ timeout: 15000 });
    await expect(month.getByRole('heading', { name: 'This month' })).toBeVisible();

    // The heading is drawn before the tiles land (CI, 2026-11-02: the card read
    // "This month / Profit and loss" and nothing else), so wait for them.
    for (const label of ['Revenue', 'Collected', 'Expenses']) {
      await expect(month).toContainText(label);
    }
    // The month's net profit is a headline since 2026-12-22, and its own label names the month.
    await expect(page.getByTestId('dashboard-headlines')).toContainText(/Net profit · this month/i);
    const text = await month.innerText();
    // Cost of goods sold is not on the dashboard any more.
    expect(await page.locator('main').first().innerText()).not.toContain('Cost of Goods Sold');

    // And the expenses card shows the month's figure the month's profit was
    // computed from, rather than a label with something else under it.
    const shown = (n: number) =>
      n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(text).toContain(shown(num(d.month.expenses)));

    await page.getByTestId('dashboard-pnl-link').click();
    await expect(page).toHaveURL(/\/en\/analytics\?period=month$/);
    // A month with nothing in it yet shows the section's empty state instead (2026-12-01).
    await expect(page.getByTestId('pnl-net-value').or(page.getByTestId('pnl-empty'))).toBeVisible({ timeout: 15000 });
  });
});
