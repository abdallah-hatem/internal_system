'use client';

import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FieldMark } from '@/components/ui/fields';
import { formatAmount } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/*
 * The small fields the redesigned pop-ups share, beside `form-parts.tsx`
 * (owner 2026-12-24): why something is done, a switch with a line under it,
 * and a panel's one large figure.
 */

/** A one-line field in a pop-up: 16px on a phone, so iOS does not zoom. */
export const popupInputClass =
  'block min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-start text-base text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none sm:min-h-10 md:text-sm';

/** "Why *": the reason that stays on the record; "Why (Optional)" where it can go without. */
export function WhyField({
  id,
  name = 'reason',
  testId,
  value,
  onChange,
  placeholder,
  optional,
  minLength,
  maxLength,
  problem,
  fieldRef,
}: {
  id: string;
  name?: string;
  testId?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  optional?: boolean;
  minLength?: number;
  maxLength?: number;
  /** What is wrong with it, said under it. */
  problem?: string | null;
  fieldRef?: Ref<HTMLTextAreaElement>;
}) {
  const t = useTranslations('common');
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {t('why')}
        <FieldMark required={!optional} />
      </label>
      <textarea
        ref={fieldRef}
        id={id}
        name={name}
        data-testid={testId}
        required={!optional}
        rows={2}
        minLength={minLength}
        maxLength={maxLength}
        placeholder={placeholder}
        // Its own text's direction once it has some (UI audit M5).
        dir={value ? 'auto' : undefined}
        value={value}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn(popupInputClass, 'resize-y', problem && 'border-destructive')}
      />
      {problem && (
        <p id={`${id}-problem`} role="alert" data-slot="form-error" className="mt-1 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * On or off, with what each means under its name. A real checkbox read out as
 * a switch, so the keyboard, `checked` and `disabled` work as they always do.
 */
export function SwitchField({
  label,
  hint,
  className,
  ...rest
}: {
  label: ReactNode;
  hint?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'>) {
  const id = useId();
  return (
    <label
      className={cn('flex min-h-11 cursor-pointer items-start gap-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 sm:min-h-0', className)}
    >
      <span className="relative mt-0.5 inline-flex h-6 w-11 shrink-0">
        <input
          type="checkbox"
          role="switch"
          aria-labelledby={`${id}-label`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="peer size-full cursor-[inherit] appearance-none rounded-full bg-muted-foreground/40 transition-colors checked:bg-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none"
          {...rest}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute start-0.5 top-0.5 size-5 rounded-full bg-background shadow transition-transform duration-150 peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5"
        />
      </span>
      <span className="min-w-0">
        <span id={`${id}-label`} className="block text-sm font-semibold text-foreground">
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="mt-0.5 block text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}

/** The panel's one large figure, and what it is under it: "419,226.78 / EGP, at landed cost". */
export function EffectFigure({ value, unit, testId }: { value: number | string; unit: ReactNode; testId?: string }) {
  const locale = useLocale();
  return (
    <div>
      <p data-testid={testId} className="font-display text-4xl leading-none font-extrabold break-words tabular-nums text-foreground">
        <bdi dir="ltr">{formatAmount(value, locale)}</bdi>
      </p>
      <p className="mt-1 text-muted-foreground">{unit}</p>
    </div>
  );
}

/** Under a big amount: a press puts all of it in. */
export function FillButton({
  label,
  onClick,
  fieldId,
  testId,
}: {
  label: ReactNode;
  onClick: () => void;
  /** The amount's own field, left before its value changes. */
  fieldId: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={() => {
        // Safari leaves the caret in the field when a button is tapped, and a
        // field being typed in keeps its own text.
        document.getElementById(fieldId)?.blur();
        onClick();
      }}
      className="mt-2 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border bg-card px-3 py-1.5 text-start text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
    >
      <span>{label}</span>
    </button>
  );
}
