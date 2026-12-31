import { expect, test } from '@playwright/test';

/**
 * Owner 2026-12-31: "when i refresh store there is a split second flash layout shift thats not acceptable". Read on a slowed
 * computer, as a phone is, and by the browser's own count of what moved without being touched.
 */
interface Moved { value: number; what: string[] }

for (const path of ['/en', '/ar', '/en/products', '/en/track', '/en/cart']) {
  test(`a refresh of ${path} moves nothing`, async ({ page }) => {
    await page.addInitScript(() => {
      const moved: Moved[] = [];
      Object.assign(window, { moved });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] })[]) {
          if (entry.hadRecentInput) continue;
          moved.push({ value: entry.value, what: entry.sources.map(({ node }) => (node instanceof Element ? `${node.closest('.hd, .opening-band') ? 'TOP ' : ''}${node.tagName.toLowerCase()}.${node.getAttribute('class') ?? ''}` : 'text')) });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'load' });
    const slow = await page.context().newCDPSession(page);
    await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.reload({ waitUntil: 'load' });
    // Awake: React has the search box, which is where the header used to grow.
    await page.waitForFunction(() => Object.keys(document.querySelector('.hd') ?? {}).some((k) => k.startsWith('__react')));
    await page.waitForTimeout(1500);
    const moved = await page.evaluate(() => (window as unknown as { moved: Moved[] }).moved);
    const said = JSON.stringify(moved);
    expect(moved.flatMap((m) => m.what).filter((w) => w.startsWith('TOP ')), said).toEqual([]);
    expect(moved.reduce((sum, m) => sum + m.value, 0), said).toBeLessThan(0.01);
  });
}
