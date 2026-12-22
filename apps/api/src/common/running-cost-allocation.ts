// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { badRequest } from './api-error';

/**
 * Running costs once shared to cycles (BUSINESS_LOGIC §8) — history only.
 *
 * Between 2026-11-08 and 2026-12-22 an expense with no cycle was split over
 * the cycles running on its day (`running_cost_allocations`), inside their
 * profit. Since 2026-12-22 (owner: "expenses un assigned to cycles should be
 * taken from business money like from the 4 partners shares … not recorded
 * against all cycles") it is the core partners' again and never enters a
 * cycle's figures (`running-costs.ts`). Nothing writes a part any more.
 *
 * What is stored splits in two:
 *
 * - a part on a cycle **being settled, settled or closed** is history: that
 *   settlement took it, its participants bore it, so it still reads as it did
 *   and the partners are never charged for it;
 * - a part on any other cycle never reached a settlement. It counts for
 *   nothing from the first read, and its money is the partners'. The row goes
 *   before its cycle can be settled (`dropOpenCycleParts`), or it would turn
 *   into history the settlement never took: in the cycle and on the partners.
 *
 * One definition of which is which (`SETTLED_CYCLE`), read by every reader
 * (rule 11): the settlement and its cost breakdown, Analytics' cycle
 * profitability, and what the partners still owe.
 */

const ZERO = new Prisma.Decimal(0);

type Db = Prisma.TransactionClient;

/**
 * A cycle whose settlement has taken its costs: approved or paid, or the
 * cycle itself in Settlement or Closed. A cancelled cycle is not one — no
 * settlement ever takes a cost off anybody there.
 */
const SETTLED_CYCLE = {
  OR: [
    { status: { in: ['SETTLEMENT', 'CLOSED'] } },
    { settlements: { some: { status: { in: ['APPROVED', 'PAID'] } } } },
  ],
} satisfies Prisma.ImportCycleWhereInput;

/** The stored parts that still count: those a settlement took. */
export const SETTLED_PART = {
  cycle: SETTLED_CYCLE,
} satisfies Prisma.RunningCostAllocationWhereInput;

/**
 * Each cycle's part of the running costs, by category, where its settlement
 * took one. Nothing for a cycle not being settled, whatever is stored.
 */
export async function sharedRunningCosts(
  db: Pick<Db, 'runningCostAllocation'>,
  cycleIds: string[],
): Promise<
  Map<
    string,
    { totalEgp: Prisma.Decimal; byCategory: Map<string, Prisma.Decimal> }
  >
> {
  const out = new Map<
    string,
    { totalEgp: Prisma.Decimal; byCategory: Map<string, Prisma.Decimal> }
  >();
  if (cycleIds.length === 0) return out;
  const rows = await db.runningCostAllocation.findMany({
    where: { cycleId: { in: cycleIds }, ...SETTLED_PART },
    select: {
      cycleId: true,
      amountEgp: true,
      costEntry: { select: { category: true } },
    },
  });
  for (const r of rows) {
    const entry = out.get(r.cycleId) ?? {
      totalEgp: ZERO,
      byCategory: new Map<string, Prisma.Decimal>(),
    };
    const amount = new Prisma.Decimal(r.amountEgp);
    entry.totalEgp = entry.totalEgp.add(amount);
    entry.byCategory.set(
      r.costEntry.category,
      (entry.byCategory.get(r.costEntry.category) ?? ZERO).add(amount),
    );
    out.set(r.cycleId, entry);
  }
  return out;
}

/**
 * Remove the parts on cycles not being settled: they count for nothing
 * already, and must be gone before such a cycle is settled. Called in the
 * transaction of everything that can settle one — a status change, an
 * approval — before it does, and where running costs are written anyway.
 * Running it twice changes nothing.
 */
export async function dropOpenCycleParts(
  tx: Pick<Db, 'runningCostAllocation'>,
): Promise<number> {
  const { count } = await tx.runningCostAllocation.deleteMany({
    where: { cycle: { NOT: SETTLED_CYCLE } },
  });
  return count;
}

/**
 * Before a running cost is undone: refused while a settled cycle bore part of
 * it (the split there is agreed) — reverse that settlement first. Any part on
 * another cycle goes with it. In the undo's own transaction.
 */
export async function releaseRunningCost(tx: Db, costEntryId: string) {
  const settled = await tx.runningCostAllocation.findMany({
    where: { costEntryId, ...SETTLED_PART },
    select: { cycle: { select: { code: true } } },
  });
  if (settled.length > 0) {
    const cycles = [...new Set(settled.map((p) => p.cycle.code))].join(', ');
    throw badRequest(
      'RUNNING_COST_SETTLED',
      `This running cost is part of ${cycles}'s settlement. Reverse that settlement first, then this entry.`,
      { cycles },
    );
  }
  await tx.runningCostAllocation.deleteMany({ where: { costEntryId } });
}
