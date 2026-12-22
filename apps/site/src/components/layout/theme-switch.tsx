'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/icons';
import { applyTheme, chooseTheme, resolveTheme, type Theme } from '@/lib/theme';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** The theme changes only when the switch is pressed. */
function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/**
 * Night / day. White until the buyer presses it; the choice is remembered, and
 * the system setting never moves it.
 */
export function ThemeSwitch() {
  const t = useTranslations('nav');
  const theme = useSyncExternalStore(subscribe, resolveTheme, () => null);

  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  const next: Theme = theme === 'light' ? 'dark' : 'light';
  return (
    <button
      type="button"
      className="ib"
      aria-label={next === 'light' ? t('themeLight') : t('themeDark')}
      aria-pressed={theme === 'light'}
      data-testid="theme-switch"
      onClick={() => {
        chooseTheme(next);
        notify();
      }}
    >
      <Icon name={theme === 'light' ? 'moon' : 'sun'} />
    </button>
  );
}
