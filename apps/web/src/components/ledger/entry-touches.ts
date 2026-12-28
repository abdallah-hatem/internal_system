import { manualKindOf } from '@/lib/ledger-categories';

/** What an entry's own fields say about it; nothing here needs another record. */
export interface TouchingEntry {
  type: string;
  category: string;
  direction: string;
  cycle?: { id: string; code: string } | null;
  relatedType?: string | null;
  reversalOfId?: string | null;
  paidBy?: { partner?: { displayName: string } | null } | null;
}

/** A line under "What it touches": a key of `ledger.touch`, or `paidBy` for the partner's own hint. */
export type TouchLine =
  | 'lowersCycle' | 'raisesCycle' | 'lowers' | 'raises' | 'runningCost' | 'goodsCost' | 'capital' | 'profitPaid'
  | 'stockReceived' | 'costPaid' | 'friendPaid' | 'loan' | 'sales' | 'transfer' | 'costShare' | 'undo' | 'noCash' | 'paidBy' | 'paidByUndo';

/** Categories that move money without being income or an expense (the API's `CAPITALISED_CATEGORIES`, `SALE_CATEGORIES`). */
const NOT_PROFIT: Record<string, TouchLine> = {
  purchase: 'stockReceived',
  supplier_payment: 'costPaid',
  shipping_payment: 'costPaid',
  shipping: 'goodsCost',
  contribution: 'capital',
  capital_back_early: 'capital',
  settlement: 'profitPaid',
  profit_draw: 'profitPaid',
  lender_financing: 'friendPaid',
  lender_repayment: 'loan',
  revenue: 'sales',
  refund: 'sales',
  cycle_transfer: 'transfer',
  cycle_carried_cost: 'transfer',
  running_cost_share: 'costShare',
};
/** Money in that raises net profit without being a hand-written income. */
const RAISES = ['supplier_refund', 'loss_refund', 'delivery_fee'];
/** The API's `NOT_CASH_CATEGORIES`. */
export const NO_CASH = ['cycle_transfer', 'cycle_carried_cost', 'running_cost_share', 'purchase', 'lender_financing'];

/** No business cash moved: goods received, a friend paying our supplier, a move between cycles, a return's sale undone, or a partner's own pocket. */
export const movesNoCash = (e: TouchingEntry) => NO_CASH.includes(e.category) || e.type === 'SALE_RETURN' || !!e.paidBy;

/**
 * What one entry changes. `profit` is true only for the categories the API
 * counts in net profit; an old free-text category is not guessed at.
 */
export function entryTouches(e: TouchingEntry): { profit: boolean; lines: TouchLine[] } {
  const kind = manualKindOf(e.category);
  const undo = !!e.reversalOfId;
  const inflow = e.direction === 'INFLOW';
  // An expense coming back in counts only as the undo of one (`operatingExpenseEgp`).
  const profit = RAISES.includes(e.category) || kind === 'OTHER_INCOME' || (kind === 'EXPENSE' && (!inflow || undo));
  const lines: TouchLine[] = [];
  if (profit) {
    lines.push(e.cycle ? (inflow ? 'raisesCycle' : 'lowersCycle') : inflow ? 'raises' : 'lowers');
    if (kind === 'EXPENSE' && !e.cycle && !undo) lines.push('runningCost');
  } else if (NOT_PROFIT[e.category]) {
    lines.push(NOT_PROFIT[e.category]);
  }
  if (e.type === 'SALE_RETURN') lines.push('noCash');
  if (e.paidBy) lines.push(undo ? 'paidByUndo' : 'paidBy');
  if (undo) lines.push('undo');
  return { profit, lines };
}
