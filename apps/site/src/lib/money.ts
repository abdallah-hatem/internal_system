import type { Locale } from '@/i18n/routing';

/**
 * Money arrives as decimal strings ("1500.00"). Sums are worked in whole
 * piastres so 0.1 + 0.2 never shows up on a receipt. The API's totals are the
 * real ones; these are only for the estimate shown before placing.
 */
export function toPiastres(amount: string | number): number {
  const s = typeof amount === 'number' ? amount.toFixed(2) : amount.trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return 0;
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

export function fromPiastres(p: number): string {
  const whole = Math.floor(p / 100);
  const frac = String(p % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

/** Latin digits in both languages, grouped, two decimals: "1,500.00". */
export function formatAmount(amount: string | number): string {
  const p = toPiastres(amount);
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(p / 100);
}

export function currencyLabel(locale: Locale): string {
  return locale === 'ar' ? 'ج.م' : 'EGP';
}
