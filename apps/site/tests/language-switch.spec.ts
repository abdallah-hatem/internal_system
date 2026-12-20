import { expect, test } from '@playwright/test';

test('language switch keeps the search and mirrors the header in both directions', async ({ page }) => {
  await page.goto('/en?search=Y30');
  const control = page.locator('.hd .lang');
  for (const [from, to, dir] of [['en', 'ar', 'rtl'], ['ar', 'en', 'ltr']]) {
    await expect(control.locator('[aria-current]')).toHaveAttribute('lang', from);
    const link = control.getByRole('link');
    await expect(link).toHaveAttribute('hreflang', to);
    await expect(link).toBeInViewport({ ratio: 1 });
    await link.press('Enter');
    await expect(page).toHaveURL(new RegExp('/' + to + '[?]search=Y30$'));
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await expect(control.locator('[aria-current]')).toHaveAttribute('lang', to);
  }
});
