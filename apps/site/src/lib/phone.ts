import { EG_MOBILE_RE, normaliseEgMobile } from '@sf/shared';

/** Arabic (٠-٩) or Persian (۰-۹) digits: refused with a word, never converted (owner 2026-12-24). */
export function hasArabicDigits(raw: string): boolean {
  return /[\u0660-\u0669\u06f0-\u06f9]/.test(raw);
}

/**
 * What the phone field holds after a keystroke or a paste.
 *
 * - A pasted "+20 101 234 5678" / "0020…" / "20…" becomes "01012345678".
 * - Only digits are kept; a 12th digit is never entered — the change is
 *   refused and the previous value stays (never trimmed, or the last digit
 *   silently falls off).
 * - A number that cannot become an Egyptian mobile (a prefix other than 01) is
 *   refused as soon as its second digit is typed.
 */
export function nextPhoneValue(previous: string, raw: string): string {
  let v = raw.trim().replace(/^(\+20|0020)/, '0').replace(/\D/g, '');
  if (v.startsWith('20') && v.length === 12) v = `0${v.slice(2)}`;
  // Beside the "+20" prefix people often type the number without its 0.
  const full = v.startsWith('1') ? `0${v}` : v;
  if (full.length > 11) return previous;
  if (full.length >= 1 && full[0] !== '0') return previous;
  if (full.length >= 2 && full[1] !== '1') return previous;
  if (full.length >= 3 && !'0125'.includes(full[2]!)) return previous;
  return full.length === 11 ? full : v;
}

export function isEgMobile(v: string): boolean {
  return EG_MOBILE_RE.test(normaliseEgMobile(v));
}
