import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { messages, renderIntl } from '@/test/render';
import { ThemeSwitch } from './theme-switch';

let systemLight = false;
const listeners = new Set<() => void>();

beforeEach(() => {
  systemLight = false;
  listeners.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return q.includes('light') ? systemLight : false;
    },
    media: q,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  window.matchMedia = globalThis.matchMedia;
});

const theme = () => document.documentElement.dataset.theme;

describe('theme', () => {
  it('follows the system until the buyer chooses', async () => {
    systemLight = true;
    renderIntl(<ThemeSwitch />);
    await screen.findByRole('button', { name: messages.ar.nav.themeDark });
    expect(theme()).toBe('light');
    systemLight = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(theme()).toBe('dark');
  });

  it('the switch overrides the system, is remembered, and the system no longer moves it', async () => {
    const user = userEvent.setup();
    systemLight = true;
    const first = renderIntl(<ThemeSwitch />);
    await user.click(await screen.findByRole('button', { name: messages.ar.nav.themeDark }));
    expect(theme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    act(() => listeners.forEach((fn) => fn())); // the system says light again
    expect(theme()).toBe('dark');
    first.unmount();

    // A later visit: still dark although the system is light.
    document.documentElement.removeAttribute('data-theme');
    renderIntl(<ThemeSwitch />);
    expect(await screen.findByRole('button', { name: messages.ar.nav.themeLight })).toBeInTheDocument();
    expect(theme()).toBe('dark');
  });
});
