'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useTapped } from '@/lib/tapped';

/** A page that never comes (the connection dropped) must not leave the shop looking busy. */
const GIVE_UP_MS = 15_000;

/**
 * Every tap on a link answers at once (owner 2026-12-23: "i need instant
 * feedback ... same thing in store as well"): the menus mark the tapped page,
 * and a red line runs along the top until it arrives. The address itself moves
 * only once the server has answered.
 */
export function TapFeedback() {
  const open = usePathname();
  const busy = useTapped((s) => s.path !== null);

  // Any arrival ends it, the tapped page or another.
  useEffect(() => useTapped.setState({ path: null }), [open]);

  useEffect(() => {
    let timer = 0;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link?.href || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      // Pages of this shop only: another site, a phone number and a sign-in address are not.
      const page = /^\/(?:en|ar)(\/.*)?$/.exec(link.pathname);
      if (link.origin !== window.location.origin || !page) return;
      // The same page with another filter or page number shows its own loading.
      const path = link.pathname === window.location.pathname ? null : (page[1] ?? '/');
      useTapped.setState({ path });
      window.clearTimeout(timer);
      if (path) timer = window.setTimeout(() => useTapped.setState({ path: null }), GIVE_UP_MS);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  return busy ? <div className="tap-line" data-testid="tap-line" aria-hidden="true" /> : null;
}
