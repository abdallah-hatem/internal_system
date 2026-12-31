import { JwtService } from '@nestjs/jwt';

import {
  RATE_LIMIT_KEY,
  type RateLimitRule,
} from '../../common/guards/rate-limit.guard';
import { ShopPublicController } from './shop-public.controller';

/** Whose details are saved or removed (BUSINESS_LOGIC §24, 2026-12-31): the store's own ticket says it, and nothing else. */
describe('POST /public/shop/account/details', () => {
  const secret = 'a'.repeat(40);
  const me = 'b'.repeat(64);
  const other = 'c'.repeat(64);
  const jwt = new JwtService({ secret });
  const ticket = (aud: string, more: object = {}, seconds = 60) =>
    jwt.sign({
      sub: me,
      provider: 'google',
      aud,
      iss: 'sf-store',
      exp: Math.floor(Date.now() / 1000) + seconds,
      ...more,
    });

  function shop() {
    const save = jest.fn().mockResolvedValue(undefined);
    const remove = jest.fn().mockResolvedValue(undefined);
    const nothing = {} as never;
    const history = (who: string) =>
      Promise.resolve({ delivery: { name: who }, kept: true, orders: ['x'] });
    const controller = new ShopPublicController(
      { get: () => secret } as never,
      nothing,
      nothing,
      { history } as never,
      nothing,
      nothing,
      nothing,
      { save, remove } as never,
    );
    const req = (t?: string) =>
      ({
        get: (h: string) => (h === 'x-shop-ticket' ? t : undefined),
      }) as never;
    return { controller, save, remove, req };
  }

  it('saves for the person the ticket names, whatever the body claims', async () => {
    const { controller, save, req } = shop();
    const body = { shopper: other, shopperId: other, id: other };
    expect(await controller.saveDetails(body, req(ticket('details')))).toEqual({
      data: { delivery: { name: me }, kept: true },
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ id: me, signIn: 'GOOGLE' }),
      body,
    );
  });

  it('removes for the person the ticket names', async () => {
    const { controller, remove, req } = shop();
    expect(await controller.removeDetails(req(ticket('details')))).toEqual({
      data: { delivery: { name: me }, kept: true },
    });
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ id: me }));
  });

  it.each([
    ['no ticket', undefined],
    ['rubbish', 'rubbish'],
    ['one for reading', ticket('history')],
    ['one for an order', ticket('checkout:details')],
    ['one that ran out', ticket('details', {}, -1)],
    ['an office login', ticket('details', { iss: 'office' })],
    ['nobody', ticket('details', { sub: 'someone' })],
  ])('refuses %s, for saving and for removing', async (_, t) => {
    const { controller, save, remove, req } = shop();
    const refused = { response: { code: 'SHOP_SESSION_EXPIRED' }, status: 401 };
    await expect(controller.saveDetails({}, req(t))).rejects.toMatchObject(
      refused,
    );
    await expect(controller.removeDetails(req(t))).rejects.toMatchObject(
      refused,
    );
    expect(save).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('is limited, both ways', () => {
    for (const name of ['saveDetails', 'removeDetails'] as const) {
      const rule = Reflect.getMetadata(
        RATE_LIMIT_KEY,
        // eslint-disable-next-line @typescript-eslint/unbound-method -- its metadata is read, it is never called
        ShopPublicController.prototype[name],
      ) as RateLimitRule | undefined;
      expect(rule?.limit).toBeLessThanOrEqual(20);
    }
  });
});
