import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import {
  leftInFromPayout,
  remainderCapitalEgp,
  remainderCapitalShares,
  remainderCode,
  remainderCreateRefusal,
  remainderDateRefusal,
  remainderTag,
  stillOwedIntoRemainder,
} from './cycle-remainder';
import { planCarriedCosts, type GrossCostLine } from './carried-costs';
import { buildPayoutBreakdown } from './payout-breakdown';
import { fundingLockOf } from './funding-lock';
import {
  planTransferLines,
  sourceRefusal,
  targetRefusal,
} from './stock-transfers';
import {
  distributeCycleProfit,
  type ParticipantInput,
} from '../modules/settlements/settlement-math';

/**
 * A cycle's remainder (BUSINESS_LOGIC §8, owner 2026-12-01): the arithmetic
 * and the refusals, pure, on the blind scenarios' fixture F1 — CYC-2026-0001
 * at the split (remainder-scenarios.md; decisions of 2026-12-01). Every
 * figure below is the scenario's, worked out in Python Decimal, half away
 * from zero, the last line taking the residual.
 *
 * The database half (the move, Mark paid, reversal, undo, settling the
 * remainder) is `modules/stock-transfers/cycle-remainder.db.spec.ts`.
 */

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const fixed = (v: Prisma.Decimal) => v.toFixed(2);

/** F1's participants, as the parent's split reads them. */
const ABDALLAH = 'p-abdallah';
const SHADY = 'p-shady';
const FARES = 'p-fares';
const ERAIBY = 'p-eraiby';
const OSAMA = 'p-osama';
const exitedAt = (gross: string) => ({
  grossProfit: D(gross),
  investorFee: D(0),
  netProfit: D(gross),
  sharePct: D('13.6701'),
});
const F1: ParticipantInput[] = [
  {
    id: ABDALLAH,
    type: 'CORE_PARTNER',
    contribution: D('55000.00'),
    customProfitPct: null,
    investorFeePct: null,
  },
  {
    id: SHADY,
    type: 'CORE_PARTNER',
    contribution: D('45584.50'),
    customProfitPct: null,
    investorFeePct: null,
  },
  {
    id: FARES,
    type: 'CORE_PARTNER',
    contribution: D('45584.49'),
    customProfitPct: null,
    investorFeePct: null,
  },
  {
    id: ERAIBY,
    type: 'TEMP_INVESTOR',
    contribution: D('27500.00'),
    customProfitPct: null,
    investorFeePct: null,
    exited: exitedAt('4707.15'),
  },
  {
    id: OSAMA,
    type: 'TEMP_INVESTOR',
    contribution: D('27500.00'),
    customProfitPct: null,
    investorFeePct: null,
    exited: exitedAt('4707.15'),
  },
];

/** F1's cost lines on the parent, and its goods cost. */
const GOODS = '193382.30';
const LINES: GrossCostLine[] = [
  { kind: 'charge', category: 'salaries', totalEgp: D('5000.00') },
  { kind: 'charge', category: 'fuel', totalEgp: D('2650.00') },
  { kind: 'charge', category: 'other', totalEgp: D('835.70') },
  { kind: 'loss', category: 'damaged_in_storage', totalEgp: D('1624.17') },
  { kind: 'exchange', category: null, totalEgp: D('3787.84') },
];
/** 20 units on the shelf (13,734.20) and 4 at shops (3,170.67). */
const MOVED = '16904.87';

const codeOf = (e: HttpException | null) =>
  e ? (e.getResponse() as { code: string }).code : null;

describe('a remainder kept open on CYC-2026-0001 (F1)', () => {
  it('S1 — keeps 16,904.87 of goods and carries 1,214.88: capital 18,119.75', () => {
    const carry = planCarriedCosts({
      lines: LINES,
      movedEgp: MOVED,
      goodsCostEgp: GOODS,
      cycleCode: 'CYC-2026-0001',
    });
    expect(carry.lines.map((l) => fixed(l.carriedEgp))).toEqual([
      '437.08',
      '231.65',
      '73.05',
      '141.98',
      '331.12',
    ]);
    expect(fixed(carry.totalEgp)).toBe('1214.88');
    expect(fixed(D(MOVED).add(carry.totalEgp))).toBe('18119.75');
  });

  it('S1/S5 — each partner still on takes his parent share of the capital; exited investors none (OPEN-1: 6,818.04 / 5,650.85 / 5,650.86)', () => {
    const shares = remainderCapitalShares(F1, '18119.75');
    expect(shares.map((s) => [s.participantId, fixed(s.shareEgp)])).toEqual([
      [ABDALLAH, '6818.04'],
      [SHADY, '5650.85'],
      [FARES, '5650.86'],
    ]);
    expect(fixed(shares.reduce((t, s) => t.add(s.shareEgp), D(0)))).toBe(
      '18119.75',
    );
  });

  it('rounding — goods of 16,904.8679 and 1,214.88 carried: capital 18,119.75, shares 6,818.04 / 5,650.85 / 5,650.86 adding up to it (not 18,119.74)', () => {
    // 10 × 1,000.1234 + 3 × 2,301.2113 = 16,904.8679 exactly.
    const capital = remainderCapitalEgp(
      [
        { qty: '10', unitCostEgp: '1000.1234' },
        { qty: '3', unitCostEgp: '2301.2113' },
      ],
      '1214.88',
    );
    expect(capital.toFixed(4)).toBe('18119.7500');
    // The split is handed the figure as found, unrounded: 18,119.7479.
    for (const given of [capital, '18119.7479']) {
      const shares = remainderCapitalShares(F1, given);
      expect(shares.map((s) => fixed(s.shareEgp))).toEqual([
        '6818.04',
        '5650.85',
        '5650.86',
      ]);
      expect(fixed(shares.reduce((t, s) => t.add(s.shareEgp), D(0)))).toBe(
        '18119.75',
      );
    }
  });

  it('S4 — carry switch off: capital 16,904.87, shares 6,360.91 / 5,271.98 / 5,271.98', () => {
    expect(
      remainderCapitalShares(F1, MOVED).map((s) => fixed(s.shareEgp)),
    ).toEqual(['6360.91', '5271.98', '5271.98']);
  });

  it('S5 — split by the shares as contributions reproduces the parent split, no SPLIT_NOT_100 (decision 2)', () => {
    const r: ParticipantInput[] = remainderCapitalShares(F1, '18119.75').map(
      (s) => ({
        id: s.participantId,
        type: 'CORE_PARTNER',
        contribution: s.shareEgp,
        customProfitPct: null,
        investorFeePct: null,
      }),
    );
    // S18: R's profit 3,680.25.
    const won = distributeCycleProfit(r, D('3680.25'));
    expect(won.lines.map((l) => fixed(l.grossProfit))).toEqual([
      '1384.79',
      '1147.73',
      '1147.73',
    ]);
    expect(won.lines.map((l) => fixed(l.payout))).toEqual([
      '8202.83',
      '6798.58',
      '6798.59',
    ]);
    // S21: a loss of 5,419.75.
    const lost = distributeCycleProfit(r, D('-5419.75'));
    expect(lost.lines.map((l) => fixed(l.grossProfit))).toEqual([
      '-2039.33',
      '-1690.21',
      '-1690.21',
    ]);
    expect(lost.lines.map((l) => fixed(l.payout))).toEqual([
      '4778.71',
      '3960.64',
      '3960.65',
    ]);
  });

  it('S7/S11/S32 — parent profit 33,188.91: the three get 8,945.83 / 7,414.39 / 7,414.39, the exited stay frozen, cash out 151,823.85', () => {
    const parent = distributeCycleProfit(F1, D('33188.91'));
    const byId = new Map(parent.lines.map((l) => [l.participantId, l]));
    expect(fixed(byId.get(ABDALLAH)!.grossProfit)).toBe('8945.83');
    expect(fixed(byId.get(SHADY)!.grossProfit)).toBe('7414.39');
    expect(fixed(byId.get(FARES)!.grossProfit)).toBe('7414.39');
    expect(fixed(byId.get(ERAIBY)!.grossProfit)).toBe('4707.15');
    expect(fixed(byId.get(OSAMA)!.grossProfit)).toBe('4707.15');

    const shares = new Map(
      remainderCapitalShares(F1, '18119.75').map((s) => [
        s.participantId,
        s.shareEgp,
      ]),
    );
    const handed = [ABDALLAH, SHADY, FARES].map((id) => {
      const payout = byId.get(id)!.payout;
      return payout.sub(leftInFromPayout(payout, shares.get(id)!));
    });
    expect(handed.map(fixed)).toEqual(['57127.79', '47348.04', '47348.02']);
    expect(fixed(handed.reduce((t, v) => t.add(v), D(0)))).toBe('151823.85');
    // S11: handed + exits + left in = all capital + the parent profit.
    expect(fixed(D('151823.85').add('64414.30').add('18119.75'))).toBe(
      fixed(D('146168.99').add('55000.00').add('33188.91')),
    );
  });
});

describe('S10 — a payout smaller than the capital share', () => {
  it('leaves what it can and the rest stays owed', () => {
    const left = leftInFromPayout('2998.88', '5650.86');
    expect(fixed(left)).toBe('2998.88');
    expect(fixed(stillOwedIntoRemainder('5650.86', left))).toBe('2651.98');
  });
  it('edge: a payout of exactly the share leaves it all, owes nothing', () => {
    expect(fixed(leftInFromPayout('5650.86', '5650.86'))).toBe('5650.86');
    expect(fixed(stillOwedIntoRemainder('5650.86', '5650.86'))).toBe('0.00');
  });
  it('edge: a payout of nothing or less leaves nothing, never a negative', () => {
    expect(fixed(leftInFromPayout('0', '5650.86'))).toBe('0.00');
    expect(fixed(leftInFromPayout('-300', '5650.86'))).toBe('0.00');
    expect(fixed(stillOwedIntoRemainder('5650.86', '0'))).toBe('5650.86');
  });
  it('more put in than the share never reads as a negative owed', () => {
    expect(fixed(stillOwedIntoRemainder('100', '150'))).toBe('0.00');
  });
});

describe('S26 — creation refusals, in order', () => {
  const parent = { code: 'CYC-2026-0001', status: 'SELLING', kind: 'MAIN' };
  const ask = (over: Partial<Parameters<typeof remainderCreateRefusal>[0]>) =>
    (
      remainderCreateRefusal({
        parent,
        settlements: [],
        openRemainders: 0,
        ...over,
      })?.getResponse() as { code: string } | undefined
    )?.code ?? null;

  it('a selling parent with a draft only is allowed', () => {
    expect(
      ask({ settlements: [{ status: 'DRAFT' }, { status: 'REVERSED' }] }),
    ).toBeNull();
  });
  it('approved or paid → REMAINDER_PARENT_LOCKED', () => {
    expect(ask({ settlements: [{ status: 'APPROVED' }] })).toBe(
      'REMAINDER_PARENT_LOCKED',
    );
    expect(
      ask({
        parent: { ...parent, status: 'CLOSED' },
        settlements: [{ status: 'PAID' }],
      }),
    ).toBe('REMAINDER_PARENT_LOCKED');
  });
  it.each([
    'PREPARING',
    'IN_TRANSIT',
    'ARRIVED_EGYPT',
    'CANCELLED',
    'SETTLEMENT',
  ])('a parent %s → REMAINDER_PARENT_NOT_SELLING', (status) => {
    expect(ask({ parent: { ...parent, status } })).toBe(
      'REMAINDER_PARENT_NOT_SELLING',
    );
  });
  it('one already open → REMAINDER_ALREADY_OPEN', () => {
    expect(ask({ openRemainders: 1 })).toBe('REMAINDER_ALREADY_OPEN');
  });
  it('a remainder of a remainder → REMAINDER_OF_REMAINDER (OPEN-6)', () => {
    expect(ask({ parent: { ...parent, kind: 'REMAINDER' } })).toBe(
      'REMAINDER_OF_REMAINDER',
    );
  });
});

describe('the remainder in the transfer rules (decision 6)', () => {
  it('moving goods out of a remainder → REMAINDER_NO_MOVE_OUT', () => {
    expect(
      codeOf(
        sourceRefusal(
          {
            id: 'r',
            code: 'CYC-2026-0001 · R',
            status: 'SELLING',
            kind: 'REMAINDER',
          },
          { paid: false },
        ),
      ),
    ).toBe('REMAINDER_NO_MOVE_OUT');
  });
  it('S16/S27 — Move leftovers into an open remainder → TRANSFER_TARGET_REMAINDER', () => {
    expect(
      codeOf(
        targetRefusal(
          { id: 'p', code: 'CYC-2026-0001' },
          {
            id: 'r',
            code: 'CYC-2026-0001 · R',
            status: 'SELLING',
            kind: 'REMAINDER',
          },
        ),
      ),
    ).toBe('TRANSFER_TARGET_REMAINDER');
  });
  it('a main cycle is unchanged', () => {
    expect(
      sourceRefusal({ id: 'a', code: 'A', status: 'SELLING' }, { paid: false }),
    ).toBeNull();
    expect(
      targetRefusal(
        { id: 'a', code: 'A' },
        { id: 'b', code: 'B', status: 'SELLING', kind: 'MAIN' },
      ),
    ).toBeNull();
  });
});

describe('S38 — the movable count (spec 18)', () => {
  const batch = (held: string, heldFor: string[] = []) => ({
    id: 'b1',
    productId: 'green',
    productName: 'Universal motorcycle screws 177 pcs — Green',
    saleableQty: D(1),
    heldQty: D(held),
    heldFor,
    landedUnitCostEgp: D('677.78'),
    createdAt: new Date('2026-09-09T09:00:00Z'),
  });
  it('one on the shelf, none held: asking for one is accepted', () => {
    const lines = planTransferLines(
      [batch('0')],
      [{ productId: 'green', qty: 1 }],
    );
    expect(lines.map((l) => [l.qty.toFixed(3), fixed(l.costEgp)])).toEqual([
      ['1.000', '677.78'],
    ]);
  });
  it('one held for a shop: refused naming the hold and the shop, never a bare "Only 0"', () => {
    let body: { code: string; params: Record<string, string> } | undefined;
    try {
      planTransferLines(
        [batch('1', ['Koshary Motors'])],
        [{ productId: 'green', qty: 1 }],
      );
    } catch (e) {
      body = (e as HttpException).getResponse() as typeof body;
    }
    expect(body?.code).toBe('TRANSFER_UNITS_HELD');
    expect(body?.params).toMatchObject({
      available: '0',
      held: '1',
      shops: 'Koshary Motors',
    });
  });
});

describe('REMAINDER_DATE_BEFORE (decision 9)', () => {
  const r = {
    kind: 'REMAINDER',
    code: 'CYC-2026-0001 · R',
    // Kept open 2026-12-01: its startedOn, the day the page shows.
    startedOn: new Date('2026-12-01T00:00:00Z'),
  };
  it('S37 — an expense on R dated 2026-11-30 is refused; the day itself and after are fine', () => {
    expect(
      (remainderDateRefusal(r, '2026-11-30')?.getResponse() as { code: string })
        .code,
    ).toBe('REMAINDER_DATE_BEFORE');
    expect(remainderDateRefusal(r, '2026-12-01')).toBeNull();
    expect(remainderDateRefusal(r, '2026-12-05')).toBeNull();
  });
  it('a main cycle is never refused for its date here', () => {
    expect(
      remainderDateRefusal({ ...r, kind: 'MAIN' }, '2020-01-01'),
    ).toBeNull();
  });
  it('one field for the page and the guard: a remainder with no startedOn is not refused here', () => {
    expect(
      remainderDateRefusal({ ...r, startedOn: null }, '2020-01-01'),
    ).toBeNull();
  });
});

describe('S6/S31 — names and tags', () => {
  it('its code is the parent code plus " · R"', () => {
    expect(remainderCode('CYC-2026-0001')).toBe('CYC-2026-0001 · R');
  });
  it('Remainder open, then Remainder settled once its settlement is paid (decision 8)', () => {
    const r = { id: 'r', code: 'CYC-2026-0001 · R', status: 'SELLING' };
    expect(remainderTag({ ...r, settlements: [] }).state).toBe('OPEN');
    expect(
      remainderTag({ ...r, settlements: [{ status: 'REVERSED' }] }).state,
    ).toBe('OPEN');
    expect(
      remainderTag({ ...r, settlements: [{ status: 'PAID' }] }).state,
    ).toBe('SETTLED');
  });
  it('its funding is locked as a remainder; an agreed settlement still says so first', () => {
    expect(fundingLockOf('SELLING', [], 'REMAINDER')).toBe('REMAINDER');
    expect(
      fundingLockOf('SELLING', [{ status: 'APPROVED' }], 'REMAINDER'),
    ).toBe('SETTLEMENT_APPROVED');
    expect(fundingLockOf('SELLING', [])).toBeNull();
  });
});

describe('S2/S7/S9/S10 — the parent payout explains the left-in line', () => {
  const settlement = (status: string) => ({
    status,
    revenueEgp: D(0),
    cogsEgp: D(0),
    expensesEgp: D(0),
    grossProfitEgp: D('8945.83'),
    costBreakdown: null,
  });
  const lines = [
    {
      participantId: ABDALLAH,
      component: 'CAPITAL_RETURN',
      amount: '55000.00',
      participant: { participantType: 'CORE_PARTNER' },
    },
    {
      participantId: ABDALLAH,
      component: 'PROFIT_SHARE',
      amount: '8945.83',
      participant: { participantType: 'CORE_PARTNER' },
    },
  ];
  const build = (
    status: string,
    leftIn: Prisma.Decimal | null,
    toCome = '6818.04',
  ) =>
    buildPayoutBreakdown({
      settlement: settlement(status),
      lines,
      runningCosts: new Map(),
      leftoversMovedEgp: D(MOVED),
      remainder: {
        code: 'CYC-2026-0001 · R',
        seats: new Map([
          [ABDALLAH, { toComeEgp: D(toCome), leftInEgp: leftIn }],
        ]),
      },
    });

  it('S9 — draft and approved: "If paid today" −6,818.04, handed 57,127.79', () => {
    for (const status of ['DRAFT', 'APPROVED']) {
      const p = build(status, null).participants[0];
      expect(p.leftInRemainderStatus).toBe('projected');
      expect(p.leftInRemainderEgp).toBe('-6818.04');
      expect(p.paidEgp).toBe('63945.83');
      expect(p.handedEgp).toBe('57127.79');
      expect(p.stillOwedIntoRemainderEgp).toBe('0.00');
    }
  });
  it('S7 — paid: the stored left-in, the remainder named', () => {
    const b = build('PAID', D('6818.04'), '0');
    expect(b.remainderCode).toBe('CYC-2026-0001 · R');
    expect(b.participants[0].leftInRemainderStatus).toBe('left');
    expect(b.participants[0].handedEgp).toBe('57127.79');
  });
  it('S10 — paid short: left 2,998.88 and 2,651.98 still owed', () => {
    const b = buildPayoutBreakdown({
      settlement: { ...settlement('PAID'), grossProfitEgp: D('2998.88') },
      lines: [
        {
          participantId: FARES,
          component: 'PROFIT_SHARE',
          amount: '2998.88',
          participant: { participantType: 'CORE_PARTNER' },
        },
      ],
      runningCosts: new Map(),
      leftoversMovedEgp: D(0),
      remainder: {
        code: 'CYC-2026-0001 · R',
        seats: new Map([
          [FARES, { toComeEgp: D('2651.98'), leftInEgp: D('2998.88') }],
        ]),
      },
    });
    const p = b.participants[0];
    expect(p.leftInRemainderEgp).toBe('-2998.88');
    expect(p.handedEgp).toBe('0.00');
    expect(p.stillOwedIntoRemainderEgp).toBe('2651.98');
  });
  it('no remainder: nothing changes', () => {
    const b = buildPayoutBreakdown({
      settlement: settlement('DRAFT'),
      lines,
      runningCosts: new Map(),
      leftoversMovedEgp: D(0),
    });
    expect(b.remainderCode).toBeNull();
    expect(b.participants[0].leftInRemainderStatus).toBe('none');
    expect(b.participants[0].handedEgp).toBe(b.participants[0].paidEgp);
  });
  it('the remainder settlement: a share never put in comes off his payout', () => {
    const b = buildPayoutBreakdown({
      settlement: { ...settlement('DRAFT'), grossProfitEgp: D('1147.73') },
      lines: [
        {
          participantId: FARES,
          component: 'CAPITAL_RETURN',
          amount: '5650.86',
          participant: { participantType: 'CORE_PARTNER' },
        },
        {
          participantId: FARES,
          component: 'PROFIT_SHARE',
          amount: '1147.73',
          participant: { participantType: 'CORE_PARTNER' },
        },
        {
          participantId: FARES,
          component: 'REMAINDER_OWED',
          amount: '-2651.98',
          participant: { participantType: 'CORE_PARTNER' },
        },
      ],
      runningCosts: new Map(),
      leftoversMovedEgp: D(0),
    });
    expect(b.participants[0].remainderOwedEgp).toBe('-2651.98');
    expect(b.participants[0].paidEgp).toBe('4146.61');
  });
});
