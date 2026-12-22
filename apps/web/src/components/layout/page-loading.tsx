'use client';

import { usePathname } from '@/i18n/navigation';
import { LoadingStatus, Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { PhoneCluster, PhoneSheet } from './phone-cluster';

/**
 * The page that was just tapped, before it has arrived: a title, its headline
 * figures and a list, in the places every page keeps them (owner 2026-12-23:
 * "i click tab nothing happens for a 3 seconds"). Each page then draws its own,
 * closer skeleton while its records load.
 */
export function PageLoading() {
  // The login page has no menu around it, and nothing to wait for.
  if (usePathname().includes('/login')) return null;
  return (
    <div data-testid="page-loading" className="space-y-6">
      <LoadingStatus />
      <PhoneCluster>
        <SkeletonText size="2xl" className="w-40" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </PhoneCluster>
      <PhoneSheet>
        <Skeleton className="h-11 w-full rounded-lg" />
        <div className="space-y-3">
          {repeat(6, (i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      </PhoneSheet>
    </div>
  );
}
