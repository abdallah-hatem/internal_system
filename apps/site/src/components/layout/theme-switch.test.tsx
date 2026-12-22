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
  it.each([true, false])('opens white, whatever the system is set to (dark: %s)', async (dark) => {
    system(dark);
    firstPaint();
    expect(theme()).toBe('light');
    renderIntl(<ThemeSwitch />);
    await screen.findByRole('button', { name: messages.ar.nav.themeDark });
    expect(theme()).toBe('light');
  });

  it('a value that is no theme is ignored: white', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    firstPaint();
    expect(theme()).toBe('light');
  });

  it('the buyer\u2019s dark is remembered, and the next visit paints dark from the start', async () => {
    const user = userEvent.setup();
    system(false);
    const first = renderIntl(<ThemeSwitch />);
    await user.click(await screen.findByRole('button', { name: messages.ar.nav.themeDark }));
    expect(theme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    first.unmount();

    document.documentElement.removeAttribute('data-theme');
    firstPaint();
    expect(theme()).toBe('dark');
    renderIntl(<ThemeSwitch />);
    expect(await screen.findByRole('button', { name: messages.ar.nav.themeLight })).toBeInTheDocument();
    expect(theme()).toBe('dark');
  });
});
