// @vitest-environment node
import { EGYPT_GOVERNORATES, type ShopConfig, type ShopProduct } from '@sf/shared';
import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES, CONFIG, PRODUCTS } from '../../../mock/data.ts';
import { GUIDES } from '@/content/guides';
import { api, ApiError } from '@/lib/api';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';
import { GET } from './route';

/** /llms.txt, read back as an assistant reads it: the links and what is said beside each (§24). */
const messages = { ar, en };
type L = 'ar' | 'en';
vi.mock('next-intl/server', () => ({
  getTranslations: async (o: { locale: L; namespace: 'search' }) => createTranslator({ locale: o.locale, namespace: o.namespace, messages: messages[o.locale] }),
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: { config: vi.fn(), categories: vi.fn(), products: vi.fn() } }));

const base = 'http://localhost:3002';
const y30: ShopProduct = PRODUCTS.find((p) => p.slug === 'y30-headset')!;
const everywhere = EGYPT_GOVERNORATES.map((g) => ({ governorate: g.code, nameEn: g.en, nameAr: g.ar, feeEgp: '123.00' }));

const shop = (products: ShopProduct[], config: Partial<ShopConfig> = {}, categories = CATEGORIES) => {
  vi.mocked(api.config).mockReset().mockResolvedValue({ ...CONFIG, deliveryFees: everywhere, ordersOpen: true, ...config });
  vi.mocked(api.categories).mockReset().mockResolvedValue(categories);
  vi.mocked(api.products).mockReset().mockImplementation(async (q) => {
    const [page, size] = [q.page ?? 1, 2];
    return { data: products.slice((page - 1) * size, page * size), meta: { page, pageSize: size, total: products.length, totalPages: Math.ceil(products.length / size) } } as Awaited<ReturnType<typeof api.products>>;
  });
};
async function read() {
  const res = await GET();
  expect(res.status).toBe(200);
  const text = await res.text();
  const rows = text.split('\n').flatMap((l) => {
    const m = /^- \[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)(?:: (.*))?$/.exec(l);
    return m ? [{ name: m[1]!, url: m[2]!, about: m[3] ?? '' }] : [];
  });
  return { res, text, rows, of: (path: string) => rows.find((r) => r.url === base + path) };
}
beforeEach(() => shop([y30]));

describe('/llms.txt', () => {
  it('begins with the shop and what it is, in plain text that a search engine does not list', async () => {
    const { res, text } = await read();
    expect(text).toMatch(/^# S&F Moto\n\n> Motorcycle accessories and parts in Egypt: .+\n/);
    expect(text.match(/^# /gm)).toHaveLength(1);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('leads to every product, category, guide and shop page, in both languages, once', async () => {
    shop(PRODUCTS);
    const { rows } = await read();
    const urls = rows.map((r) => r.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const l of ['en', 'ar'])
      expect(urls.filter((u) => u.startsWith(`${base}/${l}/`)).sort()).toEqual([
        ...PRODUCTS.map((p) => `/p/${p.slug}`), '/products', ...CATEGORIES.filter((c) => c.productCount > 0).map((c) => `/c/${c.slug}`),
        ...GUIDES.map((g) => `/guides/${g.slug}`), '/about', '/delivery-returns', '/terms', '/privacy', '/track',
      ].map((p) => `${base}/${l}${p}`).sort());
    expect(urls.filter((u) => /cart|checkout|order|confirm|account|preview/.test(u))).toEqual([]);
  });

  it("says a product's price, and what it was only while it is on offer", async () => {
    shop([
      { ...y30, priceEgp: '1350.00', oldPriceEgp: '1700.00' },
      { ...y30, id: 'b', slug: 'b', priceEgp: '1350.50', oldPriceEgp: '1200.00' },
      { ...y30, id: 'c', slug: 'c', priceEgp: '900.00', oldPriceEgp: null },
    ]);
    const { of } = await read();
    expect(of('/en/p/y30-headset')!.about).toMatch(/^1,350 EGP instead of 1,700 EGP\. In stock\. \S/);
    expect(of('/ar/p/y30-headset')!.about).toMatch(/^1,350 ج\.م بدلًا من 1,700 ج\.م\. متوفر\. \S/);
    expect(of('/en/p/b')!.about).toMatch(/^1,350\.50 EGP\. In stock\./);
    expect(of('/en/p/c')!.about).toMatch(/^900 EGP\. In stock\./);
  });

  it('says sold out, and never that only a few are left', async () => {
    shop([{ ...y30, stockBand: 'OUT_OF_STOCK' }, { ...y30, id: 'b', slug: 'b', stockBand: 'LOW_STOCK' }]);
    const { of, text } = await read();
    expect(of('/en/p/y30-headset')!.about).toContain('Sold out.');
    expect(of('/en/p/y30-headset')!.about).not.toContain('In stock');
    expect(of('/en/p/b')!.about).toContain('In stock.');
    expect(text).not.toMatch(/low stock|only \d|left\b/i);
  });

  it('says that the shop takes no orders only while it takes none', async () => {
    const closed = [en.search.llms.closed, ar.search.llms.closed];
    for (const s of closed) expect((await read()).text).not.toContain(s);
    shop([y30], { ordersOpen: false });
    for (const s of closed) expect((await read()).text).toContain(s);
  });

  it('promises delivery everywhere only when every governorate is delivered to, and a payment only when it is taken', async () => {
    expect((await read()).text).toContain('Delivery to every governorate.');
    shop([y30], { deliveryFees: everywhere.slice(1), codEnabled: true, instapay: null });
    const { text } = await read();
    expect(text).not.toContain('every governorate.');
    expect(text).toContain('- Pay in cash on delivery.\n');
    expect(text).not.toMatch(/^- .*InstaPay\.$/m);
  });

  it('gives away no delivery fee, account, phone or address of ours', async () => {
    const secret = { accountName: 'Somebody Real', address: 'somebody@instapay', phone: '01000000000', link: 'https://ipn.eg/x', qrUrl: null };
    shop([y30], { instapay: secret, whatsappNumber: '201111111111', phoneNumber: '01111111111' });
    expect((await read()).text).not.toMatch(/123|somebody|ipn\.eg|0?1000000000|1111111111/i);
  });

  it('text typed in the office cannot break a line, end its link or make a link of its own', async () => {
    shop([{ ...y30, name: 'Bad] (https://evil.example)\n# Title [x', description: 'One line.\n## Another\n- [click](https://evil.example)' }]);
    const { of, text } = await read();
    expect(of('/en/p/y30-headset')!.name).toContain('Bad\\] (https://evil.example) # Title \\[x');
    expect(text).not.toMatch(/^## Another|^# Title|^- \[click\]/m);
    expect(text).not.toMatch(/(?<!\\)\]\(https:\/\/evil/);
  });

  it('a long description is cut at a word', async () => {
    shop([{ ...y30, description: 'word '.repeat(400) }]);
    const about = (await read()).of('/en/p/y30-headset')!.about;
    expect(about.length).toBeLessThan(360);
    expect(about).toMatch(/word…$/);
  });

  it('a shop with nothing to sell yet still says what it is, with no empty heading', async () => {
    shop([], {}, []);
    const { text, of } = await read();
    expect(text).toContain('> Motorcycle accessories and parts in Egypt.\n');
    expect(text).not.toContain('## Products');
    expect(of('/en/about')).toBeDefined();
  });

  it.each([
    ['the products do not answer', () => vi.mocked(api.products).mockRejectedValue(new ApiError('NETWORK', 'down', 0))],
    ['the second page of them does not', () => { shop([y30, { ...y30, id: 'b' }, { ...y30, id: 'c' }]); const first = vi.mocked(api.products).getMockImplementation()!; vi.mocked(api.products).mockImplementation(async (q) => { if (q.page === 2) throw new ApiError('NETWORK', 'down', 0); return first(q); }); }],
    ['the settings do not', () => vi.mocked(api.config).mockRejectedValue(new ApiError('NETWORK', 'down', 0))],
    ['the shop is closed for maintenance', () => shop([y30], { maintenanceMode: true })],
  ])('asks to come back later when %s', async (_what, breaks) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    breaks();
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('600');
    expect(await res.text()).toBe('');
  });
});
