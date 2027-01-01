/**
 * Where each dashboard figure leads, and which role may act from it — one
 * definition the page, its components and the tests all read (rule 11).
 *
 * The roles mirror the API's guards, not a guess: a link or a button the API
 * would refuse is a dead end with a 403 at the bottom of it (rule 12). If a
 * guard changes, change the matching list here.
 *
 *   sales, payments, ledger                  → CORE_PARTNER, ADMIN_SUPPORT
 *   the business-wide figures, top products,
 *   customers, analytics                      → CORE_PARTNER, ADMIN_SUPPORT (R1)
 *   creating a cycle                          → CORE_PARTNER
 *   writing the ledger (the Fuel action)      → CORE_PARTNER
 *   inventory, cycles, cycle profitability    → any signed-in role, scoped by
 *                                               the API to an investor's cycles
 */

/** May list and record sales and payments, and read the ledger. */
export const SELLING_ROLES = ['CORE_PARTNER', 'ADMIN_SUPPORT'] as const;
/** May start a cycle. */
export const CYCLE_ROLES = ['CORE_PARTNER'] as const;
export type TileKey =
  | 'revenue'
  | 'collected'
  | 'receivables'
  | 'expenses'
  | 'netProfit'
  | 'cashFromSales'
  | 'activeCycles'
  | 'stock'
  | 'lowStockAlerts'
  | 'owedToLenders';

export interface TileTarget {
  href: string;
  /** Absent: every signed-in role may open the list. */
  roles?: readonly string[];
}

/**
 * The list behind each figure, filtered the way the figure is labelled.
 * Receivables opens customers with the largest balance first; low stock opens
 * inventory showing only the products under their minimum.
 */
export const TILE_TARGETS: Record<TileKey, TileTarget> = {
  revenue: { href: '/sales', roles: SELLING_ROLES },
  collected: { href: '/payments', roles: SELLING_ROLES },
  receivables: { href: '/customers?sort=balance', roles: SELLING_ROLES },
  expenses: { href: '/ledger', roles: SELLING_ROLES },
  netProfit: { href: '/analytics', roles: SELLING_ROLES },
  // What customers paid: the payments list (owner 2026-11-06).
  cashFromSales: { href: '/payments', roles: SELLING_ROLES },
  activeCycles: { href: '/cycles' },
  stock: { href: '/inventory' },
  lowStockAlerts: { href: '/inventory?stock=low' },
  // GET /lenders — @Roles(CORE_PARTNER, ADMIN_SUPPORT) (§18)
  owedToLenders: { href: '/lenders', roles: SELLING_ROLES },
};

/**
 * The dashboard as a briefing (option B, picked by the owner 2026-12-22): the
 * three figures a partner checks first, then what needs doing, then the rest
 * as rows. Every figure has exactly one place (BUSINESS_LOGIC §12).
 *
 * Headline: cash from sales and to collect are right now; net profit is this
 * calendar month's and its label says so, being away from the This month heading.
 */
export const HEADLINE_TILES = ['cashFromSales', 'receivables', 'netProfit'] as const satisfies readonly TileKey[];

/**
 * Listed under Needs attention while there is something to act on. At nothing
 * (no low stock, nothing owed) the figure is a Right now row
 * instead, reading its zero, so it never leaves the page. Overdue customers
 * are listed there too, from To collect's own totals.
 */
export const ATTENTION_TILES = ['lowStockAlerts', 'owedToLenders'] as const satisfies readonly TileKey[];

/**
 * Always a row under Right now. An open cycle is the business running as
 * normal, not something to act on (owner 2026-12-22).
 */
export const RIGHT_NOW_ROWS = ['stock', 'activeCycles'] as const satisfies readonly TileKey[];

/**
 * This month's rows: this calendar month in Cairo, from the API's `month`
 * block — Analytics' profit and loss This month, figure for figure (rule 11).
 * The month's net profit is a headline.
 */
export const THIS_MONTH_ROWS = ['revenue', 'collected', 'expenses'] as const satisfies readonly TileKey[];

/** What the loading screen draws for the figures: one per attention figure, and the overdue customers. */
export const ATTENTION_SKELETON_ROWS = ATTENTION_TILES.length + 1;
export const FIGURE_SKELETON_ROWS =
  HEADLINE_TILES.length + ATTENTION_SKELETON_ROWS + RIGHT_NOW_ROWS.length + THIS_MONTH_ROWS.length;

/** Where the This month heading leads: Analytics' profit and loss, on This month. */
export const PNL_THIS_MONTH_HREF = '/analytics?period=month';

export type QuickActionKey = 'newSale' | 'recordPayment' | 'newCycle';

export interface QuickAction {
  key: QuickActionKey;
  /** Opens the list's own create form on arrival — no second copy of the form. */
  href: string;
  roles: readonly string[];
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { key: 'newSale', href: '/sales?new=1', roles: SELLING_ROLES },
  { key: 'recordPayment', href: '/payments?new=1', roles: SELLING_ROLES },
  { key: 'newCycle', href: '/cycles/new', roles: CYCLE_ROLES },
];

/** What the phone's add button offers: the quick actions, and a new customer (owner, 2026-12-22). */
export type PhoneActionKey = QuickActionKey | 'newCustomer';
const [NEW_SALE, RECORD_PAYMENT, NEW_CYCLE] = QUICK_ACTIONS;
const PHONE_ACTIONS: readonly { key: PhoneActionKey; href: string; roles: readonly string[] }[] = [
  NEW_SALE,
  RECORD_PAYMENT,
  { key: 'newCustomer', href: '/customers?new=1', roles: SELLING_ROLES },
  NEW_CYCLE,
];

export function phoneActionsFor(role: string | undefined) {
  return PHONE_ACTIONS.filter((a) => allows(a.roles, role));
}

export function allows(roles: readonly string[] | undefined, role: string | undefined): boolean {
  if (!roles) return true;
  return role !== undefined && roles.includes(role);
}

/** The tile's link for this role, or null when the role cannot open the list. */
export function tileHref(key: TileKey, role: string | undefined): string | null {
  const target = TILE_TARGETS[key];
  return allows(target.roles, role) ? target.href : null;
}

export function quickActionsFor(role: string | undefined): QuickAction[] {
  return QUICK_ACTIONS.filter((a) => allows(a.roles, role));
}

/**
 * Which dashboard a role gets.
 *
 *   'business' — the figures, top products and who to collect from: the API's
 *                /analytics/dashboard and /top-products let these roles in.
 *   'none'     — any other role: nothing is fetched or shown. Since 2026-10-19
 *                only the partners sign in to the office (an investor is refused
 *                at the door, OFFICE_NOT_FOR_INVESTORS), so the investor's own
 *                "your cycles" dashboard (R1) was removed as unreachable.
 *   'loading'  — the role is not known yet, so nothing is fetched.
 */
export function dashboardView(role: string | undefined): 'business' | 'none' | 'loading' {
  if (role === undefined) return 'loading';
  return allows(SELLING_ROLES, role) ? 'business' : 'none';
}

/** The lines Coming payments shows while it loads: about what there is to pay at any time. */
export const COMING_SKELETON_ROWS = 3;
