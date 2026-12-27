/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: the chat button never sits on a phone's page (UI audit 2026-12-17, 7)
 * ═══════════════════════════════════════════════════════════════════════
 *  At 390px the floating chat button covered whatever scrolled under it: an
 *  online order card's status pill, the delivery fees' "Apply to all", an
 *  address field. The chat now opens from the top bar on every screen.
 *
 *  Measured, not read from classes: each page is scrolled from top to bottom
 *  in steps, and at every step no visible link, button or field of the page
 *  may share a pixel with a visible chat opener. Pages reached by clicking
 *  (the phone bar, the website tabs), as a person does.
 */
import { test, expect, type Page } from '@playwright/test';
import { login, messages, type Locale } from './support/ui';

const PHONE = { width: 390, height: 844 };

/** Every visible interactive element of the page the chat opener overlaps, at each scroll step. */
async function covered(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const main = document.querySelector('main')!;
    const bar = document.querySelector('[data-testid="phone-bar"]')!.getBoundingClientRect();
    const view = main.getBoundingClientRect();
    const openers = [...document.querySelectorAll<HTMLElement>('[data-testid^="assistant-chat-open"]')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const found = new Set<string>();
    const step = Math.max(120, main.clientHeight / 3);
    for (let y = 0; ; y += step) {
      main.scrollTop = y;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      for (const el of main.querySelectorAll<HTMLElement>('a, button, input, textarea, select, [role="button"], [role="checkbox"], [data-testid="shop-status"]')) {
        const e = el.getBoundingClientRect();
        // Not drawn, or scrolled out of the page's own window: above it (under
        // the top bar) or below it (under the phone bar).
        if (e.width === 0 || e.height === 0 || e.top >= bar.top || e.bottom <= view.top) continue;
        // Only the part of it the page's window shows.
        const top = Math.max(e.top, view.top);
        const bottom = Math.min(e.bottom, bar.top);
        for (const f of openers) {
          if (e.right > f.left && e.left < f.right && bottom > f.top && top < f.bottom) {
            found.add(`${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40)} @${Math.round(main.scrollTop)}`);
          }
        }
      }
      if (main.scrollTop + main.clientHeight >= main.scrollHeight - 1) break;
    }
    return [...found];
  });
}

for (const locale of ['en', 'ar'] as Locale[]) {
  const m = messages(locale);

  test.describe(`The chat opener on a phone (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(PHONE);
      await login(page, locale);
    });

    test('covers nothing on the busiest pages, at any scroll position', async ({ page }) => {
      const bar = page.getByTestId('phone-bar');
      // [what, how a person gets there, where that lands]
      const checks: [string, () => Promise<unknown>, RegExp][] = [
        ['dashboard', async () => {}, /\/dashboard/],
        ['sales', () => bar.getByRole('link', { name: m.nav.short.sales }).click(), /\/sales$/],
        ['customers', () => bar.getByRole('link', { name: m.nav.short.customers }).click(), /\/customers$/],
        ['inventory', () => bar.getByRole('link', { name: m.nav.short.inventory }).click(), /\/inventory$/],
        ['cycles', () => bar.getByRole('link', { name: m.nav.short.cycles }).click(), /\/cycles$/],
        // Opened by address: the dev build's own badge sits on "More" at the
        // bottom start corner, which a production build does not draw.
        ['website', () => page.goto(`/${locale}/website`), /\/website$/],
        ['website settings', () => page.getByRole('tab', { name: m.website.tabs.settings }).click(), /tab=settings/],
        ['website shop', () => page.getByRole('tab', { name: m.website.tabs.shop }).click(), /tab=shop/],
      ];
      const hits: string[] = [];
      for (const [name, go, lands] of checks) {
        await go();
        await expect(page).toHaveURL(lands);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main [aria-busy="true"], main [data-testid$="-skeleton"]')).toHaveCount(0);
        for (const h of await covered(page)) hits.push(`${name}: ${h}`);
      }
      expect(hits).toEqual([]);
    });

    test('the top bar opens the chat, and it closes again', async ({ page }) => {
      const opener = page.getByTestId('assistant-chat-open');
      await expect(opener).toBeVisible();
      const header = await page.locator('header').first().boundingBox();
      const box = await opener.boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(header!.y);
      expect(box!.y + box!.height).toBeLessThanOrEqual(header!.y + header!.height);
      // The top bar still fits the phone: every control in it inside the screen.
      const outside = await page.locator('header').first().evaluate((h, w) =>
        [...h.querySelectorAll('a, button')]
          .map((b) => b.getBoundingClientRect())
          .filter((r) => r.width > 0 && (r.left < 0 || r.right > w)).length, PHONE.width);
      expect(outside).toBe(0);
      await opener.click();
      await expect(page.getByTestId('assistant-chat')).toBeVisible();
      await page.getByTestId('assistant-chat').getByRole('button', { name: m.assistantChat.close }).click();
      await expect(page.getByTestId('assistant-chat')).toBeHidden();
    });
  });
}

test('on a computer it is in the top bar too, and the chat opens under it, inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page);
  const opener = page.locator('header').getByTestId('assistant-chat-open');
  await opener.click();
  const chat = page.getByTestId('assistant-chat');
  await expect(chat).toBeVisible();
  const bar = (await page.locator('header').first().boundingBox())!;
  const box = (await chat.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(box.y + box.height).toBeLessThanOrEqual(800);
  await opener.click();
  await expect(chat).toBeHidden();
});
