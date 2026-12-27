import { EGYPT_GOVERNORATES, type ShopConfig, type ShopProduct } from '@sf/shared';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JsonLd } from '@/components/seo/json-ld';
import { config, y30 } from '@/test/fixtures';
import { internationalNumber, siteUrl } from './localise';
import { breadcrumbs, deliveryForAll, deliveryPolicy, makerOf, product, productList, productTrail, shopAndSite, type Thing } from './structured-data';

const base = siteUrl();
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a tree of schema.org things, read by path
const everywhere = (feeEgp = '80.00'): ShopConfig['deliveryFees'] => EGYPT_GOVERNORATES.map((g) => ({ governorate: g.code, nameEn: g.en, nameAr: g.ar, feeEgp }));
const delivering = (over: Partial<ShopConfig> = {}): ShopConfig => ({ ...config, deliveryFees: everywhere(), freeDeliveryFromEgp: null, ...over });
const spec = (label: string, value: string, labelAr = '') => ({ label, labelAr, value, valueAr: '' });
const withSpecs = (...specs: ReturnType<typeof spec>[]): ShopProduct => ({ ...y30, content: { full: '', fullAr: '', features: [], featuresAr: [], fit: '', fitAr: '', box: '', boxAr: '', specs } });

describe('a product', () => {
  const y = (over: Partial<ShopProduct> = {}, locale: 'ar' | 'en' = 'en') => product(locale, { ...y30, ...over }, config) as Any;

  it('has what Google requires of an offer', () => {
    const p = y({ images: ['https://m.example/a-original.webp'] });
    expect(p).toMatchObject({ '@type': 'Product', name: 'Y30 Headset', sku: 'HS-Y30', image: ['https://m.example/a-original.webp'], category: 'Headsets' });
    expect(p.offers).toMatchObject({
      '@type': 'Offer', price: '1500.00', priceCurrency: 'EGP', url: `${base}/en/p/y30-headset`,
      availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'OnlineStore', '@id': `${base}/#shop`, name: 'S&F Moto' },
    });
  });
  it.each([['IN_STOCK', 'InStock'], ['LOW_STOCK', 'LimitedAvailability'], ['OUT_OF_STOCK', 'OutOfStock']] as const)('%s is said as %s, and never how many', (stockBand, said) => {
    const p = y({ stockBand });
    expect(p.offers.availability).toBe(`https://schema.org/${said}`);
    expect(JSON.stringify(p)).not.toMatch(/inventoryLevel|quantity/i);
  });
  it('on offer, is sold at the new price and says the old one is crossed out', () => {
    const { offers } = y({ priceEgp: '1200.00', oldPriceEgp: '1500.00' });
    expect(offers.price).toBe('1200.00');
    expect(offers.priceSpecification).toMatchObject({ priceType: 'https://schema.org/StrikethroughPrice', price: '1500.00', priceCurrency: 'EGP' });
    expect(y({ oldPriceEgp: '1500.00' }).offers).not.toHaveProperty('priceSpecification');
  });
  it('claims no reviews, no ratings and no return policy', () => {
    expect(JSON.stringify([y(), ...shopAndSite(config), ...deliveryPolicy(delivering())])).not.toMatch(/review|rating|return/i);
  });
  it('with nothing but a name and a price says nothing empty', () => {
    const p = y({ images: [], description: null, descriptionAr: null, content: null, category: null, nameAr: null }, 'ar');
    expect(p.name).toBe('Y30 Headset');
    for (const key of ['image', 'description', 'category', 'brand', 'additionalProperty']) expect(p, key).not.toHaveProperty(key);
    expect(productTrail('الرئيسية', 'ar', { ...y30, category: null })).toHaveLength(2);
  });

  it('names no maker unless its own specifications do: it is not ours', () => {
    expect(y()).not.toHaveProperty('brand');
    expect((product('ar', withSpecs(spec('Bluetooth', '5.3'), spec('Brand', 'Vimoto', 'الماركة')), config) as Any).brand).toEqual({ '@type': 'Brand', name: 'Vimoto' });
    for (const row of [spec('BRAND', 'Vimoto'), spec('Manufacturer:', ' Vimoto '), spec('Made', 'Vimoto', 'الشركة المصنّعة'), spec('x', 'Vimoto', 'العلامة التجارية')]) expect(makerOf(withSpecs(row)), row.label + row.labelAr).toBe('Vimoto');
    for (const row of [spec('Phone brand', 'Samsung'), spec('Made in', 'China'), spec('Works with', 'Honda'), spec('Brand', 'N/A'), spec('Brand', 'Generic'), spec('Brand', 'no brand'), spec('Brand', '-'), spec('Brand', 'بدون ماركة'), spec('Brand', 'x'.repeat(71))])
      expect(makerOf(withSpecs(row)), `${row.label}: ${row.value}`).toBeNull();
  });
});

describe('delivery', () => {
  const offer = (c: ShopConfig) => (product('en', y30, c) as Any).offers;

  it('is said once for the whole country: the highest fee and the longest wait', () => {
    const fees = everywhere();
    fees[5] = { ...fees[5]!, feeEgp: '140.00' };
    const [shop] = deliveryPolicy(delivering({ deliveryFees: fees })) as Any[];
    expect(shop!['@id']).toBe(`${base}/#shop`);
    const [only, ...rest] = shop!.hasShippingService.shippingConditions;
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ shippingDestination: { addressCountry: 'EG' }, shippingRate: { maxValue: '140.00', currency: 'EGP' }, transitTime: { duration: { minValue: 1, maxValue: 7, unitCode: 'DAY' } } });
    expect(offer(delivering()).shippingDetails.hasShippingService['@id']).toBe(shop!.hasShippingService['@id']);
  });
  it.each<[string, Partial<ShopConfig>]>([
    ['no fee is set', { deliveryFees: [] }],
    ['one governorate is not delivered to', { deliveryFees: everywhere().slice(1) }],
    ['every fee is 0: nobody set them, it is not free', { deliveryFees: everywhere('0.00') }],
  ])('says nothing when %s', (_when, over) => {
    expect(deliveryPolicy(delivering(over))).toEqual([]);
    expect(offer(delivering(over))).not.toHaveProperty('shippingDetails');
    expect(JSON.stringify(offer(delivering(over)))).not.toMatch(/"0(\.00)?"/);
  });
  it('says free only from the amount the office switched on', () => {
    expect(deliveryForAll(delivering({ freeDeliveryFromEgp: '0.00' }))!.freeFromEgp).toBeNull();
    const [shop] = deliveryPolicy(delivering({ freeDeliveryFromEgp: '3000.00' })) as Any[];
    const [paid, free] = shop!.hasShippingService.shippingConditions;
    expect(paid).toMatchObject({ orderValue: { minValue: '0', maxValue: '2999.99' }, shippingRate: { maxValue: '80.00' } });
    expect(free).toMatchObject({ orderValue: { minValue: '3000.00' }, shippingRate: { value: '0' } });
  });
});

describe('the shop and its site', () => {
  it('says how to reach it, with the number as it is dialled from anywhere', () => {
    const [shop, site] = shopAndSite({ ...config, brandNameEn: 'S&F Moto', brandNameAr: 'S&F موتو', phoneNumber: '0100 000 0000' }) as Any[];
    expect(shop).toMatchObject({
      '@type': 'OnlineStore', name: 'S&F Moto', alternateName: ['S&F موتو', 'S&F'], url: `${base}/`, logo: `${base}/images/sf-email-avatar.png`,
      telephone: '+201000000000', email: 'shop@example.com', contactPoint: { telephone: '+201000000000' }, sameAs: ['https://www.facebook.com/example', 'https://www.instagram.com/example'],
    });
    expect(site).toMatchObject({ '@type': 'WebSite', name: 'S&F Moto', url: `${base}/`, publisher: { '@id': shop!['@id'] } });
  });
  it('says nothing about what the office left empty', () => {
    const [shop] = shopAndSite({ ...config, phoneNumber: ' ', contactEmail: '', social: [] });
    for (const key of ['telephone', 'email', 'contactPoint', 'sameAs']) expect(shop, key).not.toHaveProperty(key);
  });
  it.each([['+20 100 000 0000', '201000000000'], ['0100 000 0000', '201000000000'], ['0020 100 000 0000', '201000000000'], ['', null], ['call us', null]])('%s is dialled %s', (typed, dialled) => {
    expect(internationalNumber(typed)).toBe(dialled);
  });
});

it('a trail and a list count from the right place, with whole addresses', () => {
  expect(breadcrumbs('ar', productTrail('الرئيسية', 'ar', y30))).toMatchObject({
    itemListElement: [
      { position: 1, name: 'الرئيسية', item: `${base}/ar` },
      { position: 2, name: 'السماعات', item: `${base}/ar/c/headsets` },
      { position: 3, name: 'سماعة Y30', item: `${base}/ar/p/y30-headset` },
    ],
  });
  expect(productList('en', 'Headsets', [y30], 13)).toMatchObject([{ '@type': 'ItemList', itemListElement: [{ position: 13, url: `${base}/en/p/y30-headset` }] }]);
  expect(productList('en', 'Headsets', [])).toEqual([]);
});

describe('on the page', () => {
  it('a name with quotes and a script tag neither ends the script nor changes', () => {
    const name = `12" </script><script>alert(1)</script> & 'Pro'`;
    const { container } = render(<JsonLd things={[product('en', { ...y30, name }, config)]} />);
    const script = container.querySelectorAll('script');
    expect(script).toHaveLength(1);
    expect(script[0]!.innerHTML).not.toContain('<');
    expect((JSON.parse(script[0]!.innerHTML) as { '@graph': Thing[] })['@graph'][0]!.name).toBe(name);
  });
  it('nothing to say draws nothing', () => {
    expect(render(<JsonLd things={[]} />).container.innerHTML).toBe('');
  });
});
