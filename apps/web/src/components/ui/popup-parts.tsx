'use client';

import type { ComponentProps, ReactNode } from 'react';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { FieldMark, useTextDirection } from '@/components/ui/fields';
import { QtyStepper } from '@/components/ui/form-parts';
import { selectOnFocusWithin } from '@/lib/select-on-focus';
import { cn } from '@/lib/utils';

/*
 * The rest of what the redesigned pop-ups share (owner 2026-12-24): a count
 * that selects itself when tapped, the note at the end, and a question answered on
 * cards. The larger pieces are in `form-parts`.
 */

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
