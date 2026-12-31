import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { RolesGuard } from '../../common/guards/roles.guard';
import { SURFACE_KEY } from '../../common/surface';
import { ShopCustomersController } from './shop-customers.controller';

/** Who may read the store's people (BUSINESS_LOGIC §24, 2026-12-31): core partners. Names, phones and addresses. */
describe('GET /shop/customers — core partners only', () => {
  const guard = new RolesGuard(new Reflector());
  const call = (method: 'list' | 'detail', role?: string): unknown => {
    const ctx = {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the handler is only a key the reflector reads metadata from
      getHandler: () => ShopCustomersController.prototype[method],
      getClass: () => ShopCustomersController,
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

  it.each(['list', 'detail'] as const)('%s', (method) => {
    expect(call(method, 'CORE_PARTNER')).toBe(true);
    for (const role of [
      'ADMIN_SUPPORT',
      'TEMP_INVESTOR',
      'EMPLOYEE',
      'CUSTOMER',
      undefined,
    ]) {
      expect(call(method, role)).toMatch(/^[A-Z_]+$/);
    }
  });

  it('is an office route: no public or portal token reaches it', () => {
    expect(
      new Reflector().get(SURFACE_KEY, ShopCustomersController),
    ).toBeUndefined();
  });
});
