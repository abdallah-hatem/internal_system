import type { ShopProduct } from '@sf/shared';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { DESCRIPTION_MAX, TITLE_MAX } from '../src/lib/search-text';
import { webpSize } from '../src/lib/webp-size';

/**
 * Being found on Google (§24, owner 2026-12-27: "do we have amazing seo … and tests as well?"). The pages are read as a
 * search engine reads them: the HTML the server sends, without running a script, starting from the site map.
 */
const API = `http://localhost:${process.env.MOCK_PORT ?? '3011'}/api/v1`;
const GOOGLE = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' };
/** The address the pages give themselves. A server started by hand may name another than the one the tests go to. */
let named = '';

test.skip(({ viewport }) => viewport!.width > 900, 'what the server sends is the same for every screen');
test.beforeAll(async ({ request }) => {
  await request.post(`${API}/__mock/reset`);
  named = new URL((await (await request.get('/robots.txt')).text()).match(/^Sitemap: (.+)$/m)![1]!).origin;
});
test.afterAll(async ({ request }) => { await request.post(`${API}/__mock/reset`); });

type Thing = Record<string, unknown> & { '@type': string };
const get = (request: APIRequestContext, address: string) => request.get(address.replace(named, ''), { headers: GOOGLE, maxRedirects: 0 });

/** What a page says, from its HTML alone. What stands outside <head> is not read: Google does not take it from there. */
async function read(page: Page, address: string) {
  const res = await get(page.request, address);
  const said = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const all = (q: string, a: string) => [...doc.head.querySelectorAll(q)].map((e) => e.getAttribute(a) ?? '');
    return {
      lang: doc.documentElement.lang,
      titles: [...doc.head.querySelectorAll('title')].map((e) => e.textContent ?? ''),
      descriptions: all('meta[name="description"]', 'content'),
      canonical: all('link[rel="canonical"]', 'href'),
      languages: Object.fromEntries([...doc.head.querySelectorAll('link[rel="alternate"][hreflang]')].map((e) => [e.getAttribute('hreflang')!, e.getAttribute('href')!])),
      robots: all('meta[name="robots"], meta[name="googlebot"]', 'content').join(', '),
      og: Object.fromEntries([...doc.head.querySelectorAll('meta[property^="og:"]')].map((e) => [e.getAttribute('property')!.slice(3), e.getAttribute('content')!])),
      h1: [...doc.querySelectorAll('h1')].map((e) => (e.textContent ?? '').trim()),
      data: [...doc.querySelectorAll('script[type="application/ld+json"]')].map((e) => e.textContent ?? ''),
      links: [...doc.querySelectorAll('a[href]')].map((e) => e.getAttribute('href')!),
      refresh: doc.querySelector('meta[http-equiv="refresh"]')?.getAttribute('content')?.replace(/^\d+;url=/, ''),
    };
  }, await res.text());
  const things = said.data.flatMap((d) => (JSON.parse(d) as { '@graph': Thing[] })['@graph']);
  return { ...said, things, status: res.status(), header: res.headers()['x-robots-tag'] ?? '', to: res.headers().location };
}
const of = (things: Thing[], type: string) => things.filter((x) => x['@type'] === type);

function jpegSize(b: Buffer) {
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1]! >= 0xc0 && b[i + 1]! <= 0xc2) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
  return null;
}

/** What Google needs before it shows a product with its price ("merchant listing"), and what our own rules add. */
function checkProduct(x: Thing, photo: boolean) {
  expect(String(x.name).trim()).not.toBe('');
  if (photo) for (const i of x.image as string[]) expect(i).toMatch(/^https?:\/\//);
  const offer = x.offers as Record<string, unknown>;
  expect(Number(offer.price)).toBeGreaterThan(0);
  expect(offer.priceCurrency).toBe('EGP');
  expect(offer.availability).toMatch(/^https:\/\/schema\.org\/(InStock|LimitedAvailability|OutOfStock)$/);
  // Nothing the shop does not have, and nothing a lawyer has still to read (§24).
  expect(JSON.stringify(x)).not.toMatch(/aggregateRating|"review"|MerchantReturnPolicy|inventoryLevel/i);
}
function checkTrail(x: Thing) {
  const steps = x.itemListElement as { position: number; name: string; item: string }[];
  expect(steps.length).toBeGreaterThan(1);
  steps.forEach((s, i) => { expect(s.position).toBe(i + 1); expect(s.name.trim()).not.toBe(''); expect(s.item.startsWith(named)).toBe(true); });
}

const siteMap = async (request: APIRequestContext) => {
  const res = await get(request, '/sitemap.xml');
  const xml = await res.text();
  const entries = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, e]) => ({
    url: e!.match(/<loc>(.*?)<\/loc>/)![1]!,
    languages: Object.fromEntries([...e!.matchAll(/hreflang="(.*?)" href="(.*?)"/g)].map((m) => [m[1]!, m[2]!])),
  }));
  return { status: res.status(), entries };
};

test('every page of the site map, in both languages, is one a search engine can show', async ({ page }) => {
  test.setTimeout(240_000);
  const { status, entries } = await siteMap(page.request);
  expect(status).toBe(200);
  const urls = entries.map((e) => e.url);
  expect(new Set(urls).size).toBe(urls.length);
  for (const must of ['/ar', '/en', '/ar/products', '/ar/c/headsets', '/en/p/y30-headset', '/ar/about', '/en/track', '/ar/guides', '/en/guides/choose-helmet-headset']) expect(urls).toContain(`${named}${must}`);
  for (const never of ['cart', 'checkout', 'account', 'order', 'confirm', 'product-preview', '?']) expect(urls.filter((u) => u.includes(never))).toEqual([]);

  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  const pictures = new Map<string, string>();
  for (const { url, languages } of entries) {
    await test.step(url, async () => {
      const said = await read(page, url);
      expect(said.status).toBe(200);
      expect(said.header + said.robots).not.toMatch(/noindex/);
      const locale = url.slice(named.length + 1, named.length + 3);
      expect(said.lang).toBe(locale);
      expect(said.h1).toHaveLength(1);
      expect(said.h1[0]).not.toBe('');

      // Its own words, whole in a result.
      expect(said.titles).toHaveLength(1);
      expect(said.descriptions).toHaveLength(1);
      const [title, description] = [said.titles[0]!, said.descriptions[0]!];
      expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(title.length).toBeGreaterThan(10);
      expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(description.length).toBeGreaterThan(50);
      expect(titles.get(title), `the title of ${titles.get(title)}`).toBeUndefined();
      expect(descriptions.get(description), `the description of ${descriptions.get(description)}`).toBeUndefined();
      titles.set(title, url);
      descriptions.set(description, url);

      // It names itself, and its other language, which names it back: the site map holds both and each says the same.
      expect(said.canonical).toEqual([url]);
      expect(said.languages).toEqual(languages);
      expect(said.languages[locale]).toBe(url);
      expect(urls).toContain(said.languages[locale === 'ar' ? 'en' : 'ar']);
      expect(said.languages['x-default']).toBe(said.languages.en);

      expect(said.og).toMatchObject({ title, description, url, locale: locale === 'ar' ? 'ar_EG' : 'en_US' });
      expect(said.og['image:alt']).toBeTruthy();
      pictures.set(said.og.image!, `${said.og['image:width']}x${said.og['image:height']}`);

      const rest = url.slice(named.length + 3);
      if (rest === '') expect(said.things.map((x) => x['@type']).sort()).toEqual(['OnlineStore', 'WebSite']);
      else of(said.things, 'BreadcrumbList').forEach(checkTrail);
      if (/^\/(products|c\/)/.test(rest)) {
        const [list] = of(said.things, 'ItemList');
        const items = list!.itemListElement as { url: string }[];
        expect(items.length).toBeGreaterThan(0);
        for (const i of items) expect(urls).toContain(i.url);
        // And there is a link a search engine can follow to each.
        for (const i of items) expect(said.links).toContain(i.url.slice(named.length));
      }
      if (rest.startsWith('/guides/')) {
        const [guide] = of(said.things, 'Article');
        expect(guide!.headline).toBe(said.h1[0]);
        expect(guide!.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect((guide!.author as Thing).url).toBe(`${named}/`);
        for (const i of guide!.image as string[]) expect(i).toBe(said.og.image);
        expect(of(said.things, 'BreadcrumbList')).toHaveLength(1);
      }
      if (rest.startsWith('/p/')) {
        const products = of(said.things, 'Product');
        expect(products).toHaveLength(1);
        checkProduct(products[0]!, false);
        expect(of(said.things, 'BreadcrumbList')).toHaveLength(1);
      }
    });
  }
  for (const [picture, size] of pictures) {
    await test.step(picture, async () => {
      const res = await get(page.request, picture);
      expect(res.status()).toBe(200);
      const body = await res.body();
      const real = webpSize(body) ?? jpegSize(body);
      expect(`${real?.width}x${real?.height}`).toBe(size);
      expect(body.length).toBeLessThan(300_000); // WhatsApp leaves out a heavier one
    });
  }
});

test("one buyer's pages tell a search engine to stay out, where it can read it", async ({ page }) => {
  const robots = await (await get(page.request, '/robots.txt')).text();
  const closed = [...robots.matchAll(/^Disallow: (.+)$/gm)].map((m) => m[1]!.trim());
  const listed = (await siteMap(page.request)).entries.map((e) => e.url.slice(named.length));
  for (const l of ['ar', 'en']) {
    for (const path of ['cart', 'checkout', 'account', 'order/SF-1234567', 'confirm/SF-1234567', 'product-preview', 'products?search=y30', 'c/headsets?search=y30']) {
      await test.step(`/${l}/${path}`, async () => {
        const said = await read(page, `/${l}/${path}`);
        expect(said.status).toBe(200);
        expect(said.robots).toMatch(/noindex/);
        expect(said.canonical).toEqual([]);
        expect(said.languages).toEqual({});
        expect(closed.filter((d) => `/${l}/${path}`.startsWith(d))).toEqual([]);
        expect(listed).not.toContain(`/${l}/${path}`);
      });
    }
  }
});

test('the pages of a list: a sort is the same page, one after the last leads to the last', async ({ page }) => {
  const sorted = await read(page, '/en/products?sort=price_asc');
  expect(sorted.canonical).toEqual([`${named}/en/products`]);
  expect(sorted.robots).not.toMatch(/noindex/);
  for (const [from, to] of [['/en/products?page=9', '/en/products'], ['/ar/c/bags?page=5&sort=newest', '/ar/c/bags?sort=newest']] as const) {
    // All products shows its skeleton first, so its answer has begun when the last page is known: the way is then in the page,
    // which Google follows as a redirect too.
    const said = await read(page, from);
    expect(said.to?.replace(/^https?:\/\/[^/]+/, '') ?? said.refresh).toBe(to);
    expect(said.canonical).toEqual([]);
  }
});

test('an address has one spelling, and what is not there says so in its language', async ({ page }) => {
  for (const [from, to] of [['/', '/en'], ['/products', '/en/products'], ['/ar/', '/ar'], ['/EN/P/Y30-Headset', '/en/p/y30-headset']] as const) {
    const res = await get(page.request, from);
    expect(res.status(), from).toBe(308);
    expect(res.headers().location!.replace(/^https?:\/\/[^/]+/, ''), from).toBe(to);
  }
  for (const [l, title] of [['ar', 'الصفحة غير موجودة'], ['en', 'Page not found']] as const) {
    for (const path of ['guides/never-was', 'p/never-was', 'c/never-was', 'never-was', 'never/was', 'p/%E0%A4%A']) {
      const said = await read(page, `/${l}/${path}`);
      expect(said.status, `/${l}/${path}`).toBe(404);
      expect(said.titles[0], `/${l}/${path}`).toContain(title);
      expect(said.canonical, `/${l}/${path}`).toEqual([]);
    }
  }
});

test.describe('products that are hard to tell', () => {
  let n = 0;
  /** At an address nobody asked for before, so that the shop has kept nothing of it. */
  async function add(page: Page, over: Partial<ShopProduct>) {
    const [plain] = ((await (await page.request.get(`${API}/public/shop/products`)).json()) as { data: ShopProduct[] }).data;
    const slug = `seo-${Date.now().toString(36)}-${n++}`;
    await page.request.post(`${API}/__mock/products`, { data: { ...plain, id: crypto.randomUUID(), slug, badgeEn: null, badgeAr: null, ...over } });
    return slug;
  }

  test('quotes and a closing script in the name end nothing, and are said as they are', async ({ page }) => {
    const name = `Pro "Max" </script><script>window.hit=1</script> & 'co'`;
    const slug = await add(page, { name, nameAr: name });
    for (const l of ['ar', 'en']) {
      const said = await read(page, `/${l}/p/${slug}`);
      expect(said.status).toBe(200);
      expect(said.h1).toEqual([name]);
      expect(of(said.things, 'Product')[0]!.name).toBe(name);
      expect(said.canonical).toEqual([`${named}/${l}/p/${slug}`]);
    }
    await page.goto(`/en/p/${slug}`);
    await expect(page.locator('h1')).toHaveText(name);
    expect(await page.evaluate(() => 'hit' in window)).toBe(false);
  });

  test('no photo, no description and no Arabic name: still a title, a description and a picture', async ({ page }) => {
    const slug = await add(page, { name: 'Bare hook', nameAr: null, description: null, descriptionAr: null, content: null, images: [], category: null } as Partial<ShopProduct>);
    for (const l of ['ar', 'en']) {
      const said = await read(page, `/${l}/p/${slug}`);
      expect(said.status).toBe(200);
      expect(said.titles[0]).toContain('Bare hook');
      expect(said.descriptions[0]!.length).toBeGreaterThan(50);
      expect(said.og.image).toBe(`${named}/images/share/kind-parts-${l}.jpg`);
      const [product] = of(said.things, 'Product');
      checkProduct(product!, false);
      expect(product).not.toHaveProperty('image');
      expect(product).not.toHaveProperty('brand');
      expect(JSON.stringify(said.things)).not.toMatch(/null|undefined/);
    }
  });

  test('its own photo is the one shared, at the size the file has', async ({ page }) => {
    const photo = `${named}/images/categories/bag.webp`;
    const slug = await add(page, { images: [photo] });
    const said = await read(page, `/ar/p/${slug}`);
    expect(said.og.image).toBe(photo);
    const file = webpSize(await (await get(page.request, photo)).body())!;
    // It is left out when the photo is slow to answer, and never made up.
    if (said.og['image:width']) expect([said.og['image:width'], said.og['image:height']]).toEqual([String(file.width), String(file.height)]);
    checkProduct(of(said.things, 'Product')[0]!, true);
  });

  test('sold out is said, without a count; one taken off the shop is not there', async ({ page }) => {
    const slug = await add(page, { stockBand: 'OUT_OF_STOCK' });
    const said = await read(page, `/en/p/${slug}`);
    expect((of(said.things, 'Product')[0]!.offers as { availability: string }).availability).toBe('https://schema.org/OutOfStock');
    const gone = await add(page, {});
    await page.request.post(`${API}/__mock/products/${gone}`, { data: { gone: true } });
    for (const l of ['ar', 'en']) expect((await read(page, `/${l}/p/${gone}`)).status).toBe(404);
  });
});

test('when the API does not answer, no page says so with a 200, and the site map never shrinks', async ({ page }) => {
  const before = (await siteMap(page.request)).entries.map((e) => e.url);
  await page.request.post(`${API}/__mock/down`, { data: { down: true } });
  try {
    // It may still have what it read a moment ago. Fewer addresses is what it must never answer with.
    const now = await siteMap(page.request);
    if (now.status === 200) expect(now.entries.map((e) => e.url)).toEqual(before);
    else expect(now.status).toBeGreaterThanOrEqual(500);
    for (const l of ['ar', 'en']) expect((await get(page.request, `/${l}/p/unread-${Date.now()}`)).status()).toBeGreaterThanOrEqual(500);
  } finally {
    await page.request.post(`${API}/__mock/down`, { data: { down: false } });
  }
});

/** 2026-12-31: a part that broke on the server was drawn again by the browser, so the list looked right and was sent empty. */
for (const path of ['/en', '/en/products', '/ar/products', '/ar/c/headsets']) {
  test(`${path} leaves the server with its title and its products already in it`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    expect(html).toContain('<h1');
    expect(new Set(html.match(/href="\/(en|ar)\/p\/[a-z0-9-]+"/g)).size).toBeGreaterThan(1);
  });
}
