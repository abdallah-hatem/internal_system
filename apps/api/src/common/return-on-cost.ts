import type { Prisma } from '@prisma/client';

/**
 * Return on cost, in percent to one decimal: the profit over what was spent to
 * make it. A cycle's ROI and a product's (Top products, owner 2026-12-30) are
 * this one rule, so the two can never be worked out differently (CLAUDE.md §11).
 *
 * Null when nothing was spent: a return on zero is not 0% and not infinite,
 * it is no figure at all.
 */
export function returnOnCostPct(
  profit: Prisma.Decimal,
  cost: Prisma.Decimal,
): number | null {
  return cost.gt(0)
    ? Number(profit.div(cost).mul(100).toDecimalPlaces(1))
    : null;
}
