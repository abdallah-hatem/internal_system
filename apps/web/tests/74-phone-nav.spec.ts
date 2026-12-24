/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Getting around on a phone
 * ═══════════════════════════════════════════════════════════════════════
 *  Below 768px the app had only a hamburger in the corner and a search box
 *  that did nothing. Now a dock at the foot holds the five daily places and the
 *  add button, and the header's menu button opens every other page. The search box is gone everywhere.
 *
 *  Everything here is reached by clicking, as a person does: a page.goto()
 *  between steps is a full load, which would hide a bar that only works on
 *  the first render.
 */
import { test, expect, Page } from '@playwright/test';
import { EMAIL, PASSWORD } from './support/fixtures';
import { WEB as BASE } from './support/env';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

async function login(page: Page, locale: 'en' | 'ar' = 'en') {
  await page.goto(`${BASE}/${locale}/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

const bar = (page: Page) => page.getByTestId('phone-bar');
const menuButton = (page: Page) => page.getByTestId('open-menu').filter({ visible: true }).first();
const add = (page: Page) => page.getByTestId('phone-add');

test.describe('Phone navigation', () => {
  test('on a phone, the bar is visible and Sales is reached by tapping it', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await expect(bar(page)).toBeVisible();
    await bar(page).getByRole('link', { name: 'Sales' }).click();
    await expect(page).toHaveURL(/\/en\/sales$/);
    await expect(bar(page).getByRole('link', { name: 'Sales' })).toHaveAttribute('aria-current', 'page');
    await expect(bar(page).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current', 'page');
  });

  // Short labels: the full names were cut to "Dashb…", "Custo…" at 320px (UI audit 2026-11, M14).
  test('the bar holds exactly Dashboard, Sales, Customers, Inventory, Cycles and Add', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await expect(bar(page).getByRole('link')).toHaveText(['Home', 'Sales', 'Clients', 'Stock', 'Cycles']);
    await expect(add(page)).toBeVisible();
    await expect(menuButton(page)).toBeVisible();
  });

  test('every bar target is at least 44px tall', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    const targets = bar(page).locator('a, button');
    const n = await targets.count();
    expect(n).toBe(6);
    for (let i = 0; i < n; i++) {
      const box = await targets.nth(i).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('the menu button opens every page, and a link in it navigates and closes it', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    const ledger = page.locator('aside').getByRole('link', { name: 'Ledger' });
    await expect(ledger).not.toBeInViewport();
    await menuButton(page).click();
    await expect(ledger).toBeInViewport();
    await ledger.click();
    await expect(page).toHaveURL(/\/en\/ledger$/);
    await expect(ledger).not.toBeInViewport();
  });

  test('the menu the second time: closed, it opens again', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    // A link from the top of the menu. Settings sits at its foot, and the menu
    // has outgrown a 844px screen (order and import requests joined it), so
    // Settings is scrolled out of sight inside the open drawer — it read as
    // "the menu did not open" when the drawer was open all along.
    const cycles = page.locator('aside').getByRole('link', { name: 'Import Cycles' });
    await expect(page.locator('aside a[href$="/suppliers"], aside a[href$="/lenders"]')).toHaveCount(0);
    await menuButton(page).click();
    await expect(cycles).toBeInViewport();
    await page.getByRole('button', { name: 'Close menu' }).click();
    await expect(cycles).not.toBeInViewport();
    await menuButton(page).click();
    await expect(cycles).toBeInViewport();
  });

  test('the last thing on a page can be scrolled clear of the bar', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    const main = page.locator('main');
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    // The sheet itself runs to the foot of the screen; what is in it must clear the dock.
    const last = main.locator('[data-phone-sheet] > *').last();
    const lastBox = await last.boundingBox();
    const barBox = await bar(page).boundingBox();
    expect(lastBox!.y + lastBox!.height).toBeLessThanOrEqual(barBox!.y);
  });

  test('in Arabic the bar mirrors: Dashboard sits at the right-hand edge', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page, 'ar');
    const links = bar(page).getByRole('link');
    const first = await links.first().boundingBox();
    const last = await links.last().boundingBox();
    expect(first!.x).toBeGreaterThan(last!.x);
    await expect(links.first()).toHaveAttribute('href', /\/ar\/dashboard$/);
  });

  test('on a desktop there is no phone bar', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await login(page);
    await expect(bar(page)).toBeHidden();
  });

  test('no search input anywhere in the shell, on a phone or a desktop', async ({ page }) => {
    await login(page);
    for (const size of [PHONE, DESKTOP]) {
      await page.setViewportSize(size);
      await expect(page.locator('header input')).toHaveCount(0);
      await expect(page.getByPlaceholder(/^search\.\.\.$/i)).toHaveCount(0);
    }
  });

  test('the back link on a detail page is at least 44px tall on a phone', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await menuButton(page).click();
    await page.locator('aside').getByRole('link', { name: 'Products' }).click();
    await expect(page).toHaveURL(/\/en\/products$/);
    // The reference seed has products; v2 shows each as a card that opens on a tap.
    await page.getByTestId('product-card').first().locator('a[href^="/en/products/"]').first().click();
    await expect(page).toHaveURL(/\/en\/products\/[^/]+$/);
    // Measured once the page has settled: the skeleton's back link is replaced
    // by the loaded page's, so a box read the moment one appears can be null.
    const back = page.getByTestId('back-link');
    await expect.poll(async () => (await back.boundingBox())?.height ?? 0, { timeout: 15000 }).toBeGreaterThanOrEqual(44);
  });

  for (const width of [320, 390]) {
    for (const locale of ['en', 'ar'] as const) {
      test(`${width}px ${locale}: every dock target is 44px both ways, and none leaves the screen`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await login(page, locale);
        for (const key of ['customers', 'inventory']) {
          await bar(page).locator(`a[href$="/${key}"]`).click();
          await expect(page).toHaveURL(new RegExp(`/${key}$`));
          const boxes = await bar(page).locator('a, button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
          for (const b of boxes) {
            expect(b.width).toBeGreaterThanOrEqual(44);
            expect(b.height).toBeGreaterThanOrEqual(44);
            expect(b.left).toBeGreaterThanOrEqual(0);
            expect(b.right).toBeLessThanOrEqual(width);
          }
        }
      });
    }
  }

  test('Add opens the form it names, and does so again the second time', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    for (let visit = 0; visit < 2; visit++) {
      await add(page).click();
      await page.getByTestId('phone-add-newCustomer').click();
      await expect(page).toHaveURL(/\/en\/customers$/);
      await expect(page.getByTestId('phone-add-sheet')).toHaveCount(0);
      const form = page.getByRole('dialog');
      await expect(form).toBeVisible();
      // Nothing typed the first time may wait in the form the second time.
      const name = form.locator('input[type="text"], input:not([type])').first();
      await expect(name).toHaveValue('');
      await name.fill('Left behind');
      // On a phone the X is the way out, and the main button has the width (owner 2026-12-23).
      await expect(form.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
      await form.getByRole('button', { name: 'Close' }).click();
      await expect(form).toHaveCount(0);
    }
  });

  test('the add sheet closes on Escape and on a tap outside, and goes nowhere', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    const sheet = page.getByTestId('phone-add-sheet');
    await add(page).click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await add(page).click();
    await page.getByTestId('phone-add-scrim').click({ position: { x: 100, y: 100 } });
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/dashboard$/);
  });

  test('the menu switches language and theme, which the phone header no longer holds', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await menuButton(page).click();
    const dark = await page.locator('html').evaluate((h) => h.classList.contains('dark'));
    await page.getByTestId('drawer-theme').click();
    await expect.poll(() => page.locator('html').evaluate((h) => h.classList.contains('dark'))).toBe(!dark);
    await page.getByTestId('drawer-language').locator('[aria-pressed="false"]').click();
    await expect(page).toHaveURL(/\/ar\/dashboard$/);
  });

  // Owner, 2026-12-22: "the header sometimes stuck up when scrolling".
  test('the header stays at the top however far and however hard the page is scrolled', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await bar(page).getByRole('link', { name: 'Sales' }).click();
    await expect(page.getByRole('heading', { name: 'Sales Orders' })).toBeVisible();
    const top = () => page.locator('header').first().evaluate((h) => h.getBoundingClientRect().top);
    // What a phone does when its toolbars fold away: the document is taller
    // than the frame, and a swipe or a focused field asks it to scroll.
    await page.addStyleTag({ content: 'body{padding-bottom:120px}' });
    for (const y of [0, 400, 5000]) {
      await page.locator('main').evaluate((m, to) => m.scrollTo(0, to), y);
      await page.mouse.move(195, 400);
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(150);
      expect(await top()).toBe(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
  });

  test('scrolled, the header names the page; back at the top it shows the brand', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await bar(page).getByRole('link', { name: 'Sales' }).click();
    const title = page.getByTestId('phone-page-title');
    await expect(page.getByTestId('list-skeleton')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await expect(title).toHaveCount(0);
    await page.locator('main').evaluate((m) => m.scrollTo(0, 300));
    await expect(title).toHaveText('Sales Orders');
    // Leaving for another page must not carry the old name along.
    await bar(page).getByRole('link', { name: 'Stock' }).click();
    await expect(page).toHaveURL(/\/inventory$/);
    await expect(title).toHaveCount(0);
  });

  /*
   * An iPhone colours the strip behind its clock and notch from <body>, not from
   * the header or theme-color, so in light mode a light band sat over the dark
   * header of the installed app (owner 2026-12-24).
   */
  const behindClock = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const drawn = (page: Page, selector: string) =>
    page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: behind the phone's clock is the header's dark, on the login and on every page after`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await page.addInitScript((mode) => localStorage.setItem('sf-theme', mode), theme);
      await page.goto(`${BASE}/en/login`);
      const night = theme === 'light' ? 'rgb(20, 22, 27)' : 'rgb(16, 18, 22)';
      expect(await drawn(page, 'div:has(> div form)')).toBe(night);
      expect(await behindClock(page)).toBe(night);
      await login(page);
      expect(await drawn(page, 'header')).toBe(night);
      expect(await behindClock(page)).toBe(night);
      await bar(page).getByRole('link', { name: 'Sales' }).click();
      await expect(page).toHaveURL(/\/en\/sales$/);
      expect(await behindClock(page)).toBe(night);
    });
  }

  test('switching the theme on a phone keeps it dark, and a computer keeps its light page', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page);
    await menuButton(page).click();
    await page.getByTestId('drawer-theme').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await behindClock(page)).toBe('rgb(16, 18, 22)');
    await page.getByTestId('drawer-theme').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    expect(await behindClock(page)).toBe('rgb(20, 22, 27)');
    await page.setViewportSize(DESKTOP);
    expect(await behindClock(page)).not.toBe('rgb(20, 22, 27)');
  });

  test('on a tablet the brand stays in the header however far the page is scrolled', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 700 });
    await login(page);
    await page.waitForLoadState('networkidle');
    await page.locator('main').evaluate((m) => m.scrollTo(0, 300));
    await page.waitForTimeout(200);
    await expect(page.getByTestId('topbar-brand').getByRole('img')).toBeVisible();
    await expect(page.getByTestId('phone-page-title')).toBeHidden();
  });
});
