import { expect, type Page } from '@playwright/test';

/** Desktop has one checkout form. On phones each transition validates before advancing. */
export async function advancePhone(page: Page, from: 0 | 1) {
  if ((page.viewportSize()?.width ?? 900) >= 900) return;
  const form = page.locator('form.co');
  await expect(form).toHaveAttribute('data-step', String(from));
  await form.locator('.advance').click();
  await expect(form).toHaveAttribute('data-step', String(from + 1));
}

/** On a phone the products may be folded to one line; the optional e-mail is one until it is opened. */
export async function openCart(page: Page) {
  const line = page.locator('.checkout-cart > button');
  // The page arrives in a hidden part and is then shown (GitHub, 2026-12-31), and the cart is read from this browser
  // a moment later: asked too soon in either, the line is "not visible", as on a desktop, and nothing was opened.
  await expect(page.locator('form.co')).toBeVisible();
  await line.waitFor({ state: 'attached' });
  if (await line.isVisible() && (await line.getAttribute('aria-expanded')) === 'false') await line.click();
}
export async function openEmail(page: Page) {
  const line = page.getByRole('button', { name: /Email for order updates/ });
  if (await line.isVisible()) await line.click();
  await expect(page.locator('#co-email')).toBeVisible();
}
