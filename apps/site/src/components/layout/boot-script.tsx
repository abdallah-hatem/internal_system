'use client';

import { useLayoutEffect } from 'react';
import { BOOT_SCRIPT } from '@/lib/boot-script';

/**
 * The theme / motion script, inline in <head> so the first paint is already right.
 *
 * A <script> React creates in the browser never runs, and React reports it as an
 * error ("Encountered a script tag while rendering React component"), so there it is
 * rendered as an inert data block (type="text/plain"). Hydration keeps the server's
 * element as it is.
 *
 * A page that is not found, opened directly, has no server's element: Next sends an
 * empty <head> and builds the whole page in the browser. The script is run by hand
 * then, before that page is painted; without it the buyer's white is dark there and
 * the button does nothing, on every page they go to next.
 */
export function BootScript() {
  const inBrowser = typeof window !== 'undefined';
  useLayoutEffect(() => {
    if ((window as { __sfBoot?: number }).__sfBoot) return;
    const script = document.createElement('script');
    script.textContent = BOOT_SCRIPT;
    document.head.append(script);
    script.remove();
  }, []);
  return <script suppressHydrationWarning type={inBrowser ? 'text/plain' : undefined} dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />;
}
