'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { OutcomeList, type Outcome } from '@/components/ui/outcome-list';
import { useOneAtATime } from '@/lib/one-at-a-time';

export interface Confirmation {
  /** The question: "Delete this supplier?". */
  title: string;
  /** Which one. */
  name: ReactNode;
  outcomes: Outcome[];
  /** Why it cannot be done, when that is already known; said instead of what would happen. */
  blocked?: string | null;
  confirmLabel: string;
  /** Blocked, and nothing to press. Left out, the server is still asked and refuses. */
  disabled?: boolean;
  pending: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}

/** "Delete this?", with what goes and what stays (owner 2026-12-24, picture 20). */
export function ConfirmDialog({
  title,
  name,
  outcomes,
  blocked = null,
  confirmLabel,
  disabled,
  pending,
  onConfirm,
  onClose,
}: Confirmation) {
  const tc = useTranslations('common');
  const once = useOneAtATime();
  return (
    <Dialog
      size="sm"
      title={title}
      busy={pending}
      onClose={onClose}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary
            type="button"
            destructive
            onClick={() => once(onConfirm)}
            disabled={disabled}
            pending={pending}
            label={confirmLabel}
          />
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">{name}</p>
        {blocked ? <DialogAlert testId="confirm-blocked" message={blocked} /> : <OutcomeList items={outcomes} />}
      </div>
    </Dialog>
  );
}
