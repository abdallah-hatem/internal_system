'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** How much of an edge fades while chips are hidden past it. */
const FADE = '40px';

/**
 * The row of categories. It opens with the chosen one in view, moving the row
 * and never the page, and fades an edge only while something is hidden there.
 */
export function Chips({ label, chosen, children }: { label: string; chosen: string | undefined; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = row.current!;
    const chip = el.querySelector('[aria-current="page"]');
    if (!chip || !el.scrollBy) return;
    const [a, b] = [el.getBoundingClientRect(), chip.getBoundingClientRect()];
    el.scrollBy({ left: b.left + b.width / 2 - (a.left + a.width / 2), behavior: 'instant' });
  }, [chosen]);

  useEffect(() => {
    const el = row.current!;
    const fade = () => {
      const hidden = el.scrollWidth - el.clientWidth;
      // From the left edge in both directions: Arabic counts backwards from the right.
      const left = getComputedStyle(el).direction === 'rtl' ? hidden + el.scrollLeft : el.scrollLeft;
      el.style.setProperty('--fade-l', left > 1 ? FADE : '0px');
      el.style.setProperty('--fade-r', hidden - left > 1 ? FADE : '0px');
    };
    fade();
    el.addEventListener('scroll', fade, { passive: true });
    // The row's own width, and its chips once their font is here.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fade);
    for (const box of [el, ...el.children]) sizes?.observe(box);
    return () => {
      el.removeEventListener('scroll', fade);
      sizes?.disconnect();
    };
  }, [children]);

  return (
    <nav className="chips scrollbar-clean" aria-label={label} ref={row}>
      {children}
    </nav>
  );
}
