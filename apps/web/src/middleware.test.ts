import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import middleware from './middleware';

/** Opening the app: one step to the dashboard, in the reader's language (owner, 2026-12-22). */
const go = (path: string, headers: Record<string, string> = {}) => {
  const res = middleware(new NextRequest(`http://localhost:3000${path}`, { headers }));
  return { status: res.status, to: res.headers.get('location') };
};

describe('the start address', () => {
  it('goes to the dashboard in one step', () => {
    expect(go('/')).toEqual({ status: 307, to: 'http://localhost:3000/en/dashboard' });
  });
  it('keeps the language last chosen, over the browser’s own', () => {
    expect(go('/', { cookie: 'NEXT_LOCALE=ar', 'accept-language': 'en' }).to).toMatch(/\/ar\/dashboard$/);
    expect(go('/', { cookie: 'NEXT_LOCALE=en', 'accept-language': 'ar' }).to).toMatch(/\/en\/dashboard$/);
  });
  it('a language this app does not have falls back to one it has', () => {
    expect(go('/', { cookie: 'NEXT_LOCALE=../evil' }).to).toMatch(/\/en\/dashboard$/);
  });
  it('/ar stays Arabic', () => {
    expect(go('/ar').to).toMatch(/\/ar\/dashboard$/);
    expect(go('/en').to).toMatch(/\/en\/dashboard$/);
  });
  it('behind the proxy it names the public address, without the app’s port', () => {
    const h = { 'x-forwarded-host': 'office.example', 'x-forwarded-proto': 'https' };
    expect(go('/', h).to).toBe('https://office.example/en/dashboard');
    expect(go('/ar', h).to).toBe('https://office.example/ar/dashboard');
  });
  it('leaves every real page where it is', () => {
    expect(go('/ar/sales').to).toBeNull();
    expect(go('/en/dashboard').to).toBeNull();
  });
});
