'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A website form's input surface: solid, token colours, 16px on a phone so iOS does not zoom. */
export const CMS_INPUT =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring aria-[invalid=true]:border-destructive md:text-sm';

/**
 * A labelled field of the Website forms, controlled: the label with its
 * required mark, the control (an input, a textarea or one the caller draws),
 * a hint, and the field's own error under it. One definition for the site and
 * shop settings, so the two tabs cannot drift into different forms.
 */
export function CmsField({
  label,
  required,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** The control, given the id its label points at and the ids of its hint and error. */
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-foreground">
        {label}
        {required && (
          <span aria-hidden="true" className="ms-1 text-destructive">
            *
          </span>
        )}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" data-testid="field-error" className="mt-1 text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The drawn part of a `role="switch"` button; the button says the state. */
export function SwitchTrack({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cn('flex h-5 w-9 shrink-0 rounded-full p-0.5', on ? 'justify-end bg-success' : 'bg-muted-foreground')}>
      <span className="size-4 rounded-full bg-primary-foreground shadow-sm" />
    </span>
  );
}
