'use client';

import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Money } from '@/components/ui/money';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useRefreshShipment } from './ShipmentDialog';
import { type ShipmentLossRefund } from './shipment-model';

/** The longest reason the server takes. */
const REASON_MAX = 500;

/**
 * Undo a refund on a loss — the money was handed back (BUSINESS_LOGIC §6, §9;
 * B5b). §9: a reason is required. A refusal — already undone
 * (`ENTRY_ALREADY_REVERSED`), gone (`NOT_FOUND`) — is said in the dialog, which
 * stays open with the reason as typed.
 */
export function UndoRefundDialog({ refund, onClose }: { refund: ShipmentLossRefund; onClose: () => void }) {
  const t = useTranslations('shipment');
  const toast = useToast();
  const refresh = useRefreshShipment();
  const queryClient = useQueryClient();
  return (
    <ConfirmDialog
      data-shipment-dialog="undo-refund"
      title={t('undoRefundTitle')}
      outcomes={[
        {
          kind: 'stops',
          what: t.rich('undoRefundStops', {
            amount: () => <Money value={refund.amountEgp} />,
            payer: refund.payerName ?? '—',
            name: (chunks) => <bdi>{chunks}</bdi>,
          }),
        },
        { kind: 'stops', what: t('undoRefundLoss') },
        { kind: 'stays', what: t('undoRefundStays') },
      ]}
      reason={{ id: 'undo-refund-reason', maxLength: REASON_MAX, placeholder: t('undoRefundReasonPlaceholder') }}
      confirmLabel={t('undoRefund')}
      failed={t('undoRefundFailed')}
      onClose={onClose}
      onConfirm={async (reason) => {
        await api.post(`/purchases/refunds/${refund.id}/reverse`, { reason });
        refresh();
        // The undo writes a balancing ledger row too.
        void queryClient.invalidateQueries({ queryKey: ['ledger'] });
        toast.success(t('refundUndone'));
        onClose();
      }}
    />
  );
}
