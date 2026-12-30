// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import {
  OTHER_INCOME_CATEGORIES,
  isOtherIncomeCategory,
} from './manual-ledger-categories';

// The manual-entry list lives in its own Prisma-free file so the web's copy
// can be tested against it; it is part of this one set of rules (L6).
export * from './manual-ledger-categories';

/**
 * Ledger categories that are not operating expenses.
 *
 * This list existed twice — once in the settlements service and once in
 * analytics — and the two drifted the moment a category was added. Recording
 * partner contributions introduced `contribution`, it went into the settlement
 * copy and not the analytics one, and handing capital back was charged to the
 * dashboard's net profit as if it were an expense. Same rule, two answers.
 *
 * One definition now, imported by both. A new category is a single edit or it
 * is a bug in whichever copy was forgotten.
 *
 * Why each is here:
 *
 * - `purchase` and `shipping` are already capitalised into batch landed cost,
 *   so counting them again charges the cycle twice.
 * - `settlement` is the distribution of profit already earned. Treating a
 *   payout as an expense re-charges the cycle for its own profit: a settled
 *   cycle recalculated afterwards turned an 11,620 profit into a 100,871 loss.
 * - `contribution` is capital moving between the partners and the business, in
 *   either direction. Money coming in is not income and money handed back is
 *   not a cost — the partners would otherwise pay for their own capital being
 *   returned.
 * - `lender_financing` and `lender_repayment` (§18) are a friend's loan: his
 *   money paying our supplier comes in, our pounds paying him back go out.
 *   Borrowing is not income and repaying is not an expense. What the loan
 *   really cost — the rate moving between the order and each repayment — is
 *   the exchange difference, which is not a ledger row and is read from the
 *   repayments (`common/lender-debt.ts`) by settlement, cycle profit and the
 *   dashboard alike.
 * - `cycle_transfer` (§8, L5) is leftover stock moving from one cycle to
 *   another at its landed cost: the giving cycle recovers the cost (INFLOW),
 *   the receiving cycle takes it on (OUTFLOW). The goods were already paid for
 *   once, so neither side is income or an expense — and no money moved at all,
 *   which is why it is in NOT_CASH_CATEGORIES too.
 * - `cycle_carried_cost` (§8, owner 2026-12-01) is the leftovers' share of the
 *   giving cycle's costs carried with them to the taking cycle: one pair per
 *   move, the giving cycle's costs down, the taking cycle's up. The costs were
 *   operating expenses (or losses, or gains) once, on the day they happened;
 *   counting the carry as well would charge them twice business-wide. Each
 *   cycle's profit reads the carry from the move's own lines
 *   (`common/carried-costs.ts`), never from these rows. No money moved, so it
 *   is in NOT_CASH_CATEGORIES too.
 * - `profit_draw` (§8, 2026-11-08) is profit a core partner took before his
 *   cycle was settled. Cash leaves, the cycle's profit does not change, and
 *   the settlement takes it off his payout — so like `settlement` it is
 *   neither an expense nor income.
 * - `capital_back_early` (§8, 2026-11-08) is capital a participant took back
 *   before his cycle was settled, out of what paid sales recovered. Cash
 *   leaves; it is his own money coming back, not a cost — and not
 *   `contribution`, whose rows must keep summing to what he put in, the
 *   figure the profit split reads.
 * - `running_cost_share` (§8, L7) records a core partner's share of the
 *   general running costs being taken from his payout. The cost itself was an
 *   operating expense the day it was recorded; counting the deduction as well
 *   would charge the rent twice — or, read as money in, cancel it. It is the
 *   partners bearing the cost, not the business earning or spending, and the
 *   payout row already carries the cash actually handed over, so it is not
 *   cash either (NOT_CASH_CATEGORIES).
 * - `supplier_payment` and `shipping_payment` (§9, owner 2026-12-28) are the
 *   business paying for goods and freight, on the day it paid. The cost is
 *   already in the goods (`purchase`), so these are cash and never a cost.
 */
export const CAPITALISED_CATEGORIES = [
  'purchase',
  'shipping',
  'settlement',
  'contribution',
  'lender_financing',
  'lender_repayment',
  'cycle_transfer',
  'cycle_carried_cost',
  'running_cost_share',
  // Profit a partner took before settlement (§8, 2026-11-08,
  // common/profit-draws.ts): his profit paid early, as `settlement` is his
  // profit paid late — cash, but never a cost of the cycle.
  'profit_draw',
  // Capital a participant took back before settlement (§8, 2026-11-08).
  'capital_back_early',
  // The business paying a supplier or a shipping company (§9, 2026-12-28).
  'supplier_payment',
  'shipping_payment',
] as const;

/** Goods booked in when they are received, at what they cost landed (§9). */
export const STOCK_RECEIVED_CATEGORY = 'purchase';

/** The business paid a supplier (§9, owner 2026-12-28): cash, never a cost. */
export const SUPPLIER_PAYMENT_CATEGORY = 'supplier_payment';

/** The business paid a shipping company (§9, owner 2026-12-28): cash, never a cost. */
export const SHIPPING_PAYMENT_CATEGORY = 'shipping_payment';

/** A partner's share of running costs taken from his payout (§8, L7). */
export const RUNNING_COST_SHARE_CATEGORY = 'running_cost_share';

/** Leftover stock moved between cycles at its cost (§8, L5). */
export const TRANSFER_CATEGORY = 'cycle_transfer';

/** The leftovers' share of the giving cycle's costs, carried with them (§8, 2026-12-01). */
export const CARRIED_COST_CATEGORY = 'cycle_carried_cost';

/**
 * Ledger rows that record no money moving: the business's cash is the same
 * before and after.
 *
 * - A transfer between cycles, and the costs carried with it: one cycle's
 *   inventory became another's, and the pair nets to zero.
 * - Goods received (`purchase`, owner 2026-12-28): written the day they are
 *   counted in, weeks after they were paid for. The payment is its own row
 *   (`supplier_payment`, `shipping_payment`); counting the arrival said the
 *   money left on a day it did not.
 * - A friend paying our supplier (`lender_financing`): his money, straight to
 *   the supplier. The business's cash leaves when he is repaid
 *   (`lender_repayment`); counting both would show it leaving twice.
 *
 * The dashboard's cash in, cash out and cash on hand leave these out, through
 * `common/cash-position.ts` (rule 11). Counting them would inflate both totals
 * by every transfer while "cash on hand" stayed put — a till that saw
 * thousands come and go and nothing happen.
 */
export const NOT_CASH_CATEGORIES = [
  TRANSFER_CATEGORY,
  CARRIED_COST_CATEGORY,
  RUNNING_COST_SHARE_CATEGORY,
  STOCK_RECEIVED_CATEGORY,
  'lender_financing',
] as const;

/**
 * Ledger row types that record no money moving, whatever their category.
 *
 * `SALE_RETURN` is a return's sale undone: revenue going back out (`revenue`,
 * OUTFLOW). It says the sale is smaller; it is not cash leaving. The cash
 * handed back for a cash refund is its own row (`REFUND_PAID`, `refund`) and
 * stays cash. Counting both took a 300 cash refund off cash on hand twice
 * (600), and a credit-note return — no cash at all — took 300 (Still open,
 * raised by L6; fixed L7 2026-10-12). By type, not category: `revenue` is
 * also a customer's payment coming in, which is cash.
 */
export const NOT_CASH_TYPES = ['SALE_RETURN'] as const;

/**
 * What transfers added to a cycle's cost, signed: an OUTFLOW (stock taken on)
 * adds, an INFLOW (stock handed on, cost recovered) subtracts; any other row is
 * zero. Analytics' cycle `investment` reads it so a cycle that handed its
 * leftovers on shows the cost it kept, and the one that took them shows it too.
 */
export function transferNetEgp(
  rows: { direction: string; category: string; amount: Prisma.Decimal.Value }[],
): Prisma.Decimal {
  return rows.reduce((s, t) => {
    if (t.category !== TRANSFER_CATEGORY) return s;
    const amount = new Prisma.Decimal(t.amount);
    return t.direction === 'OUTFLOW' ? s.add(amount) : s.sub(amount);
  }, new Prisma.Decimal(0));
}

/** A friend's loan, in and out (§18). Also inside CAPITALISED_CATEGORIES. */
export const LENDER_CATEGORIES = [
  'lender_financing',
  'lender_repayment',
] as const;

/** Is this row a friend's loan moving — not a cost of the cycle's goods? */
export function isLenderCategory(category: string): boolean {
  return (LENDER_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Money recovered: from a supplier against an order (`supplier_refund`), or
 * from the shipping company or supplier for goods lost on the way
 * (`loss_refund`, §6 2026-10-10).
 *
 * It does not re-price batches already costed — units sold keep the cost they
 * were sold at — so it lands as a reduction of expenses, which is to say a
 * gain. An allowlist rather than "every inflow", so a new inflow category
 * cannot silently start reducing costs.
 *
 * Read by settlement, by analytics' cycle profitability and by the
 * dashboard's net profit. The cycle profitability used to test for
 * `'supplier_refund'` by name, and the dashboard did not count recoveries at
 * all — the same drift as `CAPITALISED_CATEGORIES` had (rule 11).
 */
export const COST_RECOVERY_CATEGORIES = [
  'supplier_refund',
  'loss_refund',
] as const;

/** Is this a recovery category — money recovered, or handed back again? */
export function isCostRecoveryCategory(category: string): boolean {
  return (COST_RECOVERY_CATEGORIES as readonly string[]).includes(category);
}

/**
 * What a ledger row adds to money recovered, signed: a refund's INFLOW adds,
 * its reversal's OUTFLOW (B5b: the refund undone, the money handed back)
 * takes the same away; any other row is zero.
 *
 * Recovery is always read through this, never as "the inflows": counting
 * only the inflows kept an undone refund in the cycle profitability, while
 * settlement — which happened to see the reversal as an expense — dropped
 * it. Same rule, two answers (rule 11). A recovery category is never an
 * operating expense either: the settlement and the dashboard exclude it from
 * expenses and net it here instead.
 */
export function recoveredEgp(t: {
  direction: string;
  category: string;
  amount: Prisma.Decimal.Value;
}): Prisma.Decimal {
  if (!isCostRecoveryCategory(t.category)) return new Prisma.Decimal(0);
  const amount = new Prisma.Decimal(t.amount);
  return t.direction === 'INFLOW' ? amount : amount.neg();
}

/** Every recovery on these rows, net of reversals. */
export function netRecoveredEgp(
  rows: { direction: string; category: string; amount: Prisma.Decimal.Value }[],
): Prisma.Decimal {
  return rows.reduce((s, t) => s.add(recoveredEgp(t)), new Prisma.Decimal(0));
}

/**
 * Ledger rows that belong to sales, which profit reads from the orders and
 * returns themselves, never from the ledger (§4, §5, §9).
 *
 * - `revenue` is a customer's payment coming in, and a return's sale undone
 *   going out (SALE_RETURN).
 * - `refund` is the cash handed back for a return (REFUND_PAID), and a
 *   customer's balance given back to him (BALANCE_GIVEN_BACK, §7c).
 *
 * A return already comes off Revenue — the dashboard subtracts its
 * `refundEgp` from the realised orders — so its two money-out rows counted as
 * expenses as well took a 300 cash refund off net profit three times over
 * (found and fixed 2026-10-12, L6 phase 2).
 */
export const SALE_CATEGORIES = ['revenue', 'refund'] as const;

/**
 * The delivery fee a buyer of the public shop pays (§24, owner 2026-12-27:
 * "delivery should not be other income"). Written by the order, never by hand.
 * It raises net profit, is neither Revenue nor other income, and has its own
 * line. What the courier charges is an expense (`courier`).
 */
export const DELIVERY_FEE_CATEGORY = 'delivery_fee';

/**
 * Categories that are not operating expenses: capitalised, recoveries (whose
 * reversals are netted against them through `recoveredEgp`), other income
 * (netted through `otherIncomeEgp` — undoing income is not an expense),
 * delivery fees (the same, through `deliveryFeeEgp`), and
 * sales (read from the orders and returns, `SALE_CATEGORIES`).
 */
export const NOT_OPERATING_EXPENSE = [
  ...CAPITALISED_CATEGORIES,
  ...COST_RECOVERY_CATEGORIES,
  ...OTHER_INCOME_CATEGORIES,
  DELIVERY_FEE_CATEGORY,
  ...SALE_CATEGORIES,
] as const;

type LedgerRow = {
  direction: string;
  category: string;
  amount: Prisma.Decimal.Value;
  reversalOfId?: string | null;
};

/**
 * What a ledger row adds to operating expenses, signed (§9, L6).
 *
 * Money out in any category that is not capitalised, recovered or income adds
 * — a manual expense from the list, or an old free-text one as it always did.
 * A reversal of one (money back in, pointing at it) takes the same away: until
 * L6 a reversed expense stayed counted, because every reader summed only the
 * outflows. Money in that is not a reversal is never a negative expense.
 *
 * Settlement, the cycle profitability and the dashboard all read expenses
 * through this — the cycle profitability did not count them at all, so a
 * cycle's page and its settlement showed two profits (rule 11).
 */
export function operatingExpenseEgp(t: LedgerRow): Prisma.Decimal {
  if ((NOT_OPERATING_EXPENSE as readonly string[]).includes(t.category)) {
    return new Prisma.Decimal(0);
  }
  const amount = new Prisma.Decimal(t.amount);
  if (t.direction === 'OUTFLOW') return amount;
  return t.reversalOfId ? amount.neg() : new Prisma.Decimal(0);
}

export function netOperatingExpenseEgp(rows: LedgerRow[]): Prisma.Decimal {
  return rows.reduce(
    (s, t) => s.add(operatingExpenseEgp(t)),
    new Prisma.Decimal(0),
  );
}

/**
 * What a ledger row adds to other income, signed (§9, L6): money in under an
 * other-income category adds, its reversal (money out) takes it away. It
 * raises net profit and is not Revenue — shown on its own, like recoveries.
 */
export function otherIncomeEgp(t: LedgerRow): Prisma.Decimal {
  if (!isOtherIncomeCategory(t.category)) return new Prisma.Decimal(0);
  const amount = new Prisma.Decimal(t.amount);
  return t.direction === 'INFLOW' ? amount : amount.neg();
}

/** What a ledger row adds to delivery fees, signed: a fee given back takes it away. */
export function deliveryFeeEgp(t: LedgerRow): Prisma.Decimal {
  if (t.category !== DELIVERY_FEE_CATEGORY) return new Prisma.Decimal(0);
  const amount = new Prisma.Decimal(t.amount);
  return t.direction === 'INFLOW' ? amount : amount.neg();
}

export function netOtherIncomeEgp(rows: LedgerRow[]): Prisma.Decimal {
  return rows.reduce((s, t) => s.add(otherIncomeEgp(t)), new Prisma.Decimal(0));
}
