import type { CSSProperties } from 'react';

/** Steps as a trip meter: done, now (lit red), to come. */
export function TripMeter({ steps, current, label }: { steps: string[]; current: number; label: string }) {
  return (
    <ol className="trip" style={{ '--n': steps.length } as CSSProperties} aria-label={label}>
      {steps.map((s, i) => (
        <li key={`${i}-${s}`} className={i < current ? 'done' : i === current ? 'now' : undefined} aria-current={i === current ? 'step' : undefined}>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}
