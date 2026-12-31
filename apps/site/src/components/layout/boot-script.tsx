'use client';

import { useLayoutEffect } from 'react';
import { BOOT_SCRIPT } from '@/lib/boot-script';
import { InlineScript } from './inline-script';

/**
 * The theme / motion script, inline in <head> so the first paint is already right.
 *
 * A page that is not found, opened directly, has no server's element: Next sends an
 * empty <head> and builds the whole page in the browser. The script is run by hand
 * then, before that page is painted; without it the buyer's white is dark there and
 * the button does nothing, on every page they go to next.
 */
export function BootScript() {
  useLayoutEffect(() => {
    if ((window as { __sfBoot?: number }).__sfBoot) return;
    const script = document.createElement('script');
    script.textContent = BOOT_SCRIPT;
    document.head.append(script);
    script.remove();
  }, []);
  return <InlineScript code={BOOT_SCRIPT} />;
}
