import { describe, expect, it } from 'vitest';
import { shipmentPosition } from '../../../../api/src/common/shipment-position';
import { planDepartureBackfill } from '../../../../api/src/common/departure-backfill';
import type { Shipment } from '@/components/shipment/shipment-model';
import { LOCATION_PLACES, legLinePlaces, locateGoods, type GoodsBuckets, type LocationBatch, type LocationTransfer } from './goods-location';

/**
 * The where-the-goods-are cards (I3, layout A). Each scenario is built the way
 * the server builds it: the rows a cycle would hold go through the server's own
 * `shipmentPosition`, so these tests read the same figures the page reads, not
 * a hand-written guess at them (CLAUDE.md §4).
 */

const PAD = { poi: 'poi-pad', productId: 'p-pad', productName: 'Brake pad' };
const CHAIN = { poi: 'poi-chain', productId: 'p-chain', productName: 'Chain kit' };

interface Scenario {
  direct?: boolean;
  /** Per order line, how many were ordered. */
  ordered: Array<[typeof PAD, number]>;
  /**
   * Each leg's departure, in sequence order; null = not left. Omit for "no
   * legs yet". A dated leg with no `departures` of its own sent everything
   * that had entered it, as the L8 migration reads a leg dated before L8.
   */
  legs?: Array<string | null>;
  /** L8: departures in parts — on which leg, what left, and when. */
  departures?: Array<{ leg: number; line: typeof PAD; qty: number; day?: string }>;
  deliveries?: Array<{ leg: number; line: typeof PAD; qty: number; id?: string }>;
  losses?: Array<{ leg: number; line: typeof PAD; qty: number }>;
  /** Batches received from the last leg: received, and what is left on the shelf. */
  batches?: Array<{ line: typeof PAD; received: number; remaining: number; damaged?: number; atShops?: number }>;
  /** Batches the position does not see (no source order line — older data). */
  extraBatches?: LocationBatch[];
  /** Transfers out of and into the cycle (§8, L5); batches are `batch-1`, `batch-2`… in order. */
  transfers?: { out: LocationTransfer[]; in: LocationTransfer[] };
}

function scenario(s: Scenario) {
  const { position, legs } = build(s);
  const shipment = {
    lines: position.lines,
    legs: position.legs.map((p) => ({ ...p, departedOn: p.departedOn ?? legs.find((l) => l.id === p.legId)?.departedOn ?? null })),
  } as unknown as Pick<Shipment, 'lines' | 'legs'>;
  const batches: LocationBatch[] = (s.batches ?? []).map((b, i) => ({
    id: `batch-${i + 1}`,
    productId: b.line.productId,
    receivedQty: String(b.received),
    remainingQty: String(b.remaining),
    ...(b.damaged ? { damagedQty: String(b.damaged) } : {}),
    ...(b.atShops ? { atShopsQty: String(b.atShops) } : {}),
  }));
  const extra = s.extraBatches ?? [];
  return locateGoods({
    originType: s.direct ? 'UAE_DIRECT' : 'CHINA',
    shipment,
    batches: [...batches, ...extra],
    transfers: s.transfers,
  });
}

/** The server's position of a scenario — what the next legal move is read from. */
const positionOf = (s: Scenario) => build(s).position;

function build(s: Scenario) {
  const legs = (s.legs ?? []).map((departedOn, i) => ({ id: `leg-${i + 1}`, sequence: i + 1, departedOn }));
  let n = 0;
  const deliveries = (s.deliveries ?? []).map((d) => ({
    id: `d-${++n}`,
    legId: `leg-${d.leg}`,
    arrivedOn: '2026-09-20',
    lines: [{ id: `dl-${n}`, purchaseOrderItemId: d.line.poi, qty: d.qty }],
  }));
  const lines = s.ordered.map(([line, qty]) => ({ id: line.poi, orderedQty: qty, productId: line.productId, productName: line.productName }));
  const explicit = (s.departures ?? []).map((d) => ({
    id: `dep-${++n}`,
    legId: `leg-${d.leg}`,
    departedOn: d.day ?? '2026-09-05',
    lines: [{ purchaseOrderItemId: d.line.poi, qty: d.qty }],
  }));
  const backfilled = planDepartureBackfill({
    legs,
    lines,
    deliveries,
    departures: explicit,
  }).map((d) => ({ id: `dep-${++n}`, ...d }));
  const position = shipmentPosition({
    lines,
    legs,
    departures: [...explicit, ...backfilled],
    deliveries,
    losses: (s.losses ?? []).map((l) => ({ legId: `leg-${l.leg}`, purchaseOrderItemId: l.line.poi, qty: l.qty })),
    batches: (s.batches ?? []).map((b) => ({ sourcePoItemId: b.line.poi, receivedQty: b.received })),
  });
  return { position, legs };
}

const expectPlaces = (actual: GoodsBuckets, expected: Partial<GoodsBuckets>) => {
  const all: GoodsBuckets = { ordered: 0, inChina: 0, toUae: 0, inUae: 0, toEgypt: 0, inEgypt: 0, notCheckedIn: 0, atShops: 0, sold: 0, lost: 0, damaged: 0, moved: 0, ...expected };
  const picked = Object.fromEntries(Object.keys(all).map((k) => [k, actual[k as keyof GoodsBuckets]]));
  expect(picked).toEqual(all);
};

const placesSum = (b: GoodsBuckets) => LOCATION_PLACES.reduce((s, k) => s + Math.round(b[k] * 1000), 0) / 1000;

describe('a China cycle (two legs)', () => {
  it('nothing shipped yet: everything ordered is in China', () => {
    const r = scenario({ ordered: [[PAD, 40], [CHAIN, 10]], legs: [null, null] });
    expect(r.direct).toBe(false);
    expectPlaces(r.totals, { ordered: 50, inChina: 50 });
    expectPlaces(r.products.find((p) => p.productId === 'p-chain')!, { ordered: 10, inChina: 10 });
  });

  it('no legs recorded at all: still in China', () => {
    const r = scenario({ ordered: [[PAD, 40]] });
    expectPlaces(r.totals, { ordered: 40, inChina: 40 });
  });

  it('leg 1 left: on the way to the UAE', () => {
    const r = scenario({ ordered: [[PAD, 40]], legs: ['2026-09-01', null] });
    expectPlaces(r.totals, { ordered: 40, toUae: 40 });
  });

  it('a partial delivery in Dubai: 15 of 40 in the UAE, 25 still on the way there', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01', null],
      deliveries: [{ leg: 1, line: PAD, qty: 15 }],
    });
    expectPlaces(r.totals, { ordered: 40, toUae: 25, inUae: 15 });
  });

  it('leg 2 left with what reached Dubai: on the way to Egypt; partial deliveries on both legs', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01', '2026-09-10'],
      deliveries: [
        { leg: 1, line: PAD, qty: 15 },
        { leg: 1, line: PAD, qty: 10 },
        { leg: 2, line: PAD, qty: 12 },
      ],
    });
    // 40 ordered: 15 still to UAE, 25 reached Dubai and left again, 12 of those reached Egypt.
    expectPlaces(r.totals, { ordered: 40, toUae: 15, toEgypt: 13, inEgypt: 12, notCheckedIn: 12 });
  });

  it('goods waiting to be checked in count as in Egypt, and are named apart', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01', '2026-09-10'],
      deliveries: [{ leg: 1, line: PAD, qty: 40 }, { leg: 2, line: PAD, qty: 30 }],
      batches: [{ line: PAD, received: 22, remaining: 22 }],
    });
    expectPlaces(r.totals, { ordered: 40, toEgypt: 10, inEgypt: 30, notCheckedIn: 8 });
  });

  it('lost goods are their own place, on whichever leg they were lost — including units never found at the count', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01', '2026-09-10'],
      deliveries: [{ leg: 1, line: PAD, qty: 35 }, { leg: 2, line: PAD, qty: 35 }],
      losses: [
        { leg: 1, line: PAD, qty: 5 }, // never reached Dubai
        { leg: 2, line: PAD, qty: 3 }, // delivered to Egypt, not found when counted
      ],
      batches: [{ line: PAD, received: 30, remaining: 30 }],
    });
    expectPlaces(r.totals, { ordered: 40, inEgypt: 32, notCheckedIn: 2, lost: 8 });
  });

  it('sold comes off what is in Egypt, per product', () => {
    const r = scenario({
      ordered: [[PAD, 40], [CHAIN, 10]],
      legs: ['2026-09-01', '2026-09-10'],
      deliveries: [
        { leg: 1, line: PAD, qty: 40 },
        { leg: 1, line: CHAIN, qty: 10 },
        { leg: 2, line: PAD, qty: 40 },
        { leg: 2, line: CHAIN, qty: 10 },
      ],
      batches: [
        { line: PAD, received: 25, remaining: 25 },
        { line: PAD, received: 15, remaining: 3 },
        { line: CHAIN, received: 10, remaining: 10 },
      ],
    });
    expectPlaces(r.products.find((p) => p.productId === 'p-pad')!, { ordered: 40, inEgypt: 28, sold: 12 });
    expectPlaces(r.products.find((p) => p.productId === 'p-chain')!, { ordered: 10, inEgypt: 10 });
    expectPlaces(r.totals, { ordered: 50, inEgypt: 38, sold: 12 });
  });

  it('everything sold: Sold equals Ordered and nothing is anywhere else', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01', '2026-09-10'],
      deliveries: [{ leg: 1, line: PAD, qty: 40 }, { leg: 2, line: PAD, qty: 40 }],
      batches: [{ line: PAD, received: 40, remaining: 0 }],
    });
    expectPlaces(r.totals, { ordered: 40, sold: 40 });
  });

  it('a China cycle whose second leg is not recorded yet keeps what reached Dubai in the UAE', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 15 }],
    });
    expectPlaces(r.totals, { ordered: 40, toUae: 25, inUae: 15 });
  });
});

describe('a UAE-direct cycle (one leg)', () => {
  it('nothing shipped yet: in the UAE; never in China or on the way to the UAE', () => {
    const r = scenario({ direct: true, ordered: [[PAD, 40]], legs: [null] });
    expect(r.direct).toBe(true);
    expectPlaces(r.totals, { ordered: 40, inUae: 40 });
  });

  it('no legs recorded: in the UAE', () => {
    expectPlaces(scenario({ direct: true, ordered: [[PAD, 40]] }).totals, { ordered: 40, inUae: 40 });
  });

  it('left, partly delivered, partly checked in, partly sold, some lost', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 15 }, { leg: 1, line: PAD, qty: 10 }],
      losses: [{ leg: 1, line: PAD, qty: 5 }],
      batches: [{ line: PAD, received: 20, remaining: 14 }],
    });
    expectPlaces(r.totals, { ordered: 40, toEgypt: 10, inEgypt: 19, notCheckedIn: 5, sold: 6, lost: 5 });
  });
});

describe('the places always add up to what was ordered', () => {
  it('nothing ordered: every place is zero', () => {
    const r = scenario({ ordered: [], legs: [null, null] });
    expectPlaces(r.totals, {});
    expect(r.products).toEqual([]);
  });

  it('a stale shelf figure never makes Sold more than was received', () => {
    // Batches reading more sold than the position received (an older batch
    // with no source line): Sold is capped at what was received, the sum holds.
    const r = scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 10 }],
      batches: [{ line: PAD, received: 10, remaining: 4 }],
      extraBatches: [{ productId: 'p-pad', receivedQty: 20, remainingQty: 0 }],
    });
    expectPlaces(r.totals, { ordered: 40, toEgypt: 30, sold: 10 });
  });

  it('no shipment loaded yet: nothing to place', () => {
    const r = locateGoods({ originType: 'CHINA', shipment: undefined, batches: [] });
    expect(r.products).toEqual([]);
    expectPlaces(r.totals, {});
  });

  it('over 2,000 random cycles, built through the server, every product and the total add up exactly', () => {
    // A small deterministic generator, so a failure names a seed that reproduces it.
    let seed = 20261011;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let run = 0; run < 2000; run++) {
      const direct = rnd(3) === 0;
      const legCount = direct ? rnd(2) : rnd(3); // 0..1 or 0..2 legs recorded
      const legs = Array.from({ length: legCount }, () => (rnd(4) === 0 ? null : '2026-09-01'));
      const ordered: Array<[typeof PAD, number]> = [[PAD, 1 + rnd(60)], ...(rnd(2) ? [[CHAIN, 1 + rnd(30)] as [typeof PAD, number]] : [])];
      const deliveries: NonNullable<Scenario['deliveries']> = [];
      const losses: NonNullable<Scenario['losses']> = [];
      const batches: NonNullable<Scenario['batches']> = [];
      for (const [line, qty] of ordered) {
        let entering = qty;
        legs.forEach((departed, i) => {
          if (!departed) return; // nothing arrives from a leg that has not left
          const lost = rnd(3) === 0 ? rnd(entering + 1) : 0;
          const delivered = rnd(entering - lost + 1);
          if (delivered) deliveries.push({ leg: i + 1, line, qty: delivered });
          if (lost) losses.push({ leg: i + 1, line, qty: lost });
          entering = delivered;
          if (i === legs.length - 1 && (direct || i === 1) && delivered) {
            const received = rnd(delivered + 1);
            if (received) {
              const remaining = rnd(received + 1);
              // Some of what left the shelf is out at shops as samples (owner 2026-12-01).
              batches.push({ line, received, remaining, atShops: rnd(received - remaining + 1) });
            }
          }
        });
      }
      // Some of what is left moved to another cycle (L5): off the shelf, and a place of its own.
      const out: LocationTransfer[] = [];
      batches.forEach((b, i) => {
        const moved = b.remaining ? rnd(b.remaining + 1) : 0;
        if (!moved) return;
        b.remaining -= moved;
        out.push(transfer('ACTIVE', [{ sourceBatchId: `batch-${i + 1}`, destBatchId: `elsewhere-${i}`, qty: moved }]));
      });
      const r = scenario({ direct, ordered, legs, deliveries, losses, batches, transfers: { out, in: [] } });
      for (const p of r.products) {
        expect(placesSum(p), `seed run ${run}, ${p.productName}`).toBe(p.ordered);
        for (const k of LOCATION_PLACES) expect(p[k], `run ${run} ${k}`).toBeGreaterThanOrEqual(0);
        expect(p.notCheckedIn).toBeLessThanOrEqual(p.inEgypt);
        if (direct) expect(p.inChina + p.toUae, `run ${run}`).toBe(0);
      }
      expect(placesSum(r.totals), `run ${run}`).toBe(r.totals.ordered);
      expect(r.totals.ordered).toBe(ordered.reduce((s, [, q]) => s + q, 0));
    }
  });
});

describe('L8 — goods leave in parts: waiting at origin is apart from on the way', () => {
  it('China leg 1: 25 of 40 left → 15 still in China, 25 on the way to the UAE', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: [null, null],
      departures: [{ leg: 1, line: PAD, qty: 25 }],
    });
    expectPlaces(r.totals, { ordered: 40, inChina: 15, toUae: 25 });
  });

  it('China leg 2: 30 reached Dubai, 20 left, 12 of those reached Egypt → 10 in China·UAE split as they are', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: [null, null],
      departures: [
        { leg: 1, line: PAD, qty: 40, day: '2026-09-01' },
        { leg: 2, line: PAD, qty: 20, day: '2026-09-22' },
      ],
      deliveries: [
        { leg: 1, line: PAD, qty: 30 },
        { leg: 2, line: PAD, qty: 12 },
      ],
    });
    // 10 still on the way to Dubai; 30 reached it, 10 never left again; 20
    // left, 12 of those reached Egypt.
    expectPlaces(r.totals, { ordered: 40, toUae: 10, inUae: 10, toEgypt: 8, inEgypt: 12, notCheckedIn: 12 });
  });

  it('goods reaching Dubai after leg 2 left stay in the UAE until they leave themselves', () => {
    const r = scenario({
      ordered: [[PAD, 40]],
      legs: [null, null],
      departures: [
        { leg: 1, line: PAD, qty: 40 },
        { leg: 2, line: PAD, qty: 15 },
      ],
      deliveries: [
        { leg: 1, line: PAD, qty: 15 },
        { leg: 1, line: PAD, qty: 25 },
      ],
    });
    expectPlaces(r.totals, { ordered: 40, inUae: 25, toEgypt: 15 });
  });

  it('UAE-direct: 10 of 40 left → 30 in the UAE, 10 on the way to Egypt', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: [null],
      departures: [{ leg: 1, line: PAD, qty: 10 }],
    });
    expectPlaces(r.totals, { ordered: 40, inUae: 30, toEgypt: 10 });
  });

  it('per product: one product left, the other did not', () => {
    const r = scenario({
      ordered: [[PAD, 40], [CHAIN, 10]],
      legs: [null, null],
      departures: [{ leg: 1, line: PAD, qty: 40 }],
    });
    expectPlaces(r.products.find((p) => p.productId === 'p-pad')!, { ordered: 40, toUae: 40 });
    expectPlaces(r.products.find((p) => p.productId === 'p-chain')!, { ordered: 10, inChina: 10 });
  });

  it('a server from before L8 (no atOrigin): a departed leg reads as everything on the way, as it did', () => {
    expect(legLinePlaces({ departedOn: '2026-09-01', status: 'IN_TRANSIT' }, { onTheWay: 40 }, true)).toEqual({
      inChina: 0,
      toUae: 40000, // milli-units
    });
    expect(legLinePlaces({ departedOn: null, status: 'PENDING' }, { onTheWay: 40 }, false)).toEqual({
      inUae: 40000,
      toEgypt: 0,
    });
  });

  it('over 2,000 random cycles made of legal moves — departures in parts included — every place adds up to what was ordered', () => {
    let seed = 20261012;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      // The high bits: an LCG's low bits repeat with a short period.
      return n <= 0 ? 0 : Math.floor((seed / 2147483648) * n);
    };
    for (let run = 0; run < 2000; run++) {
      const direct = rnd(3) === 0;
      const legCount = direct ? 1 : 1 + rnd(2);
      const ordered: Array<[typeof PAD, number]> = [[PAD, 1 + rnd(60)], ...(rnd(2) ? [[CHAIN, 1 + rnd(30)] as [typeof PAD, number]] : [])];
      const s: Scenario = { direct, ordered, legs: Array(legCount).fill(null), departures: [], deliveries: [], losses: [], batches: [] };
      // Each step reads where the goods are through the server, and only
      // makes a move the server would accept from there.
      for (let step = 0; step < 14; step++) {
        const legNo = 1 + rnd(legCount);
        const [line] = ordered[rnd(ordered.length)];
        const pos = positionOf(s);
        const leg = pos.legs.find((l) => l.sequence === legNo)!;
        const l = leg.lines.find((x) => x.purchaseOrderItemId === line.poi)!;
        const move = rnd(4);
        if (move === 0 && l.atOrigin > 0) s.departures!.push({ leg: legNo, line, qty: 1 + rnd(l.atOrigin) });
        else if (move === 1 && l.onTheWay > 0) s.deliveries!.push({ leg: legNo, line, qty: 1 + rnd(l.onTheWay) });
        else if (move === 2 && l.onTheWay + (l.waiting ?? 0) > 0) s.losses!.push({ leg: legNo, line, qty: 1 + rnd(l.onTheWay + (l.waiting ?? 0)) });
        else if (move === 3 && leg.isLast && (l.waiting ?? 0) > 0) {
          const received = 1 + rnd(l.waiting ?? 0);
          s.batches!.push({ line, received, remaining: rnd(received + 1) });
        }
      }
      const r = scenario(s);
      const pos = positionOf(s);
      for (const p of r.products) {
        expect(placesSum(p), `run ${run}, ${p.productName}`).toBe(p.ordered);
        for (const k of LOCATION_PLACES) expect(p[k], `run ${run} ${k}`).toBeGreaterThanOrEqual(0);
        if (direct) expect(p.inChina + p.toUae, `run ${run}`).toBe(0);
        // Each place is the server's own figure for it, not a remainder:
        // China holds exactly what has not left leg 1's origin.
        const poi = ordered.find(([line]) => line.productId === p.productId)![0].poi;
        const line = (seq: number) => pos.legs.find((l) => l.sequence === seq)?.lines.find((x) => x.purchaseOrderItemId === poi);
        if (!direct) {
          expect(p.inChina, `run ${run} inChina`).toBe(line(1)!.atOrigin);
          expect(p.toUae, `run ${run} toUae`).toBe(line(1)!.onTheWay);
        }
        if (legCount === 2 || direct) {
          const last = line(legCount)!;
          expect(p.toEgypt, `run ${run} toEgypt`).toBe(last.onTheWay);
        }
      }
      expect(placesSum(r.totals), `run ${run}`).toBe(r.totals.ordered);
    }
  });
});

function transfer(status: string, lines: LocationTransfer['lines'], from = { id: 'cyc-a', code: 'CYC-A' }, to = { id: 'cyc-b', code: 'CYC-B' }): LocationTransfer {
  return { status, fromCycle: from, toCycle: to, lines };
}

describe('leftovers moved to another cycle at their cost (§8, L5)', () => {
  // A: 40 pads, all delivered and checked in; 10 sold, 30 left.
  const a = (moves: LocationTransfer[]) =>
    scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 40 }],
      batches: [{ line: PAD, received: 40, remaining: 30 - moves.filter((t) => t.status === 'ACTIVE').reduce((s, t) => s + t.lines.reduce((x, l) => x + Number(l.qty), 0), 0) }],
      transfers: { out: moves, in: [] },
    });

  it('on A, a partial move is its own place — Moved to another cycle — and A still adds up to what it ordered', () => {
    const r = a([transfer('ACTIVE', [{ sourceBatchId: 'batch-1', destBatchId: 'b-1', qty: 20 }])]);
    expectPlaces(r.totals, { ordered: 40, sold: 10, moved: 20, inEgypt: 10 });
    expect(placesSum(r.totals)).toBe(40);
    expect(r.fromCycles).toEqual([]);
  });

  it('on A, moving everything leaves nothing in Egypt; a move that was undone counts for nothing', () => {
    const all = a([transfer('ACTIVE', [{ sourceBatchId: 'batch-1', destBatchId: 'b-1', qty: 30 }])]);
    expectPlaces(all.totals, { ordered: 40, sold: 10, moved: 30 });
    const undone = a([transfer('REVERSED', [{ sourceBatchId: 'batch-1', destBatchId: null, qty: 30 }])]);
    expectPlaces(undone.totals, { ordered: 40, sold: 10, inEgypt: 30 });
  });

  it('on B, units moved in are not part of what B ordered: listed apart, From CYC-A, with what is left and what sold', () => {
    const r = scenario({
      direct: true,
      ordered: [[CHAIN, 10]],
      legs: [null],
      // B's own nothing yet; one batch moved in from A, 3 of its 20 sold here.
      extraBatches: [{ id: 'moved-1', productId: PAD.productId, receivedQty: 20, remainingQty: 17, transferredFromBatchId: 'a-batch' }],
      transfers: { out: [], in: [transfer('ACTIVE', [{ sourceBatchId: 'a-batch', destBatchId: 'moved-1', qty: 20 }])] },
    });
    expectPlaces(r.totals, { ordered: 10, inUae: 10 });
    expect(placesSum(r.totals)).toBe(10);
    expect(r.products.map((p) => p.productId)).toEqual([CHAIN.productId]);
    expect(r.fromCycles).toEqual([{ cycleId: 'cyc-a', cycleCode: 'CYC-A', units: 20, onShelf: 17, sold: 3, movedOn: 0, atShops: 0 }]);
  });

  it('on B, a product B also ordered itself: what sold from the moved batch is not B’s own sold', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 10]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 10 }],
      batches: [{ line: PAD, received: 10, remaining: 10 }],
      extraBatches: [{ id: 'moved-1', productId: PAD.productId, receivedQty: 20, remainingQty: 17, transferredFromBatchId: 'a-batch' }],
      transfers: { out: [], in: [transfer('ACTIVE', [{ sourceBatchId: 'a-batch', destBatchId: 'moved-1', qty: 20 }])] },
    });
    expectPlaces(r.totals, { ordered: 10, inEgypt: 10 });
    expect(r.fromCycles[0]).toMatchObject({ units: 20, onShelf: 17, sold: 3 });
  });
});

describe('goods damaged in storage (§3, 2026-11-28)', () => {
  it('TC-DMG-01 damaged units are in Lost, not Sold, and the places still add up to what was ordered', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 100]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 100 }],
      batches: [{ line: PAD, received: 100, remaining: 56, damaged: 4 }],
    });
    expectPlaces(r.totals, { ordered: 100, inEgypt: 56, sold: 40, lost: 4, damaged: 4 });
    expect(placesSum(r.totals)).toBe(100);
  });

  it('TC-DMG-16 an undone damage is not counted: the batch sends no damaged units', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 100]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 100 }],
      batches: [{ line: PAD, received: 100, remaining: 60 }],
    });
    expectPlaces(r.totals, { ordered: 100, inEgypt: 60, sold: 40 });
  });
});

describe('samples are their own place (owner 2026-12-01: "yes show samples as their own stage")', () => {
  // 40 pads delivered and checked in; 15 off the shelf, 3 of them out at shops on open samples orders.
  const withSamples = (atShops: number, extra: Partial<Scenario> = {}) =>
    scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 40 }],
      batches: [{ line: PAD, received: 40, remaining: 25, atShops }],
      ...extra,
    });

  it('units at shops leave Sold and show under At shops; In Egypt is untouched', () => {
    const r = withSamples(3);
    expectPlaces(r.totals, { ordered: 40, inEgypt: 25, atShops: 3, sold: 12 });
    expectPlaces(r.products[0], { ordered: 40, inEgypt: 25, atShops: 3, sold: 12 });
  });

  it('INVARIANT: with samples out the places still add up to what was ordered', () => {
    const r = withSamples(3);
    expect(placesSum(r.totals)).toBe(40);
    expect(placesSum(r.products[0])).toBe(40);
  });

  it('no samples out: everything off the shelf is Sold, as before', () => {
    expectPlaces(withSamples(0).totals, { ordered: 40, inEgypt: 25, sold: 15 });
  });

  it('every unit off the shelf at shops: nothing sold, nothing negative', () => {
    expectPlaces(withSamples(15).totals, { ordered: 40, inEgypt: 25, atShops: 15 });
  });

  it('a server count larger than what left the shelf cannot make Sold negative or invent units', () => {
    const r = withSamples(99);
    expectPlaces(r.totals, { ordered: 40, inEgypt: 25, atShops: 15 });
    expect(placesSum(r.totals)).toBe(40);
  });

  it('a negative count is read as none', () => {
    expectPlaces(withSamples(-5).totals, { ordered: 40, inEgypt: 25, sold: 15 });
  });

  it('with damaged units too: samples come out of Sold, damaged stays Lost', () => {
    const r = scenario({
      direct: true,
      ordered: [[PAD, 40]],
      legs: ['2026-09-01'],
      deliveries: [{ leg: 1, line: PAD, qty: 40 }],
      batches: [{ line: PAD, received: 40, remaining: 25, damaged: 2, atShops: 3 }],
    });
    expectPlaces(r.totals, { ordered: 40, inEgypt: 25, atShops: 3, sold: 10, lost: 2, damaged: 2 });
    expect(placesSum(r.totals)).toBe(40);
  });

  it('samples from a batch moved in from another cycle are not this cycle\'s own', () => {
    const r = withSamples(0, {
      extraBatches: [{ id: 'moved-in', productId: 'p-pad', receivedQty: 10, remainingQty: 5, transferredFromBatchId: 'elsewhere', atShopsQty: 5 }],
    });
    expectPlaces(r.totals, { ordered: 40, inEgypt: 25, sold: 15 });
  });
});
