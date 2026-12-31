'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { API_URL } from '@/lib/api';
import { openedPage, searched, sorted, startCounting } from '@/lib/visit-stats';

const FEATURED = 'featured';

/** Counts from the moment the page is awake. */
function PageOpened() {
  const path = usePathname();
  useEffect(() => startCounting(API_URL), []);
  // The order it opened in is read from the address itself: asking React for it would make this wait, as ListAsked does.
  useEffect(() => openedPage(path, new URLSearchParams(window.location.search).get('sort') ?? FEATURED), [path]);
  return null;
}

/** What was asked of a list. A ready-made page knows its address's search only in the browser, so this wakes after the rest. */
function ListAsked() {
  const params = useSearchParams();
  const words = params.get('search')?.trim() ?? '';
  const sort = params.get('sort') ?? FEATURED;
  useEffect(() => sorted(sort), [sort]);
  useEffect(() => searched(words), [words]);
  return null;
}

/**
 * Tells the store's own statistics (lib/visit-stats.ts) which page is open. Draws nothing. The two are apart because a product
 * pressed before the second was awake was not counted (2026-12-31). The first stays first: a page is opened, then asked.
 */
export function VisitCounter() {
  return (
    <>
      <PageOpened />
      <Suspense fallback={null}>
        <ListAsked />
      </Suspense>
    </>
  );
}
