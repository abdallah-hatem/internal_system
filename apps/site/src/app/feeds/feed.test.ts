// @vitest-environment jsdom
import { EGYPT_GOVERNORATES, type ShopConfig, type ShopProduct } from '@sf/shared';
import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, PRODUCTS } from '../../../mock/data.ts';
import { api, ApiError } from '@/lib/api';
import { messages } from '@/test/render';
import { GET } from './[file]/route';

/** The product file for Google Merchant Center (§24), read back as Google reads it: field by field from its XML. */
type L = 'ar' | 'en';
vi.mock('next-intl/server', () => ({
  getTranslations: async (o: { locale: L; namespace: 'search' }) => createTranslator({ locale: o.locale, namespace: o.namespace, messages: messages[o.locale] }),
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: { config: vi.fn(), products: vi.fn() } }));

const G = 'http://base.google.com/ns/1.0';
const photo = (n: number) => `https://media.example/p${n}-original.webp`;
const plain: ShopProduct = { ...PRODUCTS[1]!, images: [photo(1)] };
const fees = (feeEgp: string, count = 27) => EGYPT_GOVERNORATES.slice(0, count).map((g, i) => ({ governorate: g.code, nameEn: g.en, nameAr: g.ar, feeEgp: i === 3 ? feeEgp : '60.00' }));

const shop = (products: ShopProduct[], config: Partial<ShopConfig> = {}) => {
  vi.mocked(api.config).mockResolvedValue({ ...CONFIG, freeDeliveryFromEgp: null, ...config });
  vi.mocked(api.products).mockReset().mockImplementation(async (q) => {
    const [page, size] = [q.page ?? 1, 2];
    return { data: products.slice((page - 1) * size, page * size), meta: { page, pageSize: size, total: products.length, totalPages: Math.ceil(products.length / size) } } as Awaited<ReturnType<typeof api.products>>;
  });
};
const ask = (file: string) => GET(new Request(`http://localhost/feeds/${file}`), { params: Promise.resolve({ file }) });
async function items(locale: L = 'en') {
  const res = await ask(`products-${locale}.xml`);
  expect(res.status).toBe(200);
  const doc = new DOMParser().parseFromString(await res.text(), 'application/xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return [...doc.getElementsByTagName('item')].map((el) => {
    const all = (name: string) => [...el.getElementsByTagNameNS(G, name)].filter((x) => x.parentElement === el).map((x) => x.textContent!);
    const [shipping] = [...el.getElementsByTagNameNS(G, 'shipping')];
    return { all, one: (name: string) => all(name)[0], shipping: shipping && Object.fromEntries([...shipping.children].map((c) => [c.localName, c.textContent])) };
  });
}
beforeEach(() => shop([plain]));

describe('the product file', () => {
  it.each(['ar', 'en'] as const)('%s: a product as its page has it', async (locale) => {
    const [p] = await items(locale);
    expect(p!.one('id')).toBe('HS-Y30');
    expect(p!.one('title')).toBe(locale === 'ar' ? 'سماعة Y30 للموتوسيكل' : 'Y30 Headset for motorcycles');
    expect(p!.one('link')).toBe(`http://localhost:3002/${locale}/p/y30-headset`);
    expect(p!.one('image_link')).toBe(photo(1));
    expect(p!.one('price')).toBe('1500.00 EGP');
    expect(p!.one('availability')).toBe('in_stock');
    expect(p!.one('condition')).toBe('new');
    expect(p!.one('product_type')).toBe(locale === 'ar' ? 'السماعات' : 'Headsets');
    expect(p!.one('description')!.length).toBeGreaterThan(20);
  });

  it('on offer: the old price is the price, and what is paid is the sale price', async () => {
    shop([{ ...plain, priceEgp: '1200.00', oldPriceEgp: '1500.00' }, { ...plain, id: 'b', sku: 'B', oldPriceEgp: '1500.00' }]);
    const [on, off] = await items();
    expect([on!.one('price'), on!.one('sale_price')]).toEqual(['1500.00 EGP', '1200.00 EGP']);
    expect([off!.one('price'), off!.all('sale_price')]).toEqual(['1500.00 EGP', []]);
  });

  it('lists every product of every page, once, and leaves out only one without a photo', async () => {
    const many = PRODUCTS.map((p, i) => ({ ...p, images: i === 2 ? [] : [photo(i)] }));
    shop(many);
    expect((await items()).map((p) => p.one('id'))).toEqual(many.filter((_, i) => i !== 2).map((p) => p.sku));
  });

  it('names a maker only where the specifications do, and says "no barcode" only without one', async () => {
    const made = (value: string): ShopProduct => ({ ...plain, content: { ...plain.content!, specs: [{ label: 'Brand', labelAr: 'الماركة', value, valueAr: '' }] } });
    shop([made('Wayxin'), { ...made('N/A'), id: 'b', sku: 'B' }]);
    const [known, unknown] = await items();
    expect([known!.one('brand'), known!.one('identifier_exists')]).toEqual(['Wayxin', undefined]);
    expect([unknown!.one('brand'), unknown!.one('identifier_exists')]).toEqual([undefined, 'no']);
  });

  it('names, quotes and characters XML forbids break nothing', async () => {
    shop([{ ...plain, name: `Pro "Max" </g:title><g:price>1 EGP</g:price> & 'co'\u0007`, description: ']]> <script>x</script> & more' }]);
    const [p] = await items();
    expect(p!.one('title')).toContain(`Pro "Max" </g:title><g:price>1 EGP</g:price> & 'co'`);
    expect(p!.all('price')).toEqual(['1500.00 EGP']);
    expect(p!.one('description')).toContain(']]> <script>x</script> & more');
  });

  it('nothing written about it, no Arabic name, no category: it is still told, and nothing is made up', async () => {
    shop([{ ...plain, name: 'Bare hook', nameAr: null, description: null, descriptionAr: null, content: null, category: null } as unknown as ShopProduct]);
    for (const locale of ['ar', 'en'] as const) {
      const [p] = await items(locale);
      expect(p!.one('title')).toContain('Bare hook');
      expect(p!.one('description')).toContain('Bare hook');
      expect(p!.one('product_type')).toBeUndefined();
    }
  });

  it('keeps within what Google takes', async () => {
    shop([{ ...plain, sku: 'X'.repeat(51), name: `${'very long name '.repeat(20)}`, description: 'A sentence. '.repeat(900), images: Array.from({ length: 14 }, (_, i) => photo(i)) }]);
    const [p] = await items();
    expect(p!.one('id')).toBe(plain.id);
    expect(p!.one('title')!.length).toBeLessThanOrEqual(150);
    expect(p!.one('description')!.length).toBeLessThanOrEqual(5000);
    expect(p!.all('additional_image_link')).toHaveLength(10);
  });

  it('few left is in stock, without a count; sold out is out of stock', async () => {
    shop([{ ...plain, stockBand: 'LOW_STOCK' }, { ...plain, id: 'b', sku: 'B', stockBand: 'OUT_OF_STOCK' }]);
    const list = await items();
    expect(list.map((p) => p.one('availability'))).toEqual(['in_stock', 'out_of_stock']);
    for (const p of list) expect(p.all('quantity')).toEqual([]);
  });

  describe('delivery', () => {
    it('the highest fee, for the country, while every governorate has one', async () => {
      shop([plain], { deliveryFees: fees('140.00') });
      expect((await items())[0]!.shipping).toEqual({ country: 'EG', price: '140.00 EGP', min_transit_time: '1', max_transit_time: '7' });
    });
    it('is not told while a governorate is missing, or while the fees are all 0: that is not free delivery', async () => {
      for (const deliveryFees of [fees('140.00', 26), [], fees('140.00').map((f) => ({ ...f, feeEgp: '0.00' }))]) {
        shop([plain], { deliveryFees });
        expect((await items())[0]!.shipping).toBeUndefined();
      }
    });
    it('is free only from the amount the office switched on', async () => {
      const at = (priceEgp: string, sku: string): ShopProduct => ({ ...plain, id: sku, sku, priceEgp });
      shop([at('2999.99', 'under'), at('3000.00', 'on')], { deliveryFees: fees('140.00'), freeDeliveryFromEgp: '3000.00' });
      expect((await items()).map((p) => p.shipping!.price)).toEqual(['140.00 EGP', '0 EGP']);
    });
  });

  describe('never empty, and never half', () => {
    const refused = async (file = 'products-ar.xml') => {
      const res = await ask(file);
      expect(res.headers.get('x-robots-tag')).toBe('noindex');
      expect(await res.text()).toBe('');
      return res.status;
    };
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
    it('503 when the API is down, or stops half way', async () => {
      vi.mocked(api.products).mockRejectedValue(new ApiError('NETWORK', 'down', 0));
      expect(await refused()).toBe(503);
      shop(PRODUCTS.map((p) => ({ ...p, images: [photo(1)] })));
      const whole = vi.mocked(api.products).getMockImplementation()!;
      vi.mocked(api.products).mockImplementation(async (q, o) => { if (q.page === 2) throw new ApiError('ERROR', 'x', 500); return whole(q, o); });
      expect(await refused()).toBe(503);
      shop([plain]);
      vi.mocked(api.config).mockRejectedValue(new ApiError('NETWORK', 'down', 0));
      expect(await refused()).toBe(503);
    });
    it('503 for a shop with nothing in it, with no photo in it, or closed for maintenance', async () => {
      shop([]);
      expect(await refused()).toBe(503);
      shop([{ ...plain, images: [] }]);
      expect(await refused()).toBe(503);
      shop([plain], { maintenanceMode: true });
      expect(await refused()).toBe(503);
    });
    it('404 for any other name', async () => {
      for (const file of ['products-fr.xml', 'products.xml', 'products-ar.csv', 'x-products-ar.xml', 'products-.xml']) expect(await refused(file), file).toBe(404);
    });
  });

  it('is no page to find, and is asked for again after five minutes', async () => {
    const res = await ask('products-en.xml');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
  });
});
