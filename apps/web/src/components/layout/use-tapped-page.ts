'use client';

import { useEffect, useState, type MouseEvent } from 'react';

/** Long enough that a page already fetched never flashes grey on its way in. */
export const SHOW_LOADING_AFTER_MS = 120;

/**
 * Where the reader is going, from the moment they tap (owner 2026-12-23: "i need
 * instant feedback"). The address changes only once the server has answered, so
 * a menu that waits for it looks dead until then.
 *
 * `shown` is the page the menu marks: the one tapped, else the one open. `slow`
 * says the page has still not arrived, so its outline is drawn meanwhile.
 */
export function useTappedPage(pathname: string) {
  const [tap, setTap] = useState<{ from: string; to: string; slow: boolean } | null>(null);
  // Any arrival ends it for good, the tapped page or another: kept, it would come back
  // with the Back button.
  if (tap && tap.from !== pathname) setTap(null);
  const pending = tap?.from === pathname ? tap : null;

  useEffect(() => {
    if (!tap || tap.slow) return;
    const timer = setTimeout(() => setTap((now) => (now === tap ? { ...tap, slow: true } : now)), SHOW_LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, [tap]);

  const onTap = (event: MouseEvent, href: string) => {
    // A new tab or window leaves this page where it is.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const to = href.split(/[?#]/)[0];
    setTap(to === pathname ? null : { from: pathname, to, slow: false });
  };

  return { shown: pending?.to ?? pathname, slow: pending?.slow ?? false, onTap };
}
