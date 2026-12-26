import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { RolesGuard } from '../../common/guards/roles.guard';
import { SURFACE_KEY } from '../../common/surface';
import { ShopPublicController } from './shop-public.controller';
import { ShopStatsController } from './shop-stats.controller';
import { perHundred } from './shop-stats.service';

/** Who may read the store's statistics (BUSINESS_LOGIC §25): core partners. They show what the store sold. */
describe('GET /shop/stats — core partners only', () => {
  const guard = new RolesGuard(new Reflector());
  const call = (
    method: 'read' | 'left' | 'visit',
    role: string | undefined,
  ): unknown => {
    const ctx = {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the handler is only a key the reflector reads metadata from
      getHandler: () => ShopStatsController.prototype[method],
      getClass: () => ShopStatsController,
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { id: 'u', role } : undefined }),
      }),
    } as unknown as ExecutionContext;
    try {
      return guard.canActivate(ctx);
    } catch (e) {
      return (e as { getResponse(): { code: string } }).getResponse().code;
    }
  };

  it.each(['read', 'left', 'visit'] as const)('%s', (method) => {
    expect(call(method, 'CORE_PARTNER')).toBe(true);
    for (const role of ['TEMP_INVESTOR', 'EMPLOYEE', 'CUSTOMER', undefined]) {
      expect(call(method, role)).toMatch(/^[A-Z_]+$/);
    }
  });

  it('is an office route: no public or portal token reaches it', () => {
    const reflector = new Reflector();
    expect(reflector.get(SURFACE_KEY, ShopStatsController)).toBeUndefined();
    expect(reflector.get(SURFACE_KEY, ShopPublicController)).toBe('public');
  });
});

describe('orders for every hundred visits', () => {
  it('has no answer without a visit, and is never more than a hundred', () => {
    expect(perHundred(0, 0)).toBeNull();
    expect(perHundred(0, 7)).toBe(0);
    expect(perHundred(1, 3)).toBe(33.3);
    expect(perHundred(7, 7)).toBe(100);
  });
});
