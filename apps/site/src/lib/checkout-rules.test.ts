import { describe, expect, it } from 'vitest';
import { config } from '@/test/fixtures';
import { deliveryFee, paymentMethods, settleMethod } from './checkout-rules';
import { toPiastres } from './money';

describe('payment methods offered at checkout', () => {
  it('InstaPay only when an InstaPay address is set', () => {
    expect(paymentMethods({ ...config, instapay: null }, 100_00).map((m) => m.method)).toEqual(['COD']);
    expect(paymentMethods(config, 100_00).map((m) => m.method)).toEqual(['INSTAPAY', 'COD']);
  });

  it('COD only when enabled', () => {
    expect(paymentMethods({ ...config, codEnabled: false }, 100_00).map((m) => m.method)).toEqual(['INSTAPAY']);
  });

  it('COD up to the cap, refused one piastre above it', () => {
    const cap = toPiastres(config.codMaxTotalEgp!);
    expect(paymentMethods(config, cap).find((m) => m.method === 'COD')).toEqual({ method: 'COD', available: true });
    expect(paymentMethods(config, cap + 1).find((m) => m.method === 'COD')).toEqual({ method: 'COD', available: false, reason: 'COD_LIMIT' });
    expect(paymentMethods({ ...config, codMaxTotalEgp: null }, 10_000_000_00).find((m) => m.method === 'COD')?.available).toBe(true);
  });

  it('cash refused for this very order stays in sight, says so and not the cap, and InstaPay is picked', () => {
    const cap = toPiastres(config.codMaxTotalEgp!);
    for (const total of [1, cap + 1]) {
      const methods = paymentMethods(config, total, true);
      expect(methods.map((m) => m.method)).toEqual(['INSTAPAY', 'COD']);
      expect(methods[1]).toEqual({ method: 'COD', available: false, reason: 'COD_NOT_FOR_THIS_ORDER' });
      expect(settleMethod(methods, 'COD')).toBe('INSTAPAY');
    }
    expect(settleMethod(paymentMethods({ ...config, instapay: null }, 1, true), 'COD')).toBeNull();
  });

  it('a pick that is no longer allowed moves to one that is; none at all when nothing is set up', () => {
    const over = paymentMethods(config, toPiastres(config.codMaxTotalEgp!) + 1);
    expect(settleMethod(over, 'COD')).toBe('INSTAPAY');
    expect(settleMethod(paymentMethods(config, 1), 'COD')).toBe('COD');
    expect(settleMethod(paymentMethods({ ...config, instapay: null, codEnabled: false }, 1), 'COD')).toBeNull();
  });
});

describe('delivery fee', () => {
  it('by governorate, free from the threshold, none where not delivered', () => {
    expect(deliveryFee(config, 'CAI', 1000_00)).toEqual({ piastres: 75_00, free: false });
    expect(deliveryFee(config, 'CAI', toPiastres(config.freeDeliveryFromEgp!))).toEqual({ piastres: 0, free: true });
    expect(deliveryFee(config, 'NSI', 1000_00)).toBeNull();
    expect(deliveryFee(config, '', 1000_00)).toBeNull();
  });
});
