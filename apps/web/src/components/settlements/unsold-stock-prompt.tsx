'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Forklift } from '@/components/ui/icons';
import { useCan } from '@/lib/can';
import { useDialogSend } from '@/lib/use-dialog-send';
import { MoveLeftoversDialog } from '@/components/cycles/move-leftovers-dialog';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';

/**
 * Paying out a settlement whose cycle still holds stock (`CYCLE_HAS_UNSOLD_STOCK`)
 * — the refusal's two ways forward, in place (§8):
 *
 * - **Move leftovers** (L5, owner 2026-10-11): the cycle's leftovers go to
 *   another cycle at their cost, so nothing is written off. It opens the
 *   cycle's own Move leftovers dialog; this prompt steps aside while it is
 *   open and comes back when it closes. After a save it says so, and paying
 *   out can be tried again — the server now reads what the cycle holds today.
 * - **Close anyway**: the old way, writing that cost off against the cycle.
 *
 * The same shape as I3's status refusal and its fix button. The fix is offered
 * only to a role that may move stock, and only when the refusal names the cycle.
 */
export function UnsoldStockPrompt({
  message,
  cycleId,
  cycleCode,
  remainder = false,
  onPay,
  onClose,
}: {
  message: string;
  cycleId?: string;
  cycleCode?: string;
  /** A remainder keeps its goods: no Move leftovers (REMAINDER_NO_MOVE_OUT). */
  remainder?: boolean;
  /**
   * Pays it out and closes this; what it throws is said here.
   * `acceptRemainingStock`: close anyway, writing the leftovers off.
   */
  onPay: (acceptRemainingStock: boolean) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('settlementsPage');
  const tt = useTranslations('transfers');
  const tc = useTranslations('common');
  const mayMove = useCan('stockTransfer.create');
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState(false);
  const { pending, refusal, send } = useDialogSend(tc('operationFailed'));

  if (moving && cycleId) {
    return (
      <MoveLeftoversDialog
        cycleId={cycleId}
        cycleCode={cycleCode ?? ''}
        onSaved={() => setMoved(true)}
        onClose={() => setMoving(false)}
      />
    );
  }

  return (
    <Dialog
      data-shipment-dialog="unsold-stock"
      size="sm"
      title={t('markPaid')}
      subtitle={cycleCode}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {moved ? (
            <DialogSave
              type="button"
              testId="unsold-pay-again"
              pending={pending}
              onClick={() => void send(() => onPay(false))}
              label={t('markPaid')}
            />
          ) : (
            // Red: it writes the goods off, and Move leftovers above does not.
            <DialogSave
              type="button"
              testId="unsold-close-anyway"
              pending={pending}
              destructive
              icon={null}
              onClick={() => void send(() => onPay(true))}
              label={t('closeAnyway')}
            />
          )}
        </>
      }
      bodyClassName="space-y-4"
    >
      {moved ? (
        <p role="status" data-testid="unsold-moved" className="rounded-xl bg-muted p-4 text-sm text-foreground">
          {tt('movedTryAgain')}
        </p>
      ) : (
        <>
          <p role="alert" data-testid="unsold-refusal" className="rounded-xl bg-muted p-4 text-sm font-medium text-foreground">
            {message}
          </p>
          {remainder && (
            <p data-testid="unsold-remainder-hint" className="rounded-xl border border-border px-3.5 py-3 text-sm text-foreground">
              {tt('remainderInstead')}
            </p>
          )}
          {mayMove && cycleId && !remainder && (
            <div className="space-y-3 rounded-xl border border-border px-3.5 py-3">
              <p className="text-sm text-foreground">{tt('instead')}</p>
              <button
                type="button"
                data-testid="unsold-move"
                disabled={pending}
                onClick={() => setMoving(true)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:border-primary/40 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
              >
                <Forklift className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
                {tt('moveLeftovers')}
              </button>
            </div>
          )}
          {/* What "Close anyway" does, beside it. */}
          <p className="text-xs text-muted-foreground">{t('acceptRemainingStockHint')}</p>
        </>
      )}
      <DialogAlert message={refusal} testId="unsold-problem" />
    </Dialog>
  );
}
