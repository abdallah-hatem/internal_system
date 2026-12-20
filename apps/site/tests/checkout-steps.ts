import { expect, type Page } from '@playwright/test';

/** Desktop has one checkout form. On phones each transition validates before advancing. */
export async function advancePhone(page: Page, from: 0 | 1) {
  if ((page.viewportSize()?.width ?? 900) >= 900) return;
  const form = page.locator('form.co');
  await expect(form).toHaveAttribute('data-step', String(from));
  await form.locator('.advance').click();
  await expect(form).toHaveAttribute('data-step', String(from + 1));
}
