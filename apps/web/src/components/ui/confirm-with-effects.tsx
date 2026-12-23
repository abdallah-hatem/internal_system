'use client';

import { useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useDialogSend } from '@/lib/use-dialog-send';
import { cn } from '@/lib/utils';
import { Dialog, DialogAlert, DialogCancel, type DialogProps } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { Check, X } from '@/components/ui/icons';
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

export interface ConfirmEffect {
  /** ✕ red: it stops, or goes. Otherwise ✓ green: it stays, or comes back. */
  ends?: boolean;
  /** One word: "Stops", "Stays", "Goes back". */
  label: string;
  text: ReactNode;
}

export interface ConfirmReason {
  id: string;
  name?: string;
  testId?: string;
  placeholder?: string;
  /** The server's own shortest reason, so the form says it first. */
  minLength?: number;
  maxLength?: number;
}

export function ConfirmEffects({ effects }: { effects: ConfirmEffect[] }) {
  return (
    <ul data-slot="confirm-effects" className="divide-y divide-border rounded-xl border border-border bg-card">
      {effects.map((e, i) => {
        const Icon = e.ends ? X : Check;
        return (
          <li key={i} data-ends={!!e.ends} className="flex items-center justify-between gap-3 px-3.5 py-3">
            <p className="min-w-0 text-xs text-muted-foreground">
              <span className="block text-sm font-semibold text-foreground">{e.label}</span>
              <span className="[overflow-wrap:anywhere]">{e.text}</span>
            </p>
            <Icon aria-hidden="true" className={cn('size-4 shrink-0', e.ends ? 'text-destructive' : 'text-success')} />
          </li>
        );
      })}
    </ul>
  );
}

export function ConfirmDialog({
  title,
  subtitle,
  effects,
  children,
  reason: ask,
  confirmLabel,
  cancelLabel,
  destructive = true,
  onConfirm,
  failed,
  onClose,
  formId,
  refusalTestId,
  cardProps,
  ...outer
}: {
  title: ReactNode;
  subtitle?: string;
  effects: ConfirmEffect[];
  /** Anything the list cannot say. */
  children?: ReactNode;
  /** Set when the server needs to know why. */
  reason?: ConfirmReason;
  confirmLabel: string;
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
} & Omit<HTMLAttributes<HTMLDivElement>, 'title' | 'children' | 'onSubmit'> &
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
    const why = reason.trim();
    const shortest = ask?.minLength ?? 1;
    if (ask && why.length < shortest) {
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
          <DialogSave form={form} pending={pending} destructive={destructive} icon={null} label={confirmLabel} />
        </>
      }
    >
      <form id={form} noValidate onSubmit={submit} className="space-y-4">
        <ConfirmEffects effects={effects} />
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
