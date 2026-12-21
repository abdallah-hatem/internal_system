import type { ProductContent } from '@sf/shared';
import type { Locale } from '@/i18n/routing';
import { pick } from './localise';

export function productSpecs(content: ProductContent | null | undefined, locale: Locale) {
  return (content?.specs ?? []).map(row => ({
    label: pick(locale, row.label, row.labelAr),
    value: pick(locale, row.value, row.valueAr),
  }));
}
