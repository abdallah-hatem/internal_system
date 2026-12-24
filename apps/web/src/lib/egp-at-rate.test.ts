import { describe, expect, it } from 'vitest';
import { egpAtRate } from './egp-at-rate';

describe('egpAtRate — pounds as the server books them', () => {
  it('rounds to the piastre, half up, also where a float falls just short of the half', () => {
    expect(egpAtRate('1200', '50.86')).toBe(61032);
    expect(egpAtRate('1', '1.005')).toBe(1.01);
    expect(egpAtRate('0.33', '13.8500')).toBe(4.57);
    expect(egpAtRate(150, 1)).toBe(150);
  });

  it('nothing typed, zero, negative or not a number: no figure at all', () => {
    for (const [a, r] of [
      ['', '50'],
      ['0', '50'],
      ['-1', '50'],
      ['abc', '50'],
      ['10', ''],
      ['10', '0'],
      ['10', '-3'],
      ['10', 'x'],
      ['1e308', '1e308'],
    ]) {
      expect([a, r, egpAtRate(a, r)]).toEqual([a, r, null]);
    }
  });
});
