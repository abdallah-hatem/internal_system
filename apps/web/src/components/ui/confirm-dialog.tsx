'use client';

import { useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { Dialog, DialogAlert, DialogCancel, type DialogProps } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { FieldMark } from '@/components/ui/fields';
import { Check, X } from '@/components/ui/icons';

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
  const apiError = useApiError();
  const autoId = useId();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // A second press can land before the first has re-rendered the button.
  const running = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Opened from inside another form, it must not submit that one too.
    e.stopPropagation();
    if (running.current) return;
    const why = reason.trim();
    const shortest = ask?.minLength ?? 1;
    if (ask && why.length < shortest) {
      setProblem(why ? tc('whyTooShort', { min: shortest }) : tc('sayWhy'));
      field.current?.focus();
      return;
    }
    running.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await onConfirm(why);
    } catch (err) {
      setRefusal(apiError(err, failed ?? tc('operationFailed')));
      running.current = false;
      setPending(false);
    }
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
      <form id={form} noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <ConfirmEffects effects={effects} />
        {children}
        {ask && (
          <div>
            <label htmlFor={ask.id} className="mb-1 block text-sm font-medium text-foreground">
              {tc('why')}
              <FieldMark required />
            </label>
            <textarea
              ref={field}
              id={ask.id}
              name={ask.name ?? 'reason'}
              data-testid={ask.testId}
              required
              rows={2}
              minLength={ask.minLength}
              maxLength={ask.maxLength}
              placeholder={ask.placeholder}
              // Its own text's direction once it has some (UI audit M5).
              dir={reason ? 'auto' : undefined}
              value={reason}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${ask.id}-problem` : undefined}
              onChange={(e) => {
                setReason(e.target.value);
                setProblem(null);
                setRefusal(null);
              }}
              className={cn(
                'block w-full rounded-lg border bg-background px-3 py-2 text-base focus:ring-2 focus:ring-ring focus:outline-none md:text-sm',
                problem ? 'border-destructive' : 'border-border',
              )}
            />
            {problem && (
              <p id={`${ask.id}-problem`} role="alert" data-slot="form-error" className="mt-1 text-xs text-destructive">
                {problem}
              </p>
            )}
          </div>
        )}
        <DialogAlert message={refusal} testId={refusalTestId} />
      </form>
    </Dialog>
  );
}
