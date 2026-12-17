import type { ReactNode } from 'react';
import { Icon } from './icons';

/**
 * Label, the control, an optional hint and the error — one shape for every field.
 * Required fields carry an asterisk (aria-hidden; the control itself is `required`).
 */
export function Field({
  id,
  label,
  required,
  optionalNote,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  required?: boolean;
  optionalNote?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ? `fld ${className}` : 'fld'}>
      <label className="lbl" htmlFor={id}>
        {label}
        {required && (
          <span className="req" aria-hidden="true">
            {'*'}
          </span>
        )}
        {optionalNote && <small>{` ${optionalNote}`}</small>}
      </label>
      {children}
      {hint && !error && (
        <span className="hint-s" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="err" id={`${id}-err`} role="alert">
          <Icon name="warning" />
          {error}
        </span>
      )}
    </div>
  );
}

/** aria-describedby for a control inside <Field>. */
export function describedBy(id: string, error?: string, hint?: string): string | undefined {
  if (error) return `${id}-err`;
  if (hint) return `${id}-hint`;
  return undefined;
}
