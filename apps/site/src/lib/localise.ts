import type { Locale } from '@/i18n/routing';

/** The Arabic text when there is one, else the English. Products and categories carry both. */
export function pick(locale: Locale, en: string, ar: string | null | undefined): string {
  return locale === 'ar' && ar && ar.trim() ? ar : en;
}

export function productName(locale: Locale, p: { name: string; nameAr: string | null }): string {
  return pick(locale, p.name, p.nameAr);
}

/** The number in config ("+20 100 …" or "0100…") as it is dialled from anywhere: country code first, digits only. */
export function internationalNumber(number: string): string | null {
  const digits = number.replace(/\D/g, '').replace(/^00/, '');
  return digits ? digits.replace(/^0/, '20') : null;
}

/** A wa.me link from the number in config and a prefilled message. */
export function whatsappLink(number: string, message: string): string | null {
  const digits = internationalNumber(number);
  return digits && `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3002').replace(/\/$/, '');
}
