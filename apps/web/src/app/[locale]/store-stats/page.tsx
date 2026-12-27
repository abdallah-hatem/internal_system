'use client';

import { Suspense } from 'react';
import { StoreStats } from '@/components/store-stats/store-stats';

/** Store stats — who visited the public shop and how far they got (BUSINESS_LOGIC §25). CORE_PARTNER only, as the API. */
export default function StoreStatsPage() {
  return (
    // useSearchParams (the period and the list's page) needs a boundary to build.
    <Suspense fallback={null}>
      <StoreStats />
    </Suspense>
  );
}
