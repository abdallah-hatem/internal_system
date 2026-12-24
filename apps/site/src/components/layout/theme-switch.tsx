'use client';

import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/icons';
import { shownTheme, THEME_EVENT } from '@/lib/theme';

function subscribe(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}

/**
 * Night / day. Dark until the buyer presses it; the choice is remembered, and the system setting never moves it.
 * The press itself is taken by the page's <head> script (THEME_KEEP, by `data-theme-switch`), so it works before React
 * has started; this only draws which way the button points.
 */
export function ThemeSwitch() {
  const t = useTranslations('nav');
  const light = useSyncExternalStore(subscribe, shownTheme, () => null) === 'light';
  return (
    <button
      type="button"
      className="ib"
      aria-label={light ? t('themeDark') : t('themeLight')}
      aria-pressed={light}
      data-theme-switch
      data-testid="theme-switch"
    >
      <Icon name={light ? 'moon' : 'sun'} />
    </button>
  );
}
