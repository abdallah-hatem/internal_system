'use client';

import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

export type ShareState = 'OVER' | 'SHORT' | 'EVEN';

/**
 * What someone put in against their share: filled to what is in, dashed up to
 * the share when short, violet past it when over, a dark line at the share.
 * `scale` is the largest figure among the people beside them, so the bars
 * compare. Decoration: the figures are in words above it.
 */
export function ShareBar({
  share,
  put,
  scale,
  state,
  testId,
}: {
  share: number;
  put: number;
  scale: number;
  state: ShareState;
  testId?: string;
}) {
  const diff = Math.abs(put - share);
  const pct = (v: number) => `${scale > 0 ? Math.min((Math.max(v, 0) / scale) * 100, 100).toFixed(2) : '0.00'}%`;
  return (
    <span data-testid={testId} aria-hidden="true" className="relative block h-3 rounded-md bg-muted">
      <span
        data-testid="bar-put-in"
        className={cn('absolute inset-y-0 start-0 w-(--w) bg-primary', state === 'OVER' ? 'rounded-s-md' : 'rounded-md')}
        style={{ '--w': pct(Math.min(put, share)) } as CSSProperties}
      />
      {state === 'SHORT' && (
        <span
          data-testid="bar-missing"
          className="bar-missing absolute inset-y-0 start-(--at) w-(--w) rounded-md border border-dashed border-short"
          style={{ '--at': pct(put), '--w': pct(diff) } as CSSProperties}
        />
      )}
      {state === 'OVER' && (
        <span
          data-testid="bar-over"
          className="absolute inset-y-0 start-(--at) w-(--w) rounded-e-md bg-over"
          style={{ '--at': pct(share), '--w': pct(diff) } as CSSProperties}
        />
      )}
      <span
        data-testid="bar-share"
        className="absolute -inset-y-1 start-(--at) -ms-0.5 w-0.5 rounded-sm bg-foreground"
        style={{ '--at': pct(share) } as CSSProperties}
      />
    </span>
  );
}
