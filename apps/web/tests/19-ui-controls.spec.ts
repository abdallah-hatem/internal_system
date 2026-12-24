/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Shared UI controls
 * ═══════════════════════════════════════════════════════════════════════
 *  The Select replaced every native <select> — long entity lists and short
 *  fixed enums alike — the DatePicker replaced native <input type="date">, and
 *  money is rendered through one component so Decimal values arriving as
 *  strings still format. All three are easy to regress silently.
 */
import { pickCard, openFilters } from './support/ui';
import { test, expect, Page } from '@playwright/test';
import { WEB as BASE } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

/**
 * A new product's category: the field, and its list open. Found by the value it
 * submits: its label is a word above it, not the button's accessible name
 * (GitHub 2026-12-24: looked up by name, eight tests waited for nothing).
 */
const category = (page: Page) => page.locator('div:has(> input[name="category"]) [data-slot="select-trigger"]');
async function openCategoryList(page: Page) {
  await page.goto(`${BASE}/en/products/new`);
  await category(page).click();
  await expect(page.getByRole('listbox')).toBeVisible();
}

test.describe('Searchable select', () => {
  // A new product's category, not the settlement cycle picker: the seed
  // creates five categories but only two cycles, and a two-option list is
  // deliberately rendered without a search box. Anchor the search tests on a
  // list that is long enough by construction.

  async function openCategories(page: Page) {
    await login(page);
    await openCategoryList(page);
  }

  /** The panel's own search box — the page has search inputs of its own. */
  function panelSearch(page: Page) {
    return page.locator('[data-slot="command-input"]');
  }

  test('TC-UI-01b: on a phone, opening does not focus the search box — no keyboard over the list; tapping it does (owner 2026-10-24)', async ({ browser }) => {
    // A phone as the browser presents one: touch, no mouse, a phone's width.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true);
    await openCategories(page);
    await expect(panelSearch(page)).toBeVisible();
    await expect(panelSearch(page)).not.toBeFocused();
    await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
    // The search is still one tap away, and typing in it narrows the list.
    await panelSearch(page).tap();
    await expect(panelSearch(page)).toBeFocused();
    await ctx.close();
  });

  test('TC-UI-01: opening focuses the search box so you can type straight away', async ({ page }) => {
    await openCategories(page);
    await expect(panelSearch(page)).toBeFocused();
  });

  test('TC-UI-02: typing filters the list', async ({ page }) => {
    await openCategories(page);

    const before = await page.getByRole('listbox').getByRole('option').count();
    expect(before).toBeGreaterThan(1);

    await panelSearch(page).fill('Brake');
    await expect.poll(() => page.getByRole('listbox').getByRole('option').count()).toBeLessThan(before);
    // Among them the seeded one; earlier tests make other "Brake …" categories,
    // which may sort first. Every option left matches what was typed.
    await expect(page.getByRole('listbox').getByRole('option').filter({ hasText: 'Brake Parts' }).first()).toBeVisible();
    for (const text of await page.getByRole('listbox').getByRole('option').allInnerTexts()) {
      expect(text.toLowerCase()).toContain('brake');
    }
  });

  test('TC-UI-03: a search matching nothing says so instead of showing an empty box', async ({ page }) => {
    await openCategories(page);
    await panelSearch(page).fill('zzzz-no-such-category');

    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
    await expect(page.getByText(/no matches/i)).toBeVisible();
  });

  test('TC-UI-04: arrow keys and Enter pick an option without the mouse', async ({ page }) => {
    await openCategories(page);
    const trigger = category(page);

    // "Parts" leaves more than one match, so ArrowDown has somewhere to go.
    await panelSearch(page).fill('Parts');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(trigger).toContainText(/Parts/);
  });

  test('TC-UI-05: Escape closes the list and keeps the previous value', async ({ page }) => {
    await openCategories(page);
    const trigger = category(page);

    await panelSearch(page).fill('Parts');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    // Read the choice once it has landed on the trigger, not the moment Enter
    // is pressed — that read "All categories" and then compared it with "Engine Parts".
    await expect(trigger).toContainText(/Parts/);
    const chosen = (await trigger.textContent())?.trim();

    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    expect((await trigger.textContent())?.trim()).toBe(chosen);
  });

  test('TC-UI-06: clicking outside closes the list', async ({ page }) => {
    await openCategories(page);
    await page.locator('h1').filter({ visible: true }).first().click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
  });
});

test.describe('Money rendering', () => {
  test('TC-UI-07: amounts carry thousands separators and two decimals', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/sales`);

    // Decimal values arrive from the API as strings; calling toLocaleString on
    // a string returns it unchanged, which is how "199999800 EGP" reached the
    // page. Every amount must show grouped digits and exactly two decimals.
    const amounts = page.locator('text=/\\d[\\d,]*\\.\\d{2}\\s*EGP/');
    await expect.poll(() => amounts.count(), { timeout: 10000 }).toBeGreaterThan(0);

    const unformatted = page.locator('text=/\\b\\d{5,}\\s*EGP/');
    expect(await unformatted.count()).toBe(0);
  });

  test('TC-UI-08: Arabic keeps amounts left-to-right', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/ar/sales`);

    // In an RTL paragraph a bidi-neutral run drifts; money must stay isolated
    // or "1,234.00 EGP" renders with the currency on the wrong side.
    const money = page.locator('main [dir="ltr"]').filter({ visible: true, hasText: /\d/ }).first();
    await expect(money).toBeVisible();
  });
});

test.describe('Date picker', () => {
  /** Open the Record Payment modal, which carries the required `receivedOn` date. */
  async function openPaymentForm(page: Page) {
    await login(page);
    await page.goto(`${BASE}/en/payments`);
    await page.getByRole('button', { name: /Record Payment|New|Create/i }).first().click();
    await expect(page.locator('[data-date-picker="receivedOn"]')).toBeVisible({ timeout: 10000 });
  }

  test('TC-UI-09: the field starts empty and opens the app calendar, not the browser one', async ({ page }) => {
    // The payment date now starts on today (U2/U5: the day a payment is
    // recorded is almost always today), so "starts empty" is pinned on a date
    // that still has no default: a new purchase order's ordered date.
    await login(page);
    await page.goto(`${BASE}/en/purchases`);
    await page.getByRole('button', { name: 'New Purchase Order' }).first().click();
    await expect(page.locator('[data-date-picker="orderedDate"]')).toBeVisible({ timeout: 10000 });

    // A native date input would still be in the DOM; the value has to travel in
    // a hidden input for FormData to keep working.
    expect(await page.locator('input[type="date"]').count()).toBe(0);
    await expect(page.locator('input[type="hidden"][name="orderedDate"]')).toHaveValue('');

    await page.locator('[data-date-picker="orderedDate"]').click();
    await expect(page.getByRole('grid')).toBeVisible();
    // 6 rows of 7 so the panel does not resize between months.
    await expect(page.getByRole('gridcell')).toHaveCount(42);
  });

  test('TC-UI-10: picking a day fills the value and closes the panel', async ({ page }) => {
    await openPaymentForm(page);
    await page.locator('[data-date-picker="receivedOn"]').click();

    const grid = page.getByRole('grid');
    // A day the picker offers. "The 10th of this month" was a future day —
    // disabled, a payment cannot be received tomorrow — on the 1st to the 9th
    // of every month (CI, 2026-11-02). The first offered day of the month shown
    // exists on every day of the year: on the 1st it is today.
    const day = grid.locator('[data-day]:not([data-outside]):not([disabled])').first();
    const iso = await day.getAttribute('data-day');
    await day.click();

    await expect(page.locator('input[type="hidden"][name="receivedOn"]')).toHaveValue(iso!);
    await expect(grid).toHaveCount(0);
  });

  test('TC-UI-11: "Today" fills today, and the month can be jumped without stepping', async ({ page }) => {
    await openPaymentForm(page);
    await page.locator('[data-date-picker="receivedOn"]').click();
    await page.getByTestId('date-picker-today').click();

    const today = new Date();
    const iso = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, '0')}-${`${today.getDate()}`.padStart(2, '0')}`;
    await expect(page.locator('input[type="hidden"][name="receivedOn"]')).toHaveValue(iso);

    // The header label is a switcher: 12 months at once beats 11 clicks.
    await page.locator('[data-date-picker="receivedOn"]').click();
    await page.getByTestId('calendar-switch').click();
    await page.getByTestId('calendar-month-0').click();
    await expect(page.getByRole('grid')).toHaveAttribute('aria-label', /January/i);
  });

  test('TC-UI-12: arrow keys walk the grid and Enter picks the focused day', async ({ page }) => {
    await openPaymentForm(page);
    await page.locator('[data-date-picker="receivedOn"]').click();

    const grid = page.getByRole('grid');
    const start = grid.locator('[data-day][tabindex="0"]');
    const startIso = await start.getAttribute('data-day');
    await start.focus();
    // Left, not right: the payment date starts on today and refuses later days
    // (U0 disableFuture, U2's default), so the day to the right is disabled.
    await page.keyboard.press('ArrowLeft');

    const expected = new Date(`${startIso}T00:00:00`);
    expected.setDate(expected.getDate() - 1);
    const expectedIso = `${expected.getFullYear()}-${`${expected.getMonth() + 1}`.padStart(2, '0')}-${`${expected.getDate()}`.padStart(2, '0')}`;

    await expect(grid.locator('[data-day][tabindex="0"]')).toHaveAttribute('data-day', expectedIso);
    await page.keyboard.press('Enter');
    await expect(page.locator('input[type="hidden"][name="receivedOn"]')).toHaveValue(expectedIso);
  });

  test('TC-UI-13: Arabic gets Arabic month names and a mirrored grid', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/ar/payments`);
    await page.getByRole('button', { name: /Record Payment|New|Create|تسجيل|إضافة/i }).first().click();
    await page.locator('[data-date-picker="receivedOn"]').click();

    const calendar = page.locator('[dir="rtl"]').filter({ has: page.getByRole('grid') }).first();
    await expect(calendar).toBeVisible();
    await expect(page.getByTestId('calendar-switch')).toHaveText(/[\u0600-\u06FF]/);
  });
});

test.describe('Select — short lists', () => {
  /**
   * The ledger's direction filter is a two-option Select. The New Entry form's
   * currency list follows the FX rates page (L6), which holds four with CNY, so
   * it earns a search box; the payment form's method list is four long too.
   */
  async function openLedgerEntryForm(page: Page) {
    await login(page);
    await page.goto(`${BASE}/en/ledger`);
    await page.getByRole('button', { name: 'New Entry' }).first().click();
    await expect(page.locator('input[type="hidden"][name="currency"]')).toBeAttached({ timeout: 10000 });
  }

  test('TC-UI-14: no native <select> is left on a form', async ({ page }) => {
    await openLedgerEntryForm(page);
    expect(await page.locator('select').count()).toBe(0);
  });

  /**
   * A short list: who did it, on the audit log. How many people the office has
   * depends on what ran before, so the list is cut to its first two on the way.
   */
  async function auditPerson(page: Page) {
    await page.route(/\/users\?/, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      const partners = body.data.filter((u: { role?: string }) => u.role === 'CORE_PARTNER');
      await route.fulfill({ response: res, json: { ...body, data: partners.slice(0, 2) } });
    });
    await login(page);
    await page.goto(`${BASE}/en/settings?view=audit-logs`);
    await openFilters(page);
    // Open in its own column on a computer (owner 2026-12-24).
    const filter = page.getByTestId('audit-actor-filter');
    await expect(filter.locator('[data-chosen]')).toHaveText('Everyone');
    return filter;
  }

  test('TC-UI-15: a short list opens without a search box', async ({ page }) => {
    const filter = await auditPerson(page);

    await expect(filter.getByRole('option')).toHaveCount(3);
    // Searching three names is slower than reading them.
    await expect(filter.locator('[data-slot="command-input"]')).toHaveCount(0);
  });

  test('TC-UI-16: a long list still gets its search box', async ({ page }) => {
    await login(page);
    await openCategoryList(page);

    expect(await page.getByRole('listbox').getByRole('option').count()).toBeGreaterThan(3);
    expect(await page.locator('[data-slot="command-input"]').count()).toBe(1);
  });

  test('TC-UI-17: without a search box the arrow keys still work', async ({ page }) => {
    const filter = await auditPerson(page);
    // No row of its own takes Tab and there is no search input, so this is
    // really a test that the list itself can be reached and hears the arrows.
    const list = filter.locator('[cmdk-root]');
    await expect(list).toHaveAttribute('tabindex', '0');
    await list.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(filter.locator('[data-chosen]')).not.toHaveText('Everyone');
    await expect(page).toHaveURL(/[?&]actor=/);
  });

  test('TC-UI-19: an empty required picker blocks submit and says why', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/cycles/new`);
    await page.getByRole('button', { name: /save & continue/i }).click();

    // Step 1 is two groups of choice cards now (owner 2026-10-24). Unanswered,
    // the submit is blocked and each group says so — the button never reads
    // as broken.
    await expect(page.locator('[data-slot="choice-error"]')).toHaveCount(2);
    await expect(page.getByText('Cycle Information')).toBeVisible();

    // …and the message clears as soon as the question is answered.
    await pickCard(page, 'originType', 0);
    await expect(page.locator('[data-slot="choice-error"]')).toHaveCount(1);
  });

  test('TC-UI-18: a short list keeps the value the native select would have submitted', async ({ page }) => {
    await openLedgerEntryForm(page);
    // The native <select> submitted its first option when untouched; the
    // replacement has to start on that same value, not empty.
    await expect(page.locator('input[type="hidden"][name="currency"]')).toHaveValue('EGP');
    // L6: no type picker any more — the kind cards decide it.
    await expect(page.locator('input[type="hidden"][name="type"]')).toHaveCount(0);
  });
});

test.describe('Choice cards (owner 2026-10-24)', () => {
  test('TC-UI-20: the wizard’s origin and currency are cards; arrows move the choice, as radios do', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/en/cycles/new`);
    const origin = page.getByTestId('choice-originType');
    await expect(origin.getByRole('radiogroup')).toBeVisible({ timeout: 15000 });
    await expect(origin.getByTestId('choice-card')).toHaveCount(2);
    await expect(page.getByTestId('choice-currency').getByTestId('choice-card')).toHaveCount(3);
    // No dropdowns left on step 1.
    await expect(page.locator('input[type="hidden"][name="originType"]')).toHaveCount(0);

    await pickCard(page, 'originType', 'CHINA');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('input[type="radio"][name="originType"][value="UAE_DIRECT"]')).toBeChecked();
    await expect(origin.locator('[data-testid="choice-card"][data-checked="true"]')).toContainText('UAE');
  });
});
