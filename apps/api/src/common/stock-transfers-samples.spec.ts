import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import {
  planSampleTransferLines,
  undoRefusal,
  type SampleDrawForMove,
} from './stock-transfers';

/**
 * Units out at shops moved with the leftovers (§8, owner 2026-12-01: "i want
 * to move the samples as well to cycle 3"), and the undo's gates for them and
 * for a carry — the pure rules. The database side is
 * modules/stock-transfers/transfer-carried-costs.db.spec.ts.
 */

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const draw = (over: Partial<SampleDrawForMove>): SampleDrawForMove => ({
  allocationId: 'a1',
  orderId: 'so-1',
  shop: 'Moto Center',
  productId: 'p-helmet',
  productName: 'Helmet',
  batchId: 'b-old',
  qty: '3',
  landedUnitCostEgp: '792.6675',
  batchCreatedAt: new Date('2026-09-01T00:00:00Z'),
  ...over,
});
function code(fn: () => unknown) {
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

describe('planning units out at shops', () => {
  const draws = [
    draw({}),
    draw({
      allocationId: 'a2',
      batchId: 'b-new',
      qty: '1',
      batchCreatedAt: new Date('2026-10-01T00:00:00Z'),
    }),
    // Another shop's order for the same product.
    draw({ allocationId: 'a3', orderId: 'so-2', shop: 'Other', qty: '5' }),
  ];

  it('4 at Moto Center: both draws, oldest batch first, each at its batch’s landed cost (3,170.67)', () => {
    const lines = planSampleTransferLines(draws, [
      { orderId: 'so-1', productId: 'p-helmet', qty: 4 },
    ]);
    expect(
      lines.map((l) => [
        l.allocationId,
        l.qty.toFixed(3),
        l.costEgp.toFixed(2),
      ]),
    ).toEqual([
      ['a1', '3.000', '2378.00'],
      ['a2', '1.000', '792.67'],
    ]);
    expect(lines.reduce((s, l) => s.add(l.costEgp), D(0)).toFixed(2)).toBe(
      '3170.67',
    );
  });

  it('part of a draw: the line says so (drawQty above qty) — the move cuts the draw', () => {
    const [l] = planSampleTransferLines(draws, [
      { orderId: 'so-1', productId: 'p-helmet', qty: 2 },
    ]);
    expect(l.qty.toFixed(3)).toBe('2.000');
    expect(l.drawQty.toFixed(3)).toBe('3.000');
  });

  it('only that shop’s order: another shop’s samples are not taken', () => {
    const lines = planSampleTransferLines(draws, [
      { orderId: 'so-2', productId: 'p-helmet', qty: 5 },
    ]);
    expect(lines.map((l) => l.allocationId)).toEqual(['a3']);
  });

  it('more than the shop holds: TRANSFER_MORE_THAN_AT_SHOP', () => {
    expect(
      code(() =>
        planSampleTransferLines(draws, [
          { orderId: 'so-1', productId: 'p-helmet', qty: 5 },
        ]),
      ),
    ).toBe('TRANSFER_MORE_THAN_AT_SHOP');
  });

  it('zero, negative or not a number: TRANSFER_QTY_NOT_POSITIVE', () => {
    for (const qty of [0, -1, 'abc']) {
      expect(
        code(() =>
          planSampleTransferLines(draws, [
            { orderId: 'so-1', productId: 'p-helmet', qty },
          ]),
        ),
      ).toBe('TRANSFER_QTY_NOT_POSITIVE');
    }
  });

  it('the same order and product twice: TRANSFER_DUPLICATE_PRODUCT', () => {
    expect(
      code(() =>
        planSampleTransferLines(draws, [
          { orderId: 'so-1', productId: 'p-helmet', qty: 1 },
          { orderId: 'so-1', productId: 'p-helmet', qty: 1 },
        ]),
      ),
    ).toBe('TRANSFER_DUPLICATE_PRODUCT');
  });

  it('an order or product the cycle has none of at shops: refused as more than there is', () => {
    expect(
      code(() =>
        planSampleTransferLines(draws, [
          { orderId: 'so-9', productId: 'p-helmet', qty: 1 },
        ]),
      ),
    ).toBe('TRANSFER_MORE_THAN_AT_SHOP');
  });
});

describe('undo: samples lines and a carry', () => {
  const cycle = (code: string, status = 'SELLING') => ({
    id: code,
    code,
    status,
  });
  const dest = {
    remainingQty: 0,
    saleableQty: 0,
    reservedQty: 0,
    allocations: 1,
    reservations: 0,
    returns: 0,
    movedOn: 0,
    damages: 0,
  };
  const input = (
    sample: { onMovedBatch: boolean; qty: string; orderStatus: string } | null,
    over: Record<string, unknown> = {},
  ) => ({
    status: 'ACTIVE',
    from: cycle('CYC-1'),
    fromPaid: false,
    to: cycle('CYC-3', 'PREPARING'),
    lines: [
      {
        productName: 'Helmet',
        qty: '4',
        dest,
        sample: { shop: 'Moto Center', draw: sample },
      },
    ],
    ...over,
  });

  it('still at the shop, unchanged: allowed', () => {
    expect(
      undoRefusal(
        input({ onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' }),
      ),
    ).toBeNull();
  });

  it('the shop bought them ("They’re buying"): TRANSFER_UNDO_SAMPLES_CHANGED', () => {
    const r = undoRefusal(
      input({ onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES_BOUGHT' }),
    );
    expect((r!.getResponse() as { code: string }).code).toBe(
      'TRANSFER_UNDO_SAMPLES_CHANGED',
    );
  });

  it('one bought out of four (the draw cut to 3), or the draw gone: refused', () => {
    for (const d of [
      { onMovedBatch: true, qty: '3', orderStatus: 'SAMPLES' },
      null,
    ]) {
      const r = undoRefusal(input(d));
      expect((r!.getResponse() as { code: string }).code).toBe(
        'TRANSFER_UNDO_SAMPLES_CHANGED',
      );
    }
  });

  it('some came back to the moved batch’s shelf: refused', () => {
    const r = undoRefusal({
      ...input({ onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' }),
      lines: [
        {
          productName: 'Helmet',
          qty: '4',
          dest: { ...dest, remainingQty: 1, saleableQty: 1 },
          sample: {
            shop: 'Moto Center',
            draw: { onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' },
          },
        },
      ],
    });
    expect((r!.getResponse() as { code: string }).code).toBe(
      'TRANSFER_UNDO_SAMPLES_CHANGED',
    );
  });

  it('S15 — the existing gates still hold for a carrying move: a moved unit sold on B refuses (TRANSFER_UNITS_SOLD)', () => {
    const r = undoRefusal({
      status: 'ACTIVE',
      from: cycle('CYC-1'),
      fromPaid: false,
      to: cycle('CYC-3', 'SELLING'),
      carryLocked: false,
      lines: [
        {
          productName: 'Pad',
          qty: '10',
          dest: { ...dest, remainingQty: 9, saleableQty: 9, allocations: 1 },
        },
      ],
    });
    expect((r!.getResponse() as { code: string }).code).toBe(
      'TRANSFER_UNITS_SOLD',
    );
  });

  it('chain — B has since carried its costs on to C: TRANSFER_UNDO_CARRIED_ON, naming C', () => {
    const r = undoRefusal(
      input(
        { onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' },
        { carriedOnTo: 'CYC-4' },
      ),
    );
    expect(r!.getResponse()).toMatchObject({
      code: 'TRANSFER_UNDO_CARRIED_ON',
      params: { cycle: 'CYC-3', onTo: 'CYC-4' },
    });
  });

  it('S15 — A paid out: refused as before, carry or not (TRANSFER_SOURCE_PAID)', () => {
    const r = undoRefusal(
      input(
        { onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' },
        { fromPaid: true },
      ),
    );
    expect((r!.getResponse() as { code: string }).code).toBe(
      'TRANSFER_SOURCE_PAID',
    );
  });

  it('S22 — a carrying move whose giving cycle’s settlement is approved: TRANSFER_CARRY_LOCKED', () => {
    const r = undoRefusal(
      input(
        { onMovedBatch: true, qty: '4', orderStatus: 'SAMPLES' },
        { carryLocked: true },
      ),
    );
    expect((r!.getResponse() as { code: string }).code).toBe(
      'TRANSFER_CARRY_LOCKED',
    );
  });
});
