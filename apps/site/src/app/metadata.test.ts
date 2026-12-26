import { createTranslator } from 'next-intl';
import type { Metadata } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES, CONFIG, PRODUCTS } from '../../mock/data.ts';
import { api, ApiError } from '@/lib/api';
import { messages } from '@/test/render';
import * as layout from './[locale]/layout';
import * as home from './[locale]/page';
import * as info from './[locale]/[page]/page';
import * as account from './[locale]/account/page';
import * as cart from './[locale]/cart/page';
import * as category from './[locale]/c/[slug]/page';
import * as checkout from './[locale]/checkout/page';
import * as confirm from './[locale]/confirm/[number]/page';
import * as order from './[locale]/order/[number]/page';
import * as preview from './[locale]/product-preview/page';
import * as product from './[locale]/p/[slug]/page';
import * as products from './[locale]/products/page';
import * as track from './[locale]/track/page';

/** What each page tells a search engine about itself (§24, "Being found on Google"). The whole site is read by tests/seo.spec.ts. */
type L = 'ar' | 'en';
vi.mock('next-intl/server', () => ({
  setRequestLocale: () => undefined,
  getMessages: async () => messages.ar,
  getTranslations: async (o: { locale: L; namespace: 'search' }) => createTranslator({ locale: o.locale, namespace: o.namespace, messages: messages[o.locale] }),
}));
vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  notFound: () => { throw new Error('404'); },
  redirect: (to: string) => { throw new Error(`to ${to}`); },
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: { config: vi.fn(), categories: vi.fn(), products: vi.fn(), product: vi.fn() },
}));

const list = vi.mocked(api.products);
beforeEach(() => {
  vi.mocked(api.config).mockResolvedValue(CONFIG);
  vi.mocked(api.categories).mockResolvedValue(CATEGORIES);
  vi.mocked(api.product).mockImplementation(async (slug) => {
    const p = PRODUCTS.find((x) => x.slug === slug);
    if (!p) throw new ApiError('NOT_FOUND', 'gone', 404);
    return p;
  });
  list.mockReset().mockImplementation(async (q) => {
    const all = PRODUCTS.filter((p) => !q.category || p.category?.slug === q.category);
    const size = 2;
    const page = q.page ?? 1;
    return { data: all.slice((page - 1) * size, page * size), meta: { page, pageSize: size, total: all.length, totalPages: Math.ceil(all.length / size) } } as Awaited<ReturnType<typeof api.products>>;
  });
});

const at = <P extends object>(params: P) => ({ params: Promise.resolve(params) });
const asked = (query: Record<string, string> = {}) => ({ searchParams: Promise.resolve(query) });
const named = (m: Metadata) => ({ canonical: m.alternates?.canonical, languages: m.alternates?.languages });
const itself = (locale: L, path: string) => ({ canonical: `/${locale}${path}`, languages: { ar: `/ar${path}`, en: `/en${path}`, 'x-default': `/ar${path}` } });

const PUBLIC: [string, (locale: L) => Promise<Metadata>][] = [
  ['', (locale) => home.generateMetadata(at({ locale }))],
  ['/products', (locale) => products.generateMetadata({ ...at({ locale }), ...asked() })],
  ...CATEGORIES.map((c): [string, (locale: L) => Promise<Metadata>] => [`/c/${c.slug}`, (locale) => category.generateMetadata({ ...at({ locale, slug: c.slug }), ...asked() })]),
  ...PRODUCTS.map((p): [string, (locale: L) => Promise<Metadata>] => [`/p/${p.slug}`, (locale) => product.generateMetadata(at({ locale, slug: p.slug }))]),
  ...['about', 'delivery-returns', 'privacy', 'terms'].map((page): [string, (locale: L) => Promise<Metadata>] => [`/${page}`, (locale) => info.generateMetadata(at({ locale, page }))]),
  ['/track', (locale) => track.generateMetadata(at({ locale }))],
];

describe.each(['ar', 'en'] as const)('the public pages (%s)', (locale) => {
  it.each(PUBLIC)('/%s names itself and its other language, and may be found', async (path, meta) => {
    const m = await meta(locale);
    expect(named(m)).toEqual(itself(locale, path));
    expect(m.robots).toBeUndefined();
    const title = (m.title as { absolute: string }).absolute;
    expect(m.openGraph).toMatchObject({ title, description: m.description, siteName: 'S&F Moto', url: `/${locale}${path}`, locale: locale === 'ar' ? 'ar_EG' : 'en_US' });
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', title });
    const [picture] = (m.openGraph as { images: { url: string }[] }).images;
    expect(picture).toMatchObject({ width: 1200, height: 630, alt: expect.stringMatching(/\S/) });
    expect(picture!.url).toMatch(new RegExp(`^/images/share/.*-${locale}\\.jpg$`));
  });

  it('each has a title and a description of its own', async () => {
    const all = await Promise.all(PUBLIC.map(([, meta]) => meta(locale)));
    expect(new Set(all.map((m) => (m.title as { absolute: string }).absolute)).size).toBe(PUBLIC.length);
    expect(new Set(all.map((m) => m.description)).size).toBe(PUBLIC.length);
  });
});

describe('the pages of one buyer', () => {
  const number = 'SF-1234567';
  it.each<[string, Metadata | Promise<Metadata>]>([
    ['cart', cart.generateMetadata(at({ locale: 'en' as const }))],
    ['checkout', checkout.generateMetadata(at({ locale: 'en' as const }))],
    ['account', account.generateMetadata({ ...at({ locale: 'en' as const }), ...asked() } as never)],
    ['order', order.generateMetadata(at({ locale: 'en' as const, number }))],
    ['confirm', confirm.generateMetadata(at({ locale: 'en' as const, number }))],
    ['product-preview', preview.metadata],
  ])('%s is never found, and names no other page as itself', async (_page, meta) => {
    const m = await meta;
    expect(m.robots).toMatchObject({ index: false });
    expect(m.alternates?.canonical ?? null).toBeNull();
    expect(m.alternates?.languages).toBeUndefined();
  });

  it('a page that says nothing about its address is not sent to the home page by the layout', async () => {
    expect((await layout.generateMetadata(at({ locale: 'ar' }))).alternates).toBeUndefined();
  });
});

describe('the lists', () => {
  const productsAt = (query: Record<string, string>) => products.generateMetadata({ ...at({ locale: 'en' as const }), ...asked(query) });
  const headsetsAt = (query: Record<string, string>) => category.generateMetadata({ ...at({ locale: 'ar' as const, slug: 'headsets' }), ...asked(query) });

  it('a later page names itself, in both languages, and says its number', async () => {
    expect(named(await productsAt({ page: '2' }))).toEqual(itself('en', '/products?page=2'));
    const m = await headsetsAt({ page: '2' });
    expect(named(m)).toEqual(itself('ar', '/c/headsets?page=2'));
    expect((m.title as { absolute: string }).absolute).toContain('صفحة 2');
  });
  it.each(['1', '0', '-3', 'x', ''])('page=%s is the list itself', async (page) => {
    expect(named(await productsAt({ page }))).toEqual(itself('en', '/products'));
  });
  it('another order is the same page', async () => {
    expect(named(await productsAt({ sort: 'price_desc' }))).toEqual(itself('en', '/products'));
    expect(named(await headsetsAt({ sort: 'newest', page: '2' }))).toEqual(itself('ar', '/c/headsets?page=2'));
  });
  it('a search is not to be found, its links are followed, and it names no address', async () => {
    for (const m of [await productsAt({ search: 'y30' }), await headsetsAt({ search: 'y30', page: '9', sort: 'newest' })]) {
      expect(m.robots).toEqual({ index: false, follow: true });
      expect(m.alternates).toBeUndefined();
      expect(m.openGraph).not.toHaveProperty('url');
    }
  });
  it('spaces alone are not a search', async () => {
    expect((await productsAt({ search: '   ' })).robots).toBeUndefined();
  });
  it('a page after the last goes to the last, keeping the order', async () => {
    await expect(productsAt({ page: '99' })).rejects.toThrow(/^to \/en\/products\?page=3$/);
    await expect(headsetsAt({ page: '3', sort: 'newest' })).rejects.toThrow(/^to \/ar\/c\/headsets\?sort=newest&page=2$/);
  });
  it('a later page of an empty list goes to the first', async () => {
    list.mockResolvedValue({ data: [], meta: { page: 2, pageSize: 12, total: 0, totalPages: 0 } } as unknown as Awaited<ReturnType<typeof api.products>>);
    await expect(productsAt({ page: '2' })).rejects.toThrow(/^to \/en\/products$/);
  });
  it('a category with nothing in it yet is not shown by a search engine', async () => {
    vi.mocked(api.categories).mockResolvedValue([{ ...CATEGORIES[0]!, productCount: 0 }]);
    list.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 12, total: 0, totalPages: 0 } } as unknown as Awaited<ReturnType<typeof api.products>>);
    expect((await headsetsAt({})).robots).toEqual({ index: false, follow: true });
  });
});

describe('what is not there', () => {
  it('is a 404 before anything is sent', async () => {
    await expect(product.generateMetadata(at({ locale: 'en' as const, slug: 'gone' }))).rejects.toThrow('404');
    await expect(category.generateMetadata({ ...at({ locale: 'en' as const, slug: 'none' }), ...asked() })).rejects.toThrow('404');
    await expect(info.generateMetadata(at({ locale: 'en' as const, page: 'nope' }))).rejects.toThrow('404');
  });
  it('is not what a shop that does not answer says: that is an error, or Google drops the page', async () => {
    const down = new ApiError('NETWORK', 'down', 0);
    vi.mocked(api.product).mockRejectedValue(down);
    vi.mocked(api.categories).mockRejectedValue(down);
    await expect(product.generateMetadata(at({ locale: 'en' as const, slug: 'y30-headset' }))).rejects.toThrow('down');
    await expect(category.generateMetadata({ ...at({ locale: 'en' as const, slug: 'headsets' }), ...asked() })).rejects.toThrow('down');
  });
});

/** A page that says "the shop did not answer" with a 200 is what a search engine then shows for it. */
it.each(['ar', 'en'] as const)('%s: when the API does not answer, no page is drawn at all', async (locale) => {
  vi.mocked(api.config).mockRejectedValue(new ApiError('NETWORK', 'down', 0));
  await expect(layout.default({ children: null, params: Promise.resolve({ locale }) })).rejects.toThrow('down');
});
