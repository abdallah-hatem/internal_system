'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from '@/components/ui/icons';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/*
 * What the Shipment tab's cards share (owner 2026-12-27, from a mockup): the
 * card's frame, a coloured pill, a bar cut by where the goods are with a label
 * for each part, and the fold under a card.
 */

export const LEG_CARD = 'rounded-xl border border-border bg-card p-4 sm:p-5';
/** The tinted box a card's freight sits in. */
export const LEG_BOX = 'rounded-xl bg-muted p-3.5';
export const LEG_TITLE = 'font-display text-[1.375rem] leading-tight font-extrabold text-foreground';

export type PillTone = 'good' | 'moving' | 'waiting' | 'bad' | 'plain';

const PILL: Record<PillTone, string> = {
  good: 'bg-success/12 text-success',
  moving: 'bg-info/12 text-info',
  waiting: 'bg-warning/12 text-warning',
  bad: 'bg-destructive/12 text-destructive',
  plain: 'bg-muted text-muted-foreground',
};
const FILL: Record<PillTone, string> = {
  good: 'bg-success',
  moving: 'bg-info',
  waiting: 'bg-warning',
  bad: 'bg-destructive',
  plain: 'bg-muted-foreground',
};

export function StatusPill({ tone, children, ...data }: { tone: PillTone; children: ReactNode } & Record<`data-${string}`, string | boolean>) {
  return (
    <span {...data} data-tone={tone} className={cn('inline-block rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums', PILL[tone])}>
      {children}
    </span>
  );
}

export interface BarPart {
  key: string;
  tone: PillTone;
  units: number;
  label: string;
  /** Said in place of the count, when the count is not all that is known ("40 + not known"). */
  said?: string;
}

/** A bar cut into its parts, each as wide as its units. The words beside it say the figures, so a screen reader skips it. */
export function SplitBar({
  parts,
  rest = 0,
  className,
}: {
  parts: Pick<BarPart, 'key' | 'tone' | 'units'>[];
  /** What is in none of the parts: left empty at the end of the bar. */
  rest?: number;
  className?: string;
}) {
  return (
    <div data-testid="split-bar" aria-hidden="true" className={cn('flex h-3 gap-0.5 overflow-hidden rounded-md bg-muted', className)}>
      {parts
        .filter((p) => p.units > 0)
        .map((p) => (
          // A few units among a thousand still show as a sliver.
          <span key={p.key} data-part={p.key} className={cn('h-full min-w-1 basis-0', FILL[p.tone])} style={{ flexGrow: p.units }} />
        ))}
      {rest > 0 && <span className="basis-0" style={{ flexGrow: rest }} />}
    </div>
  );
}

/** The bar's labels: a dot in the part's colour, its name and its count. A part nobody has is not listed. */
export function SplitLabels({ parts, testId }: { parts: BarPart[]; testId?: string }) {
  const { formatNumber } = useNumberFormat();
  const shown = parts.filter((p) => p.units > 0 || p.said);
  if (shown.length === 0) return null;
  return (
    <ul data-testid={testId} className="flex flex-wrap gap-2">
      {shown.map((p) => (
        <li key={p.key} data-part={p.key} className="inline-flex min-w-0 items-center gap-1.5 rounded-2xl bg-muted px-2.5 py-0.5 text-[13px] font-medium text-foreground">
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', FILL[p.tone])} />
          <span>
            {p.label} <b className="font-bold tabular-nums">{p.said ?? formatNumber(p.units, { maximumFractionDigits: 3 })}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The fold under a card: its name with an arrow, and what is in it while open. */
export function CardFold({
  label,
  startOpen,
  testId,
  toggleTestId,
  children,
}: {
  label: string;
  startOpen: boolean;
  testId: string;
  toggleTestId: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        data-testid={toggleTestId}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-start text-sm font-semibold text-foreground hover:text-primary sm:min-h-9"
      >
        {label}
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={id} data-testid={testId} className="mt-1">
          {children}
        </div>
      )}
    </div>
  );
}
