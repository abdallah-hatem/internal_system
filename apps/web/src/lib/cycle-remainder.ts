/**
 * A cycle's remainder (BUSINESS_LOGIC §8, owner 2026-12-01: "so i move to a
 * smaller section just so I can clear the big cycle") — the shapes the API
 * sends (`apps/api/src/modules/stock-transfers/cycle-remainder.service.ts`).
 *
 * A remainder is a cycle row (`kind: 'REMAINDER'`) under its parent, never
 * listed as a cycle of its own: the parent's page shows it as a second tab,
 * and every picker offers it as "<parent code> · Remainder".
 */

import type { CarriedCostLine, TransferPreview } from './stock-transfer';

/** What a parent's row and page carry of its remainder; null when it has none. */
export interface RemainderTag {
  id: string;
  code: string;
  status: string;
  /** `SETTLED` once its own settlement is paid. */
  state: 'OPEN' | 'SETTLED';
}

/** One participant's share of a remainder's capital, as Keep the rest open's preview answers it. */
export interface RemainderShare {
  participantId: string;
  userId: string | null;
  name: string;
  type: string;
  /** Of the capital, in percent to four places; null when the capital is zero. */
  sharePct: string | null;
  shareEgp: string;
}

/** `POST /cycles/:id/remainder/preview` — nothing written. */
export interface RemainderPreview extends TransferPreview {
  goodsEgp: string;
  carriedEgp: string;
  capitalEgp: string;
  shares: RemainderShare[];
}

/** One participant on a remainder, as its page reads him. */
export interface RemainderParticipant extends RemainderShare {
  /** What the parent's payout left in (once paid); null before. */
  leftInEgp: string | null;
  /** What has arrived of his share, by the ledger. */
  putInEgp: string;
  /** Before the parent is paid: still to come from its payout. */
  toComeEgp: string;
  /** After: what his payout could not cover — still owed into the remainder. */
  owedEgp: string;
}

export type RemainderUndo =
  | { allowed: true }
  | { allowed: false; code: string; params: Record<string, string | number> };

/** `GET /cycles/:parentId/remainder` — `null` when the cycle has none. */
export interface RemainderView {
  id: string;
  code: string;
  status: string;
  createdAt: string;
  /** The day it was kept open — what a record on it may not be dated before. */
  startedOn?: string | null;
  parent: { id: string; code: string; status: string };
  state: 'OPEN' | 'SETTLED';
  settlementStatus: 'DRAFT' | 'APPROVED' | 'PAID' | null;
  movedOn: string | null;
  reason: string | null;
  units: string;
  samplesUnits: string;
  /** Null for an investor who is not on it. */
  goodsEgp: string | null;
  carriedEgp: string | null;
  capitalEgp: string | null;
  carriedCosts: CarriedCostLine[];
  /** Goods kept open ÷ the parent's goods cost, as a ratio. */
  share: string | null;
  /** The parent's payout has put the capital in. */
  funded: boolean;
  participants: RemainderParticipant[];
  undo: RemainderUndo;
}

/** The query a remainder's page reads it under — what its writes invalidate. */
export const remainderKey = (parentId: string) => ['cycle-remainder', parentId];

/** Whether a cycle's settlements hold one in `statuses`. */
export function hasSettlement(settlements: { status: string }[] | undefined, statuses: readonly string[]): boolean {
  return (settlements ?? []).some((s) => statuses.includes(s.status));
}

/**
 * Whether "Keep the rest open" belongs on a cycle (spec 4, 14): a main cycle,
 * selling, with no remainder open and no approved or paid settlement — the
 * server's own gate (`remainderCreateRefusal`); it has the last word.
 */
export function canKeepOpen(cycle: {
  status?: string;
  kind?: string | null;
  remainder?: RemainderTag | null;
  settlements?: { status: string }[];
}): boolean {
  return (
    cycle.status === 'SELLING' &&
    (cycle.kind ?? 'MAIN') !== 'REMAINDER' &&
    !cycle.remainder &&
    !hasSettlement(cycle.settlements, ['APPROVED', 'PAID'])
  );
}
