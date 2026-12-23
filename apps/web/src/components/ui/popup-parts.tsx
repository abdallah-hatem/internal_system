'use client';

import type { ComponentProps, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { FieldMark, useTextDirection } from '@/components/ui/fields';
import { QtyStepper } from '@/components/ui/form-parts';
import { Check, Loader2, X, type IconComponent } from '@/components/ui/icons';
import { selectOnFocusWithin } from '@/lib/select-on-focus';
import { cn } from '@/lib/utils';

/*
 * The rest of what the redesigned pop-ups share (owner 2026-12-24): their main
 * button with its icon, a count that selects itself when tapped, the note at the
 * end, and "what stops, what stays". The larger pieces are in `form-parts`.
 */

/**
 * The pop-up's main button: its icon, a spinner in its place while it saves.
 * `DialogPrimary` with an icon; `globals.css` gives both the whole width on a phone.
 */
export function PopupSave({
  label,
  icon: Icon = Check,
  type = 'submit',
  form,
  onClick,
  disabled,
  pending,
  destructive,
}: {
  label: string;
  /** `null` for none, as on a button that takes something away. */
  icon?: IconComponent | null;
  type?: 'submit' | 'button';
  /** The form it submits, when that form is in the body rather than the dialog's own. */
  form?: string;
  onClick?: () => void;
  disabled?: boolean;
  pending?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      disabled={disabled || pending}
      className={cn(
        'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10',
        destructive
          ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
          : 'bg-primary text-primary-foreground hover:bg-primary/90',
      )}
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}
      {label}
    </button>
  );
}

/** `QtyStepper`, its number selected on the first tap, so typing replaces it. */
export function QtyField(props: ComponentProps<typeof QtyStepper>) {
  return (
    <span className="contents" {...selectOnFocusWithin}>
      <QtyStepper {...props} />
    </span>
  );
}

/** The free text at the end of a pop-up: a note, or why. */
export function NoteField({
  id,
  label,
  value,
  onChange,
  placeholder,
  required,
  maxLength = 500,
}: {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
  maxLength?: number;
}) {
  // Arabic written on an English page reads right to left, and the other way round.
  const text = useTextDirection(value);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {label}
        <FieldMark required={required} />
      </label>
      <textarea
        id={id}
        rows={2}
        required={required}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        dir={text.dir}
        onInput={text.onInput}
        placeholder={placeholder}
        className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none md:text-sm"
      />
    </div>
  );
}

export interface Happens {
  kind: 'stops' | 'stays';
  text: ReactNode;
}

/** Every "are you sure?": what stops and what stays, one line each. */
export function WhatHappens({ rows }: { rows: Happens[] }) {
  const t = useTranslations('popup');
  return (
    <ul data-testid="what-happens" className="divide-y divide-border rounded-xl border border-border bg-card">
      {rows.map((row, i) => (
        <li key={i} data-happens={row.kind} className="flex items-center justify-between gap-3 px-3.5 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{t(row.kind)}</span>
            <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{row.text}</span>
          </span>
          {row.kind === 'stops' ? (
            <X aria-hidden="true" className="size-4.5 shrink-0 text-destructive" />
          ) : (
            <Check aria-hidden="true" className="size-4.5 shrink-0 text-success" />
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * One question answered by tapping a card: `ChoiceCards`, compact, with its
 * icon over the words so three fit side by side on a phone. Two cards to a row,
 * or three (`three`), at every width.
 */
export function AnswerCards({
  three,
  className,
  ...props
}: Omit<ComponentProps<typeof ChoiceCards>, 'compact' | 'columns'> & { three?: boolean }) {
  return (
    <ChoiceCards
      {...props}
      compact
      columns={three ? 'grid-cols-3' : 'grid-cols-2'}
      className={cn(
        '[&_label]:min-h-16 [&_label]:flex-col [&_label]:items-start [&_label]:gap-1.5 [&_label]:rounded-xl [&_label]:px-3 [&_label]:py-2.5',
        '[&_label>span]:w-full [&_label>span]:flex-none [&_label>span]:[overflow-wrap:anywhere] [&_label_svg]:text-primary',
        // The picked card's edge is two pixels, one of them drawn inside.
        '[&_label[data-checked=true]]:outline [&_label[data-checked=true]]:-outline-offset-2 [&_label[data-checked=true]]:outline-primary',
        className,
      )}
    />
  );
}
