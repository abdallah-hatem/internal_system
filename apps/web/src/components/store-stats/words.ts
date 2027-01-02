'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { formatMoney, formatNumber } from '@/lib/numbers';
import { shopStatCity, shopStatGuide, type ShopStatField, type ShopStatsProductName, type ShopStatsStop } from '@/shared-contract/shop-stats';

/** Sites by the name everybody calls them, the same in both languages. Any other is shown by its address. */
const SITES: Record<string, string> = {
  'google.com': 'Google',
  'facebook.com': 'Facebook',
  'instagram.com': 'Instagram',
  'tiktok.com': 'TikTok',
  'youtube.com': 'YouTube',
  'whatsapp.com': 'WhatsApp',
  'x.com': 'X',
};

/** A name or an amount inside a sentence, so an English one does not reorder the Arabic around it. */
export const isolate = (text: string) => `\u2068${text}\u2069`;

/** What the page calls things: the short names the API counts by, in the reader's language. */
export function useStatWords() {
  const t = useTranslations('storeStats');
  const locale = useLocale();
  return useMemo(() => {
    /** A code this page has no words for yet is shown as it is, never as a missing message. */
    const word = (group: 'page' | 'button' | 'field' | 'refusal' | 'sort', code: string) => {
      const key = `${group}.${code}`;
      return t.has(key as never) ? t(key as never) : code;
    };
    const pageKey = (page: string) => (page === '/' ? 'home' : page.replace(/^\//, ''));
    const regions = new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' });
    const country = (code: string | null) => (code && /^[A-Z]{2}$/.test(code) ? (regions.of(code) ?? code) : t('places.unknown'));
    const city = (name: string | null) => (name ? (locale === 'ar' ? (shopStatCity(name)?.nameAr ?? name) : name) : t('places.cityUnknown'));
    const product = (p: ShopStatsProductName | null | undefined) => localName(p, locale) || t('products.deleted');
    const fields = (list: readonly (ShopStatField | string)[]) =>
      list.map((f) => word('field', f)).join(locale === 'ar' ? '، ' : ', ');
    return {
      t,
      locale,
      button: (code: string) => word('button', code),
      field: (code: string) => word('field', code),
      refusal: (code: string) => word('refusal', code),
      sort: (code: string) => word('sort', code),
      fields,
      product,
      country,
      city,
      /** Where one visit was: "Cairo", "Riyadh, Saudi Arabia", "Egypt", or that it is not known. */
      place: (v: { country: string | null; city: string | null }) => {
        if (!v.country) return t('places.unknown');
        if (!v.city) return country(v.country);
        return v.country === 'EG' ? city(v.city) : t('pair', { a: isolate(v.city), b: isolate(country(v.country)) });
      },
      /** A page by its own name: "Category: Helmets", "A product", "Cart". */
      page: (page: string, about?: { category?: { name: string | null; nameAr: string | null } | null; product?: ShopStatsProductName | null; guide?: string | null }) => {
        const category = localName(about?.category, locale);
        if (category) return t('page.category', { name: isolate(category) });
        if (about?.product) return t('page.product', { name: isolate(product(about.product)) });
        const guide = localName(shopStatGuide(about?.guide), locale);
        if (guide) return t('page.guideNamed', { name: isolate(guide) });
        return word('page', pageKey(page));
      },
      /** What they were on, and what of it: "Phone, Facebook". */
      pair: (a: string, b: string) => t('pair', { a: isolate(a), b: isolate(b) }),
      source: (source: string | null) => (source ? (Object.hasOwn(SITES, source) ? SITES[source] : source) : t('sources.direct')),
      stop: (stop: ShopStatsStop) =>
        'refusal' in stop ? word('refusal', stop.refusal) : t('left.wrong', { fields: fields(stop.fields) }),
      // Never parted at the end of a line: the currency belongs to its number.
      money: (egp: string) => isolate(formatMoney(egp, { locale }).replace(' ', '\u00a0')),
      count: (n: number) => formatNumber(n, { locale }),
      decimal: (n: number) => formatNumber(n, { locale, maximumFractionDigits: 1 }),
      /** "12%" of the visits that could have; '' when there was none. Always beside the count it is of. */
      share: (part: number, whole: number) => {
        if (whole <= 0) return '';
        const pct = (part / whole) * 100;
        // One of 300 is not 0%, and 299 of 300 is not all of them.
        const fine = (pct > 0 && pct < 1) || (pct > 99 && pct < 100);
        return `${formatNumber(pct, { locale, maximumFractionDigits: fine ? 1 : 0 })}%`;
      },
      /** "45 s", "3 min 20 s", "1 h 5 min". */
      time: (ms: number) => {
        const s = ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
        if (s < 60) return t('seconds', { s });
        const m = Math.floor(s / 60);
        if (m >= 60) return t('hoursMinutes', { h: Math.floor(m / 60), m: m % 60 });
        return s % 60 ? t('minutesSeconds', { m, s: s % 60 }) : t('minutes', { m });
      },
    };
  }, [t, locale]);
}
export type StatWords = ReturnType<typeof useStatWords>;
