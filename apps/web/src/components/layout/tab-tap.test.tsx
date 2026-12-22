import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import en from '@/i18n/locales/en.json';

/**
 * A tap on the menu answers at once (owner 2026-12-23: "i click tab nothing
 * happens for a 3 seconds then i see the tab page and the tab title becomes
 * red"). The address does not move in these tests until a test moves it: that
 * is the server not having answered yet.
 */
let pathname = '/dashboard';
// It has its own tests, with the data it refreshes.
vi.mock('@/components/layout/pull-to-refresh', () => ({ PullToRefresh: () => null }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => pathname,
}));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false, logout: vi.fn() }),
}));
vi.mock('@/components/layout/notification-bell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/layout/account-menu', () => ({ AccountMenu: () => null }));
vi.mock('@/components/assistant/assistant-chat', () => ({ AssistantChat: () => null, AssistantChatBarButton: () => null }));
vi.mock('@/components/online-orders/use-shop-counts', () => ({ useShopNeedsActionCount: () => 0 }));

import { AppShell } from './app-shell';
import { SHOW_LOADING_AFTER_MS } from './use-tapped-page';

const shell = () => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
    <AppShell>
      <p>the open page</p>
    </AppShell>
  </NextIntlClientProvider>
);
const link = (href: string, where: HTMLElement = screen.getByRole('complementary')) =>
  within(where).getAllByRole('link').filter((a) => a.getAttribute('href') === href).at(-1)!;
const marked = (where: HTMLElement) =>
  within(where).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'));
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  pathname = '/dashboard';
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a tap on the menu', () => {
  it('marks the tapped page at once, in the sidebar and the phone bar, and only that one', () => {
    render(shell());
    fireEvent.click(link('/sales'));
    expect(marked(screen.getByRole('complementary'))).toEqual(['/sales']);
    expect(marked(screen.getByTestId('phone-bar'))).toEqual(['/sales']);
  });

  it('works from the phone bar too', () => {
    render(shell());
    fireEvent.click(link('/sales', screen.getByTestId('phone-bar')));
    expect(marked(screen.getByTestId('phone-bar'))).toEqual(['/sales']);
  });

  it('draws the outline of a page only when it is still not here, then the page', () => {
    const view = render(shell());
    fireEvent.click(link('/ledger'));
    wait(SHOW_LOADING_AFTER_MS - 1);
    expect(screen.queryByTestId('page-loading')).toBeNull();
    wait(1);
    expect(screen.getByTestId('page-loading')).toBeTruthy();
    expect(screen.queryByText('the open page')).toBeNull();
    pathname = '/ledger';
    view.rerender(shell());
    expect(screen.queryByTestId('page-loading')).toBeNull();
    expect(screen.getByText('the open page')).toBeTruthy();
    expect(marked(screen.getByRole('complementary'))).toEqual(['/ledger']);
  });

  it('never sticks: a second tap wins, and landing somewhere else ends the first', () => {
    const view = render(shell());
    fireEvent.click(link('/ledger'));
    fireEvent.click(link('/sales'));
    expect(marked(screen.getByRole('complementary'))).toEqual(['/sales']);
    pathname = '/customers';
    view.rerender(shell());
    wait(1000);
    expect(marked(screen.getByRole('complementary'))).toEqual(['/customers']);
    expect(screen.queryByTestId('page-loading')).toBeNull();
  });

  it('coming back to a page after leaving it by a tap shows that page, not the tap', () => {
    const view = render(shell());
    fireEvent.click(link('/ledger'));
    pathname = '/ledger';
    view.rerender(shell());
    pathname = '/dashboard';
    view.rerender(shell());
    wait(1000);
    expect(marked(screen.getByRole('complementary'))).toEqual(['/dashboard']);
    expect(screen.queryByTestId('page-loading')).toBeNull();
  });

  it('on the page already open, or into a new tab, changes nothing here', () => {
    render(shell());
    fireEvent.click(link('/dashboard'));
    wait(1000);
    expect(screen.getByText('the open page')).toBeTruthy();
    const newTab = createEvent.click(link('/sales'), { metaKey: true });
    fireEvent(link('/sales'), newTab);
    wait(1000);
    expect(marked(screen.getByRole('complementary'))).toEqual(['/dashboard']);
    expect(screen.getByText('the open page')).toBeTruthy();
  });

  it('every menu page is fetched whole before it is tapped', () => {
    render(shell());
    for (const href of ['/sales', '/ledger', '/settings']) expect(link(href).getAttribute('data-prefetch')).toBe('true');
  });
});
