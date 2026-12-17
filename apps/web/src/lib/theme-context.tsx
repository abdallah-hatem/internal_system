'use client';

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const STORAGE_KEY = 'sf-theme';

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

function applyThemeClass(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
}

/**
 * The chosen theme, read where the pre-paint script in app/[locale]/layout.tsx
 * reads it. Light unless the user chose dark (owner 2026-12-17: "default should
 * be light mode"); the system's dark setting is deliberately not followed.
 */
function storedTheme(): ThemeMode {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab switched: follow it.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    applyThemeClass(storedTheme());
    onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * The server cannot know the choice, so it renders light. The client's first
 * render — hydration — uses the same server answer, and React re-renders with
 * the stored one straight after. Reading storage in the first render instead
 * made the toggle's label differ between the two in dark mode, and every page
 * logged a hydration mismatch. The page itself is dark from the first paint:
 * the pre-paint script set the class, and nothing here takes it off.
 */
const serverTheme = (): ThemeMode => 'light';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, storedTheme, serverTheme);

  // Where the pre-paint script did not run (a test), put the class on. Read
  // from storage, never from the rendered value: during hydration that is the
  // server's light, and applying it would flash the dark page light.
  useEffect(() => {
    applyThemeClass(storedTheme());
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    window.localStorage.setItem(STORAGE_KEY, next);
    applyThemeClass(next);
    for (const l of listeners) l();
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(storedTheme() === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
