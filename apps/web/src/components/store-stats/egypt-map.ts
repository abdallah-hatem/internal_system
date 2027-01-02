import { shopStatCity } from '@/shared-contract/shop-stats';

/** The map of Egypt behind Store stats' cities: its outline, where a city falls on it, and where its name fits. */

const SCALE = 50;
const NARROW = Math.cos((27 * Math.PI) / 180);
const x = (lon: number) => (lon - 24.3) * NARROW * SCALE;
const y = (lat: number) => (32 - lat) * SCALE;
export const MAP_WIDTH = Math.round(x(37.3));
export const MAP_HEIGHT = Math.round(y(21.6));

const line = (points: readonly (readonly [number, number])[]) => points.map(([lon, lat]) => `${x(lon).toFixed(1)},${y(lat).toFixed(1)}`).join(' ');

export const EGYPT = line([
  [25.15, 31.65], [26.1, 31.5], [27.25, 31.37], [28, 31.08], [28.95, 30.83], [29.6, 31], [29.95, 31.25], [30.35, 31.45], [31.05, 31.6],
  [31.85, 31.52], [32.3, 31.26], [33.1, 31.1], [33.8, 31.15], [34.25, 31.3], [34.9, 29.5], [34.67, 29.03], [34.52, 28.5], [34.43, 28],
  [34.25, 27.73], [33.9, 27.95], [33.6, 28.25], [33.22, 28.6], [32.95, 29.1], [32.7, 29.6], [32.56, 29.95], [32.35, 29.6], [32.65, 29],
  [33.08, 28.35], [33.55, 27.8], [33.83, 27.25], [33.95, 26.75], [34.28, 26.1], [34.9, 25.07], [35.47, 23.95], [35.55, 23.4],
  [35.75, 22.95], [36.4, 22.5], [36.88, 22], [25, 22], [25, 29.2], [24.75, 30.1], [25, 30.7],
]);
export const NILE = [
  line([
    [31.23, 30.1], [31.15, 29.07], [30.75, 28.1], [31.18, 27.18], [31.7, 26.56], [32.3, 26.05], [32.72, 26.16], [32.64, 25.69],
    [32.55, 25.3], [32.9, 24.09], [32.85, 23.4], [32, 22.6], [31.4, 22.1],
  ]),
  line([[31.23, 30.1], [30.8, 30.7], [30.4, 31.42]]),
  line([[31.23, 30.1], [31.3, 30.8], [31.8, 31.48]]),
];

export interface Dot {
  city: string;
  visits: number;
  x: number;
  y: number;
  r: number;
  /** Where its name is written; null when there is no free room, and then the list alone says it. */
  label: { text: string; x: number; y: number; anchor: 'start' | 'end' | 'middle' } | null;
}

/** As wide as a phone needs to read it: the map is drawn smaller there. */
export const LABEL_SIZE = 20;
/** Wider than a letter is on average, so two names never touch. */
const LETTER = LABEL_SIZE * 0.6;
interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * A circle for each city we know the place of, its area by its visits, the biggest first so a small one lies on top. The
 * busiest cities get their names first; a name that would lie on another or on a circle tries the other sides.
 */
export function dotsOf(rows: readonly { city: string | null; visits: number }[], say: (city: string, visits: number) => string): Dot[] {
  const most = Math.max(1, ...rows.map((r) => r.visits));
  const dots = rows
    .flatMap(({ city, visits }): Dot[] => {
      const known = city ? shopStatCity(city) : undefined;
      return known && visits > 0 ? [{ city: known.name, visits, x: x(known.lon), y: y(known.lat), r: 6 + 20 * Math.sqrt(visits / most), label: null }] : [];
    })
    .sort((a, b) => b.visits - a.visits);
  const taken: Box[] = [];
  for (const dot of dots) {
    const text = say(dot.city, dot.visits);
    const wide = text.length * LETTER;
    const gap = dot.r + 6;
    const half = LABEL_SIZE / 2;
    const at = (left: number, middle: number): Box => ({ left, right: left + wide, top: middle - half, bottom: middle + half });
    const sides = [
      { anchor: 'start' as const, x: dot.x + gap, box: at(dot.x + gap, dot.y) },
      { anchor: 'end' as const, x: dot.x - gap, box: at(dot.x - gap - wide, dot.y) },
      { anchor: 'middle' as const, x: dot.x, box: at(dot.x - wide / 2, dot.y + gap + half) },
      { anchor: 'middle' as const, x: dot.x, box: at(dot.x - wide / 2, dot.y - gap - half) },
    ];
    const free = sides.find(
      ({ box }) =>
        box.left >= 4 && box.right <= MAP_WIDTH - 4 && box.top >= 2 && box.bottom <= MAP_HEIGHT - 2 &&
        !taken.some((t) => meet(t, box)) &&
        !dots.some((d) => d !== dot && meet({ left: d.x - d.r, right: d.x + d.r, top: d.y - d.r, bottom: d.y + d.r }, box)),
    );
    if (!free) continue;
    taken.push(free.box);
    dot.label = { text, x: free.x, y: (free.box.top + free.box.bottom) / 2 + LABEL_SIZE * 0.35, anchor: free.anchor };
  }
  return dots;
}
