'use client';

import { useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useDialogSend } from '@/lib/use-dialog-send';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary, type DialogProps } from '@/components/ui/dialog';
import { OutcomeList, type Outcome } from '@/components/ui/outcome-list';
import { WhyField } from '@/components/ui/popup-fields';

/**
 * One design for every "are you sure?" (owner 2026-12-24, picture 20-0): cancel
 * a plan, reverse, undo, archive, disconnect. It lists what stops and what
 * stays, then asks why when the server wants a reason, then one button that
 * says what it does.
 *
 * `onConfirm` sends the request and closes the dialog when it worked. When it
 * throws, the refusal is said here, in the dialog that caused it, and the
 * reason typed is still there to try again. A second press while it runs sends
 * nothing.
 */

export interface ConfirmReason {
  id: string;
  name?: string;
  testId?: string;
  placeholder?: string;
  /** The server takes it without one. */
  optional?: boolean;
  /** The server's own shortest reason, so the form says it first. */
  minLength?: number;
  maxLength?: number;
}

export type Confirmation = {
  title: ReactNode;
  subtitle?: string;
  /** What it is done to, when the title does not say. */
  name?: ReactNode;
  outcomes: readonly Outcome[];
  /** Why it cannot be done, when that is already known; said instead of what would happen, with nothing to press. */
  blocked?: string | null;
  /** Anything the list cannot say. */
  children?: ReactNode;
  /** Set when the server needs to know why. */
  reason?: ConfirmReason;
  confirmLabel: string;
  confirmTestId?: string;
  cancelLabel?: string;
  /** Red, for what ends something; false for bringing something back. */
  destructive?: boolean;
  /** Sends it and closes on success; what it throws is said in the dialog. */
  onConfirm: (reason: string) => Promise<unknown>;
  /** What to say when the failure has no reason of its own. */
  failed?: string;
  onClose: () => void;
  formId?: string;
  refusalTestId?: string;
  cardProps?: DialogProps['cardProps'];
};

export function ConfirmDialog({
  title,
  subtitle,
  name,
  outcomes,
  blocked = null,
  children,
  reason: ask,
  confirmLabel,
  confirmTestId,
  cancelLabel,
  destructive = true,
  onConfirm,
  failed,
  onClose,
  formId,
  refusalTestId,
  cardProps,
  ...outer
}: Confirmation &
  Omit<HTMLAttributes<HTMLDivElement>, 'title' | 'children' | 'onSubmit'> &
  Record<`data-${string}`, unknown>) {
  const tc = useTranslations('common');
  const autoId = useId();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const { pending, refusal, setRefusal, send } = useDialogSend(failed ?? tc('operationFailed'));
  const field = useRef<HTMLTextAreaElement>(null);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Opened from inside another form, it must not submit that one too.
    e.stopPropagation();
    if (blocked) return;
    const why = reason.trim();
    const shortest = ask?.minLength ?? 1;
    if (ask && !ask.optional && why.length < shortest) {
      setProblem(why ? tc('whyTooShort', { min: shortest }) : tc('sayWhy'));
      field.current?.focus();
      return;
    }
    void send(() => onConfirm(why));
  };

  const form = formId ?? `${autoId}-form`;
  return (
    <Dialog
      {...outer}
      size="sm"
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      busy={pending}
      cardProps={cardProps}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={cancelLabel ?? tc('cancel')} />
          {/* Why not is said above it; a button that could only be refused is not offered. */}
          <DialogPrimary form={form} disabled={Boolean(blocked)} pending={pending} destructive={destructive} icon={null} label={confirmLabel} testId={confirmTestId} />
        </>
      }
    >
      <form id={form} noValidate onSubmit={submit} className="space-y-4">
        {name && <p className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">{name}</p>}
        {blocked ? <DialogAlert testId="confirm-blocked" message={blocked} /> : <OutcomeList items={outcomes} />}
        {children}
        {ask && (
          <WhyField
            {...ask}
            fieldRef={field}
            value={reason}
            problem={problem}
            onChange={(next) => {
              setReason(next);
              setProblem(null);
              setRefusal(null);
            }}
          />
        )}
        <DialogAlert message={refusal} testId={refusalTestId} />
      </form>
    </Dialog>
  );
}
