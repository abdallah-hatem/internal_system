'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The hero's motion, all of it optional: the ignition sweep once when the
 * hero is seen, scroll parallax by layer (--p), and a small tilt of the dash
 * under a fine pointer. Under prefers-reduced-motion none of it runs and the
 * final state shows (the CSS also turns every animation off).
 */
export function HeroMotion({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hero = ref.current;
    if (!hero) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            hero.classList.add('ign');
            io.disconnect();
          }
        }
      },
      { threshold: 0.25 },
    );
    io.observe(hero);

    let ticking = false;
    const onScroll = () => {
      ticking = false;
      const vh = window.innerHeight || 800;
      const r = hero.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) return;
      const p = (vh - r.top) / (vh + r.height);
      hero.style.setProperty('--p', Math.max(0, Math.min(1, p)).toFixed(3));
    };
    const onScrollEvent = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(onScroll);
      }
    };
    window.addEventListener('scroll', onScrollEvent, { passive: true });
    onScroll();

    const dash = hero.querySelector<HTMLElement>('[data-dash]');
    const fine = window.matchMedia('(pointer: fine)').matches;
    const onMove = (e: PointerEvent) => {
      if (!dash) return;
      const r = dash.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      dash.style.setProperty('--ty', `${(x * 8).toFixed(2)}deg`);
      dash.style.setProperty('--tx', `${(-y * 6).toFixed(2)}deg`);
    };
    const onLeave = () => {
      dash?.style.setProperty('--ty', '0deg');
      dash?.style.setProperty('--tx', '0deg');
    };
    if (fine && dash) {
      hero.addEventListener('pointermove', onMove);
      hero.addEventListener('pointerleave', onLeave);
    }
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScrollEvent);
      hero.removeEventListener('pointermove', onMove);
      hero.removeEventListener('pointerleave', onLeave);
    };
  }, []);
  return (
    <div ref={ref} className="hero" data-hero>
      {children}
    </div>
  );
}
