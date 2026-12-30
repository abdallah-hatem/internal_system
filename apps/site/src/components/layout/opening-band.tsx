'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { formatOpeningDay } from '@/lib/dates';
import './opening-band.css';

const UNITS = ['days', 'hours', 'minutes', 'seconds'] as const;
/** How often a page left open past the end asks whether the shop has opened. */
const ASK_AGAIN_MS = 60_000;

const everySecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};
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
  // The server does not know when the page is read, so the figures wait for the browser.
  const now = useSyncExternalStore(everySecond, seconds, () => null);
  const left = now === null ? null : Math.max(0, Math.ceil(Date.parse(opensAt) / 1000) - now);
  const over = left === 0;

  useEffect(() => {
    if (!over) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [over, refresh]);

  const parts = left === null ? null : [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return (
    <section className={home ? 'opening-band big' : 'opening-band'} aria-label={t('openingLabel')}>
      <div className="wrap">
        <div className="opening-words">
          <p className="opening-title">{over ? t('opensSoon') : t('opensOn', { day: formatOpeningDay(opensAt, locale) })}</p>
          {home && <p className="opening-lead">{t('openingLead')}</p>}
        </div>
        {!over && (
          <div className="opening-clock" role="timer" aria-live="off">
            {UNITS.map((unit, i) =>
              // The last day needs no zero days; until the browser counts, the place is kept.
              unit === 'days' && parts && parts[0] === 0 ? null : (
                <span key={unit}>
                  <b className="num">{parts ? String(parts[i]).padStart(2, '0') : '--'}</b>
                  <i>{t(`units.${unit}`, { count: parts?.[i] ?? 0 })}</i>
                </span>
              ),
            )}
          </div>
        )}
      </div>
    </section>
  );
}
