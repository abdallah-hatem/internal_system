'use client';

import { SHOP_PROOF_MAX_BYTES } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { describeError } from './errors';

/** Turns any thrown error into the sentence the buyer reads, in their language. Branches on the code, never on text. */
export function useErrorText() {
  const t = useTranslations('errors');
  const locale = useLocale();
  return (err: unknown): string => {
    const shown = describeError(err);
    if (shown.key === 'GENERIC') return locale === 'en' && shown.fallback ? shown.fallback : t('GENERIC');
    const values: Record<string, string | number> = { product: t('thisProduct'), mb: SHOP_PROOF_MAX_BYTES / 1048576, ...shown.params };
    return t(shown.key, values);
  };
}
