'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { RemainderTag } from '@/lib/cycle-remainder';

const PILL = 'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium';

/** "Remainder open" / "Remainder settled" — a cycle's row in the list and its page's header. */
export function RemainderPill({ tag, className }: { tag: RemainderTag; className?: string }) {
  const t = useTranslations('remainder');
  const settled = tag.state === 'SETTLED';
  return (
    <span
      data-testid="remainder-pill"
      data-state={tag.state}
      className={cn(PILL, settled ? 'bg-success/10 text-success' : 'bg-primary/10 text-primary', className)}
    >
      {settled ? t('pillSettled') : t('pillOpen')}
    </span>
  );
}

/** The header's pills once a cycle has a remainder: "Main part settled" when its settlement is paid, and the remainder's. */
export function CyclePartPills({ mainSettled, tag }: { mainSettled: boolean; tag: RemainderTag }) {
  const t = useTranslations('remainder');
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {mainSettled && (
        <span data-testid="main-settled-pill" className={cn(PILL, 'bg-success/10 text-success')}>
          {t('pillMainSettled')}
        </span>
      )}
      <RemainderPill tag={tag} />
    </span>
  );
}
