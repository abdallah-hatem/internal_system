'use client';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { Outcome } from '@/components/ui/outcome-list';
import { useRefreshShipment } from './ShipmentDialog';
import { useAnnounceStatusMove } from './status-move';

/**
 * `ConfirmDialog` for a shipment write that removes something — deleting a
 * delivery, taking a loss back — with the shipment read again after it. `note`
 * is a line under the list, for when it is meant.
 */
export function ConfirmActionDialog({
  title,
  outcomes,
  note,
  confirmLabel,
  successMessage,
  failMessage,
  action,
  onClose,
  testId,
}: {
  title: string;
  outcomes: Outcome[];
  note?: string;
  confirmLabel: string;
  successMessage: string;
  failMessage: string;
  action: () => Promise<unknown>;
  onClose: () => void;
  testId: string;
}) {
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  return (
    <ConfirmDialog
      data-shipment-dialog={testId}
      title={title}
      outcomes={outcomes}
      confirmLabel={confirmLabel}
      failed={failMessage}
      onClose={onClose}
      onConfirm={async () => {
        const res = await action();
        refresh();
        // Undoing the shipment's last departure moves the cycle back to Preparing
        // (§1, 2026-10-27); the toast says so as a forward move does.
        announce(successMessage, res);
        onClose();
      }}
    >
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </ConfirmDialog>
  );
}
