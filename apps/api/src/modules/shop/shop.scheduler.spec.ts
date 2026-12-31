import type { ShopFollowUpService } from './shop-follow-up.service';
import type { ShopOrdersService } from './shop-orders.service';
import { ShopScheduler } from './shop.scheduler';
import type { ShopShoppersService } from './shop-shoppers.service';
import type { ShopVisitsService } from './shop-visits.service';

/** The five-minute job of the shop (BUSINESS_LOGIC §24). */
describe('ShopScheduler', () => {
  function world(over: Record<string, () => Promise<unknown>> = {}) {
    const ran: string[] = [];
    const step = (name: string, answer: unknown) => () => {
      ran.push(name);
      return over[name]?.() ?? Promise.resolve(answer);
    };
    const job = new ShopScheduler(
      {
        expireLapsed: step('expire', { expired: 2, released: 1 }),
      } as unknown as ShopOrdersService,
      {
        cancelUnanswered: step('cancel', 3),
        remind: step('remind', 4),
      } as unknown as ShopFollowUpService,
      {} as ShopVisitsService,
      { forgetOld: step('forget', 2) } as unknown as ShopShoppersService,
    );
    const said = jest.fn();
    Object.assign(job, { log: { log: said, error: said } });
    return { job, ran, said };
  }

  it('forgets old sign-ins every morning, and a failure of it is only said', async () => {
    expect(await world().job.forgetOldShoppers()).toBe(2);
    const { job, said } = world({
      forget: () => Promise.reject(new Error('down')),
    });
    expect(await job.forgetOldShoppers()).toBe(0);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('ends what is over before it reminds anybody of what is left', async () => {
    const { job, ran } = world();
    expect(await job.sweep()).toEqual({
      expired: 2,
      released: 1,
      cancelled: 3,
      reminded: 4,
    });
    expect(ran).toEqual(['expire', 'cancel', 'remind']);
  });

  it.each(['expire', 'cancel', 'remind'])(
    'when "%s" fails it is logged and the rest still run',
    async (name) => {
      const { job, ran, said } = world({
        [name]: () => Promise.reject(new Error('gone')),
      });
      await expect(job.sweep()).resolves.toBeDefined();
      expect(ran).toEqual(['expire', 'cancel', 'remind']);
      expect(said).toHaveBeenCalledWith(expect.stringContaining('gone'));
    },
  );
});
