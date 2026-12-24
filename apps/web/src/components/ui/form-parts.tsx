'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { FieldMark } from '@/components/ui/fields';
import { Minus, Plus } from '@/components/ui/icons';
import { MoneyInput } from '@/components/ui/money-input';
import { cn } from '@/lib/utils';

/*
 * What the redesigned pop-ups are made of (owner 2026-12-24, picked from
 * mockups): a list of products with − and +, a large amount, and a panel that
 * says what saving will do. One definition each, so the twenty-odd pop-ups
 * cannot drift apart.
 */

const count = (raw: string) => {
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * A quantity between − and +. The value is the text as typed: the buttons stay
 * inside `min` and `max`, but typing past them is kept, so the form can say
 * what is wrong instead of changing the number behind the reader's back.
 */
export function QtyStepper({
  id,
  value,
  onChange,
  of,
  min = 0,
  max,
  disabled,
  invalid,
  placeholder,
  className,
  inputProps,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** What is being counted, for the buttons' names ("One more: B35 Headset"). */
  of: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  className?: string;
  /** `data-testid` and the like, for the field itself. */
  inputProps?: Record<`data-${string}`, string | undefined> & { name?: string; 'aria-label'?: string; 'aria-describedby'?: string };
}) {
  const t = useTranslations('common');
  const n = count(value);
  const step = (by: number) => {
    const next = Math.max(min, max === undefined ? n + by : Math.min(max, n + by));
    // Kept to the thousandth, or 0.1 + 1 shows as 1.1000000000000001.
    onChange(String(Math.round(next * 1000) / 1000));
  };
  const button =
    'flex w-11 shrink-0 cursor-pointer items-center justify-center bg-muted text-foreground hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-40 sm:w-9';
  return (
    <span
      data-slot="qty-stepper"
      // A count reads − 40 + in both languages.
      dir="ltr"
      className={cn(
        'inline-flex h-11 w-36 shrink-0 overflow-hidden rounded-lg border bg-card focus-within:ring-2 focus-within:ring-ring/40 sm:h-9 sm:w-32',
        invalid ? 'border-destructive' : 'border-border',
        className,
      )}
    >
      <button type="button" aria-label={t('oneLess', { name: of })} disabled={disabled || n <= min} onClick={() => step(-1)} className={button}>
        <Minus className="size-3.5" />
      </button>
      <input
        data-count-box=""
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        {...inputProps}
        className="w-0 min-w-0 flex-1 bg-transparent px-1 text-center text-base font-semibold tabular-nums text-foreground outline-none! md:text-sm"
      />
      <button
        type="button"
        aria-label={t('oneMore', { name: of })}
        disabled={disabled || (max !== undefined && n >= max)}
        onClick={() => step(1)}
        className={button}
      >
        <Plus className="size-3.5" />
      </button>
    </span>
  );
}

/** Bordered rows, a hairline between them: the products a pop-up counts. */
export function QtyList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('divide-y divide-border rounded-xl border border-border bg-card', className)}>{children}</ul>;
}

/** One row of a `QtyList`: the name, a line under it, and its stepper at the end. */
export function QtyRow({
  htmlFor,
  name,
  hint,
  children,
  testId,
}: {
  htmlFor?: string;
  name: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <li data-testid={testId} className="flex items-center justify-between gap-3 px-3.5 py-3">
      <label htmlFor={htmlFor} className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{name}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </label>
      {children}
    </li>
  );
}

/** The heading over a `QtyList`, with its "Take all" / "Clear" at the end. */
export function QtyHeading({
  label,
  action,
}: {
  label: ReactNode;
  action?: { label: string; onClick: () => void; testId?: string };
}) {
  return (
    <div className="mb-2 flex min-h-9 items-center justify-between gap-3">
      <p className="text-sm font-medium text-foreground">{label}</p>
      {action && (
        <button
          type="button"
          data-testid={action.testId}
          onClick={action.onClick}
          className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted sm:min-h-8"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/** The one figure a pop-up is about, large, over a heavy rule (as in Record payment). */
export function BigAmountField({
  id,
  name,
  label,
  value,
  onChange,
  currency,
  required,
  autoFocus,
  error,
  hint,
  placeholder,
  inputProps,
}: {
  id: string;
  name?: string;
  label: ReactNode;
  value: string;
  onChange: (raw: string) => void;
  currency: string;
  required?: boolean;
  autoFocus?: boolean;
  /** What is wrong with it, in the reader's words; the rule turns red. */
  error?: ReactNode;
  hint?: ReactNode;
  placeholder?: string;
  inputProps?: Record<`data-${string}`, string | undefined>;
}) {
  const t = useTranslations('common');
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
        <FieldMark required={required} />
      </label>
      <div
        className={cn(
          'mt-1 flex items-baseline gap-2 border-b-[3px] pb-1 transition-colors focus-within:border-ring',
          error ? 'border-destructive focus-within:border-destructive' : 'border-foreground',
        )}
      >
        <MoneyInput
          id={id}
          name={name}
          required={required}
          autoFocus={autoFocus}
          autoComplete="off"
          value={value}
          onChange={onChange}
          placeholder={placeholder ?? t('zero')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          {...inputProps}
          // `!`: globals.css sizes every field 16px on a touch screen, unlayered.
          className={cn(
            'min-w-0 flex-1 bg-transparent font-display leading-tight font-extrabold tabular-nums text-foreground outline-none! placeholder:text-muted-foreground/50',
            value.length > 9 ? 'text-[2rem]!' : 'text-[2.875rem]!',
          )}
        />
        <span className="shrink-0 text-sm font-semibold text-muted-foreground">{currency}</span>
      </div>
      {(error || hint) && (
        <p id={`${id}-note`} role={error ? 'alert' : undefined} className={cn('mt-1 text-xs', error ? 'text-destructive' : 'text-muted-foreground')}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

const TONES = {
  plain: 'text-foreground',
  good: 'text-success',
  bad: 'text-destructive',
  info: 'text-info',
} as const;
export type EffectTone = keyof typeof TONES;

/** A form beside what saving it will do; on a phone the panel comes under it. */
export function FormWithEffect({ children, effect }: { children: ReactNode; effect: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">{children}</div>
      <div className="min-w-0">{effect}</div>
    </div>
  );
}

/** The tinted panel: "What this does", "The account", "What moves". */
export function EffectPanel({
  title,
  children,
  testId,
  className,
}: {
  title?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <section data-testid={testId} className={cn('space-y-2.5 rounded-xl bg-muted p-4 text-sm sm:min-h-full', className)}>
      {title && <h3 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{title}</h3>}
      {children}
    </section>
  );
}

export function EffectRow({
  label,
  value,
  tone = 'plain',
  rule,
  testId,
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: EffectTone;
  /** A hairline above it: the row the ones before add up to. */
  rule?: boolean;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className={cn('flex items-baseline justify-between gap-3', rule && 'border-t border-border pt-2.5')}>
      <span className="min-w-0 text-muted-foreground">{label}</span>
      <span className={cn('shrink-0 text-end font-semibold tabular-nums', TONES[tone])}>{value}</span>
    </div>
  );
}

/** A thin bar of how far something is, in parts of `total`. Never drawn past its end. */
export function EffectBar({ parts, total }: { parts: { value: number; tone: EffectTone }[]; total: number }) {
  const share = (value: number) => (total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0);
  return (
    <div aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-border">
      {parts.map((p, i) => {
        const before = parts.slice(0, i).reduce((sum, q) => sum + share(q.value), 0);
        const width = Math.max(0, Math.min(100 - before, share(p.value)));
        return (
          <span
            key={i}
            style={{ width: `${width}%` }}
            className={{ plain: 'bg-foreground', good: 'bg-success', bad: 'bg-destructive', info: 'bg-info' }[p.tone]}
          />
        );
      })}
    </div>
  );
}

/** At the start of a pop-up's footer (`footerStart`): the total, and a line under it. */
export function FooterTotal({ value, hint, testId }: { value: ReactNode; hint?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="min-w-0">
      <p className="font-display text-2xl leading-none font-extrabold tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
