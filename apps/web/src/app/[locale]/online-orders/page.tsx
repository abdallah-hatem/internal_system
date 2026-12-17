'use client';

import { Suspense } from 'react';
import { OnlineOrdersList } from '@/components/online-orders/online-orders-list';

/** Online orders — the riders' orders from the public shop (BUSINESS_LOGIC §24). CORE_PARTNER only, as the API. */
export default function OnlineOrdersPage() {
  return (
    // useSearchParams (the list's URL state, `?order=`) needs a boundary to build.
    <Suspense fallback={null}>
      <OnlineOrdersList />
    </Suspense>
  );
}
