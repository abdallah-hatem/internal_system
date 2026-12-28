import { evenUp, leftOutOf } from './equal-across-cycles';

const pay = (need: string | number, totals: (string | number)[]) =>
  evenUp(need, totals).map((d) => d.toFixed(2));
const sum = (parts: string[]) =>
  parts.reduce((s, p) => s + Math.round(Number(p) * 100), 0) / 100;

describe('evenUp — the next cost levels the partners', () => {
  it('the owner’s own case: the one behind pays more, and all four end level', () => {
    const totals = [80226.26, 80226.26, 80226.26, 74300];
    const parts = pay(45600, totals);
    expect(parts).toEqual(['9918.44', '9918.44', '9918.43', '15844.69']);
    expect(sum(parts)).toBe(45600);
    const after = totals.map((t, i) => t + Number(parts[i]));
    expect(Math.max(...after) - Math.min(...after)).toBeLessThan(0.011);
  });

  it('too small to level everyone: only those behind pay, never a negative part', () => {
    expect(pay(4000, [80226.26, 80226.26, 80226.26, 74300])).toEqual([
      '0.00',
      '0.00',
      '0.00',
      '4000.00',
    ]);
    expect(pay(300, [100, 0, 100, 0])).toEqual([
      '25.00',
      '125.00',
      '25.00',
      '125.00',
    ]);
    expect(pay(100, [1000, 0, 60, 1000])).toEqual([
      '0.00',
      '80.00',
      '20.00',
      '0.00',
    ]);
  });

  it('all level already: equal parts, the odd piastres to the first ones', () => {
    expect(pay('100', [0, 0, 0])).toEqual(['33.34', '33.33', '33.33']);
    expect(pay('0.02', [5, 5, 5])).toEqual(['0.01', '0.01', '0.00']);
  });

  it('nothing to pay, or nobody to pay it, moves nothing; a part of a piastre is refused', () => {
    expect(pay(0, [10, 0])).toEqual(['0.00', '0.00']);
    expect(pay(-50, [10, 0])).toEqual(['0.00', '0.00']);
    expect(pay(50, [])).toEqual([]);
    expect(() => pay('10.005', [0, 0])).toThrow();
  });

  it('always adds up to the need, whatever the totals', () => {
    for (let k = 1; k < 300; k++) {
      const totals = [k * 7.13, (k * 31) % 97, (k * 1.01) % 13, k % 5].map(
        (t) => t.toFixed(2),
      );
      const need = ((k * 173.37) % 900).toFixed(2);
      const parts = pay(need, totals);
      expect(sum(parts)).toBe(Number(need));
      expect(parts.every((p) => Number(p) >= 0)).toBe(true);
    }
  });
});

describe('leftOutOf — which cycles count', () => {
  const on = {
    kind: 'MAIN',
    partnerIds: ['a', 'j'],
    onCycle: ['a', 'j'],
    splitIsEqual: true,
  };
  it('counts an equal cycle with every partner on it', () => {
    expect(leftOutOf(on)).toBeNull();
  });
  it('leaves out a cycle from before a partner joined, a remainder and an unequal split', () => {
    expect(leftOutOf({ ...on, onCycle: ['a'] })).toBe('NOT_ALL_PARTNERS');
    expect(leftOutOf({ ...on, kind: 'REMAINDER' })).toBe('REMAINDER');
    expect(leftOutOf({ ...on, splitIsEqual: false })).toBe('NOT_EQUAL_SPLIT');
  });
  it('one who left since does not leave a cycle out', () => {
    expect(leftOutOf({ ...on, onCycle: ['a', 'j', 'old'] })).toBeNull();
  });
});
