'use client';

import { useTranslations } from 'next-intl';
import { Moon, Sun } from '@/components/ui/icons';
import { useTheme } from '../../lib/theme-context';

/**
 * The top bar's light/dark switch. It names what a press does, in the reader's
 * language. Its label follows `useTheme()`, which renders light on the server
 * and during hydration (see theme-context.tsx), so the label never mismatches.
 */
export function ThemeToggle() {
  const t = useTranslations('nav');
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={dark ? t('switchToLight') : t('switchToDark')}
      title={dark ? t('lightMode') : t('darkMode')}
      className="flex h-[38px] w-[38px] cursor-pointer items-center justify-center rounded-[6px] border border-border bg-card text-foreground hover:bg-muted transition-colors"
    >
      {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}
