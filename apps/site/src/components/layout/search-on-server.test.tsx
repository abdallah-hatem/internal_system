// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import { RecentOrders } from '@/components/shop/recent-orders';
import { SearchBox, SearchProvider } from './header-search';

/**
 * Drawn where the server draws it, with no browser at all. 2026-12-31: the box asked for `HTMLInputElement`, which only a browser
 * has. Every page still looked right, as the browser drew it again, but the shop's list left the server with no product in it,
 * and that is the page a search engine reads. The other tests run in a pretend browser and could not see it.
 */
vi.mock('next/navigation', async (real) => ({ ...(await real<object>()), useSearchParams: () => new URLSearchParams('search=y20') }));
vi.mock('@/i18n/navigation', async () => ({ ...(await import('@/test/navigation-mock')).navigationMock, usePathname: () => '/products', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

it.each(['header', 'hero', 'catalogue'] as const)('the %s search box can be drawn with no browser', (variant) => {
  expect(typeof document).toBe('undefined');
  const html = renderToString(<NextIntlClientProvider locale="en" messages={en}><SearchProvider><SearchBox variant={variant} /></SearchProvider></NextIntlClientProvider>);
  expect(html).toContain('name="search"');
});

it('the place of the saved orders holds no link to follow: its order is made up', () => {
  const html = renderToString(<NextIntlClientProvider locale="en" messages={en}><RecentOrders most={3} /></NextIntlClientProvider>);
  expect(html.match(/<li hidden=""/g)).toHaveLength(3);
  expect(html).not.toContain('<a ');
});
