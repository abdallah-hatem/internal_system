'use client';

import { useCallback, useRef } from 'react';

/**
 * One save at a time. A button is disabled only once React has drawn again, so
 * two clicks inside one frame both got through and recorded it twice.
 *
 * A refusal frees it: the page has already said what went wrong.
 */
export function useOneAtATime(): (save: () => Promise<unknown>) => void {
  const running = useRef(false);
  return useCallback((save) => {
    if (running.current) return;
    running.current = true;
    save()
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, []);
}
