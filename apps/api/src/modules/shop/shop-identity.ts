import { JwtService } from '@nestjs/jwt';
import type { ShopSignIn } from '@prisma/client';
import { unauthorized } from '../../common/api-error';

const jwt = new JwtService();

/** Someone signed in to the store: `id` is a hash, the rest is what Google or Apple said of them. */
export interface Shopper {
  id: string;
  signIn?: ShopSignIn;
  email?: string;
  name?: string;
}

const SIGN_INS: Record<string, ShopSignIn> = {
  google: 'GOOGLE',
  apple: 'APPLE',
};

/** Text from outside, on one line and no longer than its field. Nothing left of it is nothing said. */
const said = (value: unknown, max: number) =>
  typeof value === 'string'
    ? value
        .replace(/\p{C}+/gu, ' ')
        .trim()
        .slice(0, max) || undefined
    : undefined;

// Only the storefront server issues these. Never accept office tokens or provider ID tokens here.
export function shopperFor(
  ticket: string | undefined,
  audience: string,
  secret?: string,
): Shopper {
  if (ticket && secret && secret.length >= 32) {
    try {
      const claims = jwt.verify<Record<string, unknown>>(ticket, {
        secret,
        algorithms: ['HS256'],
        issuer: 'sf-store',
        audience,
        maxAge: '60s',
      });
      if (typeof claims.sub === 'string' && /^[a-f0-9]{64}$/.test(claims.sub))
        return {
          id: claims.sub,
          signIn: Object.hasOwn(SIGN_INS, String(claims.provider))
            ? SIGN_INS[String(claims.provider)]
            : undefined,
          email: said(claims.email, 254),
          name: said(claims.name, 80),
        };
    } catch {
      // All failures have the same public response.
    }
  }
  throw unauthorized('SHOP_SESSION_EXPIRED', 'Please sign in again.');
}
