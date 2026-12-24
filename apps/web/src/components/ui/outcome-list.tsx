'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check, X } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/** ✕ red: it ends, or goes. */
const ENDS = ['goes', 'stops', 'comesOff', 'removed'] as const;

export interface Outcome {
  /** What it does to the thing named; its word is `outcome.<kind>`. The last three are ✓ green: kept, or back. */
  kind: (typeof ENDS)[number] | 'stays' | 'goesBack' | 'returns';
  what: ReactNode;
}

/**
 * What a confirmation does, one line each: what stops, what stays (owner
 * 2026-12-24, picture 20). Said before "Are you sure?" would be, so nobody has
 * to know the system to answer it.
 */
export function OutcomeList({ items }: { items: readonly Outcome[] }) {
  const t = useTranslations('outcome');
  return (
    <ul data-slot="outcome-list" className="divide-y divide-border rounded-xl border border-border bg-card">
      {items.map((item, i) => {
        const ends = (ENDS as readonly string[]).includes(item.kind);
        const Icon = ends ? X : Check;
        return (
          <li key={i} data-outcome={item.kind} data-ends={ends} className="flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{t(item.kind)}</p>
              <p className="text-sm text-muted-foreground first-letter:uppercase [overflow-wrap:anywhere]">{item.what}</p>
            </div>
            <Icon aria-hidden="true" className={cn('size-4.5 shrink-0', ends ? 'text-destructive' : 'text-success')} />
          </li>
        );
      })}
    </ul>
  );
}
