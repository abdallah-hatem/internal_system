import { expect, test, type Page } from '@playwright/test';

const MOCK = `http://localhost:${process.env.MOCK_PORT ?? '3011'}`;
const post = (path: string, body: unknown) => fetch(`${MOCK}/__mock/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** The page keeps the settings for a minute; the development server reads them again for a request that asks it to. */
async function open(page: Page, locale: string, settings: object, ready: (page: Page) => Promise<void>) {
  await post('reset', {});
  await post('config', settings);
  await page.setExtraHTTPHeaders({ 'cache-control': 'no-cache' });
  await expect(async () => {
    await page.goto(`/${locale}`);
    await ready(page);
  }).toPass({ timeout: 90_000 });
  await page.setExtraHTTPHeaders({});
  await page.evaluate(() => document.fonts.ready);
}
test.afterAll(() => post('reset', {}));

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** What is wrong with the tiles as they stand: words out of their tile, under its picture, or tiles of two sizes. */
const tileFaults = (page: Page) =>
  page.locator('.why > li').evaluateAll((tiles) => {
    const faults: string[] = [];
    // As wide as the words, as high as their lines: a font says it is taller than its letters are.
    const words = (e: Element) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const [across, down] = [range.getBoundingClientRect(), e.getBoundingClientRect()];
      return { left: across.left, right: across.right, top: down.top, bottom: down.bottom, air: parseFloat(getComputedStyle(e).fontSize) * 0.2 };
    };
    const sizes = new Set(tiles.map((t) => { const r = t.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
    if (sizes.size > 1 && tiles.length % 2 === 0) faults.push(`sizes ${[...sizes].join(' ')}`);
    for (const tile of tiles) {
      const box = tile.getBoundingClientRect();
      const [title, body] = [words(tile.querySelector('b')!), words(tile.querySelector('span')!)];
      const name = tile.textContent!;
      for (const w of [title, body]) if (w.left < box.left + 8 || w.right > box.right - 8 || w.top < box.top || w.bottom > box.bottom - 10) faults.push(`${name}: out of its tile`);
      for (const pic of tile.querySelectorAll('.ic, img')) {
        const p = pic.getBoundingClientRect();
        if (p.left < 0 || p.right > innerWidth) faults.push(`${name}: picture off the page`);
        // Letters do not fill their line, nor a drawing its square.
        const rim = p.height * 0.12;
        for (const w of [title, body]) if (p.left < w.right && p.right > w.left && p.bottom - rim > w.top + w.air && p.top + rim < w.bottom - w.air) faults.push(`${name}: words under the picture`);
      }
    }
    return faults;
  });

/** What is wrong with the footer: a link too small to press, words cut off, or two links in one place. */
const footerFaults = (page: Page) =>
  page.locator('.ft').evaluate((ft) => {
    const faults: string[] = [];
    const boxes = [...ft.querySelectorAll('a, .ft-pay li, .logo')].map((e) => ({ e, r: e.getBoundingClientRect(), name: e.getAttribute('aria-label') ?? e.textContent! }));
    for (const { e, r, name } of boxes) {
      if (e.tagName === 'A' && (r.width < 44 || r.height < 44)) faults.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.left < 0 || r.right > innerWidth || e.scrollWidth > Math.ceil(r.width)) faults.push(`${name}: cut off`);
      for (const o of boxes) if (o.e !== e && r.left < o.r.right - 1 && r.right > o.r.left + 1 && r.top < o.r.bottom - 1 && r.bottom > o.r.top + 1) faults.push(`${name}: over ${o.name}`);
    }
    return faults;
  });

const FULL = { contactEmail: 'the.very.long.name.of.the.orders.and.returns.department@motorcycle-accessories.example.com', social: ['facebook', 'instagram', 'tiktok', 'youtube'].map((n) => ({ network: n, url: `https://www.${n}.com/@example` })) };
const NOTHING = { whatsappNumber: '', phoneNumber: '', contactEmail: '', social: [], addressEn: '', addressAr: '', instapay: null, codEnabled: false };
const CASES = [
  { name: 'as the shop is', settings: {}, links: 11, tiles: 4 },
  { name: 'a long email and every social page', settings: FULL, links: 13, tiles: 4 },
  { name: 'the phone alone, and cash alone', settings: { ...NOTHING, phoneNumber: '+20 100 000 0000', codEnabled: true }, links: 7, tiles: 4 },
  { name: 'nothing filled in', settings: NOTHING, links: 6, tiles: 2 },
  { name: 'three tiles', settings: { instapay: null, codEnabled: false }, links: 11, tiles: 3 },
];

for (const { name, settings, links, tiles } of CASES) {
  test(`the tiles and the footer hold together: ${name}`, async ({ page }, info) => {
    test.setTimeout(400_000);
    const phone = info.project.name.startsWith('phone');
    for (const locale of ['en', 'ar']) {
      await open(page, locale, settings, async (p) => {
        await expect(p.locator('.ft a')).toHaveCount(links, { timeout: 1500 });
        await expect(p.locator('.why > li')).toHaveCount(tiles, { timeout: 1500 });
      });
      for (const width of phone ? [320, 360, 390] : [900, 1200, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const what = `${locale} ${width}`;
        expect(await sideways(page), what).toBeLessThanOrEqual(0);
        expect(await tileFaults(page), what).toEqual([]);
        expect(await footerFaults(page), what).toEqual([]);
        const rows = await page.locator('.why > li').evaluateAll((all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size);
        expect(rows, what).toBe(phone ? Math.ceil(tiles / 2) : 1);

        // The end of the page: the last of the footer stands clear of the phone's tab bar.
        await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        const [end, floor] = await page.evaluate(() => {
          const last = Math.max(...[...document.querySelectorAll('.ft a, .ft li')].map((e) => e.getBoundingClientRect().bottom));
          const bar = document.querySelector('.app-tabs')!;
          return [last, getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().top : innerHeight];
        });
        expect(end!, what).toBeLessThan(floor! - 12);
      }
    }
  });
}

test('the whole last tile opens WhatsApp, and there is air above the headset', async ({ page }) => {
  for (const locale of ['en', 'ar']) {
    await open(page, locale, {}, (p) => expect(p.locator('.why > li')).toHaveCount(4, { timeout: 1500 }));
    const tile = page.locator('.why > li').last();
    await tile.scrollIntoViewIfNeeded();
    const hit = await tile.evaluate((li) => {
      const r = li.getBoundingClientRect();
      return [[r.left + 24, r.top + 24], [r.right - 24, r.top + 24], [r.left + 24, r.bottom - 24], [r.right - 24, r.bottom - 24]].map(([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.getAttribute('href')?.split('?')[0]);
    });
    expect(hit).toEqual(Array(4).fill('https://wa.me/201000000000'));
    const air = await page.locator('.why-pic').evaluate((pic) => {
      const top = pic.getBoundingClientRect().top;
      return top - Math.max(...[...document.querySelectorAll('.cat, .pc')].map((e) => e.getBoundingClientRect().bottom).filter((b) => b <= top + 40));
    });
    expect(air).toBeGreaterThanOrEqual(32);
  }
});

test('nothing moves when the headset arrives', async ({ page }) => {
  let answer = () => {};
  const asked = new Promise<void>((go) => { answer = go; });
  await page.route('**/headset-cutout.webp*', async (r) => { await asked; await r.continue(); });
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  await page.locator('.why').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const pic = page.locator('.why-pic');
  const boxes = () => page.locator('.why > li, .why-pic, .ft').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return [r.top + scrollY, r.height].map(Math.round); }));
  expect(await pic.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(0);
  const before = await boxes();
  expect(before[0]![1]).toBeGreaterThan(80);
  answer();
  await expect.poll(() => pic.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(640);
  expect(await boxes()).toEqual(before);
});
