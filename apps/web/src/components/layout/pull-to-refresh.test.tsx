import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { PullToRefresh } from './pull-to-refresh';

/** Pull down to refresh, on a phone; not while a popup is open (owner 2026-12-23). */

const ask = vi.fn(async () => 'x');

function Page({ popup }: { popup?: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useQuery({ queryKey: ['figures'], queryFn: ask });
  return (
    <>
      <PullToRefresh page={ref} />
      <main ref={ref} data-testid="page">
        <div data-testid="list">
          <input data-testid="typed" />
        </div>
      </main>
      {popup}
    </>
  );
}

const show = async (popup?: React.ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>
        <Page popup={popup} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await act(async () => {});
  expect(ask).toHaveBeenCalledTimes(1);
};
const at = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });
const drag = async (dx: number, dy: number, on = 'list') => {
  const el = screen.getByTestId(on);
  fireEvent.touchStart(el, at(100, 100));
  fireEvent.touchMove(el, at(100 + dx / 2, 100 + dy / 2));
  fireEvent.touchMove(el, at(100 + dx, 100 + dy));
  await act(async () => void fireEvent.touchEnd(el, { touches: [] }));
};

beforeEach(() => ask.mockClear());
afterEach(cleanup);

describe('pull to refresh', () => {
  it('a full pull asks for the figures again, says so, and leaves what was typed', async () => {
    await show();
    fireEvent.change(screen.getByTestId('typed'), { target: { value: 'half' } });
    await drag(0, 200);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status').textContent).toBe('Refreshing…');
    expect((screen.getByTestId('typed') as HTMLInputElement).value).toBe('half');
  });

  it('pulling again while it refreshes does not ask twice', async () => {
    await show();
    await drag(0, 200);
    await drag(0, 200);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('a short pull, a swipe up and a swipe sideways do nothing', async () => {
    await show();
    await drag(0, 60);
    await drag(0, -200);
    await drag(200, 120);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('a page, or a list inside it, that is scrolled down just scrolls', async () => {
    await show();
    screen.getByTestId('list').scrollTop = 30;
    await drag(0, 200, 'typed');
    screen.getByTestId('list').scrollTop = 0;
    screen.getByTestId('page').scrollTop = 30;
    await drag(0, 200);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a popup', <div key="d" role="dialog" />],
    ['a dropdown', <div key="p" data-radix-popper-content-wrapper="" />],
    ['the menu', <div key="m" data-testid="drawer-scrim" />],
  ])('does nothing while %s is open', async (_name, popup) => {
    await show(popup);
    await drag(0, 200);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a touch the phone takes over refreshes nothing', async () => {
    await show();
    const el = screen.getByTestId('list');
    fireEvent.touchStart(el, at(100, 100));
    fireEvent.touchMove(el, at(100, 300));
    fireEvent.touchCancel(el);
    fireEvent.touchEnd(el, { touches: [] });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
