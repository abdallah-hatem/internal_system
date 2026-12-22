import type { ReactNode } from 'react';

const CX = 80;
const CY = 82;
const point = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return [(CX - r * Math.cos(a)).toFixed(1), (CY - r * Math.sin(a)).toFixed(1)];
};
const TICKS = Array.from({ length: 13 }, (_, i) => i * 15);

/**
 * A rev counter at rest: what an empty list shows (owner 2026-12-22). The
 * needle sweeps once to the red and settles on zero, as a bike's does when the
 * key turns. A dial reads the same way in Arabic, so it is never mirrored.
 */
export function IdleGauge({ children }: { children?: ReactNode }) {
  return (
    <div aria-hidden="true" dir="ltr" className="relative h-24 w-40">
      <svg viewBox="0 0 160 96" className="size-full" fill="none" strokeLinecap="round">
        {TICKS.map((deg) => {
          const long = deg % 45 === 0;
          const [x1, y1] = point(deg, long ? 56 : 62);
          const [x2, y2] = point(deg, 70);
          return (
            <line
              key={deg}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              strokeWidth={long ? 4 : 2.5}
              className={deg >= 135 ? 'stroke-primary' : 'stroke-muted-foreground/45'}
            />
          );
        })}
        <line x1={CX} y1={CY} x2={CX - 48} y2={CY} strokeWidth={4} className="gauge-needle stroke-primary" />
      </svg>
      <span className="absolute bottom-0 left-1/2 grid size-11 -translate-x-1/2 translate-y-1.5 place-items-center rounded-full border border-border bg-card text-muted-foreground">
        {children}
      </span>
    </div>
  );
}
