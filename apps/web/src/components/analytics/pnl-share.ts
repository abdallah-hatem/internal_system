import type { PnlBreakdownData } from './pnl-breakdown';

/** One part of the bar: what it is, and its share of the money that came in, 0–100. */
export interface SharePart {
  key: 'cogs' | 'expenses' | 'exchange' | 'kept';
  pct: number;
}

export type PoundSplit =
  /** `of`: the shares are of sales, or of sales and the other money in (delivery fees, refunds, other income). */
  | { kind: 'shares'; of: 'sales' | 'all'; parts: SharePart[] }
  /** More went out than came in: no bar can show that as shares, so it is said. */
  | { kind: 'loss'; why: 'noSales' | 'returns' | 'costs' }
  /** A figure went backwards (a cost undone, more returned than sold) while the period still made money. */
  | { kind: 'backwards' }
  | null;

/**
 * Where each pound that came in went. Only shares for the drawing: every
 * figure on screen stays the API's. The parts always fill the bar exactly, or
 * there is no bar — a cost larger than the sales, or a negative one, has no
 * honest width.
 */
export function splitPound(totals: PnlBreakdownData['totals']): PoundSplit {
  const { salesEgp: sales, cogsEgp: cogs, expensesEgp: expenses, exchangeDifferenceEgp: exchange, netProfitEgp: net } = totals;
  if (net < 0) return { kind: 'loss', why: sales < 0 ? 'returns' : sales === 0 ? 'noSales' : 'costs' };
  const extras = [totals.recoveredEgp, totals.deliveryFeesEgp, totals.otherIncomeEgp, Math.max(0, -exchange)];
  if ([sales, cogs, expenses, ...extras].some((v) => v < 0)) return { kind: 'backwards' };
  const out = { cogs, expenses, exchange: Math.max(0, exchange), kept: net };
  const all = out.cogs + out.expenses + out.exchange + out.kept;
  if (!(all > 0)) return null;
  const parts = (Object.keys(out) as SharePart['key'][])
    .map((key) => ({ key, pct: (out[key] / all) * 100 }))
    .filter((p) => p.pct > 0);
  return { kind: 'shares', of: extras.some((v) => v > 0) ? 'all' : 'sales', parts };
}
