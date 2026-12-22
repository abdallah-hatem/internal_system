import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A page on a phone (owner, 2026-12-22: "go with the dashboard cluster"): its
 * title and headline figures sit in a dark cluster under the header, and the
 * rest of the page is a sheet that slides up over them. From md up both are
 * plain blocks and the page looks as it always has. How they look on a phone
 * is one block in globals.css ("Phone layout").
 *
 * A page that has no cluster is all sheet; the shell sees to that.
 */
export function PhoneCluster({ className = 'space-y-6', children }: { className?: string; children: ReactNode }) {
  return (
    <div data-cockpit="cluster" className={className}>
      {children}
    </div>
  );
}

export function PhoneSheet({ className = 'space-y-6', children }: { className?: string; children: ReactNode }) {
  return (
    <div data-phone-sheet className={cn('min-w-0', className)}>
      {children}
    </div>
  );
}
