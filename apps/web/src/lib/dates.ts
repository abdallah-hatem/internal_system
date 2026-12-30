import { useMemo } from 'react';
import { useLocale } from 'next-intl';
import { intlFor } from './numbers';

/**
 * The timezone the business runs in — the web twin of the API's
 * `BUSINESS_TIMEZONE` (`apps/api/src/common/dates.ts`, BUSINESS_LOGIC §7a).
 *
 * "Today" means today in Cairo, not in the reader's browser: the server refuses
 * a date after Cairo's today, so a picker that used the browser's clock would
 * offer days the server rejects (or hide one it accepts) for anyone abroad or
 * on a misconfigured laptop.
 */
export const BUSINESS_TIMEZONE = 'Africa/Cairo';

/** Today's calendar day in Cairo as `YYYY-MM-DD`. Pass `now` to pin the clock in tests. */
export function businessToday(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD — the wire format used everywhere here.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** A calendar day as an address or a filter writes it (`2026-10-02`), and one that exists. */
export const isDay = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

export interface FormatDateOptions {
  includeTime?: boolean;
  /** App locale (`'en'` | `'ar'`). Defaults to `'en'`; components should use `useDateFormat()`. */
  locale?: string;
}

/**
 * Format an ISO date string for a reader.
 *
 * Examples (en):
 *   formatDate("2026-08-19T00:00:00.000Z") => "Aug 19, 2026"
 *   formatDate("2026-08-19T14:30:00.000Z", { includeTime: true }) => "Aug 19, 2026, 2:30 PM"
 *   formatDate(null) => "—"
 * In Arabic: "19 أغسطس 2026".
 */
export function formatDate(iso: string | null | undefined, opts?: FormatDateOptions): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';

  const { tag, numberingSystem } = intlFor(opts?.locale);

  if (tag !== 'en-US') {
    return new Intl.DateTimeFormat(tag, {
      numberingSystem,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(opts?.includeTime ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
    }).format(d);
  }

  // English is unchanged from before the locale existed.
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (opts?.includeTime) {
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    return `${date}, ${time}`;
  }
  return date;
}

/**
 * A calendar day (`YYYY-MM-DD`) written out with its weekday, for a heading:
 * "Friday 18 December 2026" / "الجمعة 18 ديسمبر 2026". Put together from its
 * parts: whether a comma follows the weekday depends on the runtime's ICU, and
 * the server and the browser do not share one.
 */
export function formatLongDay(day: string, locale?: string): string {
  const { tag, numberingSystem } = intlFor(locale);
  const parts = new Intl.DateTimeFormat(tag, {
    numberingSystem,
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(new Date(`${day}T00:00:00Z`));
  return (['weekday', 'day', 'month', 'year'] as const)
    .map((type) => parts.find((p) => p.type === type)?.value)
    .join(' ');
}

/** A calendar day (`YYYY-MM-DD`) without its year, where the line also says how long ago: "Nov 20" / "20 نوفمبر". */
export function formatDayMonth(day: string, locale?: string): string {
  const { tag, numberingSystem } = intlFor(locale);
  return new Intl.DateTimeFormat(tag, { numberingSystem, timeZone: 'UTC', day: 'numeric', month: 'short' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** Whole days from a Cairo calendar day to today's, never below zero. */
export function daysSince(day: string, today: Date = new Date()): number {
  const ms = Date.parse(`${businessToday(today)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0;
}

/**
 * Only the time of day, for a date and its time on two lines where one line is
 * too wide (a batch's movement table, 2026-11-06): "2:30 PM" / "2:30 م". The
 * same clock as `formatDate(…, { includeTime: true })`.
 */
export function formatTime(iso: string | null | undefined, opts?: { locale?: string }): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const { tag, numberingSystem } = intlFor(opts?.locale);
  const clock = { hour: 'numeric', minute: '2-digit', hour12: true } as const;
  if (tag !== 'en-US') return new Intl.DateTimeFormat(tag, { numberingSystem, ...clock }).format(d);
  return d.toLocaleTimeString('en-US', clock);
}

/**
 * Relative time ("5m ago", "2h ago"…). English keeps its compact form; Arabic
 * uses Intl's own relative wording ("قبل 5 دقائق", "الآن").
 */
export function timeAgo(iso: string | null | undefined, opts?: { locale?: string }): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';

  const diffMs = Date.now() - d.getTime();
  const seconds = Math.max(0, Math.floor(diffMs / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const months = Math.floor(days / 30);
  const years = Math.floor(months / 12);

  const { tag, numberingSystem } = intlFor(opts?.locale);
  if (tag !== 'en-US') {
    const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto', numberingSystem } as Intl.RelativeTimeFormatOptions);
    if (seconds < 60) return rtf.format(0, 'second');
    if (minutes < 60) return rtf.format(-minutes, 'minute');
    if (hours < 24) return rtf.format(-hours, 'hour');
    if (days < 30) return rtf.format(-days, 'day');
    if (months < 12) return rtf.format(-months, 'month');
    return rtf.format(-years, 'year');
  }

  if (seconds < 60) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 30) return `${days}d ago`;
  if (months < 12) return `${months}mo ago`;
  return `${years}y ago`;
}

/**
 * `formatDate` and `timeAgo` bound to the reader's locale from next-intl.
 *
 *   const { formatDate } = useDateFormat();
 *   formatDate(order.createdAt)            // "Aug 19, 2026" / "19 أغسطس 2026"
 *
 * Same signatures as the plain functions, minus the `locale` option.
 */
export function useDateFormat() {
  const locale = useLocale();
  return useMemo(
    () => ({
      formatDate: (iso: string | null | undefined, opts?: { includeTime?: boolean }) =>
        formatDate(iso, { ...opts, locale }),
      formatTime: (iso: string | null | undefined) => formatTime(iso, { locale }),
      timeAgo: (iso: string | null | undefined) => timeAgo(iso, { locale }),
    }),
    [locale],
  );
}
