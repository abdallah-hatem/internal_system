'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** False during the server render and hydration, true after: for values only the browser knows (cart, theme). */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
