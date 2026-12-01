'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { TabBar } from '@/components/ui/tab-bar';
import { cn } from '@/lib/utils';
import type { RemainderTag } from '@/lib/cycle-remainder';

/**
 * The two parts of a cycle that kept its rest open (§8, owner 2026-12-01,
 * option A): **Main part** — the page as it always was — and **Remainder**.
 * Which one is open lives in the address (`?part=remainder`), so a reload, a
 * shared link and Back all return to it.
 */

export type CyclePart = 'main' | 'remainder';

/** The open part, from the address, and the way to change it (a history entry, never a scroll). */
export function useCyclePart(): [CyclePart, (next: CyclePart) => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const part: CyclePart = searchParams.get('part') === 'remainder' ? 'remainder' : 'main';
  const setPart = useCallback(
    (next: CyclePart) => {
      const q = new URLSearchParams(searchParams.toString());
      if (next === 'remainder') q.set('part', 'remainder');
      else q.delete('part');
      // The remainder's expenses page through the address too; a page number
      // belongs to the part it was read on.
      q.delete('page');
      const qs = q.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [searchParams, router, pathname],
  );
  return [part, setPart];
}

export function CyclePartTabs({ value, onChange }: { value: CyclePart; onChange: (next: CyclePart) => void }) {
  const t = useTranslations('remainder');
  return (
    <TabBar
      label={t('tabsLabel')}
      value={value}
      onChange={onChange}
      tabs={[
        { key: 'main', label: t('tabMain') },
        { key: 'remainder', label: t('tabRemainder') },
      ]}
    />
  );
}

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
