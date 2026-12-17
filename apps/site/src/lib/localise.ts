import type { Locale } from '@/i18n/routing';

/** The Arabic text when there is one, else the English. Products and categories carry both. */
export function pick(locale: Locale, en: string, ar: string | null | undefined): string {
  return locale === 'ar' && ar && ar.trim() ? ar : en;
}

export function productName(locale: Locale, p: { name: string; nameAr: string | null }): string {
  return pick(locale, p.name, p.nameAr);
}

/** A wa.me link from the number in config ("+20 100 …" or "0100…") and a prefilled message. */
export function whatsappLink(number: string, message: string): string | null {
  let digits = number.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) digits = `20${digits.slice(1)}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3002').replace(/\/$/, '');
}
