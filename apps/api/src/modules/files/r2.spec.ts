import { mediaStorage, publicMediaKey } from './r2';

const id = '023c25aa-50a2-4e41-b43e-21b171562ab9';
describe('Public image storage', () => {
  it('allows only the generated public webp paths', () => {
    for (const variant of ['card', 'thumb', 'original']) {
      expect(publicMediaKey(`products/${id}/${id}-${variant}.webp`)).toBe(true);
    }
    expect(publicMediaKey(`banners/${id}.webp`)).toBe(true);
    for (const key of ['../banners/' + id + '.webp', 'orders/a.pdf', 'products/a.png',
      `product-requests/${id}/${id}-card.webp`, 'payment-proofs/' + id + '.webp']) {
      expect(publicMediaKey(key)).toBe(false);
    }
  });
  it('rejects partial configuration', () => {
    const old = process.env;
    try {
      process.env = { R2_BUCKET: 'test' };
      expect(() => mediaStorage({put: jest.fn(), get: jest.fn(), delete: jest.fn()})).toThrow('Incomplete');
    } finally { process.env = old; }
  });
});
