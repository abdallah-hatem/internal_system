import { EG_MOBILE_RE, normaliseEgMobile } from '@sf/shared';

export { hasArabicDigits, nextPhoneValue } from '@sf/shared';

export function isEgMobile(v: string): boolean {
  return EG_MOBILE_RE.test(normaliseEgMobile(v));
}
