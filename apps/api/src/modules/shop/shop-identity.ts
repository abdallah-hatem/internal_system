import { JwtService } from '@nestjs/jwt';
import { unauthorized } from '../../common/api-error';

const jwt = new JwtService();

// Only the storefront server issues these. Never accept office tokens or provider ID tokens here.
export function shopperFor(
  ticket: string | undefined,
  audience: string,
  secret?: string,
): string {
  if (ticket && secret && secret.length >= 32) {
    try {
      const claims = jwt.verify<{ sub?: unknown }>(ticket, {
        secret,
        algorithms: ['HS256'],
        issuer: 'sf-store',
        audience,
        maxAge: '60s',
      });
      if (typeof claims.sub === 'string' && /^[a-f0-9]{64}$/.test(claims.sub))
        return claims.sub;
    } catch {
      // All failures have the same public response.
    }
  }
  throw unauthorized('SHOP_SESSION_EXPIRED', 'Please sign in again.');
}
