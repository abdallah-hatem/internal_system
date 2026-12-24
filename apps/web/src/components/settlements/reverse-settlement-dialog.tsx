'use client';

import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { Outcome } from '@/components/ui/outcome-list';

/**
 * Reversing a settlement, in the one design for every undo (owner 2026-12-24,
 * picture 20-0). What it undoes depends on whether anyone was paid: a paid
 * settlement puts its payouts back and takes what was left in out of the
 * partners' accounts; one only calculated or approved just stops. Either way
 * the cycle is selling again (`SettlementsService.reverse`).
 *
 * The reason travels with the balancing ledger entries and into the audit
 * log, so it comes from the person reversing.
 */
export function ReverseSettlementDialog({
  cycleCode,
  paid,
  onReverse,
  onClose,
}: {
  cycleCode?: string;
  /** Whether this settlement was paid out. */
  paid: boolean;
  /** Sends it and closes this; what it throws is said here. */
  onReverse: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('settlementsPage');
  const outcomes: Outcome[] = [
    ...(paid
      ? [
          { kind: 'goesBack' as const, what: t('reversePayouts') },
          { kind: 'comesOff' as const, what: t('reverseLeftIn') },
        ]
      : [{ kind: 'stops' as const, what: t('reverseUnpaid') }]),
    { kind: 'goesBack', what: t('reverseCycle') },
    { kind: 'stays', what: t('reverseRecord') },
  ];
  return (
    <ConfirmDialog
      title={t('reverseTitle')}
      subtitle={cycleCode}
      formId="settlements-1-form"
      cardProps={{ 'data-testid': 'reverse-settlement-dialog' }}
      refusalTestId="reverse-settlement-refusal"
      outcomes={outcomes}
      // Three letters: the server's own shortest reason.
      reason={{ id: 'reverse-reason', minLength: 3, placeholder: t('reverseReasonHint') }}
      confirmLabel={t('reverse')}
      onConfirm={onReverse}
      onClose={onClose}
    />
  );
}
