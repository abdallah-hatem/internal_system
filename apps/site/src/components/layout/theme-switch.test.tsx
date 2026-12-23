import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_INIT, THEME_STORAGE_KEY } from '@/lib/theme';
import { messages, renderIntl } from '@/test/render';
import { ThemeSwitch } from './theme-switch';

/** A phone or computer set to dark, or to light. */
const system = (dark: boolean) => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('dark') === dark,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  window.matchMedia = globalThis.matchMedia;
};

beforeEach(() => {
  localStorage.removeItem(THEME_STORAGE_KEY);
  document.documentElement.removeAttribute('data-theme');
});

const theme = () => document.documentElement.dataset.theme;
/** What the inline <head> script does before anything is drawn. */
const firstPaint = () => new Function(THEME_INIT)();

describe('theme', () => {
  it.each([true, false])('opens dark, whatever the system is set to (dark: %s)', async (dark) => {
    system(dark);
    firstPaint();
    expect(theme()).toBe('dark');
    renderIntl(<ThemeSwitch />);
    await screen.findByRole('button', { name: messages.ar.nav.themeLight });
    expect(theme()).toBe('dark');
  });

  it('a value that is no theme is ignored: dark', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    firstPaint();
    expect(theme()).toBe('dark');
  });

  it('the buyer\u2019s white is remembered, and the next visit paints white from the start', async () => {
    const user = userEvent.setup();
    system(true);
    const first = renderIntl(<ThemeSwitch />);
    await user.click(await screen.findByRole('button', { name: messages.ar.nav.themeLight }));
    expect(theme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    first.unmount();

    document.documentElement.removeAttribute('data-theme');
    firstPaint();
    expect(theme()).toBe('light');
    renderIntl(<ThemeSwitch />);
    expect(await screen.findByRole('button', { name: messages.ar.nav.themeDark })).toBeInTheDocument();
    expect(theme()).toBe('light');
  });
});
