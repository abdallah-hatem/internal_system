import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { businessToday } from '@/lib/dates';
import { CYCLE_REQUIRED_CATEGORIES, MANUAL_EXPENSE_CATEGORIES } from '@/lib/ledger-categories';

/** A bill that comes again (§9, owner 2027-01-01) — GET /recurring-bills. */
export interface Bill {
  id: string;
  name: string;
  category: string;
  amount: string;
  currency: string;
  every: 'MONTH' | 'YEAR';
  nextDueOn: string;
  /** The day it moves to once this one is paid. */
  thenOn: string;
  remindDaysBefore: number;
  /** Its notice has started, or its day has passed. */
  due: boolean;
  late: boolean;
}

/** One payment still to make — GET /coming-payments (api `common/coming-payments.ts`). */
export interface ComingRow {
  kind: 'SUPPLIER' | 'SHIPPING' | 'HANDOVER' | 'LENDER' | 'BILL' | 'ONWARD_FREIGHT';
  id: string;
  name?: string;
  cycle?: { id: string; code: string } | null;
  amount: string;
  currency: string;
  /** Null when the currency has no rate. */
  amountEgp: string | null;
  dueOn?: string;
  late?: boolean;
  due?: boolean;
  /** A bill's own: how often, and what it is an expense for. */
  every?: Bill['every'];
  category?: string;
  estimate?: boolean;
  pieces?: number;
  number?: number;
  lenderId?: string;
}
export interface ComingData {
  rows: ComingRow[];
  owedEgp: string;
  expectedEgp: string;
  accountsEgp: string;
  afterEgp: string;
  /** Customers' money with us (§7c): cash we hold, still theirs, so never in `accountsEgp`. */
  downPaymentsEgp: string;
  afterWithDownPaymentsEgp: string;
  missingRate: boolean;
}

/** What may be paid again and again: every expense but a cost of one cycle's goods. */
export const BILL_CATEGORIES = MANUAL_EXPENSE_CATEGORIES.filter((c) => !CYCLE_REQUIRED_CATEGORIES.includes(c));
/** As the server takes them (api `common/recurring-bills.ts`; `bills.test.tsx` compares the two). */
export const BILL_REMIND_BEFORE = [0, 1, 3, 7, 14] as const;

/** Under `analytics`, which every payment already refreshes; and read again each time the page is opened. */
export const COMING_KEY = ['analytics', 'coming-payments'] as const;
const BILLS_KEY = ['recurring-bills'] as const;

export function useComingPayments(enabled: boolean) {
  return useQuery<ComingData>({
    queryKey: COMING_KEY,
    queryFn: () => api.get('/coming-payments').then((r) => r.data.data ?? r.data),
    enabled,
    refetchOnMount: 'always',
  });
}

export function useBills() {
  return useQuery<Bill[]>({
    queryKey: BILLS_KEY,
    queryFn: () => api.get('/recurring-bills').then((r) => r.data.data ?? r.data),
    // Which day is next decides what is paid: never an old one.
    refetchOnMount: 'always',
  });
}

/** After a bill changed; `paid`, after one was paid too, which is an expense everywhere an expense shows. */
export function useRefreshBills() {
  const client = useQueryClient();
  return (paid = false) =>
    Promise.all(
      [BILLS_KEY, ['analytics'], ...(paid ? [['ledger'], ['settlements'], ['settlement'], ['partner-accounts']] : [])].map(
        (queryKey) => client.invalidateQueries({ queryKey }),
      ),
    );
}

/** How far off a day is in Cairo: 0 today, below it once it has passed. */
export const daysUntil = (day: string) =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${businessToday()}T00:00:00Z`)) / 86_400_000);

/** One bill's window, to pay it, from anywhere: an alert, Needs attention, its line on the card. */
export const billHref = (id: string) => `/dashboard?bill=${encodeURIComponent(id)}`;

/**
 * Which window is open, in the address, so an alert's link, Back and a refresh
 * all keep it. A bill opened from the list goes back to the list.
 */
export function showBills(next: { bill: string } | 'list' | 'closeBill' | 'closeAll') {
  const params = new URLSearchParams(window.location.search);
  params.delete('bill');
  if (next === 'closeAll') params.delete('bills');
  else if (next === 'list') params.set('bills', '1');
  else if (next !== 'closeBill') params.set('bill', next.bill);
  const query = params.toString();
  const address = window.location.pathname + (query ? `?${query}` : '');
  if (next === 'closeAll' || next === 'closeBill') window.history.replaceState(null, '', address);
  else window.history.pushState(null, '', address);
}

export function useOpenBills() {
  const params = useSearchParams();
  return { bill: params?.get('bill') || null, list: params?.get('bills') === '1' };
}
