import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_SCRIPT } from '@/lib/boot-script';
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

// The page's <head> script, once, as the server's HTML runs it.
beforeAll(() => {
  system(false);
  new Function(BOOT_SCRIPT)();
});

beforeEach(() => {
  localStorage.removeItem(THEME_STORAGE_KEY);
  // What the script remembers when storage is refused: a new visit starts without it.
  delete (window as { __sfTheme?: string }).__sfTheme;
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

/**
 * Owner 2026-12-24: "i was light mode … back to practice store again and its stuck on dark mode even when toggling
 * multiple times". Changing the language builds <html> again with its first attributes (dark), and the button did
 * nothing until React had started: 2 s on a fast line, 8 s on a weak one.
 */
describe('the page never disagrees with the choice', () => {
  const settle = () => act(async () => { await Promise.resolve(); });
  const button = (name: string) => screen.findByRole('button', { name });

  it('React building <html> dark again does not undo white', async () => {
    const user = userEvent.setup();
    renderIntl(<ThemeSwitch />);
    await user.click(await button(messages.ar.nav.themeLight));
    document.documentElement.setAttribute('data-theme', 'dark');
    await settle();
    expect(theme()).toBe('light');
    document.documentElement.removeAttribute('data-theme');
    await settle();
    expect(theme()).toBe('light');
    // And the next press moves it, the first time.
    await user.click(await button(messages.ar.nav.themeDark));
    expect(theme()).toBe('dark');
  });

  it('the button works before React has started: the server\u2019s HTML alone', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<button data-theme-switch><svg><path/></svg></button>';
    document.body.append(host);
    const press = () => host.querySelector('path')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    firstPaint();
    press();
    expect(theme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    press();
    expect(theme()).toBe('dark');
    host.remove();
  });

  it('one press is one change, never two', async () => {
    const user = userEvent.setup();
    renderIntl(<ThemeSwitch />);
    for (const want of ['light', 'dark', 'light', 'dark']) {
      await user.click(screen.getByTestId('theme-switch'));
      expect(theme()).toBe(want);
      expect(screen.getByTestId('theme-switch')).toHaveAttribute('aria-pressed', String(want === 'light'));
    }
  });

  it.each(['storage', 'pageshow'])('a choice made in another tab is followed (%s)', async (event) => {
    renderIntl(<ThemeSwitch />);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    await act(async () => { window.dispatchEvent(new Event(event)); });
    expect(theme()).toBe('light');
    expect(await button(messages.ar.nav.themeDark)).toHaveAttribute('aria-pressed', 'true');
  });

  it('with storage blocked, every press still changes the page', async () => {
    const user = userEvent.setup();
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    renderIntl(<ThemeSwitch />);
    const first = theme() ?? 'dark';
    const other = first === 'dark' ? 'light' : 'dark';
    await user.click(screen.getByTestId('theme-switch'));
    expect(theme()).toBe(other);
    await user.click(screen.getByTestId('theme-switch'));
    expect(theme()).toBe(first);
    get.mockRestore();
    set.mockRestore();
  });
});
