// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import { recordContributionChange } from './contribution-ledger';
import {
  OPEN_REMAINDER,
  remainderActivityRefusal,
  type RemainderActivity,
} from './cycle-remainder';

/**
 * What a remainder's rules read (§8, owner 2026-12-01) — the reads behind
 * `cycle-remainder.ts`, written once for Keep the rest open's undo, the
 * parent's Mark paid and reversal, the remainder's settlement and the page.
 */

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);

const REMAINDER_SELECT = {
  id: true,
  code: true,
  kind: true,
  status: true,
  createdAt: true,
  parentCycleId: true,
  remainderTransferId: true,
  fundedBySettlementId: true,
} satisfies Prisma.ImportCycleSelect;

/**
 * Read one remainder, and check the row is what was asked — a cycle of kind
 * REMAINDER matching `is` — so a test's stand-in database that answers
 * loosely (most of them predate remainders and keep no such rows) reads as
 * "none", never as some other cycle.
 */
async function oneRemainder(
  db: Pick<Db, 'importCycle'>,
  where: Prisma.ImportCycleWhereInput,
  is: (
    r: Prisma.ImportCycleGetPayload<{ select: typeof REMAINDER_SELECT }>,
  ) => boolean,
) {
  const table = db.importCycle as Partial<Db['importCycle']> | undefined;
  if (typeof table?.findFirst !== 'function') return null;
  const r = await db.importCycle.findFirst({
    where,
    orderBy: { createdAt: 'desc' },
    select: REMAINDER_SELECT,
  });
  return r && r.kind === 'REMAINDER' && is(r) ? r : null;
}

/** The parent's remainder that is not undone, or null. */
export async function openRemainderOf(
  db: Pick<Db, 'importCycle'>,
  parentId: string,
) {
  return oneRemainder(
    db,
    { parentCycleId: parentId, ...OPEN_REMAINDER },
    (r) => r.parentCycleId === parentId && r.status !== 'CANCELLED',
  );
}

/** The remainder a settlement's payouts funded (§8, spec 8), or null. */
export async function remainderFundedBy(
  db: Pick<Db, 'importCycle'>,
  settlementId: string,
) {
  return oneRemainder(
    db,
    { fundedBySettlementId: settlementId, kind: 'REMAINDER' },
    (r) => r.fundedBySettlementId === settlementId,
  );
}

/**
 * What each participant has put into a cycle by the ledger: its
 * `contribution` rows, in less out (`recordContributionChange`'s rows). On a
 * remainder this is what has arrived of his capital share.
 */
export async function putInByParticipant(
  db: Pick<Db, 'financialTransaction'>,
  participantIds: string[],
): Promise<Map<string, Prisma.Decimal>> {
  const out = new Map<string, Prisma.Decimal>(
    participantIds.map((id) => [id, D(0)]),
  );
  if (participantIds.length === 0) return out;
  const rows = await db.financialTransaction.findMany({
    where: {
      relatedType: 'CYCLE_PARTICIPANT',
      relatedId: { in: participantIds },
    },
    select: { relatedId: true, direction: true, amount: true },
  });
  for (const r of rows) {
    const id = r.relatedId!;
    const signed = r.direction === 'INFLOW' ? D(r.amount) : D(r.amount).neg();
    out.set(id, (out.get(id) ?? D(0)).add(signed));
  }
  return out;
}

/**
 * The first thing that has happened on a remainder since it was kept open, or
 * null (spec 15, 16; decision 2026-12-01). A running cost shared to it is not
 * activity — it is automatic, and undo shares it again.
 *
 * - `settlement`, `draw`, `contribution` (an account movement on it, or
 *   capital beyond what the parent's payout left in): its money moved;
 * - `expense`: any ledger row on it but the move's own pairs and the
 *   capital left in — an expense, other income, samples written off — even
 *   one since reversed;
 * - `sale`: a draw on its goods other than the samples the move brought, or
 *   one of those since bought;
 * - `stock`: its goods moved since — returned, damaged, held, sold and
 *   cancelled — read as more movements than the move wrote.
 */
export async function remainderActivity(
  db: Db,
  r: { id: string; remainderTransferId: string | null },
): Promise<RemainderActivity | null> {
  if (await db.settlement.findFirst({ where: { cycleId: r.id } })) {
    return 'settlement';
  }
  if (await db.profitDraw.findFirst({ where: { cycleId: r.id } })) {
    return 'draw';
  }
  if (await db.partnerAccountMovement.findFirst({ where: { cycleId: r.id } })) {
    return 'contribution';
  }
  const participants = await db.cycleParticipant.findMany({
    where: { cycleId: r.id },
    select: { id: true, leftInEgp: true },
  });
  const putIn = await putInByParticipant(
    db,
    participants.map((p) => p.id),
  );
  if (participants.some((p) => !putIn.get(p.id)!.eq(D(p.leftInEgp)))) {
    return 'contribution';
  }
  const other = await db.financialTransaction.findFirst({
    where: {
      cycleId: r.id,
      NOT: [
        { relatedType: 'STOCK_TRANSFER', relatedId: r.remainderTransferId },
        { relatedType: 'CYCLE_PARTICIPANT' },
      ],
    },
    select: { id: true },
  });
  if (other) return 'expense';

  const lines = r.remainderTransferId
    ? await db.stockTransferLine.findMany({
        where: { transferId: r.remainderTransferId },
        select: { destBatchId: true, sampleAllocationId: true },
      })
    : [];
  const moved = new Set(
    lines.map((l) => l.sampleAllocationId).filter((id): id is string => !!id),
  );
  const draws = await db.saleItemAllocation.findMany({
    where: { inventoryBatch: { cycleId: r.id } },
    select: {
      id: true,
      saleItem: { select: { saleOrder: { select: { status: true } } } },
    },
  });
  if (
    draws.some(
      (d) => !moved.has(d.id) || d.saleItem.saleOrder.status !== 'SAMPLES',
    ) ||
    draws.length !== moved.size
  ) {
    return 'sale';
  }
  // The move wrote one movement per shelf line and two per samples line.
  const expected = lines.reduce(
    (n, l) => n + (l.sampleAllocationId ? 2 : 1),
    0,
  );
  const movements = await db.inventoryMovement.count({
    where: { batch: { cycleId: r.id } },
  });
  const held = await db.inventoryReservation.findFirst({
    where: { batch: { cycleId: r.id } },
    select: { id: true },
  });
  const damaged = await db.stockDamage.findFirst({
    where: { batch: { cycleId: r.id } },
    select: { id: true },
  });
  if (movements !== expected || held || damaged) return 'stock';
  return null;
}

/** `remainderActivity`, refused with its code. */
export async function assertNoRemainderActivity(
  db: Db,
  r: { id: string; code: string; remainderTransferId: string | null },
) {
  const what = await remainderActivity(db, r);
  if (what) throw remainderActivityRefusal(r.code, what);
}

/**
 * Take back what the parent's payout left in the remainder (spec 16; decision
 * 2026-12-01): the settlement that left it is being reversed and nothing has
 * happened on the remainder since. Each participant's capital goes back to
 * "to come from the parent's payout"; the ledger gets the mirror rows through
 * the one contribution writer.
 */
export async function withdrawLeftIn(
  tx: Db,
  r: { id: string; code: string },
  actorId: string,
) {
  const participants = await tx.cycleParticipant.findMany({
    where: { cycleId: r.id },
    select: {
      id: true,
      leftInEgp: true,
      participantType: true,
    },
  });
  const putIn = await putInByParticipant(
    tx,
    participants.map((p) => p.id),
  );
  for (const p of participants) {
    const left = D(p.leftInEgp);
    if (left.gt(0)) {
      const before = putIn.get(p.id)!;
      await recordContributionChange(tx, {
        cycleId: r.id,
        cycleCode: r.code,
        participantId: p.id,
        before,
        after: before.sub(left),
        isInvestor: p.participantType === 'TEMP_INVESTOR',
        actorId,
      });
    }
    if (p.leftInEgp !== null) {
      await tx.cycleParticipant.update({
        where: { id: p.id },
        data: { leftInEgp: null },
      });
    }
  }
  await tx.importCycle.update({
    where: { id: r.id },
    data: { fundedBySettlementId: null },
  });
}
