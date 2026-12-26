import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES } from '../../mock/data.ts';
import { SITE_ROOT } from '@/test/buyer-text';
import { y30 } from '@/test/fixtures';
import { GUIDES } from '@/content/guides';
import { CATEGORY_ART } from './category-art';
import { categoryCard, guideCard, pageCard, productPicture, SHARE_PAGES } from './share-picture';
import { webpSize } from './webp-size';

const file = (url: string) => join(SITE_ROOT, 'public', url);
/** The size a JPEG says it has: the first frame header after its segments. */
function jpegSize(b: Buffer) {
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1]! >= 0xc0 && b[i + 1]! <= 0xc2) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
  return null;
}

describe.each(['ar', 'en'] as const)('the cards for a shared link (%s)', (locale) => {
  const cards = [
    ...SHARE_PAGES.map((p) => pageCard(p, locale, p)),
    ...GUIDES.map((g) => guideCard(g.slug, locale, g.slug)),
    ...CATEGORY_ART.map((a) => ({ url: `/images/share/kind-${a.kind}-${locale}.jpg`, width: 1200, height: 630 })),
  ];
  it.each(cards.map((c) => [c.url, c] as const))('%s is there, of the size it says, and light enough for a chat', (url, c) => {
    const bytes = readFileSync(file(url));
    expect(jpegSize(bytes)).toEqual({ width: c.width, height: c.height });
    expect(bytes.length).toBeLessThan(100_000);
  });
});

it('nothing drawn is left behind that no page uses', () => {
  const used = new Set(['ar', 'en'].flatMap((l) => [...SHARE_PAGES, ...CATEGORY_ART.map((a) => `kind-${a.kind}`), ...GUIDES.map((g) => `guide-${g.slug}`)].map((n) => `${n}-${l}.jpg`)));
  expect(readdirSync(file('/images/share')).filter((f) => !used.has(f))).toEqual([]);
});

describe('a category and a product', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: Uint8Array | null, status = 206) => vi.mocked(fetch).mockResolvedValue(new Response(body as BodyInit | null, { status }));
  const bag = new Uint8Array(readFileSync(file('/images/categories/bag.webp')));
  const photo = (name: string) => ({ ...y30, images: [`https://m.example/${name}-original.webp`, 'https://m.example/second-original.webp'] });

  it('a category has the card of its kind, and one of no known kind has the parts', () => {
    expect(categoryCard(CATEGORIES[0]!, 'ar', 'x').url).toBe('/images/share/kind-headset-ar.jpg');
    const made = categoryCard({ slug: 'gloves', name: 'Gloves', nameAr: 'القفازات' }, 'en', 'Gloves');
    expect(made).toEqual({ url: '/images/share/kind-parts-en.jpg', width: 1200, height: 630, alt: 'Gloves' });
    expect(existsSync(file(made.url))).toBe(true);
  });
  it('a product shows its own first photo, at the light width, with its size and its name', async () => {
    answer(bag);
    expect(await productPicture(photo('a'), 'ar')).toEqual({ url: 'https://m.example/a-card.webp', width: 640, height: 623, alt: 'سماعة Y30' });
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('https://m.example/a-card.webp');
  });
  it('asks for a size once', async () => {
    answer(bag);
    await productPicture(photo('b'), 'en');
    await productPicture(photo('b'), 'ar');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['does not answer', () => vi.mocked(fetch).mockRejectedValue(new Error('timeout'))],
    ['is gone', () => answer(null, 404)],
    ['is not a picture', () => answer(new TextEncoder().encode('<html>'.repeat(20)))],
    ['is cut off', () => answer(bag.slice(0, 12))],
  ])('a photo that %s is still shown, without a size, and is asked for again', async (_what, set) => {
    set();
    expect(await productPicture(photo(`c-${_what}`), 'en')).toEqual({ url: `https://m.example/c-${_what}-card.webp`, alt: 'Y30 Headset' });
    answer(bag);
    expect(await productPicture(photo(`c-${_what}`), 'en')).toMatchObject({ width: 640 });
  });
  it('with no photo has the card of its category, and with no category the parts', async () => {
    expect((await productPicture({ ...y30, images: [] }, 'en')).url).toBe('/images/share/kind-headset-en.jpg');
    expect((await productPicture({ ...y30, images: [], category: null }, 'en')).url).toBe('/images/share/kind-parts-en.jpg');
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('reads the size from each of the three kinds of WebP', () => {
  const of = (kind: string, rest: number[]) => Uint8Array.from([...'RIFF\0\0\0\0WEBP'].map((c) => c.charCodeAt(0)).concat([...kind].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], rest));
  expect(webpSize(of('VP8X', [0, 0, 0, 0, 0x3f, 0x06, 0, 0xaf, 0x04, 0]))).toEqual({ width: 1600, height: 1200 });
  expect(webpSize(of('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x20, 0x03, 0x58, 0x02]))).toEqual({ width: 800, height: 600 });
  // Lossless: 14 bits each, one less than the size: 800 by 600.
  const bits = 799 | (599 << 14);
  expect(webpSize(of('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255, 0, 0, 0, 0, 0]))).toEqual({ width: 800, height: 600 });
  expect(webpSize(of('ANIM', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
});
