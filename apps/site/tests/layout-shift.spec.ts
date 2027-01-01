import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

/** The page as a slow line brings it: up to the products, then up to the third one, then the rest. */
async function inParts(site: string, path: string) {
  const html = await (await fetch(`${site}${path}`)).text();
  const best = html.indexOf('home-best');
  let third = best;
  for (let n = 0; n < 3; n++) third = html.indexOf('<article', third + 1);
  expect(best, 'the best sellers are on the page').toBeGreaterThan(0);
  expect(third, 'and hold three products').toBeGreaterThan(best);
  const cuts = [html.lastIndexOf('<', best), third, html.length];
  const server = createServer((req, res) => {
    void (async () => {
      if (req.url === path) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        let from = 0;
        for (const to of cuts) {
          res.write(html.slice(from, to));
          from = to;
          await new Promise((done) => setTimeout(done, 700));
        }
        res.end();
        return;
      }
      if (req.method !== 'GET') return void res.writeHead(204).end();
      const answer = await fetch(`${site}${req.url}`);
      res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? '' });
      res.end(Buffer.from(await answer.arrayBuffer()));
    })().catch(() => res.destroy());
  });
  await new Promise<void>((done) => server.listen(0, done));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}${path}`, close: () => server.close() };
}

for (const path of ['/en', '/ar']) {
  test(`${path} arriving in parts: the categories do not come first and then jump below the products`, async ({ page, baseURL }) => {
    const slow = await inParts(baseURL!, path);
    try {
      await page.addInitScript(() => {
        const moved: string[] = [];
        Object.assign(window, { moved });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & { value: number; sources: { node: Node | null }[] })[])
            for (const { node } of entry.sources) if (node instanceof Element && node.closest('.home-flow')) moved.push(`${entry.value.toFixed(3)} ${node.tagName} ${node.getAttribute('class') ?? ''}`);
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto(slow.url, { waitUntil: 'load' });
      const categories = page.locator('.home-flow > .sec:not(.home-best)');
      await expect(categories).toBeVisible();
      const moved = await page.evaluate(() => (window as unknown as { moved: string[] }).moved);
      expect(moved.filter((m) => / SECTION sec wrap$/.test(m))).toEqual([]);
    } finally {
      slow.close();
    }
  });
}
