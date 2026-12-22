'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, type IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_BADGE, statIconTone, type StatTone } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';
import { ATTENTION_SKELETON_ROWS } from './dashboard-model';

export interface AttentionItem {
  testId: string;
  icon: IconComponent;
  tone: StatTone;
  title: ReactNode;
  sub: ReactNode;
  /** The words of the way there ("See stock"). */
  action: string;
  /** Null when this role cannot open the list. */
  href: string | null;
}

/** Where an item may be missing: still being asked for, or the request failed. */
export type AttentionSlot = AttentionItem | 'loading' | { problem: string } | null;

const ITEM = 'flex min-h-11 items-center gap-3 py-3';

/**
 * What needs doing (dashboard option B, owner 2026-12-22): low stock, overdue
 * customers, what lenders are owed, cycles still running. Only what the server
 * said is listed. A slot that is loading or failed says so in its place, and
 * "Nothing needs attention" is shown only when every answer is in.
 */
export function NeedsAttention({ slots, loading = false }: { slots: readonly AttentionSlot[]; loading?: boolean }) {
  const t = useTranslations('dashboard.attention');
  const shown = slots.filter((s) => s !== null);
  const items = shown.filter((s): s is AttentionItem => s !== 'loading' && !('problem' in s));
  const complete = !loading && items.length === shown.length;

  return (
    <section
      data-testid="needs-attention"
      aria-labelledby="needs-attention-title"
      className="min-w-0 rounded-[10px] border border-border bg-card p-4 sm:p-5"
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="needs-attention-title" className="apex-heading text-lg font-extrabold text-card-foreground">
          {t('title')}
        </h2>
        {complete && items.length > 0 && (
          <span data-testid="attention-count" dir="ltr" className={STAT_BADGE}>
            {items.length}
          </span>
        )}
      </div>

      {loading ? (
        <SkeletonGroup className="divide-y divide-border">
          {repeat(ATTENTION_SKELETON_ROWS, (i) => (
            // The last, active cycles, is short enough for one line on a phone; the others take two.
            <AttentionItemSkeleton key={i} short={i === ATTENTION_SKELETON_ROWS - 1} />
          ))}
        </SkeletonGroup>
      ) : shown.length === 0 ? (
        <EmptyState size="compact" icon={<Check className="size-4 text-success" />} title={t('none')} />
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((slot, i) =>
            slot === 'loading' ? (
              <li key={i} aria-hidden="true" data-skeleton="" className="skeleton-appear">
                <AttentionItemSkeleton />
              </li>
            ) : 'problem' in slot ? (
              <li key={i} role="alert" className="py-3 text-sm text-destructive">
                {slot.problem}
              </li>
            ) : (
              <li key={slot.testId}>
                <AttentionRow item={slot} />
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const Icon = item.icon;
  const body = (
    <>
      <span
        data-testid="tile-icon"
        data-tone={item.tone}
        aria-hidden="true"
        className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-full', statIconTone(item.tone))}
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span data-testid="attention-title" className="block text-sm font-semibold text-card-foreground [overflow-wrap:anywhere]">
          {item.title}
        </span>
        <span data-testid="attention-sub" className="block min-w-0 truncate text-xs leading-4 text-muted-foreground">
          {item.sub}
        </span>
      </span>
      {item.href && (
        <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-bold text-info">
          {/* The arrow alone on the narrowest phones: the amount needs the room. */}
          <span className="max-[359px]:sr-only">{item.action}</span>
          <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
        </span>
      )}
    </>
  );
  if (!item.href) {
    return (
      <div data-testid={item.testId} data-tone={item.tone} className={ITEM}>
        {body}
      </div>
    );
  }
  return (
    <Link
      href={item.href}
      data-testid={item.testId}
      data-tone={item.tone}
      className={cn(
        ITEM,
        'cursor-pointer touch-manipulation transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
      )}
    >
      {body}
    </Link>
  );
}

/** An item that has not arrived: the icon, the title over its detail, the way there. */
function AttentionItemSkeleton({ short = false }: { short?: boolean }) {
  return (
    <div data-testid="skeleton-row" className={ITEM}>
      <Skeleton className="size-9 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1">
        <SkeletonText className="w-3/5" />
        {!short && <SkeletonText lineClassName="sm:hidden" className="w-2/5" />}
        <SkeletonText size="xs" className="w-2/5" />
      </div>
      <Skeleton className="h-3 w-16 shrink-0 rounded" />
    </div>
  );
}
