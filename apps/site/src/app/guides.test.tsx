import type { ShopProduct } from '@sf/shared';
import { createTranslator } from 'next-intl';
import { within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCTS } from '../../mock/data.ts';
import { GuideHint } from '@/components/guides/guide-hint';
import { GUIDES } from '@/content/guides';
import { api, ApiError } from '@/lib/api';
import { pageBlocks } from '@/lib/page-blocks';
import { DESCRIPTION_MAX, guideText, TITLE_MAX } from '@/lib/search-text';
import { messages, renderIntl } from '@/test/render';
import * as list from './[locale]/guides/page';
import * as one from './[locale]/guides/[slug]/page';

/** The shop's guides (§24, owner 2026-12-27), from their words to the page a buyer reads. */
type L = 'ar' | 'en';
let reading: L = 'ar';
vi.mock('next-intl/server', () => ({
  setRequestLocale: (l: L) => { reading = l; },
  getTranslations: async (o?: { locale: L; namespace: 'search' }) => createTranslator({ locale: o?.locale ?? reading, namespace: o?.namespace as never, messages: messages[o?.locale ?? reading] }),
}));
vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), notFound: () => { throw new Error('404'); } }));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: { products: vi.fn() } }));

const products = vi.mocked(api.products);
const answer = (data: ShopProduct[]) => products.mockResolvedValue({ data, meta: { page: 1, pageSize: 12, total: data.length, totalPages: 1 } } as Awaited<ReturnType<typeof api.products>>);
const bags = Array.from({ length: 6 }, (_, i): ShopProduct => ({ ...PRODUCTS[2]!, id: `b${i}`, slug: `bag-${i}`, stockBand: i === 1 ? 'OUT_OF_STOCK' : 'IN_STOCK' }));
beforeEach(() => { products.mockReset(); answer(bags); });

const show = async (locale: L, slug: string) => renderIntl(await one.default({ params: Promise.resolve({ locale, slug }) }), locale).container;
const things = (c: HTMLElement) => (JSON.parse(c.querySelector('script[type="application/ld+json"]')!.textContent!) as { '@graph': Record<string, unknown>[] })['@graph'];
const RIDERS_WORD = /موتوسيكل|موتسيكل/;

describe('the words of the guides', () => {
  it('each has its own address, of small letters', () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length);
    for (const g of GUIDES) expect(g.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
  it('changed on a real day, which has come', () => {
    for (const g of GUIDES) {
      expect(new Date(g.updated).toISOString().slice(0, 10)).toBe(g.updated);
      expect(g.updated <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), g.slug).toBe(true);
    }
  });
  it.each(GUIDES.map((g) => [g.slug, g] as const))('%s has the same parts in both languages, with headings read as headings', (_, g) => {
    const [ar, en] = [pageBlocks(g.body.ar), pageBlocks(g.body.en)];
    const shape = (b: typeof ar) => b.map((x) => [Boolean(x.heading), x.parts.map((p) => ('items' in p ? p.items.length : 'text'))]);
    expect(shape(ar)).toEqual(shape(en));
    expect(en.filter((b) => b.heading).length).toBeGreaterThan(3);
    // A question alone on the first line is not one: it would stand as a sentence over its list.
    for (const b of [...ar, ...en]) if (!b.heading) expect(b.parts).toHaveLength(1);
  });
  it.each(['ar', 'en'] as const)('%s: a title and a description of its own, whole in a result', (locale) => {
    const texts = GUIDES.map((g) => guideText(locale, g));
    for (const key of ['title', 'description'] as const) expect(new Set(texts.map((x) => x[key])).size).toBe(texts.length);
    for (const x of texts) {
      expect(x.title.length, x.title).toBeLessThanOrEqual(TITLE_MAX);
      expect(x.description.length, x.description).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(x.description.length, x.description).toBeGreaterThan(70);
    }
    expect(texts.some((x) => RIDERS_WORD.test(x.title))).toBe(locale === 'ar');
  });
  it('no price, and nothing about what is in stock', () => {
    for (const g of GUIDES) expect(JSON.stringify(g)).not.toMatch(/EGP|جنيه|in stock|sold out|نفد|free delivery|discount/i);
  });
});

describe.each(['ar', 'en'] as const)('a guide (%s)', (locale) => {
  const bag = GUIDES.find((g) => g.category === 'bags')!;
  it('has one heading, its text, what can be ordered of its category, and the others', async () => {
    const c = await show(locale, bag.slug);
    expect([...c.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([bag.title[locale]]);
    expect(c.querySelectorAll('.prose h2').length).toBe(pageBlocks(bag.body[locale]).filter((b) => b.heading).length);
    expect(products).toHaveBeenCalledWith(expect.objectContaining({ category: 'bags' }), expect.anything());
    // Four at most, and never a sold-out one.
    expect([...c.querySelectorAll('.pc h3 a')].map((a) => a.getAttribute('href'))).toEqual(['/p/bag-0', '/p/bag-2', '/p/bag-3', '/p/bag-4']);
    expect(c.querySelector('a[href="/c/bags"]')).not.toBeNull();
    expect([...c.querySelectorAll('.guide-list a')].map((a) => a.getAttribute('href'))).toEqual(GUIDES.filter((g) => g !== bag).map((g) => `/guides/${g.slug}`));
  });
  it("nothing a buyer reads says the riders' word", async () => {
    for (const g of GUIDES) {
      const c = await show(locale, g.slug);
      expect(c.textContent).not.toMatch(RIDERS_WORD);
      expect(c.innerHTML).not.toMatch(RIDERS_WORD);
    }
  });
  it.each([['no such category', () => answer([])], ['all sold out', () => answer([bags[1]!])], ['the API down', () => products.mockRejectedValue(new ApiError('NETWORK', 'down', 0))]])('%s: the guide stands without products, and leads to no empty category', async (_, set) => {
    set();
    const c = await show(locale, bag.slug);
    expect(c.querySelector('h1')).not.toBeNull();
    expect(c.querySelector('.pc, #guide-products, a[href^="/c/"]')).toBeNull();
  });
  it('tells a search engine who wrote it and when its words changed, and where it stands', async () => {
    const [article, trail] = things(await show(locale, bag.slug)) as [Record<string, unknown>, { itemListElement: { item: string }[] }];
    expect(article).toMatchObject({ '@type': 'Article', headline: bag.title[locale], inLanguage: locale, dateModified: bag.updated, author: { name: 'S&F Moto' }, publisher: { name: 'S&F Moto' } });
    expect(String(article!.headline).length).toBeLessThanOrEqual(110);
    expect(article).not.toHaveProperty('datePublished');
    expect(trail!.itemListElement.map((s) => s.item.replace(/^https?:\/\/[^/]+/, ''))).toEqual([`/${locale}`, `/${locale}/guides`, `/${locale}/guides/${bag.slug}`]);
  });
  it('one that is not there is not found, in its head and in its page', async () => {
    for (const slug of ['never-was', 'constructor', '', 'Choose-Helmet-Headset']) {
      await expect(one.generateMetadata({ params: Promise.resolve({ locale, slug }) })).rejects.toThrow('404');
      await expect(show(locale, slug)).rejects.toThrow('404');
    }
  });
  it('names itself and its other language, with its own picture', async () => {
    const m = await one.generateMetadata({ params: Promise.resolve({ locale, slug: bag.slug }) });
    expect(m.alternates).toEqual({ canonical: `/${locale}/guides/${bag.slug}`, languages: { ar: `/ar/guides/${bag.slug}`, en: `/en/guides/${bag.slug}`, 'x-default': `/en/guides/${bag.slug}` } });
    expect(m.openGraph!.images).toEqual([{ url: `/images/share/guide-${bag.slug}-${locale}.jpg`, width: 1200, height: 630, alt: bag.title[locale] }]);
  });
  it('the list has every guide once, under one heading', async () => {
    const c = renderIntl(await list.default({ params: Promise.resolve({ locale }) }), locale).container;
    expect(c.querySelectorAll('h1')).toHaveLength(1);
    expect([...c.querySelectorAll('h2 a')].map((a) => a.textContent)).toEqual(GUIDES.map((g) => g.title[locale]));
    expect(c.textContent).not.toMatch(RIDERS_WORD);
  });
  it('a category leads to the guides about it, and one with none says nothing', () => {
    const c = renderIntl(<GuideHint category="bluetooth-headsets" />, locale).container;
    expect(within(c).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(GUIDES.filter((g) => g.category === 'bluetooth-headsets').map((g) => `/guides/${g.slug}`));
    expect(renderIntl(<GuideHint category="gloves" />, locale).container.innerHTML).toBe('');
  });
});
