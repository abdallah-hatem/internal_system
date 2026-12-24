import { expect, test } from '@playwright/test';

/**
 * Owner 2026-12-24: "cut the store fonts". Every page fetched 13 files, 285 KB, and drew with about half of them.
 * The wrong address for a font shows nowhere but here: the page still reads, in Arial.
 */
for (const locale of ['en', 'ar'] as const) {
  for (const path of ['', '/products', '/track', '/delivery-returns']) {
    test(`/${locale}${path} fetches the fonts it draws with, once each, and nothing else`, async ({ page }) => {
      const fetched: string[] = [];
      page.on('response', (r) => {
        if (!r.url().includes('.woff2')) return;
        fetched.push(r.url().split('/').pop()!);
        expect(r.status(), r.url()).toBe(200);
      });
      await page.goto(`/${locale}${path}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const drawn = () => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded' && !f.family.includes('Fallback')).map((f) => f.family.replace(/"/g, '')));
      // The wordmark and the language switch are on every page, each from its own small file.
      await expect.poll(drawn).toEqual(expect.arrayContaining(['archivo', locale === 'en' ? 'langAr' : 'langEn']));
      expect(new Set(fetched).size, fetched.join(', ')).toBe(fetched.length);
      await expect.poll(async () => (await drawn()).length).toBe(fetched.length);
    });
  }
}
