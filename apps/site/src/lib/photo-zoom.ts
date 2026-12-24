/** How a picture sits in the full-screen viewer: its zoom, and how far its middle is from the screen's middle. */
export interface View {
  scale: number;
  x: number;
  y: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}

export const WHOLE: View = { scale: 1, x: 0, y: 0 };
export const MAX_ZOOM = 4;
/** What two taps zoom to: the smallest words on our pictures become readable. */
export const TAP_ZOOM = 2.5;
/** How far a finger travels sideways before it turns the page. */
const TURN_PX = 40;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n)) || 0;

/** Zooms about a point (measured from the screen's middle): what was under it stays under it, or goes to `to`. */
export function zoomAt(v: View, scale: number, at: Point, to: Point = at): View {
  const s = clamp(scale, 1, MAX_ZOOM) || 1;
  if (s === 1) return WHOLE;
  const k = s / v.scale;
  return { scale: s, x: to.x - (at.x - v.x) * k, y: to.y - (at.y - v.y) * k };
}

/** Holds a dragged picture to its edges: no empty strip beside a big one, a small one in the middle. */
export function settle(v: View, pic: Size, screen: Size): View {
  const room = (p: number, s: number) => Math.max(0, (p * v.scale - s) / 2);
  const [rx, ry] = [room(pic.width, screen.width), room(pic.height, screen.height)];
  return { scale: v.scale, x: clamp(v.x, -rx, rx), y: clamp(v.y, -ry, ry) };
}

/** The picture a sideways drag of `dx` ends on. The next one sits at the end side: right in English, left in Arabic. */
export function turnTo(i: number, count: number, dx: number, rtl: boolean): number {
  if (Math.abs(dx) < TURN_PX) return i;
  return clamp(i + (dx < 0 === !rtl ? 1 : -1), 0, count - 1);
}
