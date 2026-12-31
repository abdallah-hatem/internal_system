import { expect, test } from '@playwright/test';

/**
 * Owner 2026-12-31: "when i refresh store there is a split second flash layout shift thats not acceptable". Read on a slowed
 * computer, as a phone is, and by the browser's own count of what moved without being touched.
 */
interface Moved { value: number; what: string[] }

for (const [path, orders] of [['/en', 0], ['/ar', 0], ['/en/products', 0], ['/en/track', 0], ['/en/track', 2], ['/ar/track', 3], ['/en/cart', 0], ['/en/account', 0], ['/en/order/SF-1234567', 0]] as const) {
  test(`a refresh of ${path} moves nothing${orders ? `, with ${orders} orders kept on the device` : ''}`, async ({ page }) => {
    await page.addInitScript((kept) => {
      if (kept) localStorage.setItem('sf-recent-orders', JSON.stringify(Array.from({ length: kept }, (_, i) => ({ number: `SF-123456${i}`, at: new Date(Date.now() - i * 864e5).toISOString() }))));
      const moved: Moved[] = [];
      Object.assign(window, { moved });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] })[]) {
          if (entry.hadRecentInput) continue;
          moved.push({ value: entry.value, what: entry.sources.map(({ node }) => (node instanceof Element ? `${node.closest('.hd, .opening-band') ? 'TOP ' : ''}${node.tagName.toLowerCase()}.${node.getAttribute('class') ?? ''}` : 'text')) });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    }, orders);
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
