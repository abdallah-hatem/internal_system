import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';

/**
 * Next reads `window.history.pushState` back through `useSearchParams`. A test
 * that mocks `next/navigation` uses this in its place, so a tab that only
 * changes the address still switches: the query starts as the test gives it and
 * follows every push or replace after that.
 */
let written: string | null = null;
const readers = new Set<() => void>();

beforeEach(() => {
  written = null;
  for (const name of ['pushState', 'replaceState'] as const) {
    const real = window.history[name].bind(window.history);
    vi.spyOn(window.history, name).mockImplementation((state: unknown, unused: string, url?: string | URL | null) => {
      real(state, unused, url);
      written = window.location.search;
      readers.forEach((read) => read());
    });
  }
});
afterEach(() => vi.mocked(window.history.pushState).mockRestore?.());
afterEach(() => vi.mocked(window.history.replaceState).mockRestore?.());

const subscribe = (read: () => void) => {
  readers.add(read);
  return () => readers.delete(read);
};

export function useAddress(initial = ''): URLSearchParams {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => written ?? initial));
}

/** The address bar as it stands: path and query. */
export const address = () => window.location.pathname + window.location.search;
