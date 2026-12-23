import { closeFilters, openFilters, pickFilter, showDateFields, showAllSales } from './support/ui';
/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Sales and Payments — a date range, and a CSV of what it shows
 * ═══════════════════════════════════════════════════════════════════════
 *  Improvement batch I1 (2026-10-11). Both lists take a From / To pair of the
 *  shared date pickers; the API filters (the day ordered, the day received —
 *  both ends included, days in Cairo) and refuses a reversed range with
 *  DATE_RANGE_REVERSED. Export writes every row the filters show — every page,
 *  not the ten on screen.
 *
 *  Reached by clicking, as a person does (CLAUDE.md §2): the menu, the picker,
 *  the calendar day, the Export button; the file is read back from the
 *  download, not from the API underneath.
 */
import { readFileSync } from 'fs';
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import en from '../src/i18n/locales/en.json';
import ar from '../src/i18n/locales/ar.json';
import { API, apiCtx, EMAIL, investorSession, PASSWORD, owedOrder, stockedProduct } from './support/fixtures';
import { WEB as BASE } from './support/env';

/** A calendar day `n` days from today, local, YYYY-MM-DD. */
function day(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 20000 });
}

/** From the menu, by clicking. */
async function open(page: Page, path: 'sales' | 'payments') {
  if (path === 'payments') await page.goto('/en/payments');
  else await page.locator('aside a[href="/en/sales"]').click();
  await expect(page).toHaveURL(new RegExp(`/en/${path}$`), { timeout: 15000 });
  if (path === 'sales') await showAllSales(page);
}

/**
 * Open a picker and step to the month of `iso`, as a person looking for that
 * day does. A picker with no value opens on this month, so "five days ago" is
 * on another page of the calendar for the first five days of every month.
 */
async function openAt(page: Page, name: string, iso: string) {
  await page.locator(`[data-date-picker="${name}"]`).click();
  const grid = page.getByRole('grid');
  await grid.waitFor({ state: 'visible' });
  for (let i = 0; i < 36; i++) {
    const shown = await grid.locator('[data-day]:not([data-outside])').first().getAttribute('data-day');
    const shownMonth = (shown ?? '').slice(0, 7);
    if (shownMonth === iso.slice(0, 7)) break;
    await page.getByTestId(shownMonth < iso.slice(0, 7) ? 'calendar-next' : 'calendar-prev').click();
  }
  return grid;
}

/** Open a picker, step to the month, click the day — as a person picks one. */
async function pickDate(page: Page, name: string, iso: string) {
  await showDateFields(page, name.replace(/(From|To)$/, ''));
  const grid = await openAt(page, name, iso);
  await grid.locator(`[data-day="${iso}"]:not([data-outside])`).click();
  await expect(page.locator(`input[type="hidden"][name="${name}"]`)).toHaveValue(iso);
  await closeFilters(page);
}

/** Click Export and read the file that arrives: [header, ...rows] as cells. */
async function exportCsv(page: Page, testId: string): Promise<string[][]> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const path = await download.path();
  const text = readFileSync(path!, 'utf8').replace(/^﻿/, '');
  // The cells here carry no commas or quotes, so a plain split is exact.
  return text.split('\r\n').filter(Boolean).map((line) => line.split(','));
}

/** A shop owing on `orders` confirmed sales placed today. */
async function shopWithSales(request: APIRequestContext, label: string, orders: number) {
  const { headers, mk } = await apiCtx(request);
  const stamp = `${label}${Date.now()}`;
  const { product } = await stockedProduct(request, headers, mk, stamp, orders + 5);
  const customer = await mk('customers', { displayName: `${stamp} Shop`, type: 'B2B' });
  const made = [];
  for (let i = 0; i < orders; i++) made.push(await owedOrder(mk, customer.id, product.id, 1000 + i));
  return { headers, mk, stamp, customer, orders: made };
}

test.describe('Sales and Payments: date range and CSV (I1)', () => {
  test('TC-DR-01: Sales — the range filters, Export writes every page of it, and a second filter exports the second view', async ({
    page,
    request,
  }) => {
    // 13 orders: more than one page of nine.
    const { stamp, orders } = await shopWithSales(request, 'DRS', 13);
    await login(page);
    await open(page, 'sales');
    await page.getByPlaceholder(en.sales.search).fill(stamp);
    // The search is sent once typing rests; a date picked meanwhile is quicker,
    // and an Export clicked before the search lands writes every shop's orders.
    // Wait for the list to be searched, as a person waits for it to narrow.
    await expect(page).toHaveURL(new RegExp(`[?&]q=${stamp}`));

    await pickDate(page, 'salesFrom', day(0));
    await pickDate(page, 'salesTo', day(0));
    await expect(page.getByTestId('sale-row')).toHaveCount(9);

    const rows = await exportCsv(page, 'sales-export');
    expect(rows[0]).toEqual([
      en.sales.orderNo, en.sales.date, en.sales.customer, en.sales.channel, en.common.status,
      en.sales.currency, en.sales.total, en.sales.outstanding,
    ]);
    const body = rows.slice(1);
    expect(body).toHaveLength(13);
    expect(body.map((r) => r[0]).sort()).toEqual(orders.map((o: { orderNo: string }) => o.orderNo).sort());
    expect(body.every((r) => r[1] === day(0))).toBe(true);
    // Money as numbers a spreadsheet can sum: 1000 + … + 1012.
    expect(body.reduce((s, r) => s + Number(r[6]), 0)).toBe(13 * 1000 + 78);

    // A range with none of them: nothing shown, Export has nothing to write.
    await pickFilter(page, 'sales-date-choices', en.common.dateAny);
    await pickDate(page, 'salesFrom', day(-3));
    await pickDate(page, 'salesTo', day(-2));
    await expect(page.getByTestId('sale-row')).toHaveCount(0);
    await expect(page.getByTestId('sales-export')).toBeDisabled();

    // The way back clears the dates and the search together.
    await page.getByRole('button', { name: en.common.clearSearchAndFilters }).first().click();
    // Clearing puts the filter back to "Any date", its two fields away with it.
    await openFilters(page);
    await expect(page.getByTestId('sales-date-choices').getByRole('button', { name: en.common.dateAny })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('input[type="hidden"][name="salesFrom"]')).toHaveCount(0);
    await closeFilters(page);
    await expect(page.getByPlaceholder(en.sales.search)).toHaveValue('');

    await showAllSales(page);
    // Second time round: today again, exported again — the same 13, not a stale empty file.
    await page.getByPlaceholder(en.sales.search).fill(stamp);
    await expect(page).toHaveURL(new RegExp(`[?&]q=${stamp}`));
    await pickDate(page, 'salesFrom', day(0));
    expect((await exportCsv(page, 'sales-export')).slice(1)).toHaveLength(13);
  });

  test('TC-DR-02: Payments — the day received decides, both ends included, and Export follows the filter', async ({
    page,
    request,
  }) => {
    const { mk, stamp, customer } = await shopWithSales(request, 'DRP', 2);
    await mk('payments', { customerId: customer.id, amount: 100, currency: 'EGP', method: 'CASH', receivedOn: day(-10) });
    await mk('payments', { customerId: customer.id, amount: 200, currency: 'EGP', method: 'CASH', receivedOn: day(0) });

    await login(page);
    await open(page, 'payments');
    await page.getByPlaceholder(en.payments.search).fill(stamp);

    // One day, the older one: only the 100.
    await pickDate(page, 'paymentsFrom', day(-10));
    await pickDate(page, 'paymentsTo', day(-10));
    let rows = (await exportCsv(page, 'payments-export')).slice(1);
    expect(rows.map((r) => [r[0], r[2]])).toEqual([[day(-10), '100']]);

    // Widen the end to today: both, since both ends are included.
    await pickDate(page, 'paymentsTo', day(0));
    rows = (await exportCsv(page, 'payments-export')).slice(1);
    expect(rows.map((r) => Number(r[2])).sort((a, b) => a - b)).toEqual([100, 200]);

    // From the day after the older one: only today's.
    await pickFilter(page, 'payments-date-choices', en.common.dateAny);
    await pickDate(page, 'paymentsFrom', day(-9));
    rows = (await exportCsv(page, 'payments-export')).slice(1);
    expect(rows.map((r) => r[2])).toEqual(['200']);
  });

  test('TC-DR-03: a reversed range cannot be picked — To offers nothing before From, From nothing after To', async ({ page }) => {
    await login(page);
    await open(page, 'sales');

    await pickDate(page, 'salesFrom', day(-5));
    // To opens on this month; look at From's month, where the days around it are.
    await showDateFields(page, 'sales');
    const grid = await openAt(page, 'salesTo', day(-5));
    // Days before From are disabled; From itself is allowed (both ends included).
    for (const n of [-6, -7]) {
      const cell = grid.locator(`[data-day="${day(n)}"]`).first();
      if (await cell.count()) await expect(cell).toBeDisabled();
    }
    await expect(grid.locator(`[data-day="${day(-5)}"]:not([data-outside])`)).toBeEnabled();
    // Escape closes the calendar alone: the filters under it stay open.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('filters-show')).toBeVisible();

    await pickDate(page, 'salesTo', day(-5));
    await showDateFields(page, 'sales');
    const fromGrid = await openAt(page, 'salesFrom', day(-4));
    const after = fromGrid.locator(`[data-day="${day(-4)}"]:not([data-outside])`);
    await expect(after).toBeDisabled();
  });

  test('TC-DR-04: the server refuses a reversed range and a non-date on both lists, with a code said in both languages; an investor is refused', async ({
    request,
  }) => {
    const { headers } = await apiCtx(request);
    for (const path of ['sales/orders', 'payments']) {
      const reversed = await request.get(`${API}/${path}?from=2026-09-10&to=2026-09-01`, { headers });
      expect(reversed.status()).toBe(400);
      expect((await reversed.json()).error).toMatchObject({
        code: 'DATE_RANGE_REVERSED',
        params: { from: '2026-09-10', to: '2026-09-01' },
      });

      const notADay = await request.get(`${API}/${path}?from=2026-02-30`, { headers });
      expect(notADay.status()).toBe(400);
      expect((await notADay.json()).error.code).toBe('BAD_DATE');

      // The same day as both ends is a range, not a reversal.
      expect((await request.get(`${API}/${path}?from=${day(0)}&to=${day(0)}`, { headers })).status()).toBe(200);
    }
    for (const code of ['DATE_RANGE_REVERSED', 'BAD_DATE'] as const) {
      expect(en.errors[code]).toBeTruthy();
      expect(ar.errors[code]).toBeTruthy();
      expect(ar.errors[code]).not.toBe(en.errors[code]);
    }

    // Customer money is the office's: an investor cannot list it by date either (§12).
    // An investor cannot sign in at the office (2026-10-19); investorSession's token proves the guard.
    const { headers: investor } = await investorSession(request, 'dr');
    for (const path of ['sales/orders', 'payments']) {
      const res = await request.get(`${API}/${path}?from=${day(-30)}&to=${day(0)}`, { headers: investor });
      expect([path, res.status()]).toEqual([path, 403]);
      expect((await res.json()).error.code).toBe('ROLE_NOT_ALLOWED');
    }
  });

  test('TC-DR-05: in Arabic the pickers and Export speak Arabic', async ({ page }) => {
    await page.goto(`${BASE}/ar/login`);
    await page.locator('input[type="email"]').fill(EMAIL);
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/dashboard/, { timeout: 20000 });
    await page.goto('/ar/payments');
    await expect(page).toHaveURL(/\/ar\/payments$/, { timeout: 15000 });

    await showDateFields(page, 'payments');
    await expect(page.locator('[data-date-picker="paymentsFrom"]')).toHaveAccessibleName(ar.common.dateFrom);
    await expect(page.locator('[data-date-picker="paymentsTo"]')).toHaveAccessibleName(ar.common.dateTo);
    await expect(page.getByTestId('payments-export')).toContainText(ar.common.export);
  });
});

// I2 (from I1): a new date range used to swap the table for a spinner and
// back. The rows on screen now stay, dimmed and marked busy, until the new
// range arrives. The range's request is held so the in-between is visible.
for (const path of ['sales', 'payments'] as const) {
  test(`TC-DR-0${path === 'sales' ? 7 : 8}: ${path} — while a new range loads, the rows already shown stay, dimmed, with a busy sign`, async ({
    page,
    request,
  }) => {
    const { stamp, customer, mk } = await shopWithSales(request, `DRK${path[0]}`, 2);
    if (path === 'payments') {
      await mk('payments', { customerId: customer.id, amount: 100, currency: 'EGP', applyOldestFirst: true });
    }
    await login(page);
    await open(page, path);
    const search = path === 'sales' ? en.sales.search : en.payments.search;
    await page.getByPlaceholder(search).fill(stamp);
    const rows = path === 'sales' ? page.getByTestId('sale-row') : page.getByTestId('payments-table').getByTestId('payment-row');
    // The search narrows the list as it applies: count once it has, not the
    // whole list a moment before (the shop has two sales; one payment here).
    await expect(rows).toHaveCount(path === 'sales' ? 2 : 1);
    const before = await rows.count();

    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    // The API's request only. '**/payments?*from=*' also matched the page's own
    // address since the lists keep their filters in it (2026-10-26), so the
    // held request was the navigation and the date never reached the URL.
    const pattern = path === 'sales' ? `${API}/sales/orders?*from=*` : `${API}/payments?*from=*`;
    await page.route(pattern, async (route) => {
      await held;
      await route.continue();
    });
    await pickDate(page, `${path}From`, day(0));
    await expect(page.getByTestId('list-count')).toHaveAttribute('data-busy', 'true');
    await expect(page.getByTestId(`${path}-table`)).toHaveAttribute('aria-busy', 'true');
    await expect(rows).toHaveCount(before);
    release();
    await expect(page.getByTestId('list-count')).toHaveAttribute('data-busy', 'false');
    await expect(page.getByTestId(`${path}-table`)).toHaveAttribute('aria-busy', 'false');
    await expect(rows).toHaveCount(before);
    await page.unroute(pattern);
  });
}
