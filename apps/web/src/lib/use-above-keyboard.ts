'use client';

import { useEffect, useState, type CSSProperties } from 'react';

/** Smaller changes than this are the browser's own bars, not a keyboard. */
const KEYBOARD_MIN = 120;

/**
 * Where a dialog's layer must end so its card stays above the phone's keyboard.
 *
 * The keyboard covers the page without resizing it, so a card at the foot of
 * the screen would sit under it, its button with it.
 */
export function useAboveKeyboard(): CSSProperties | undefined {
  const [box, setBox] = useState<{ top: number; bottom: number } | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const read = () => {
      const covered = window.innerHeight - vv.height;
      // Zoomed in by hand, the visible part is small without any keyboard.
      if (Math.abs(vv.scale - 1) > 0.01 || covered < KEYBOARD_MIN) return setBox(null);
      const top = Math.max(0, Math.round(vv.offsetTop));
      const bottom = Math.max(0, Math.round(covered - vv.offsetTop));
      setBox((was) => (was?.top === top && was.bottom === bottom ? was : { top, bottom }));
    };
    read();
    vv.addEventListener('resize', read);
    vv.addEventListener('scroll', read);
    return () => {
      vv.removeEventListener('resize', read);
      vv.removeEventListener('scroll', read);
    };
  }, []);

  return box ?? undefined;
}
