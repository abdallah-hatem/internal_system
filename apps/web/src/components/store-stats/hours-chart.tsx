'use client';

import { useState } from 'react';
import { useDateFormat } from '@/lib/dates';
import { cn } from '@/lib/utils';
import type { ShopStats } from '@/shared-contract/shop-stats';
import { Block } from './parts';
import { isolate, type StatWords } from './words';

/** When visits began, hour by hour. The line above says the busiest hour, or the one pointed at. */
export function HoursChart({ hours, words }: { hours: ShopStats['hours']; words: StatWords }) {
  const { t } = words;
  const { formatTime } = useDateFormat();
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(...hours.map((h) => h.visits));
  const busiest = hours.find((h) => h.visits === most);
  // The hours are Cairo's already: written on a clock of the reader's own zone they stay as they are.
  const name = (hour: number) => isolate(formatTime(new Date(2026, 0, 1, hour).toISOString()));
  const one = at === null ? undefined : hours[at];
  return (
    <Block id="store-hours" testId="store-hours" title={t('hours.title')} hint={t('hours.hint')}>
      <p className="mb-3 min-h-5 text-sm font-semibold text-card-foreground" data-testid="hours-line">
        {one
          ? t('hours.one', { hour: name(one.hour), count: one.visits })
          : busiest && most > 0 && t('hours.busiest', { hour: name(busiest.hour), count: most })}
      </p>
      <div aria-hidden="true" className="flex h-32 items-stretch border-b border-border" onPointerLeave={() => setAt(null)}>
        {hours.map(({ hour, visits }) => (
          // The whole column answers, not only the bar: an empty hour is a figure too.
          <span key={hour} data-testid={`hour-${hour}`} onPointerEnter={() => setAt(hour)} onPointerDown={() => setAt(hour)} className="flex min-w-0 flex-1 items-end px-px">
            <span
              className={cn('w-full rounded-t-[4px] transition-colors', at === hour ? 'bg-primary' : 'bg-primary/70')}
              style={{ height: most > 0 ? `${(visits / most) * 100}%` : 0, minHeight: visits > 0 ? 3 : 0 }}
            />
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1 grid grid-cols-4 text-xs text-muted-foreground">
        {[0, 6, 12, 18].map((hour) => (
          <span key={hour}>{name(hour)}</span>
        ))}
      </div>
      <ul className="sr-only">
        {hours.map(({ hour, visits }) => (
          <li key={hour}>{t('hours.one', { hour: name(hour), count: visits })}</li>
        ))}
      </ul>
    </Block>
  );
}
