import type { CSSProperties } from 'react';

/**
 * The rev counter that frames the featured product (Night ride hero).
 * 60 segments over 0–12 ×1000 r/min, the redline from 10, a needle resting at
 * `rest`. The ignition sweep (night-ride.css, .ign) plays once, never under
 * reduced motion, where this is drawn already settled.
 */
const CX = 200;
const CY = 200;
const N = 60;
const angle = (v: number) => -225 + (v / 12) * 270;

export function Tach({ rest = 3.4, unit }: { rest?: number; unit: string }) {
  const segs: { a: number; red: boolean; lit: boolean; i: number }[] = [];
  for (let i = 0; i < N; i++) {
    const v = ((i + 0.5) / N) * 12;
    const red = v >= 10;
    segs.push({ a: angle(v), red, lit: v <= rest || red, i });
  }
  const marks: { x1: string; y1: string; x2: string; y2: string; label?: { x: string; y: string; n: number; red: boolean } }[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (angle(i) * Math.PI) / 180;
    const m: (typeof marks)[number] = {
      x1: (CX + Math.cos(a) * 146).toFixed(1),
      y1: (CY + Math.sin(a) * 146).toFixed(1),
      x2: (CX + Math.cos(a) * 153).toFixed(1),
      y2: (CY + Math.sin(a) * 153).toFixed(1),
    };
    if (i % 2 === 0 && i > 0 && i < 12) {
      m.label = { x: (CX + Math.cos(a) * 132).toFixed(1), y: (CY + Math.sin(a) * 132).toFixed(1), n: i, red: i >= 10 };
    }
    marks.push(m);
  }
  const seg = (s: (typeof segs)[number], cls: string) => (
    <rect
      key={`${cls}-${s.i}`}
      x={CX + 158}
      y={CY - 3.2}
      width={s.red ? 26 : 22}
      height={6.4}
      rx={1.4}
      transform={`rotate(${s.a.toFixed(2)} ${CX} ${CY})`}
      className={cls}
      style={cls.startsWith('sw') ? ({ '--i': s.i } as CSSProperties) : undefined}
    />
  );
  return (
    <svg className="tach" viewBox="0 0 400 400" aria-hidden="true">
      <circle className="ring" cx="200" cy="200" r="194" />
      <circle className="ring2" cx="200" cy="200" r="120" />
      <g className="lit-glow">{segs.map((s) => seg(s, `seg${s.red ? ' red' : ''}${s.lit ? ' lit' : ''}`))}</g>
      <g className="tach-glow">{segs.map((s) => seg(s, `sw${s.red ? ' red' : ''}`))}</g>
      {marks.map((m, i) => (
        <g key={i}>
          <line className="tick" x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />
          {m.label && (
            <text className={m.label.red ? 'tn red' : 'tn'} x={m.label.x} y={m.label.y}>
              {m.label.n}
            </text>
          )}
        </g>
      ))}
      <text className="x1000" x="200" y="372">
        {unit}
      </text>
      <g className="ptr" style={{ '--rest': `${angle(rest).toFixed(1)}deg` } as CSSProperties}>
        <path d="M150 200 L192 200 L192 196 L150 199 Z" transform="translate(196 0)" />
        <path d="M346 192 L378 200 L346 208 Z" />
      </g>
    </svg>
  );
}
