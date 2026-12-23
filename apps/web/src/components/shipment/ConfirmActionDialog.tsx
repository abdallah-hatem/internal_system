'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useApiError } from '@/lib/api-error';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { WhatHappens, type Happens } from '@/components/ui/popup-parts';
import { useRefreshShipment } from './ShipmentDialog';
import { useAnnounceStatusMove } from './status-move';

/**
 * "Are you sure?" for a shipment write that removes something — deleting a
 * delivery, taking a loss back: what stops and what stays, one line each
 * (owner 2026-12-24), and a line under them for when it is meant. A refusal (`DELIVERY_IN_USE`,
 * `LOSS_REFUNDED`…) is shown translated inside the dialog, which stays open.
 */
export function ConfirmActionDialog({
  title,
  happens,
  note,
  confirmLabel,
  successMessage,
  failMessage,
  action,
  onClose,
  testId,
}: {
  title: string;
  happens: Happens[];
  note?: string;
  confirmLabel: string;
  successMessage: string;
  failMessage: string;
  action: () => Promise<unknown>;
  onClose: () => void;
  testId: string;
}) {
  const tc = useTranslations('common');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setRefusal(null);
    let res: unknown;
    try {
      res = await action();
    } catch (err) {
      setRefusal(apiError(err, failMessage));
      running.current = false;
      setPending(false);
      return;
    }
    refresh();
    // Undoing the shipment's last departure moves the cycle back to Preparing
    // (§1, 2026-10-27); the toast says so as a forward move does.
    announce(successMessage, res);
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog={testId}
      size="sm"
      title={title}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary type="button" destructive pending={pending} onClick={() => void run()} label={confirmLabel} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <WhatHappens rows={happens} />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
