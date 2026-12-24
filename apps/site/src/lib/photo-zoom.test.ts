import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, settle, turnTo, WHOLE, zoomAt } from './photo-zoom';

const screen = { width: 390, height: 664 };
const pic = { width: 390, height: 390 };
/** Where a point of the picture (from its own middle, unzoomed) is on screen. */
const on = (v: { scale: number; x: number; y: number }, p: { x: number; y: number }) => ({ x: v.x + p.x * v.scale, y: v.y + p.y * v.scale });

describe('zooming a picture', () => {
  it('keeps the words under the finger where they are', () => {
    const at = { x: 120, y: -80 };
    const v = zoomAt(WHOLE, 2.5, at);
    expect(v.scale).toBe(2.5);
    expect(on(v, at)).toEqual(at);
    // And again from there, about another point.
    const other = { x: -60, y: 30 };
    const spot = { x: (other.x - v.x) / v.scale, y: (other.y - v.y) / v.scale };
    const w = zoomAt(v, 3.5, other);
    expect(on(w, spot).x).toBeCloseTo(other.x);
    expect(on(w, spot).y).toBeCloseTo(other.y);
  });

  it('two fingers that also travel take the picture with them', () => {
    expect(on(zoomAt(WHOLE, 2, { x: 50, y: 50 }, { x: 80, y: 20 }), { x: 50, y: 50 })).toEqual({ x: 80, y: 20 });
  });

  it('never smaller than whole, never past the most, whatever the fingers do', () => {
    for (const scale of [0, 0.2, -3, NaN]) expect(zoomAt(WHOLE, scale, { x: 100, y: 100 })).toEqual(WHOLE);
    expect(zoomAt(WHOLE, 99, { x: 0, y: 0 }).scale).toBe(MAX_ZOOM);
    expect(zoomAt(WHOLE, Infinity, { x: 0, y: 0 }).scale).toBe(MAX_ZOOM);
  });
});

describe('dragging a zoomed picture', () => {
  it('stops at its edges, so no empty strip shows beside it', () => {
    expect(settle({ scale: 2, x: 9999, y: -9999 }, pic, screen)).toEqual({ scale: 2, x: 195, y: -58 });
  });

  it('a side shorter than the screen stays in the middle', () => {
    expect(settle({ scale: 1.5, x: 40, y: 300 }, pic, screen)).toEqual({ scale: 1.5, x: 40, y: 0 });
    expect(settle({ scale: 1, x: 40, y: 300 }, pic, screen)).toEqual(WHOLE);
  });

  it('a picture not measured yet is left whole in the middle', () => {
    expect(settle({ scale: 1, x: 5, y: 5 }, { width: 0, height: 0 }, screen)).toEqual(WHOLE);
  });
});

describe('a sideways drag', () => {
  it('turns one picture, the way the language reads', () => {
    expect(turnTo(1, 3, -90, false)).toBe(2);
    expect(turnTo(1, 3, 90, false)).toBe(0);
    expect(turnTo(1, 3, -90, true)).toBe(0);
    expect(turnTo(1, 3, 90, true)).toBe(2);
  });

  it('stops at both ends, and a nudge is not a turn', () => {
    expect(turnTo(0, 3, 300, false)).toBe(0);
    expect(turnTo(2, 3, -300, false)).toBe(2);
    expect(turnTo(0, 1, -300, false)).toBe(0);
    expect(turnTo(1, 3, 39, false)).toBe(1);
  });
});
