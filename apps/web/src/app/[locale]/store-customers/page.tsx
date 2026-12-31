'use client';

import { Suspense } from 'react';
import { StoreCustomers } from '@/components/store-customers/store-customers';

/** Store customers — who signed in or ordered on the public shop (BUSINESS_LOGIC §24). CORE_PARTNER only, as the API. */
export default function StoreCustomersPage() {
  return (
    // useSearchParams (the list's URL state, `?person=`) needs a boundary to build.
    <Suspense fallback={null}>
      <StoreCustomers />
    </Suspense>
  );
}
