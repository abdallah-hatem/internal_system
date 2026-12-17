import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ThemeProvider } from '../../lib/theme-context';
import { ThemeToggle } from './theme-toggle';

function Shell({ locale }: { locale: 'en' | 'ar' }) {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>
    </NextIntlClientProvider>
  );
}

const button = () => screen.getByRole('button');

describe('theme toggle label, in the reader language', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('on /ar it says what a press does in Arabic, both ways', async () => {
    render(<Shell locale="ar" />);
    expect(button().getAttribute('aria-label')).toBe('التبديل إلى الوضع الداكن');
    expect(button().getAttribute('title')).toBe('الوضع الداكن');
    await act(async () => { button().click(); });
    expect(button().getAttribute('aria-label')).toBe('التبديل إلى الوضع الفاتح');
    expect(button().getAttribute('title')).toBe('الوضع الفاتح');
    // The second press: back to offering dark.
    await act(async () => { button().click(); });
    expect(button().getAttribute('aria-label')).toBe('التبديل إلى الوضع الداكن');
  });

  it('on /en it keeps the English wording', () => {
    window.localStorage.setItem('sf-theme', 'dark');
    render(<Shell locale="en" />);
    expect(button().getAttribute('aria-label')).toBe('Switch to light mode');
    expect(button().getAttribute('title')).toBe('Light mode');
  });

  it('no Latin letters reach an Arabic reader in either state', async () => {
    render(<Shell locale="ar" />);
    for (let i = 0; i < 2; i++) {
      expect(button().getAttribute('aria-label')).not.toMatch(/[A-Za-z]/);
      expect(button().getAttribute('title')).not.toMatch(/[A-Za-z]/);
      await act(async () => { button().click(); });
    }
  });

  it('hydrates a dark /ar page with no mismatch, then offers light in Arabic', async () => {
    const html = renderToString(<Shell locale="ar" />);
    window.localStorage.setItem('sf-theme', 'dark');
    document.documentElement.classList.add('dark');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args.join(' ')));
    const recoverable: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(container, <Shell locale="ar" />, { onRecoverableError: (e) => recoverable.push(e) });
    });
    expect(errors.filter((e) => /hydrat|didn't match/i.test(String(e)))).toEqual([]);
    expect(recoverable).toEqual([]);
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe('التبديل إلى الوضع الفاتح');
    act(() => root!.unmount());
    container.remove();
  });
});
