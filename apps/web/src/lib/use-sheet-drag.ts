'use client';

import { useRef, type PointerEvent, type RefObject } from 'react';

/** How far a dialog's card is dragged down before letting go closes it. */
export const DRAG_TO_CLOSE = 96;
/** A quick flick closes it sooner: this far, at this speed (px per ms). */
const FLICK_DISTANCE = 32;
const FLICK_SPEED = 0.6;
const LEAVE_MS = 200;

/** `max-sm`: where a dialog is a card at the foot of the screen (globals.css). */
const isPhone = () => window.matchMedia?.('(max-width: 639.98px)').matches ?? false;

/**
 * Drag a dialog down by its header to close it, on a phone (owner 2026-12-23).
 *
 * It closes through the same `onClose` as the X, and springs back when it was
 * not dragged far enough, when a save is in flight, or when `onClose` decided
 * to stay open. A touch that starts on a button or a switch in the header is
 * that control's, not a drag.
 */
export function useSheetDrag(card: RefObject<HTMLElement | null>, onClose: () => void, isBusy: () => boolean) {
  const drag = useRef<{ id: number; y: number; at: number; dy: number } | null>(null);

  const move = (el: HTMLElement, transform: string, transition: string) => {
    el.style.transition = transition;
    el.style.transform = transform;
  };
  const settle = (el: HTMLElement, transform: string) =>
    move(el, transform, `transform ${LEAVE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`);

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || e.button !== 0 || !isPhone()) return;
      if ((e.target as Element).closest('button, a, input, label, [role="switch"]')) return;
      drag.current = { id: e.pointerId, y: e.clientY, at: e.timeStamp, dy: 0 };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !card.current) return;
      d.dy = Math.max(0, e.clientY - d.y);
      move(card.current, d.dy ? `translateY(${d.dy}px)` : '', 'none');
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      const el = card.current;
      if (!d || d.id !== e.pointerId) return;
      drag.current = null;
      if (!el || !d.dy) return;
      const speed = d.dy / Math.max(1, e.timeStamp - d.at);
      const enough = d.dy >= DRAG_TO_CLOSE || (d.dy >= FLICK_DISTANCE && speed >= FLICK_SPEED);
      if (!enough || isBusy()) return settle(el, '');
      settle(el, 'translateY(calc(100% + 2rem))');
      setTimeout(() => {
        // A save can have started while the card was leaving.
        if (!isBusy()) onClose();
        // Still here: it was not closed after all, so it comes back.
        requestAnimationFrame(() => el.isConnected && settle(el, ''));
      }, LEAVE_MS);
    },
    onPointerCancel: () => {
      if (drag.current && card.current) settle(card.current, '');
      drag.current = null;
    },
  };
}
