'use client';

import { useTranslations } from 'next-intl';
import { useCodeLabel } from '@/lib/labels';

/** A cycle's own cost line kinds — what a settlement subtracts (§8, L7). */
export type OwnCostKind = 'charge' | 'loss' | 'exchange' | 'recovery' | 'otherIncome' | 'shared';

/** Anything labelled as a cost line: a settlement's line, or a line a move carried. */
export interface CostLineLike {
  kind: OwnCostKind | 'carriedOut' | 'carriedIn';
  category: string | null;
  /** For a carried line: the kind of the line it is part of. */
  of?: OwnCostKind;
  /** For a carried line: the cycle it went to or came from. */
  cycle?: { id: string; code: string };
}

/**
 * The words for a cost line, one definition for the payout breakdown and the
 * carried-costs table (§8, 2026-12-01): "Salaries", "Goods damaged in
 * storage", "Rent — running cost shared to this cycle", and for a carried
 * line "Carried to CYC-B: salaries" / "Carried from CYC-A: salaries".
 */
export function useCostLineLabel() {
  const t = useTranslations('settlementsPage');
  const codeLabel = useCodeLabel();
  const own = (kind: OwnCostKind, categoryCode: string | null): string => {
    const category = codeLabel('ledgerCategory', categoryCode);
    switch (kind) {
      case 'loss':
        // Samples the shops kept or lost (§4) are a loss line of their own.
        // And goods damaged in storage (§3, 2026-11-28).
        return categoryCode === 'samples_written_off'
          ? t('costSamplesWrittenOff')
          : categoryCode === 'damaged_in_storage'
            ? t('costDamagedInStorage')
            : t('costLoss');
      case 'exchange':
        return t('exchangeDifference');
      case 'recovery':
        return t('costRecovery', { category });
      case 'otherIncome':
        return t('costOtherIncome', { category });
      case 'shared':
        return t('costShared', { category });
      default:
        return category;
    }
  };
  return (c: CostLineLike): string => {
    if (c.kind === 'carriedOut' || c.kind === 'carriedIn') {
      const cost = own(c.of ?? 'charge', c.category);
      const cycle = c.cycle?.code ?? '—';
      return c.kind === 'carriedOut' ? t('costCarriedTo', { cycle, cost }) : t('costCarriedFrom', { cycle, cost });
    }
    return own(c.kind, c.category);
  };
}
