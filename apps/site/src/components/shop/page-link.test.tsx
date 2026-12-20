import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PagedResults, PageLink } from './page-link';

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ onNavigate }: { onNavigate: () => void }) => <button onClick={onNavigate}>Navigate</button>,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function results(page: number, current = false) {
  return (
    <PagedResults count={page === 1 ? 12 : 4}>
      <p>Grid {page}</p>
      <PageLink href="/products?page=2" aria-current={current ? 'page' : undefined}>2</PageLink>
    </PagedResults>
  );
}

it.each([false, true])('prevents a shorter grid from interrupting scrolling (reduced motion %s)', reduced => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('scrollY', 1452);
  const view = render(results(1, true));
  fireEvent.click(screen.getByRole('button'));
  view.rerender(results(1));
  expect(window.scrollTo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button'));
  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
  view.rerender(results(2));
  if (!reduced) {
    expect(view.container.querySelectorAll('.shop-loading .pc')).toHaveLength(12);
    expect(screen.getByText('Grid 1').parentElement).toHaveAttribute('inert');
    expect(view.container.querySelector('[aria-busy="true"]')).toBeTruthy();
  }
  fireEvent(window, new Event('scrollend'));
  expect(screen.getByText('Grid 2')).toBeVisible();
  expect(view.container.querySelector('.shop-loading')).toBeNull();
});

it('releases the newest results even if the browser omits scrollend', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('scrollY', 300);
  const view = render(results(1));
  fireEvent.click(screen.getByRole('button'));
  view.rerender(results(2));
  view.rerender(results(3));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.getByText('Grid 3')).toBeVisible();
});
