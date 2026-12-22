'use client';

import { useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LatinText } from '@/components/ui/latin-text';
import { BUSINESS_TIMEZONE, businessToday, formatLongDay } from '@/lib/dates';

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** The part of the day in Cairo: morning to noon, afternoon to five, then evening. */
export function dayPart(now: Date): DayPart {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', hourCycle: 'h23' }).format(now),
  );
  if (hour < 12) return 'morning';
  return hour < 17 ? 'afternoon' : 'evening';
}

// The clock as one string, so React re-renders only when the words change.
const read = () => `${businessToday()}|${dayPart(new Date())}`;
const inBrowser = () => `browser|${read()}`;
const onServer = () => `server|${read()}`;
const everyMinute = (tick: () => void) => {
  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer);
};

/**
 * The page's heading: today's date in Cairo over a greeting by name.
 *
 * The server draws it from its own clock, and the browser's may be a moment
 * (or, on a wrong laptop, a day) away, so the hydration mismatch is expected.
 * Keyed on the clock: once hydrated the words are drawn again from the browser's.
 */
export function DashboardGreeting({ name }: { name?: string | null }) {
  const t = useTranslations('dashboard');
  const tn = useTranslations('nav');
  const locale = useLocale();
  const clock = useSyncExternalStore(everyMinute, inBrowser, onServer);
  const [, day, part] = clock.split('|') as [string, string, DayPart];
  const shown = name?.trim();

  return (
    <div className="min-w-0" key={clock}>
      <p
        data-testid="dashboard-date"
        suppressHydrationWarning
        className={`mb-0.5 text-[13px] font-bold text-muted-foreground ${locale === 'ar' ? '' : 'font-display uppercase tracking-[0.07em]'}`}
      >
        {formatLongDay(day, locale)}
      </p>
      <h1
        data-short-title={tn('dashboard')}
        suppressHydrationWarning
        className="text-3xl font-extrabold tracking-tight text-foreground [overflow-wrap:anywhere] sm:text-4xl"
      >
        {t.rich(`greeting.${part}`, {
          named: shown ? 'yes' : 'no',
          name: () => <LatinText>{shown}</LatinText>,
        })}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
    </div>
  );
}
