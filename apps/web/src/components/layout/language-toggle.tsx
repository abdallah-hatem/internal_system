'use client';

import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * EN | عربي as one pill, the language in use filled red: the shop's switch
 * (apps/site lang-switch.tsx), so both look and work the same (owner
 * 2026-12-22). One tap changes it. English stays on the left in both
 * languages, so the pill does not move under the finger that pressed it.
 */
export function LanguageToggle({
  onSelect,
  dark = false,
  testId,
}: {
  onSelect: (locale: 'en' | 'ar') => void;
  /** On the dark drawer or the login page, in either theme. */
  dark?: boolean;
  testId?: string;
}) {
  const current = useLocale();
  const t = useTranslations('auth');
  return (
    <div
      role="group"
      aria-label={t('language')}
      dir="ltr"
      data-testid={testId}
      className={cn(
        'inline-flex h-11 shrink-0 items-center rounded-full border px-[3px]',
        dark ? 'border-night-line bg-night-tile' : 'border-border bg-card',
      )}
    >
      {(['en', 'ar'] as const).map((l) => {
        const on = current === l;
        return (
          <button
            key={l}
            type="button"
            lang={l}
            aria-pressed={on}
            onClick={() => !on && onSelect(l)}
            className={cn(
              // The button is the full 44px tall; the pill inside it is drawn smaller.
              'group grid h-11 w-12 place-items-center rounded-full text-[13px] font-extrabold focus-visible:outline-none',
              on ? 'cursor-default text-primary-foreground' : 'cursor-pointer',
              !on && (dark ? 'text-night-soft' : 'text-muted-foreground'),
            )}
          >
            <span
              className={cn(
                'grid h-[34px] w-full place-items-center rounded-full group-focus-visible:ring-2 group-focus-visible:ring-ring',
                on ? 'bg-primary' : dark ? 'group-hover:bg-night-line' : 'group-hover:bg-muted',
              )}
            >
              {l === 'en' ? 'EN' : 'عربي'}
            </span>
          </button>
        );
      })}
    </div>
  );
}
