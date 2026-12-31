import type { ConfigService } from '@nestjs/config';

import {
  RATE_LIMIT_KEY,
  type RateLimitRule,
} from '../../common/guards/rate-limit.guard';
import { ShopPublicController } from './shop-public.controller';

/** Which orders the store's statistics are told of (BUSINESS_LOGIC §25): only those the API has just placed. */
describe('POST /public/shop/orders and the statistics', () => {
  const VISIT = '5f0c2a52-9d5e-4d0b-9f0c-0a4f6a2f7c11';
  const order = { number: 'SF-1234567', totalEgp: '100.00' };

  function shop(place: () => Promise<unknown>) {
    const ordered = jest.fn().mockResolvedValue(undefined);
    const controller = new ShopPublicController(
      { get: () => 'http://api.test' } as unknown as ConfigService,
      {} as never,
      {} as never,
      { place } as never,
      {} as never,
      { ordered } as never,
      {} as never,
      {} as never,
    );
    const status = jest.fn();
    const send = (body: object = { locale: 'en' }) =>
      controller.place(
        body,
        {
          get: (h: string) =>
            ({ 'x-shop-visit': VISIT, 'user-agent': 'UA' })[h],
          protocol: 'http',
          headers: {},
        } as never,
        { status } as never,
      );
    return { ordered, status, send };
  }

  it('a new order is counted in the visit the checkout named', async () => {
    const { ordered, status, send } = shop(() =>
      Promise.resolve({ order, created: true }),
    );
    expect(await send()).toEqual({ data: order });
    expect(status).toHaveBeenCalledWith(201);
    expect(ordered).toHaveBeenCalledTimes(1);
    expect(ordered).toHaveBeenCalledWith(VISIT, order, {
      language: 'en',
      userAgent: 'UA',
    });
  });

  it('the same press again is not a second order, and a refused one is none', async () => {
    const again = shop(() => Promise.resolve({ order, created: false }));
    await again.send();
    expect(again.status).toHaveBeenCalledWith(200);
    expect(again.ordered).not.toHaveBeenCalled();
    const refused = shop(() => Promise.reject(new Error('no')));
    await expect(refused.send()).rejects.toThrow('no');
    expect(refused.ordered).not.toHaveBeenCalled();
  });

  it('the buyer does not wait for it', async () => {
    const slow = shop(() => Promise.resolve({ order, created: true }));
    slow.ordered.mockReturnValue(new Promise(() => undefined));
    expect(await slow.send()).toEqual({ data: order });
  });

  it('many phones behind one address are counted; a script is not let run', () => {
    const rule = Reflect.getMetadata(
      RATE_LIMIT_KEY,
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the handler is only a key metadata is read from
      ShopPublicController.prototype.visit,
    ) as RateLimitRule;
    expect(rule).toEqual({ limit: 1200, windowMs: 600_000 });
  });
});
