'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useSyncExternalStore } from 'react';
import { InlineScript } from '@/components/layout/inline-script';
import { usePathname, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { formatOpeningDay } from '@/lib/dates';
import { OPENING_UNITS, openingLeft, openingScript, type OpeningUnit } from '@/lib/opening-script';
import './opening-band.css';

/** How often a page left open past the end asks whether the shop has opened. */
const ASK_AGAIN_MS = 60_000;

const everySecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};
/** Each form of a unit's word on its own line, never drawn: the place is the widest one's, so 1 second is as wide as 2 seconds. */
const widest = (word: (count: number) => string) => [...new Set([1, 2, 3, 11].map(word))].join('\n');
const seconds = () => Math.floor(Date.now() / 1000);

/**
 * Counts down to the day the shop starts taking orders (§24, owner 2026-12-31): large on the home page, one line elsewhere.
 * It only counts. At zero it says "very soon" and the shop stays closed until the office opens it, which this then finds out.
 */
export function OpeningBand({ opensAt }: { opensAt: string }) {
  const t = useTranslations('closed');
  const locale = useLocale() as Locale;
  const home = usePathname() === '/';
  const { refresh } = useRouter();
  // The server does not know when the page is read: until React counts, the script below does.
  const now = useSyncExternalStore(everySecond, seconds, () => null);
  const left = now === null ? null : openingLeft(Math.ceil(Date.parse(opensAt) / 1000) - now);
  const over = left?.phase === 'over';
  const word = (unit: OpeningUnit) => (count: number) => t(`units.${unit}`, { count });

  useEffect(() => {
    if (!over) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [over, refresh]);

  // `suppressHydrationWarning`: what the script wrote stands until React's own first figure, which is the same.
  return (
    <section className={home ? 'opening-band big' : 'opening-band'} aria-label={t('openingLabel')} data-phase={left?.phase} data-live={left ? '' : undefined} suppressHydrationWarning>
      <div className="wrap">
        <div className="opening-words">
          <p className="opening-title" suppressHydrationWarning>{over ? t('opensSoon') : t('opensOn', { day: formatOpeningDay(opensAt, locale) })}</p>
          {home && <p className="opening-lead">{t('openingLead')}</p>}
        </div>
        {!over && (
          <div className="opening-clock" role="timer" aria-live="off">
            {OPENING_UNITS.map((unit, i) =>
              // The last day needs no zero days.
              unit === 'days' && left?.phase === 'last-day' ? null : (
                <span key={unit}>
                  <b className="num" suppressHydrationWarning>{left ? String(left.parts[i]).padStart(2, '0') : '--'}</b>
                  <i data-widest={widest(word(unit))} suppressHydrationWarning>{word(unit)(left?.parts[i] ?? 0)}</i>
                </span>
              ),
            )}
          </div>
        )}
      </div>
      {!left && <InlineScript code={openingScript({ opensAt, locale, soon: t('opensSoon'), words: { days: word('days'), hours: word('hours'), minutes: word('minutes'), seconds: word('seconds') } })} />}
    </section>
  );
}
