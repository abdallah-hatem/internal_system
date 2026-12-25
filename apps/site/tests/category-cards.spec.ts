import { expect, test, type Page } from '@playwright/test';

const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}`;
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CUT = { x: 0.1, y: 0.2, width: 0.8, height: 0.5, ratio: 1 };
const LONG = { name: 'Waterproof luggage and accessories for long motorcycle journeys', nameAr: 'حقائب ومستلزمات مقاومة للماء لرحلات الدراجات النارية الطويلة' };
/** Of every kind: the first cut out, the second with its background, the third with no photo. The rest are cut out. */
const category = (n: number, over = {}) => ({
  id: `7d1c8a52-6c0e-4a5b-9f0b-0a1e2b3c4d${String(n).padStart(2, '0')}`, slug: `c${n}`, name: `Bags ${n}`, nameAr: `حقائب ${n}`, productCount: 1,
  imageUrl: n === 3 ? null : `https://photos.test/${n}-card.webp`, imageCutOut: n === 2 || n === 3 ? null : CUT, ...over,
});
const set = (categories: unknown) => fetch(`${MOCK}/__mock/categories`, { method: 'POST', body: JSON.stringify(categories) });

/** The page is kept for a minute, so the cards are put on the page the test is on by asking until it carries them. */
async function open(page: Page, locale: string, categories: { slug: string }[]) {
  await set(categories);
  const hrefs = categories.map((c) => `/${locale}/c/${c.slug}`);
  await expect(async () => {
    await page.goto(`/${locale}`);
    expect(await page.locator('.cat').evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual(hrefs);
  }).toPass({ timeout: 90_000 });
}
/** Each card, its picture and its name as they stand on the page. */
const measure = (page: Page) =>
  page.locator('.cat').evaluateAll((all) =>
    all.map((card) => {
      const box = (e: Element | null) => {
        const r = e!.getBoundingClientRect();
        return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), left: Math.round(r.left), right: Math.round(r.right) };
      };
      return { card: box(card), pic: box(card.querySelector('.cat-pic, .cat-icon .ic')), icon: Boolean(card.querySelector('.cat-icon')), name: box(card.querySelector('b')) };
    }),
  );

test.beforeEach(({ page }) => page.route('https://photos.test/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL })));
test.afterAll(() => set(null));

/** Owner 2026-12-25, "A, Big product": the rows are always full, the product comes out of the top, and the name is never under it. */
const ROWS = { phone: { 1: [1], 2: [1, 1], 3: [1, 1, 1], 4: [1, 1, 2], 5: [1, 1, 2, 1], 6: [1, 1, 2, 2] }, computer: { 1: [1], 2: [2], 3: [3], 4: [4], 5: [3, 2], 6: [3, 3] } };
test('one to six categories fill their rows, in both languages', async ({ page }, info) => {
  test.setTimeout(900_000);
  const rows = ROWS[info.project.name.startsWith('phone') ? 'phone' : 'computer'];
  for (const [count, expected] of Object.entries(rows)) {
    for (const locale of ['en', 'ar']) {
      await open(page, locale, Array.from({ length: Number(count) }, (_, i) => category(i + 1, i === 3 ? LONG : {})));
      const cards = await measure(page);
      const wrap = await page.locator('.cats').evaluate((e) => ({ left: Math.round(e.getBoundingClientRect().left), right: Math.round(e.getBoundingClientRect().right) }));
      const tops = [...new Set(cards.map((c) => c.card.top))];
      const what = `${count} ${locale}`;
      expect(tops.map((t) => cards.filter((c) => c.card.top === t).length), what).toEqual(expected);
      for (const t of tops) {
        const row = cards.filter((c) => c.card.top === t);
        expect(Math.min(...row.map((c) => c.card.left)), what).toBeCloseTo(wrap.left, -0.5);
        expect(Math.max(...row.map((c) => c.card.right)), what).toBeCloseTo(wrap.right, -0.5);
        // What comes out of the top meets neither the row above nor the heading.
        const above = Math.max(await page.locator('#cats-h').evaluate((e) => e.getBoundingClientRect().bottom + scrollY), ...cards.filter((c) => c.card.top < t).map((c) => c.card.bottom));
        for (const c of row) expect(c.pic.top, what).toBeGreaterThan(above);
      }
      for (const c of cards) {
        if (c.icon) expect(c.pic.top, what).toBeGreaterThan(c.card.top);
        else expect(c.pic.top, what).toBeLessThan(c.card.top - 20);
        expect(c.name.top, what).toBeGreaterThanOrEqual(c.pic.bottom);
        expect(c.name.bottom, what).toBeLessThan(c.card.bottom);
        expect(c.name.left >= c.card.left && c.name.right <= c.card.right, what).toBe(true);
      }
      // The product fills its window: the photo starts as far to the left and above as the product is into it. In both languages.
      const laid = await page.locator('.cat-pic:not(.cat-print)').evaluateAll((all) =>
        all.map((pic) => {
          const [w, i] = [pic.getBoundingClientRect(), pic.querySelector('img')!.getBoundingClientRect()];
          return [(w.left - i.left) / i.width, (w.top - i.top) / i.height, w.width / i.width, w.height / i.height].map((n) => n.toFixed(2)).join();
        }),
      );
      for (const l of laid) expect(l, what).toBe('0.10,0.20,0.80,0.50');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), what).toBeLessThanOrEqual(0);
    }
  }
});

test('nothing moves while the photos arrive, and a photo that never does leaves its icon', async ({ page }) => {
  test.setTimeout(240_000);
  let answer = () => {};
  const asked = new Promise<void>((go) => { answer = go; });
  await page.unroute('https://photos.test/**');
  await page.route('https://photos.test/**', async (r) => {
    await asked;
    await (r.request().url().includes('/1-') ? r.abort() : r.fulfill({ contentType: 'image/png', body: PIXEL }));
  });
  await set([1, 2, 4].map((n) => category(n)));
  await expect(async () => {
    await page.goto('/en', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cat')).toHaveCount(3, { timeout: 1500 });
  }).toPass({ timeout: 90_000 });
  await page.locator('.cats').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const before = (await measure(page)).map((c) => [c.card, c.name]);
  answer();
  await expect(page.locator('.cat').first().locator('.cat-icon svg')).toBeVisible();
  await expect.poll(() => page.locator('.cat img').evaluateAll((all) => all.map((i) => (i as HTMLImageElement).complete))).toEqual([true, true]);
  expect((await measure(page)).map((c) => [c.card, c.name])).toEqual(before);
});
