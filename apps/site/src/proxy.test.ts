// @vitest-environment node
import { readdirSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import robots from './app/robots';
import { SAID } from './app/global-error';
import proxy, { config, oneSpelling } from './proxy';
import { siteUrl } from './lib/localise';
import ar from '../messages/ar.json';
import en from '../messages/en.json';

/** Whether Next hands this address to the proxy at all. */
const reaches = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

const ask = (path: string) => {
  const res = proxy(new NextRequest(`http://localhost:3002${path}`));
  const to = res.headers.get('location');
  return { status: res.status, to: to && to.replace('http://localhost:3002', ''), link: res.headers.get('link') };
};

/** One page, one address: every other way to write it leads there, for good (§24, "Being found on Google"). */
describe('addresses', () => {
  it.each([
    ['/', '/en'],
    ['/products', '/en/products'],
    ['/products?page=2&sort=newest', '/en/products?page=2&sort=newest'],
    ['/AR', '/ar'],
    ['/En/Products', '/en/products'],
    ['/ar/p/Y30-Headset', '/ar/p/y30-headset'],
    ['/en/C/Headsets?Search=Y30', '/en/c/headsets?Search=Y30'],
  ])('%s goes to %s for good', (from, to) => {
    expect(ask(from)).toMatchObject({ status: 308, to });
  });
  it("the bare address is English whatever the browser asks for, and whatever was read last", () => {
    for (const asks of ['ar-EG,ar;q=0.9', 'fr-FR', 'en-US']) {
      const res = proxy(new NextRequest('http://localhost:3002/', { headers: { 'accept-language': asks, cookie: 'NEXT_LOCALE=ar' } }));
      expect(res.headers.get('location'), asks).toBe('http://localhost:3002/en');
    }
  });
  it.each(['/ar', '/en/products?search=Y30', '/ar/order/SF-1234567', '/en/confirm/SF-1234567', '/ar/p/%D8%A7%D9%84'])('%s stays where it is', (path) => {
    expect(ask(path)).toMatchObject({ status: 200, to: null });
  });
  it("an order's number keeps its capitals whatever is wrong before it", () => {
    expect(oneSpelling('/EN/Order/SF-1234567')).toBe('/en/order/SF-1234567');
    expect(oneSpelling('/ar/P/%D8%A7ABC')).toBe('/ar/p/%D8%A7abc');
  });
  it('never sends anybody round in a circle, nor off the shop', () => {
    for (const path of ['/', '/AR/', '/EN//evil.example', '//evil.example', '//EVIL.example/x', '/ORDER/X', '/confirm']) {
      let at = path;
      for (let n = 0; n < 4; n++) {
        const { to } = ask(at);
        if (!to) break;
        expect(to, path).toMatch(/^\/(?!\/)/);
        expect(n, path).toBeLessThan(3);
        at = to;
      }
    }
  });
  it.each([['/ar/p/%E0%A4%A', '/ar/not-found'], ['/EN/c/%', '/en/not-found'], ['/%FF', '/en/not-found']])('%s, which nobody can read, is a page that is not there', (path, shown) => {
    const res = proxy(new NextRequest(`http://localhost:3002${path}`));
    expect(res.headers.get('x-middleware-rewrite')).toBe(`http://localhost:3002${shown}`);
    expect(res.headers.get('x-middleware-request-x-next-intl-locale')).toBe(shown.slice(1, 3));
  });
  it('leaves naming the other language to the page, which says it one way', () => {
    expect(ask('/ar').link).toBeNull();
  });
  it('keeps out of the files a search engine reads', () => {
    for (const path of ['/sitemap.xml', '/robots.txt', '/llms.txt', '/favicon.ico', '/feeds/products-ar.xml', '/images/share/home-ar.jpg', '/api/account/session', '/_next/static/chunks/a.js', '/ar/abc.txt'])
      expect(reaches(path), path).toBe(false);
    for (const path of ['/', '/products', '/ar/c/bags']) expect(reaches(path), path).toBe(true);
  });
  it('leaves every file in public/ alone', () => {
    const files = readdirSync('public', { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const path = `${f.parentPath}/${f.name}`.replace(/^public/, '');
      expect(reaches(path), path).toBe(false);
    }
  });
  // Seen on the live shop the hour it opened (2026-12-31): a name right after the shop's address was a 500, "the shop is broken".
  it.each(['/llms-full.txt', '/x/llms.txt', '/ads.txt', '/wp-login.php', '/.env', '/.git/config', '/wp-admin/setup.php', '/.well-known/security.txt', '/apple-touch-icon.png'])('%s is a page that is not there', (path) => {
    expect(reaches(path)).toBe(true);
    const res = proxy(new NextRequest(`http://localhost:3002${path}`));
    expect(res.headers.get('x-middleware-rewrite')).toBe('http://localhost:3002/en/not-found');
  });
});

describe('robots.txt', () => {
  const { rules, sitemap } = robots();
  const closed = (rules as { disallow: string[] }[]).flatMap((r) => r.disallow);
  it('lets a search engine read every page that has to tell it to stay out', () => {
    for (const page of ['cart', 'checkout', 'account', 'order/SF-1234567', 'confirm/SF-1234567', 'product-preview', 'products?search=x'])
      for (const l of ['ar', 'en']) expect(closed.filter((d) => `/${l}/${page}`.startsWith(d)), page).toEqual([]);
  });
  it('and what the pages are drawn from, but not the sign-in', () => {
    expect(closed.filter((d) => '/_next/static/x.js'.startsWith(d) || '/api/v1/public/shop/banners/a.webp'.startsWith(d) || '/images/a.webp'.startsWith(d))).toEqual([]);
    expect(closed).toEqual(['/api/account/']);
  });
  it('says where the site map is, by its whole address', () => {
    expect(sitemap).toBe(`${siteUrl()}/sitemap.xml`);
  });
});

it('the page for a shop that does not answer says what the messages say', () => {
  for (const [locale, m] of [['ar', ar], ['en', en]] as const) expect(SAID[locale]).toMatchObject({ title: m.error.title, body: m.error.body, retry: m.common.retry });
});
