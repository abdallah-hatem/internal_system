import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import {
  carriedCostLines,
  carriedInEgp,
  carriedNetEgp,
  grossCostLines,
  movedCostEgp,
  planCarriedCosts,
  type CarriedCostRow,
  type GrossCostLine,
} from './carried-costs';
import type { CycleCostLine } from './payout-breakdown';
import { toFundEgp } from './stock-transfers';

/**
 * Moving leftovers carries their share of the giving cycle's costs (§8, owner
 * 2026-12-01). The share arithmetic, pure. Named after the blind scenarios
 * (carry-costs-scenarios.md), adjusted to the decisions of 2026-12-01: the
 * exact share (never a rounded %), half away from zero, every move sized on
 * the gross lines (order-independent), carried-in lines and moved-in goods
 * part of the taking cycle's own from then on.
 */

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const line = (
  kind: GrossCostLine['kind'],
  category: string | null,
  total: string,
): GrossCostLine => ({ kind, category, totalEgp: D(total) });
const plan = (
  lines: GrossCostLine[],
  moved: string,
  goods: string,
  before = '0',
) =>
  planCarriedCosts({
    lines,
    movedEgp: moved,
    movedBeforeEgp: before,
    goodsCostEgp: goods,
    cycleCode: 'CYC-A',
  });
const amounts = (p: ReturnType<typeof plan>) =>
  p.lines.map((l) => l.carriedEgp.toFixed(2));

/** CYC-2026-0001's cost lines as the spec gives them (F1). */
const F1: GrossCostLine[] = [
  line('charge', 'salaries', '5000.00'),
  line('charge', 'fuel', '2650.00'),
  line('charge', 'other', '835.70'),
  line('loss', 'damaged_in_storage', '1624.17'),
  line('exchange', null, '3787.84'),
];

/** F2: every kind of line, round numbers; goods cost 100,000.00. */
const F2: GrossCostLine[] = [
  line('charge', 'customs', '3000.00'),
  line('shared', 'rent', '1000.00'),
  line('loss', null, '500.00'),
  line('loss', 'samples_written_off', '250.00'),
  line('loss', 'damaged_in_storage', '400.00'),
  line('exchange', null, '-600.00'),
  line('recovery', 'supplier_refund', '-100.00'),
];

function refusalCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpException) {
      return (e.getResponse() as { code: string }).code;
    }
    throw e;
  }
  throw new Error('expected a refusal');
}

describe('the share and the lines (§8, 2026-12-01)', () => {
  it('S1 — CYC-2026-0001: 13,734.20 of 193,382.30, the exact share: 355.10, 188.21, 59.35, 115.35, 269.02 = 987.03', () => {
    const p = plan(F1, '13734.20', '193382.30');
    expect(amounts(p)).toEqual([
      '355.10',
      '188.21',
      '59.35',
      '115.35',
      '269.02',
    ]);
    expect(p.totalEgp.toFixed(2)).toBe('987.03');
    // Not the spec's rounded-share figures (188.20, 269.01, 987.01).
    expect(p.totalEgp.toFixed(2)).not.toBe('987.01');
    expect(p.share.toDecimalPlaces(5).toFixed(5)).toBe('0.07102');
    // Each line keeps its total on the giving cycle beside what it carried.
    expect(p.lines.map((l) => l.totalEgp.toFixed(2))).toEqual([
      '5000.00',
      '2650.00',
      '835.70',
      '1624.17',
      '3787.84',
    ]);
  });

  it('shelf and samples in one go (owner 2026-12-01): 13,734.20 + 3,170.67 = 16,904.87 of 193,382.30', () => {
    const p = plan(F1, '16904.87', '193382.30');
    expect(amounts(p)).toEqual([
      '437.08',
      '231.65',
      '73.05',
      '141.98',
      '331.12',
    ]);
    expect(p.totalEgp.toFixed(2)).toBe('1214.88');
  });

  it('the total is the sum of the rounded lines, exactly', () => {
    const p = plan(F1, '13734.20', '193382.30');
    expect(p.lines.reduce((s, l) => s.add(l.carriedEgp), D(0)).toFixed(2)).toBe(
      p.totalEgp.toFixed(2),
    );
  });

  it('S3 — every kind of line is carried, gains as negatives: 10% of 4,450.00 = 445.00', () => {
    const p = plan(F2, '10000.00', '100000.00');
    expect(
      p.lines.map((l) => [l.kind, l.category, l.carriedEgp.toFixed(2)]),
    ).toEqual([
      ['charge', 'customs', '300.00'],
      ['shared', 'rent', '100.00'],
      ['loss', null, '50.00'],
      ['loss', 'samples_written_off', '25.00'],
      ['loss', 'damaged_in_storage', '40.00'],
      ['exchange', null, '-60.00'],
      ['recovery', 'supplier_refund', '-10.00'],
    ]);
    expect(p.totalEgp.toFixed(2)).toBe('445.00');
  });

  it('S4 — only a gain: the carry is negative (−100.00)', () => {
    const p = plan([line('exchange', null, '-1000.00')], '10000', '100000');
    expect(p.totalEgp.toFixed(2)).toBe('-100.00');
  });

  it('S5 — rounding is per line: 33.33 / 33.33 / 33.34 at 12.5% carry 4.17 each, 12.51 — no residual', () => {
    const p = plan(
      [
        line('charge', 'a', '33.33'),
        line('charge', 'b', '33.33'),
        line('charge', 'c', '33.34'),
      ],
      '12500',
      '100000',
    );
    expect(amounts(p)).toEqual(['4.17', '4.17', '4.17']);
    expect(p.totalEgp.toFixed(2)).toBe('12.51');
  });

  it('S6 — half away from zero on a negative line: −0.125 → −0.13, +0.125 → +0.13', () => {
    const p = plan(
      [line('exchange', null, '-1.00'), line('charge', 'x', '1.00')],
      '12500',
      '100000',
    );
    expect(amounts(p)).toEqual(['-0.13', '0.13']);
    expect(p.totalEgp.toFixed(2)).toBe('0.00');
  });

  it('S24 — no goods cost: refused TRANSFER_NO_GOODS_COST, never a division by zero', () => {
    expect(refusalCode(() => plan(F2, '100', '0'))).toBe(
      'TRANSFER_NO_GOODS_COST',
    );
    expect(refusalCode(() => plan(F2, '100', '-5'))).toBe(
      'TRANSFER_NO_GOODS_COST',
    );
  });

  it('S24 — goods cost but no cost lines: carries 0.00 and stores no line', () => {
    const p = plan([], '10000', '100000');
    expect(p.lines).toEqual([]);
    expect(p.totalEgp.toFixed(2)).toBe('0.00');
  });

  it('a line whose part rounds to nothing is not stored', () => {
    const p = plan([line('charge', 'tiny', '0.04')], '1', '100');
    expect(p.lines).toEqual([]);
  });

  it('S25 — everything received moved, nothing sold: the whole of the costs move (share 100%)', () => {
    const p = plan(F2, '100000', '100000');
    expect(p.totalEgp.toFixed(2)).toBe('4450.00');
  });
});

describe('every move sized cumulatively on the gross lines (review of PR #25)', () => {
  /** A's cost lines after moves, as the projection lists them. */
  const asProjected = (
    gross: GrossCostLine[],
    carriedOut: { lines: GrossCostLine[]; carried: string[]; to: string }[],
  ): CycleCostLine[] => [
    ...gross.map((l) => ({
      kind: l.kind,
      category: l.category,
      amountEgp: l.totalEgp.toFixed(2),
    })),
    ...carriedOut.flatMap((m) =>
      m.lines.map((l, i) => ({
        kind: 'carriedOut' as const,
        of: l.kind,
        category: l.category,
        cycle: { id: m.to, code: m.to },
        amountEgp: D(m.carried[i]).neg().toFixed(2),
      })),
    ),
  ];

  /** Moves made one after another, each sized after those before it. */
  const inTurn = (lines: GrossCostLine[], moves: string[], goods: string) => {
    let before = D(0);
    return moves.map((m) => {
      const p = plan(lines, m, goods, before.toFixed(2));
      before = before.add(m);
      return p;
    });
  };
  const sum = (ps: ReturnType<typeof plan>[]) =>
    ps.reduce((s, p) => s.add(p.totalEgp), D(0)).toFixed(2);

  it('S7 — a second move later: its slice of the gross lines (fuel recorded since included) = 1,290.00, the first move untouched', () => {
    const first = plan(F2, '10000', '100000');
    const withFuel = [...F2, line('charge', 'fuel', '2000.00')];
    const projected = asProjected(withFuel, [
      {
        lines: first.lines,
        carried: first.lines.map((l) => l.carriedEgp.toFixed(2)),
        to: 'CYC-B',
      },
    ]);
    // The projection's lines net of the first carry are not what the second
    // move is sized on: the gross lines are.
    const gross = grossCostLines(projected);
    expect(gross.map((l) => l.totalEgp.toFixed(2))).toEqual(
      withFuel.map((l) => l.totalEgp.toFixed(2)),
    );
    const second = plan(gross, '20000', '100000', '10000');
    expect(second.totalEgp.toFixed(2)).toBe('1290.00');
    expect(first.totalEgp.toFixed(2)).toBe('445.00');
  });

  it('S7 — 10% then 20% carries exactly what one 30% move carries', () => {
    const once = plan(F2, '30000', '100000').totalEgp.toFixed(2);
    expect(sum(inTurn(F2, ['10000', '20000'], '100000'))).toBe(once);
  });

  it('rounding across moves: 1.00 in thirds is 0.33 + 0.34 + 0.33 — the parts make the whole', () => {
    const ps = inTurn([line('charge', 'x', '1.00')], ['1', '1', '1'], '3');
    expect(ps.map((p) => p.totalEgp.toFixed(2))).toEqual([
      '0.33',
      '0.34',
      '0.33',
    ]);
    expect(sum(ps)).toBe('1.00');
  });

  it('rounding across moves: 0.03 in halves is 0.02 + 0.01 — never more than the line', () => {
    const ps = inTurn([line('charge', 'x', '0.03')], ['1', '1'], '2');
    expect(ps.map((p) => p.totalEgp.toFixed(2))).toEqual(['0.02', '0.01']);
    expect(sum(ps)).toBe('0.03');
  });

  it('a gain in thirds: −1.00 is −0.33 − 0.34 − 0.33, each with the line’s sign', () => {
    const ps = inTurn([line('exchange', null, '-1.00')], ['1', '1', '1'], '3');
    expect(ps.map((p) => p.totalEgp.toFixed(2))).toEqual([
      '-0.33',
      '-0.34',
      '-0.33',
    ]);
  });

  it('S8 — order reversed: B then C, or C then B, carry the same between them; each within a piastre of its exact share', () => {
    const lines = [line('charge', 'odd', '100.01'), ...F2];
    const bc = inTurn(lines, ['10000', '5000'], '100000');
    const cb = inTurn(lines, ['5000', '10000'], '100000');
    expect(sum(bc)).toBe(sum(cb));
    expect(sum(bc)).toBe(plan(lines, '15000', '100000').totalEgp.toFixed(2));
    for (const [p, share] of [
      [bc[0], 0.1],
      [bc[1], 0.05],
      [cb[0], 0.05],
      [cb[1], 0.1],
    ] as const) {
      for (const l of p.lines) {
        const exact = l.totalEgp.mul(share);
        expect(l.carriedEgp.sub(exact).abs().lte('0.01')).toBe(true);
      }
    }
  });

  it('S16 — the first move undone: the second stays as made; a move after it is sized on what stands (the first left out)', () => {
    const [, second] = inTurn(F2, ['10000', '20000'], '100000');
    expect(second.totalEgp.toFixed(2)).toBe('890.00');
    // Undone, the first no longer counts as moved before: a third move of
    // 10,000 takes the slice after the second's 20,000 alone.
    const third = plan(F2, '10000', '100000', '20000');
    expect(sum([second, third])).toBe(
      plan(F2, '30000', '100000').totalEgp.toFixed(2),
    );
  });

  it('invariant: whatever the moves, every part has its line’s sign and the parts never pass the line', () => {
    const lines = [
      line('charge', 'a', '0.07'),
      line('exchange', null, '-0.05'),
      line('charge', 'b', '1234.57'),
    ];
    for (const moves of [
      ['1', '1', '1', '1', '1', '1', '1'],
      ['3', '4'],
      ['6.99', '0.01'],
      ['7'],
    ]) {
      const ps = inTurn(lines, moves, '7');
      for (const l of lines) {
        const parts = ps.map(
          (p) =>
            p.lines.find((x) => x.category === l.category)?.carriedEgp ?? D(0),
        );
        for (const part of parts) {
          expect(
            part.isZero() || part.isNegative() === l.totalEgp.isNegative(),
          ).toBe(true);
        }
        const all = parts.reduce((s, x) => s.add(x), D(0));
        expect(all.abs().lte(l.totalEgp.abs())).toBe(true);
      }
    }
  });

  it('a share above one is held at one: never more than the line', () => {
    const p = plan([line('charge', 'x', '10.00')], '150', '100');
    expect(p.totalEgp.toFixed(2)).toBe('10.00');
  });
});

describe('the moved cost, summed as goods cost is', () => {
  it('quantity × unit cost exactly, rounded once — not line by line', () => {
    // 0.3333 a line rounds to 0.33 — 0.99 line by line; 0.9999 summed, rounded once, is 1.00.
    expect(
      movedCostEgp([
        { qty: '1', unitCostEgp: '0.3333' },
        { qty: '1', unitCostEgp: '0.3333' },
        { qty: '1', unitCostEgp: '0.3333' },
      ]).toFixed(2),
    ).toBe('1.00');
    expect(movedCostEgp([]).toFixed(2)).toBe('0.00');
  });
});

describe('S20 — a chain: carried-in lines are the taking cycle’s own costs, carried on again', () => {
  it('B (200,000 own + 10,000 moved in; own packaging 2,000; 445.00 from A) moves 21,000 to C: 10% → 244.50', () => {
    const fromA = plan(F2, '10000', '100000');
    const bProjected: CycleCostLine[] = [
      { kind: 'charge', category: 'packaging', amountEgp: '2000.00' },
      ...fromA.lines.map((l) => ({
        kind: 'carriedIn' as const,
        of: l.kind,
        category: l.category,
        cycle: { id: 'a', code: 'CYC-A' },
        amountEgp: l.carriedEgp.toFixed(2),
      })),
    ];
    const gross = grossCostLines(bProjected);
    expect(gross.find((l) => l.category === 'customs')?.kind).toBe('charge');
    const p = plan(gross, '21000', '210000');
    expect(p.totalEgp.toFixed(2)).toBe('244.50');
  });

  it('a carried-in line merges with the taking cycle’s own line of the same kind', () => {
    const gross = grossCostLines([
      { kind: 'charge', category: 'salaries', amountEgp: '1000.00' },
      {
        kind: 'carriedIn',
        of: 'charge',
        category: 'salaries',
        cycle: { id: 'a', code: 'CYC-A' },
        amountEgp: '355.10',
      },
    ]);
    expect(gross).toHaveLength(1);
    expect(gross[0].totalEgp.toFixed(2)).toBe('1355.10');
  });
});

describe('reading the carried rows back (both cycles)', () => {
  const row = (
    kind: string,
    category: string | null,
    carried: string,
    from = 'a',
    to = 'b',
    id = 't1',
  ): CarriedCostRow => ({
    kind,
    category,
    carriedEgp: carried,
    transfer: {
      id,
      fromCycleId: from,
      toCycleId: to,
      fromCycle: { code: `CYC-${from.toUpperCase()}` },
      toCycle: { code: `CYC-${to.toUpperCase()}` },
    },
  });
  const rows = [
    row('charge', 'salaries', '355.10'),
    row('exchange', null, '-60.00'),
    // A second move to the same cycle: one line per kind and category.
    row('charge', 'salaries', '100.00', 'a', 'b', 't2'),
  ];

  it('the giving cycle: "carried to B" lines, negative; its costs fall by the total', () => {
    expect(carriedCostLines(rows, 'a')).toEqual([
      {
        kind: 'carriedOut',
        of: 'charge',
        category: 'salaries',
        cycle: { id: 'b', code: 'CYC-B' },
        amountEgp: '-455.10',
      },
      {
        kind: 'carriedOut',
        of: 'exchange',
        category: null,
        cycle: { id: 'b', code: 'CYC-B' },
        amountEgp: '60.00',
      },
    ]);
    expect(carriedNetEgp(rows, 'a').toFixed(2)).toBe('-395.10');
    expect(carriedInEgp(rows, 'a').toFixed(2)).toBe('0.00');
  });

  it('the taking cycle: "carried from A" lines, positive; the same total, so the two cancel (S26)', () => {
    expect(carriedCostLines(rows, 'b').map((l) => l.amountEgp)).toEqual([
      '455.10',
      '-60.00',
    ]);
    expect(
      carriedNetEgp(rows, 'b').add(carriedNetEgp(rows, 'a')).isZero(),
    ).toBe(true);
    expect(carriedInEgp(rows, 'b').toFixed(2)).toBe('395.10');
  });

  it('a cycle neither gave nor took: nothing', () => {
    expect(carriedCostLines(rows, 'z')).toEqual([]);
    expect(carriedNetEgp(rows, 'z').toFixed(2)).toBe('0.00');
  });
});

describe('S17 — the taking cycle’s cost to fund', () => {
  it('CYC-2026-0003: own 120,000.00 + 13,734.20 moved in + 987.03 carried in = 134,721.23', () => {
    expect(
      toFundEgp({
        landed: '120000.00',
        transferredIn: '13734.20',
        carriedIn: '987.03',
      }).toFund.toFixed(2),
    ).toBe('134721.23');
  });

  it('S2 — nothing carried: as before (133,734.20)', () => {
    expect(
      toFundEgp({
        landed: '120000.00',
        transferredIn: '13734.20',
      }).toFund.toFixed(2),
    ).toBe('133734.20');
  });

  it('S4 — a gain carried in lowers it (decision 2026-12-01)', () => {
    expect(
      toFundEgp({
        landed: '100000',
        transferredIn: '10000',
        carriedIn: '-100',
      }).toFund.toFixed(2),
    ).toBe('109900.00');
  });
});
