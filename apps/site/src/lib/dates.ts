import type { Locale } from '@/i18n/routing';

/** Dates in Cairo time with Latin digits, in the reader's language. */
export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** The day alone, as above: "24 Dec 2026". */
export function formatDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium' }).format(new Date(iso));
}

/** The day the shop opens, as it is said aloud, never broken over two lines: "1 January". */
export function formatOpeningDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long' }).format(new Date(iso)).replaceAll(' ', '\u00a0');
}

/** "19:42" (mm:ss) until `iso` under an hour, "1:05:00" (h:mm:ss) from an hour; never negative. */
export function countdown(iso: string, now: number): string {
  const left = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const mmss = `${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
  return left < 3600 ? mmss : `${Math.floor(left / 3600)}:${mmss}`;
}
