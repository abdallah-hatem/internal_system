import { createHmac } from 'node:crypto';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { lastValueFrom, of, throwError } from 'rxjs';

import { StoreRefreshInterceptor } from './store-refresh.interceptor';

const SECRET = 's'.repeat(40);
const settings = {
  STORE_ORIGIN: 'https://shop.test',
  SHOP_TICKET_SECRET: SECRET,
};

function world(env: Record<string, string | undefined> = settings) {
  const sent = jest.fn().mockResolvedValue({ ok: true, status: 204 });
  jest.spyOn(global, 'fetch').mockImplementation(sent);
  const refresh = new StoreRefreshInterceptor({
    get: (key: string) => env[key],
  } as unknown as ConfigService);
  const call = (method: string, url: string, answer = of('saved')) =>
    lastValueFrom(
      refresh.intercept(
        {
          getType: () => 'http',
          switchToHttp: () => ({ getRequest: () => ({ method, url }) }),
        } as unknown as ExecutionContext,
        { handle: () => answer } as CallHandler,
      ),
    );
  return { sent, call };
}

describe('a save in the office reaches the store at once', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([
    ['PUT', '/api/v1/website/products/1/offer'],
    ['PATCH', '/api/v1/products/1'],
    ['POST', '/api/v1/sales'],
    ['DELETE', '/api/v1/website/banners/1'],
    ['POST', '/mcp'],
    ['POST', '/api/v1/public/shop/orders'],
  ])('%s %s tells the store', async (method, url) => {
    const { sent, call } = world();
    await expect(call(method, url)).resolves.toBe('saved');
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveBeenCalledTimes(1);
    const [to, init] = sent.mock.calls[0] as [
      string,
      { method: string; headers: Record<string, string> },
    ];
    expect(to).toBe('https://shop.test/api/refresh');
    expect(init.method).toBe('POST');
    const [at, proof] = init.headers['x-sf-refresh'].split('.');
    expect(Math.abs(Number(at) - Date.now() / 1000)).toBeLessThan(5);
    expect(proof).toBe(
      createHmac('sha256', SECRET).update(`refresh|${at}`).digest('hex'),
    );
  });

  it.each([
    ['GET', '/api/v1/products'],
    ['HEAD', '/api/v1/products'],
    ['OPTIONS', '/api/v1/products'],
    ['POST', '/api/v1/auth/login'],
    ['POST', '/api/v1/auth/refresh'],
    ['POST', '/api/v1/notifications/read-all'],
    ['POST', '/api/v1/portal/notifications/1/read'],
    ['POST', '/api/v1/public/shop/visits'],
    ['POST', '/api/v1/public/shop/visits?x=/orders'],
    ['POST', '/api/v1/public/shop/account/details'],
    ['POST', '/api/v1/public/shop/orders/SF-1/confirmation/open'],
    ['POST', '/oauth/token'],
  ])('%s %s changes nothing the store shows', async (method, url) => {
    const { sent, call } = world();
    await call(method, url);
    await jest.advanceTimersByTimeAsync(5000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('a save that was refused tells nobody', async () => {
    const { sent, call } = world();
    await expect(
      call(
        'PUT',
        '/api/v1/website/products/1/offer',
        throwError(() => new Error('refused')),
      ),
    ).rejects.toThrow('refused');
    await jest.advanceTimersByTimeAsync(5000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('many saves together are one message, and one after it has gone is another', async () => {
    const { sent, call } = world();
    for (let i = 0; i < 20; i++) await call('PATCH', '/api/v1/products/1');
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveBeenCalledTimes(1);
    await call('PATCH', '/api/v1/products/1');
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('a store that is down never fails a save, nor the next message', async () => {
    const { sent, call } = world();
    sent.mockRejectedValueOnce(new Error('down'));
    await expect(call('POST', '/api/v1/sales')).resolves.toBe('saved');
    await jest.advanceTimersByTimeAsync(1000);
    await call('POST', '/api/v1/sales');
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it.each([
    { ...settings, STORE_ORIGIN: undefined },
    { ...settings, STORE_ORIGIN: 'http://shop.test' },
    { ...settings, SHOP_TICKET_SECRET: undefined },
    { ...settings, SHOP_TICKET_SECRET: 'short' },
  ])('says nothing without a store address and a real secret', async (env) => {
    const { sent, call } = world(env);
    await expect(call('POST', '/api/v1/sales')).resolves.toBe('saved');
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent).not.toHaveBeenCalled();
  });
});
