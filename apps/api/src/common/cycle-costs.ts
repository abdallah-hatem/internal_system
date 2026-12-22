// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import {
  COST_RECOVERY_CATEGORIES,
  NOT_OPERATING_EXPENSE,
  OTHER_INCOME_CATEGORIES,
  netOperatingExpenseEgp,
  netOtherIncomeEgp,
  netRecoveredEgp,
} from './ledger-categories';
import { cycleWriteOffsEgp } from './cycle-losses';
import { exchangeDifferenceEgp } from './lender-debt';
import { sharedRunningCosts } from './running-cost-allocation';
import { cycleCostLines } from './payout-breakdown';
import {
  carriedCostLines,
  carriedCostRows,
  carriedNetEgp,
} from './carried-costs';

/**
 * Everything a cycle's settlement subtracts besides the cost of goods sold,
 * in total and line by line (§8 "a payout explains itself", L7).
 *
 * Lifted out of `SettlementsService.project` (2026-12-01) so that moving
 * leftovers can carry a share of exactly these lines and nothing else: the
 * settlement, Take money, the Partners page and the exit preview read the
 * projection, which reads this; the move reads this too (CLAUDE.md rule 11).
 *
 * `costLines` add up to `expenses` exactly.
 */
export async function cycleCosts(
  db: Prisma.TransactionClient,
  cycleId: string,
) {
  // Both directions: a reversed expense (money back in, pointing at it) is
  // taken off again, through the one signed reading the cycle page and the
  // dashboard use (L6, rule 11). Recoveries and other income are netted
  // below, not charged here.
  const expenseTxns = await db.financialTransaction.findMany({
    where: {
      cycleId,
      category: { notIn: [...NOT_OPERATING_EXPENSE] },
    },
    select: {
      amount: true,
      direction: true,
      category: true,
      reversalOfId: true,
    },
  });
  // Other income charged to the cycle raises its profit (§9, L6), net of
  // any undone.
  const otherIncomeTxns = await db.financialTransaction.findMany({
    where: {
      cycleId,
      category: { in: [...OTHER_INCOME_CATEGORIES] },
    },
    select: { amount: true, direction: true, category: true },
  });
  // Money recovered from suppliers reduces what the cycle cost. It is netted
  // here rather than by re-pricing batches: units already sold keep the cost
  // they were sold at, and a settlement may already have been agreed on it.
  // Both directions: an undone refund's OUTFLOW takes its inflow back
  // (B5b), through the one signed reading analytics uses too (rule 11).
  const recoveryTxns = await db.financialTransaction.findMany({
    where: {
      cycleId,
      category: { in: [...COST_RECOVERY_CATEGORIES] },
    },
    select: { amount: true, direction: true, category: true },
  });

  // Goods lost on the way are a loss against the cycle (§2, §8). No money
  // moved when they were marked, so they are not in the ledger and are
  // added here on purpose — through the one definition analytics reads too
  // (§9, rule 11). Samples the shops kept or lost (§4, samples at shops) are
  // the same kind of cost, and so are goods damaged in storage (§3,
  // 2026-11-28).
  const writeOffs = await cycleWriteOffsEgp(db, cycleId);

  // What repaying a friend in pounds cost beyond his payment at the order's
  // rate (§18): a cost when the dirham rose, a gain when it fell.
  const exchangeDiff = await exchangeDifferenceEgp(db, cycleId);

  // History only: its part of the running costs, where its settlement took one
  // while they were shared to cycles (§8, 2026-11-08 to 2026-12-22). A cost
  // recorded with no cycle is the partners' and never enters these figures.
  const shared = (await sharedRunningCosts(db, [cycleId])).get(cycleId);

  // Costs carried out with leftovers moved to another cycle, or in with
  // leftovers moved from one (§8, owner 2026-12-01): frozen on each move.
  const carriedRows = await carriedCostRows(db, cycleId);
  const carriedNet = carriedNetEgp(carriedRows, cycleId);

  const expenses = netOperatingExpenseEgp(expenseTxns)
    .sub(netRecoveredEgp(recoveryTxns))
    .sub(netOtherIncomeEgp(otherIncomeTxns))
    .add(writeOffs.total)
    .add(exchangeDiff)
    .add(shared?.totalEgp ?? 0)
    .add(carriedNet);

  const costLines = cycleCostLines({
    expenseRows: expenseTxns,
    recoveryRows: recoveryTxns,
    otherIncomeRows: otherIncomeTxns,
    lossesEgp: writeOffs.lostOnTheWay,
    samplesWrittenOffEgp: writeOffs.samplesWrittenOff,
    damagedInStorageEgp: writeOffs.damagedInStorage,
    exchangeDifferenceEgp: exchangeDiff,
    sharedByCategory: shared?.byCategory,
    carried: carriedCostLines(carriedRows, cycleId),
  });

  return {
    expenses,
    /** Every write-off, already inside `expenses`. */
    lossesEgp: writeOffs.total,
    exchangeDifferenceEgp: exchangeDiff,
    /** Carried in less carried out, already inside `expenses`. */
    carriedNetEgp: carriedNet,
    costLines,
  };
}
