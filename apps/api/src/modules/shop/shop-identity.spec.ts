import { JwtService } from '@nestjs/jwt';
import { shopperFor } from './shop-identity';

const secret = 'a'.repeat(40);
const sub = 'b'.repeat(64);
const jwt = new JwtService({ secret });
const token = (
  aud: string,
  iss = 'sf-store',
  exp = Date.now() / 1000 + 60,
  who: Record<string, unknown> = {},
) => jwt.sign({ sub, aud, iss, exp: Math.floor(exp), ...who });

describe('storefront tickets', () => {
  it('accepts a ticket only for its purpose and checkout key', () => {
    const signed = token('checkout:one');
    expect(shopperFor(signed, 'checkout:one', secret).id).toBe(sub);
    expect(() => shopperFor(signed, 'checkout:two', secret)).toThrow();
    expect(() => shopperFor(signed, 'history', secret)).toThrow();
    expect(shopperFor(token('history'), 'history', secret).id).toBe(sub);
  });

  const told = (who: Record<string, unknown>) =>
    shopperFor(token('history', undefined, undefined, who), 'history', secret);

  it('says Google or Apple, and what they sent', () => {
    expect(
      told({ provider: 'google', email: 'a@b.test', name: 'محمد علي' }),
    ).toEqual({
      id: sub,
      signIn: 'GOOGLE',
      email: 'a@b.test',
      name: 'محمد علي',
    });
    expect(
      told({ provider: 'apple', email: 'x@relay.test', name: '' }),
    ).toEqual({
      id: sub,
      signIn: 'APPLE',
      email: 'x@relay.test',
      name: undefined,
    });
  });

  it("the store's version from before, and nonsense, are a person with nothing said of them", () => {
    const nothing = {
      id: sub,
      signIn: undefined,
      email: undefined,
      name: undefined,
    };
    for (const who of [
      {},
      { provider: 'facebook' },
      { provider: 'toString' },
      { provider: '__proto__', email: 5, name: ['a'] },
      { provider: null, email: '  ', name: '\u0000\n' },
    ])
      expect(told(who)).toEqual(nothing);
  });

  it('keeps no hidden characters and nothing longer than its field', () => {
    const { name, email } = told({
      provider: 'google',
      name: `A\u0000B\n${'c'.repeat(200)}`,
      email: 'e'.repeat(400),
    });
    expect(name).toMatch(/^A B c+$/);
    expect(name).toHaveLength(80);
    expect(email).toHaveLength(254);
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
