'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from '@/components/ui/icons';

/** How far the finger must drag the mark down before letting go refreshes. */
export const PULL_TRIGGER = 64;
const PULL_MAX = 96;
/** A refresh answered from nearby still shows long enough to be seen. */
const SHOWN_MS = 500;

/** Anything open over the page: a dialog, a sheet, the chat, a dropdown. */
const POPUP = '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [data-testid="drawer-scrim"]';

/** Is something between the finger and the page scrolled down, or not vertical? */
function scrolledInside(target: EventTarget | null, page: HTMLElement): boolean {
  for (let el = target as HTMLElement | null; el && el !== page; el = el.parentElement) {
    if (el.scrollTop > 0) return true;
  }
  return false;
}

/**
 * Pull the page down to refresh it, as a phone's own apps do (owner
 * 2026-12-23) — and not while a popup is open.
 *
 * It asks again for the figures the page is showing. The page itself stays: its
 * filters, its open tab and anything typed are as they were.
 */
export function PullToRefresh({ page }: { page: RefObject<HTMLElement | null> }) {
  const t = useTranslations('common');
  const queryClient = useQueryClient();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    const el = page.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let pulled = 0;
    const show = (px: number) => setPull((pulled = px));

    const onStart = (e: TouchEvent) => {
      start = null;
      if (busy.current || e.touches.length !== 1 || el.scrollTop > 0) return;
      if (document.querySelector(POPUP) || scrolledInside(e.target, el)) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dy = e.touches[0].clientY - start.y;
      const dx = Math.abs(e.touches[0].clientX - start.x);
      // Up, sideways, a second finger, or a popup opened by a long press: not a pull.
      if (e.touches.length !== 1 || (!pulled && (dy < 0 || dx > dy)) || document.querySelector(POPUP)) {
        start = null;
        show(0);
        return;
      }
      if (dy < 8 && !pulled) return;
      if (e.cancelable) e.preventDefault();
      show(Math.min(PULL_MAX, Math.max(0, dy * 0.5)));
    };
    const onEnd = () => {
      const enough = !!start && pulled >= PULL_TRIGGER;
      start = null;
      show(0);
      if (!enough) return;
      busy.current = true;
      setRefreshing(true);
      void Promise.allSettled([
        // Stale for every page, asked again now for the one on screen.
        queryClient.invalidateQueries(),
        new Promise((done) => setTimeout(done, SHOWN_MS)),
      ]).then(() => {
        busy.current = false;
        setRefreshing(false);
      });
    };
    const onCancel = () => {
      start = null;
      show(0);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    // Not passive: the page must not scroll while it is being pulled.
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onCancel);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [page, queryClient]);

  if (!pull && !refreshing) return null;
  const y = refreshing ? PULL_TRIGGER : pull;
  return (
    <div data-print-hide className="pointer-events-none relative z-20 h-0">
      <div
        role="status"
        data-testid="pull-to-refresh"
        data-ready={refreshing || pull >= PULL_TRIGGER}
        style={{ transform: `translateY(${y - 44}px)`, opacity: Math.min(1, y / PULL_TRIGGER) }}
        className="absolute inset-x-0 top-0 mx-auto flex size-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md data-[ready=true]:text-primary"
      >
        <RefreshCw
          aria-hidden="true"
          className={`size-5 ${refreshing ? 'animate-spin' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }}
        />
        {refreshing && <span className="sr-only">{t('refreshing')}</span>}
      </div>
    </div>
  );
}
