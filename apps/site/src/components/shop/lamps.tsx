'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/** The reasons to buy, as dashboard telltales that switch on one by one when seen. */
export function Lamps({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.classList.add('lit');
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          el.classList.add('lit');
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="tells" role="list" aria-label={label}>
      {children}
    </div>
  );
}

export function Lamp({ index, icon, title, body }: { index: number; icon: ReactNode; title: string; body: string }) {
  return (
    <div className="tt" role="listitem" style={{ '--i': index } as CSSProperties}>
      <span className="lamp">{icon}</span>
      <div>
        <b>{title}</b>
        <span>{body}</span>
      </div>
    </div>
  );
}
