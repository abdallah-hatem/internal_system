import { describe, expect, it } from 'vitest';
import { requestsEnabled } from './features';
import { requestsLanding, requestsPath, requestsViewOf } from './requests-route';

describe('requestsEnabled', () => {
  it.each([undefined, '', '  ', 'on', 'yes please'])('flag "%s" shows it', (flag) => {
    expect(requestsEnabled(flag)).toBe(true);
  });

  it.each(['off', 'false', '0', 'OFF', ' off '])('flag "%s" hides it', (flag) => {
    expect(requestsEnabled(flag)).toBe(false);
  });
});

describe('where the Requests page and its old addresses lead', () => {
  it('order requests are the first tab, with no parameter; import requests are ?view=imports', () => {
    expect(requestsPath('orders')).toBe('/requests');
    expect(requestsPath('imports')).toBe('/requests?view=imports');
  });

  it('only view=imports opens the second tab; anything else is the first', () => {
    expect(requestsViewOf('imports')).toBe('imports');
    for (const v of [null, undefined, '', 'orders', 'IMPORTS', 'plans', 'imports ']) {
      expect(requestsViewOf(v)).toBe('orders');
    }
  });

  it.each(['en', 'ar'])('switched on, each old address lands on its own tab (%s)', (locale) => {
    expect(requestsLanding(locale, 'orders', true)).toBe(`/${locale}/requests`);
    expect(requestsLanding(locale, 'imports', true)).toBe(`/${locale}/requests?view=imports`);
  });

  it.each(['en', 'ar'])('switched off, every address goes to the dashboard (%s)', (locale) => {
    expect(requestsLanding(locale, 'orders', false)).toBe(`/${locale}/dashboard`);
    expect(requestsLanding(locale, 'imports', false)).toBe(`/${locale}/dashboard`);
  });
});
