'use client';

import { SHOP_PROOF_MAX_BYTES } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { describeError } from './errors';

/**
 * Turns any thrown error into the sentence the buyer reads, in their language. Branches on the code, never on text.
 *
 * The API names a product in its English name (or, for one that does not exist, its id). `productName` turns that
 * into the name the buyer sees in their cart; with no match the sentence says "this product".
 */
export function useErrorText() {
  const t = useTranslations('errors');
  const locale = useLocale();
  return (err: unknown, opts: { productName?: (raw: string) => string | null } = {}): string => {
    const shown = describeError(err);
    if (shown.key === 'GENERIC') return locale === 'en' && shown.fallback ? shown.fallback : t('GENERIC');
    const values: Record<string, string | number> = { mb: SHOP_PROOF_MAX_BYTES / 1048576, ...shown.params };
    const raw = typeof values.product === 'string' ? values.product : null;
    values.product = (raw && opts.productName?.(raw)) || t('thisProduct');
    return t(shown.key, values);
  };
}
