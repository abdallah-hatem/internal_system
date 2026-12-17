import { describe, expect, it } from 'vitest';
import { countdown } from './dates';

describe('countdown — the time left to pay (owner 2026-12-17: 20 minutes)', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
  it('reads mm:ss under an hour', () => {
    expect(countdown(at(20 * 60), now)).toBe('20:00');
    expect(countdown(at(19 * 60 + 42), now)).toBe('19:42');
    expect(countdown(at(5), now)).toBe('00:05');
  });
  it('adds the hours from an hour up', () => {
    expect(countdown(at(3600), now)).toBe('1:00:00');
    expect(countdown(at(3600 + 65), now)).toBe('1:01:05');
  });
  it('stops at zero, never negative', () => {
    expect(countdown(at(-30), now)).toBe('00:00');
  });
});
