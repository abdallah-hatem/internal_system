import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from './theme-context';

function Probe() {
  const { theme } = useTheme();
  return <span data-testid="theme">{theme}</span>;
}

function systemPrefersDark(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: dark && query.includes('dark'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('theme default (owner 2026-12-17: "default should be light mode")', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is light when nothing is chosen, even if the system is in dark mode', () => {
    systemPrefersDark(true);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('keeps dark when the user chose dark before', () => {
    systemPrefersDark(false);
    window.localStorage.setItem('sf-theme', 'dark');
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('treats a junk stored value as light', () => {
    systemPrefersDark(true);
    window.localStorage.setItem('sf-theme', 'purple');
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('light');
  });
});

/** The top bar's toggle, as app-shell.tsx draws it: its label follows the theme. */
function Toggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
      {theme}
    </button>
  );
}

describe('hydration in dark mode', () => {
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

  /** The server's HTML (it has no storage: light), then the browser of someone who chose dark hydrates it. */
  async function hydrateDark(beforeHydrate?: () => void) {
    const html = renderToString(<ThemeProvider><Toggle /></ThemeProvider>);
    window.localStorage.setItem('sf-theme', 'dark');
    // What the pre-paint script in app/[locale]/layout.tsx does.
    document.documentElement.classList.add('dark');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    beforeHydrate?.();
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args.join(' ')));
    const recoverable: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(container, <ThemeProvider><Toggle /></ThemeProvider>, {
        onRecoverableError: (e) => recoverable.push(e),
      });
    });
    return { container, errors, recoverable, unmount: () => act(() => root!.unmount()) };
  }

  it('logs no hydration mismatch, and the toggle then offers light', async () => {
    const { container, errors, recoverable, unmount } = await hydrateDark();
    expect(errors.filter((e) => /hydrat|didn't match/i.test(String(e)))).toEqual([]);
    expect(recoverable).toEqual([]);
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe('Switch to light mode');
    await unmount();
  });

  it('never takes the dark class off while hydrating — no flash of light', async () => {
    // Every class the root held from the pre-paint script on: each record's
    // old value is the state before it, so a dark → light → dark flicker shows
    // even when it is dark again by the time anyone looks.
    const seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => seen.push(...records));
    const { unmount } = await hydrateDark(() =>
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }),
    );
    await act(async () => { await Promise.resolve(); });
    seen.push(...observer.takeRecords());
    const states = [...seen.map((r) => r.oldValue ?? ''), document.documentElement.className];
    observer.disconnect();
    expect(states.filter((c) => !c.split(' ').includes('dark'))).toEqual([]);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    await unmount();
  });

  it('the toggle still switches after hydration, and the choice is kept', async () => {
    const { container, unmount } = await hydrateDark();
    const button = container.querySelector('button')!;
    await act(async () => { button.click(); });
    expect(button.getAttribute('aria-label')).toBe('Switch to dark mode');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('sf-theme')).toBe('light');
    // The second time: back to dark.
    await act(async () => { button.click(); });
    expect(button.getAttribute('aria-label')).toBe('Switch to light mode');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    await unmount();
  });
});
