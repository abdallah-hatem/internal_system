import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { Pagination } from './pagination';

afterEach(cleanup);

function renderIn(locale: 'en' | 'ar', props: Partial<Parameters<typeof Pagination>[0]> = {}) {
  const onPageChange = vi.fn();
  const view = render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <main dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <Pagination page={2} totalPages={2} totalItems={17} onPageChange={onPageChange} {...props} />
      </main>
    </NextIntlClientProvider>,
  );
  return { ...view, onPageChange };
}

describe('Pagination (UI audit 2026-10-10 #7, #8)', () => {
  it('says the range in Arabic, with Latin digits, and no English left over', () => {
    const { container } = renderIn('ar');
    const text = container.querySelector('p')!.textContent!;
    expect(text).toBe('عرض 11 – 17 من 17');
    expect(text).not.toMatch(/Showing|of/);
  });

  it('says the range in English', () => {
    const { container } = renderIn('en', { page: 1 });
    expect(container.querySelector('p')!.textContent).toBe('Showing 1 – 10 of 17');
  });

  it('mirrors both chevrons under RTL, so "previous" points to the start side', () => {
    renderIn('ar');
    for (const id of ['pagination-prev-icon', 'pagination-next-icon']) {
      expect(screen.getByTestId(id).getAttribute('class')).toContain('rtl:rotate-180');
    }
  });

  it('names the arrow buttons in the reader\'s language', () => {
    renderIn('ar');
    expect(screen.getByRole('button', { name: 'الصفحة السابقة' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'الصفحة التالية' })).toBeTruthy();
  });

  it('cannot go past the last page or before the first', () => {
    const last = renderIn('en', { page: 2 });
    const next = screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(next);
    expect(last.onPageChange).not.toHaveBeenCalled();
    cleanup();
    renderIn('en', { page: 1 });
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders nothing for a single page', () => {
    const { container } = renderIn('en', { page: 1, totalPages: 1, totalItems: 3 });
    expect(container.querySelector('p')).toBeNull();
  });
});

describe('one joined strip (owner 2026-12-27, design A)', () => {
  /** What a phone shows, in order: jsdom has no widths, so the class that hides there is read. */
  const onPhone = () => [...screen.getByTestId('pagination-strip').children]
    .filter(c => !c.className.includes('max-sm:hidden')).slice(1, -1).map(c => c.textContent);
  const onComputer = () => [...screen.getByTestId('pagination-strip').children]
    .filter(c => !/(^| )sm:hidden/.test(c.className)).slice(1, -1).map(c => c.textContent);

  it.each([
    [1, 17, ['1', '…', '17'], ['1', '2', '…', '17']],
    [2, 17, ['1', '2', '…', '17'], ['1', '2', '3', '…', '17']],
    [3, 17, ['1', '…', '3', '…', '17'], ['1', '2', '3', '4', '…', '17']],
    [9, 17, ['1', '…', '9', '…', '17'], ['1', '…', '8', '9', '10', '…', '17']],
    [17, 17, ['1', '…', '17'], ['1', '…', '16', '17']],
    [3, 5, ['1', '2', '3', '4', '5'], ['1', '2', '3', '4', '5']],
  ])('page %i of %i: five numbers at most on a phone, and dots wherever one is left out', (page, totalPages, phone, computer) => {
    renderIn('en', { page, totalPages, totalItems: totalPages * 10 });
    // With five squares or fewer nothing has to be left out.
    expect(onPhone()).toEqual(computer.length <= 5 ? computer : phone);
    expect(onComputer()).toEqual(computer);
    expect(onPhone().length).toBeLessThanOrEqual(5);
  });

  it('marks one page as the current one, and dots cannot be pressed', () => {
    renderIn('ar', { page: 9, totalPages: 17, totalItems: 170 });
    const current = screen.getAllByRole('button').filter(b => b.getAttribute('aria-current') === 'page');
    expect(current.map(b => b.textContent)).toEqual(['9']);
    expect(screen.queryByRole('button', { name: '…' })).toBeNull();
  });
});

describe('pagination scroll', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Next page', 3],
    ['Previous page', 1],
    ['4', 4],
  ] as const)('scrolls the admin panel once for %s', async (name, target) => {
    const { container, onPageChange } = renderIn('en', { totalPages: 4, totalItems: 38 });
    const main = container.querySelector('main')!;
    main.scrollTo = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(onPageChange).not.toHaveBeenCalled();
    expect(main.scrollTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name }));
    expect(main.firstElementChild?.hasAttribute('data-paging')).toBe(true);
    expect(onPageChange).toHaveBeenCalledWith(target, expect.objectContaining({ scrolled: expect.any(Promise) }));
    await waitFor(() => expect(main.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'smooth' }));
    const transition = onPageChange.mock.calls[0][1];
    await transition.scrolled;
    transition.release();
    expect(main.firstElementChild?.hasAttribute('data-paging')).toBe(false);
  });

  it('keeps an embedded list in view and respects reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { container } = renderIn('ar');
    container.setAttribute('data-pagination-section', '');
    container.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    await waitFor(() => expect(container.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start', behavior: 'instant' }));
  });
});
