import { expect, type Page } from '@playwright/test';

/**
 * Waits until React has the page: before that a tap loads the next page whole, what is typed is not taken, and a visit is
 * not counted. Says how long it took, since GitHub's machine is much slower than a phone.
 */
export async function alive(page: Page, link = 'header a:visible') {
  const from = Date.now();
  await expect
    .poll(() => page.locator(link).first().evaluate((a) => Object.keys(a).some((k) => k.startsWith('__reactProps'))), { timeout: 30_000 })
    .toBe(true);
  const took = Date.now() - from;
  if (took > 2000) console.log(`${page.url()} answered after ${took} ms`);
}
