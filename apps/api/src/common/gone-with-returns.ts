// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type and the where is a constant; the rows are read through the caller's client
import { Prisma } from '@prisma/client';

/**
 * Units of a fully returned order that never went back on the shelf: damaged,
 * or lost (BUSINESS_LOGIC §5: "their cost stays spent").
 *
 * A fully returned order is no realised sale (`REALISED_SALE_STATUSES`), so its
 * revenue, cost and returns are all left out: with every unit back on the shelf
 * they cancel. These units are not back, and their cost would go with the rest
 * (found 2026-12-27: two units gone, and the order ended at a profit of nothing
 * instead of their cost). On an order part of which is still sold the cost is
 * in already: nothing takes it off (`cogsReversedEgp` is zero for them).
 *
 * One reading for every profit figure (rule 11): the settlement, the dashboard
 * and P&L, and the cycle comparison.
 */
export const GONE_WITH_RETURN = {
  restocked: false,
  saleItem: { saleOrder: { status: 'RETURNED' } },
} satisfies Prisma.SaleReturnItemWhereInput;

export const goneCostEgp = (unit: {
  qty: Prisma.Decimal.Value;
  unitCostEgp: Prisma.Decimal.Value;
}): Prisma.Decimal =>
  new Prisma.Decimal(unit.qty).mul(unit.unitCostEgp).toDecimalPlaces(2);
