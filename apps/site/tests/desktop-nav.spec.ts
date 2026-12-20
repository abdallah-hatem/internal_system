import { expect, test } from '@playwright/test';

for (const locale of ['en', 'ar']) {
  test(`desktop navigation stays visible at the breakpoint and keeps ${locale} routes`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto('/' + locale);
    const links = page.locator('.hd-nav a');
    await expect(links).toHaveCount(4);
    const contact = links.last();
    const whatsapp = await page.locator('.ft a[href^="https://wa.me/"]').getAttribute('href');
    expect(whatsapp).toBeTruthy();
    await expect(contact).toHaveAttribute('href', whatsapp!);
    await expect(contact).toHaveAttribute('target', '_blank');
    for (const [i, route] of ['products', 'delivery-returns', 'track'].entries()) {
      const link = links.nth(i);
      await expect(link).toBeInViewport({ ratio: 1 });
      await link.click();
      await expect(page).toHaveURL('/' + locale + '/' + route);
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('main h1').first()).toBeVisible();
    }
    await page.setViewportSize({ width: 899, height: 800 });
    await expect(page.locator('.hd-nav')).toBeHidden();
    await expect(page.locator('.app-tabs')).toBeVisible();
  });
}
