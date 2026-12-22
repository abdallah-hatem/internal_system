import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAboveKeyboard } from './use-above-keyboard';

/** A card at the foot of the screen must not sit under the keyboard. */

function phone(height = 800) {
  const vv = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', vv);
  vi.stubGlobal('innerHeight', 800);
  return (change: Partial<{ height: number; offsetTop: number; scale: number }>) =>
    act(() => {
      Object.assign(vv, change);
      vv.dispatchEvent(new Event('resize'));
    });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('ends the layer at the keyboard, follows the page iOS slides up, and lets go after', () => {
  const change = phone();
  const { result } = renderHook(() => useAboveKeyboard());
  expect(result.current).toBeUndefined();
  change({ height: 460 });
  expect(result.current).toEqual({ top: 0, bottom: 340 });
  change({ offsetTop: 100 });
  expect(result.current).toEqual({ top: 100, bottom: 240 });
  change({ height: 800, offsetTop: 0 });
  expect(result.current).toBeUndefined();
});

it('ignores the browser’s own bars and a page zoomed in by hand', () => {
  const change = phone();
  const { result } = renderHook(() => useAboveKeyboard());
  change({ height: 710 });
  expect(result.current).toBeUndefined();
  change({ height: 300, scale: 2 });
  expect(result.current).toBeUndefined();
});
