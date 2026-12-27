/**
 * The actions the audit log can be narrowed to: exactly the ones the API's
 * services write. `audit-actions.test.ts` reads the API sources and fails when
 * the two drift, so none is offered that always finds nothing and none is
 * written that cannot be asked for.
 */
export const AUDIT_ACTIONS = [
  // Any record
  'CREATE', 'UPDATE', 'DELETE', 'REVERSE', 'CANCEL', 'CONFIRM', 'APPROVE', 'VERIFY', 'ARCHIVE', 'RESTORE',
  // Selling and products
  'ALLOCATE', 'PRICE_ADJUSTED', 'PRICE_CHANGE', 'DEACTIVATE', 'REACTIVATE',
  'LEAVE_SAMPLES', 'SAMPLES_BOUGHT', 'SAMPLES_INTO_SALE', 'SAMPLES_PART_RETURNED', 'SAMPLES_RETURNED', 'SAMPLES_WRITTEN_OFF',
  'SHOP_CONFIRM_ASKED', 'SHOP_DETAILS_CHANGED',
  // Cycles, buying and stock
  'TRANSITION', 'ADD_PARTICIPANT', 'UPDATE_PARTICIPANT', 'UPDATE_PROFIT_SPLIT', 'FUNDING_TARGET',
  'ADD_ITEM', 'RECORD_REFUND', 'VERIFY_STOCK',
  // Partners' money
  'CALCULATE', 'PAY', 'PROFIT_DRAW', 'PROFIT_DRAW_REVERSE', 'CAPITAL_BACK_EARLY', 'CAPITAL_BACK_REVERSE', 'INVESTOR_EXIT',
  'ACCOUNT_ADVANCE', 'ACCOUNT_CONTRIBUTION', 'ACCOUNT_WITHDRAWAL', 'ACCOUNT_REVERSE',
  // The office chat
  'ASSISTANT_CHAT',
] as const;
