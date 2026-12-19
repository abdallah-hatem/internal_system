import { JwtService } from '@nestjs/jwt';
import { shopperFor } from './shop-identity';

const secret = 'a'.repeat(40);
const sub = 'b'.repeat(64);
const jwt = new JwtService({ secret });
const token = (aud: string, iss = 'sf-store', exp = Date.now() / 1000 + 60) =>
  jwt.sign({ sub, aud, iss, exp: Math.floor(exp) });

describe('storefront tickets', () => {
  it('accepts a ticket only for its purpose and checkout key', () => {
    const signed = token('checkout:one');
    expect(shopperFor(signed, 'checkout:one', secret)).toBe(sub);
    expect(() => shopperFor(signed, 'checkout:two', secret)).toThrow();
    expect(() => shopperFor(signed, 'history', secret)).toThrow();
    expect(shopperFor(token('history'), 'history', secret)).toBe(sub);
  });

  it('refuses missing, invalid, expired and office credentials', () => {
    for (const t of [
      undefined,
      '',
      'invalid',
      token('history', 'sf-store', 1),
      token('history', 'office'),
    ]) {
      expect(() => shopperFor(t, 'history', secret)).toThrow();
    }
    expect(() => shopperFor(token('history'), 'history', undefined)).toThrow();
    expect(() =>
      shopperFor(token('history'), 'history', 'x'.repeat(40)),
    ).toThrow();
  });
});
