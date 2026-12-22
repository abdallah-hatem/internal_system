import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';

/** The address stays put until a test moves it: the server has not answered yet. */
let open = '/en';
vi.mock('next/navigation', () => ({ usePathname: () => open }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => open.replace(/^\/en/, '') || '/',
  Link: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => (
    <a href={`/en${href === '/' ? '' : href}`} {...rest}>{children}</a>
  ),
}));

import { useTapped } from '@/lib/tapped';
import { MobileMenu } from './mobile-menu';
import { TapFeedback } from './tap-feedback';

const LINKS = [
  ['product', '/en/p/helmet'],
  ['same page', '/en?sort=price'],
  ['whatsapp', 'https://wa.me/1'],
  ['new tab', '/en/terms', '_blank'],
  ['sign in', '/api/account/start'],
];
const shop = () => (
  <NextIntlClientProvider locale="en" messages={en}>
    <TapFeedback />
    <MobileMenu />
    {LINKS.map(([name, href, target]) => <a key={name} href={href} target={target}>{name}</a>)}
  </NextIntlClientProvider>
);
const marked = () => [...document.querySelectorAll('.app-tabs [aria-current]')].map((a) => a.getAttribute('href'));
const line = () => screen.queryByTestId('tap-line');
const go = (view: ReturnType<typeof render>, path: string) => {
  open = path;
  window.history.replaceState(null, '', path);
  view.rerender(shop());
};

beforeEach(() => {
  open = '/en';
  window.history.replaceState(null, '', '/en');
  useTapped.setState({ path: null });
  vi.useFakeTimers();
  // The browser would leave the page; here the shop's own router would have stopped it.
  document.addEventListener('click', stop);
});
const stop = (event: Event) => event.preventDefault();
afterEach(() => {
  cleanup();
  document.removeEventListener('click', stop);
  vi.useRealTimers();
});

describe('a tap in the shop', () => {
  it('marks the tapped tab at once, alone, and runs the line until the page arrives', () => {
    const view = render(shop());
    expect(marked()).toEqual(['/en']);
    fireEvent.click(document.querySelector('.app-tabs a[href="/en/track"]')!);
    expect(marked()).toEqual(['/en/track']);
    expect(line()).toBeTruthy();
    go(view, '/en/track');
    expect(line()).toBeNull();
    expect(marked()).toEqual(['/en/track']);
  });

  it('answers a tap on a product, and Back shows the page it came from', () => {
    const view = render(shop());
    fireEvent.click(screen.getByText('product'));
    expect(line()).toBeTruthy();
    expect(marked()).toEqual(['/en/products']);
    go(view, '/en/p/helmet');
    go(view, '/en');
    expect(line()).toBeNull();
    expect(marked()).toEqual(['/en']);
  });

  it.each(['same page', 'whatsapp', 'new tab', 'sign in'])('says nothing for %s', (name) => {
    render(shop());
    fireEvent.click(screen.getByText(name));
    expect(line()).toBeNull();
    expect(marked()).toEqual(['/en']);
  });

  it('says nothing when the page opens in another tab', () => {
    render(shop());
    fireEvent.click(screen.getByText('product'), { metaKey: true });
    expect(line()).toBeNull();
  });

  it('a page that never comes does not leave the shop busy', () => {
    render(shop());
    fireEvent.click(screen.getByText('product'));
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(line()).toBeNull();
    expect(marked()).toEqual(['/en']);
  });
});
