'use client';

import { BOOT_SCRIPT } from '@/lib/boot-script';

/**
 * The theme / motion script, inline in <head> so the first paint is already right.
 *
 * It only ever runs from the server's HTML. When React builds the layout again in
 * the browser (the not-found page does), a <script> it creates never runs, and
 * React reports it as an error ("Encountered a script tag while rendering React
 * component"). In the browser it is therefore rendered as an inert data block
 * (type="text/plain"): nothing to report, and nothing lost, because the theme was
 * applied on the first load. Hydration keeps the server's element as it is.
 */
export function BootScript() {
  const inBrowser = typeof window !== 'undefined';
  return <script suppressHydrationWarning type={inBrowser ? 'text/plain' : undefined} dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />;
}
