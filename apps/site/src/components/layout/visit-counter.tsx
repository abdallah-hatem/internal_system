'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { API_URL } from '@/lib/api';
import { openedPage, searched, sorted, startCounting } from '@/lib/visit-stats';

/** Tells the store's own statistics (lib/visit-stats.ts) which page is open. Draws nothing. */
export function VisitCounter() {
  const path = usePathname();
  const params = useSearchParams();
  const words = params.get('search')?.trim() ?? '';
  const sort = params.get('sort') ?? 'featured';
  useEffect(() => startCounting(API_URL), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the order it opened in; a change of it is the next line's
  useEffect(() => openedPage(path, sort), [path]);
  useEffect(() => sorted(sort), [sort]);
  useEffect(() => searched(words), [words]);
  return null;
}
