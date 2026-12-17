'use client';

import { Suspense } from 'react';
import { WebsiteCms } from '@/components/website/website-cms';

/** Website CMS — @Roles('CORE_PARTNER') on WebsiteController. */
export default function WebsiteCmsPage() {
  return (
    // The open tab is in the URL (`?tab=`), which needs a boundary to build.
    <Suspense fallback={null}>
      <WebsiteCms />
    </Suspense>
  );
}
