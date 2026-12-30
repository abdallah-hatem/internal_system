'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { useNumberFormat } from '@/lib/numbers';

/**
 * The money a customer has with us (BUSINESS_LOGIC §7c, owner 2026-12-30): a
 * down payment, or what he paid over what he owed. It waits as his balance and
 * pays for his next orders.
 *
 * Every figure is the server's (`GET /customers/:id/balance`). What is worked
 * out here is only a preview of what saving will do, in whole cents.
 */

/** A payment that kept money with us, and where that money has gone since. */
export interface DownPayment {
  paymentId: string;
  /** YYYY-MM-DD. */
  receivedOn: string;
  amount: string;
  method: string | null;
  note: string | null;
  used: string;
  givenBack: string;
  left: string;
  orders: { id: string; orderNo: string; amount: string }[];
}

export interface GivenBack {
  id: string;
  /** YYYY-MM-DD. */
  givenOn: string;
  amount: string;
  method: string | null;
  note: string | null;
  status: 'RECORDED' | 'REVERSED';
}

export interface CustomerBalance {
  balance: string;
  owes: string;
  /** What he holds as samples: pieces, and what they cost us. */
  samples: { units: number; costEgp: string };
  downPayments: DownPayment[];
  givenBack: GivenBack[];
}

/** An amount in whole cents, so two of them are compared exactly. Anything unreadable is nothing. */
export const toCents = (value: number | string | null | undefined): number => {
  const cents = Math.round(Number(value ?? 0) * 100);
  return Number.isFinite(cents) ? cents : 0;
};

/** What his balance pays of an order, what he owes after it and what is left of it, in cents. */
export function paidFromBalance(totalCents: number, balanceCents: number) {
  const fromBalance = Math.max(0, Math.min(totalCents, balanceCents));
  return {
    fromBalance,
    owes: Math.max(0, totalCents - fromBalance),
    left: Math.max(0, balanceCents - fromBalance),
  };
}

/**
 * What of an order's money came from his balance: that is what goes back to it
 * when the order is cancelled. A payment since reversed pays nothing.
 */
export function fromBalanceCents(
  allocations: readonly { amount: number | string; appliedOn?: string | null; payment?: { status?: string } }[] | undefined,
): number {
  return (allocations ?? [])
    .filter((a) => a.appliedOn && a.payment?.status !== 'REVERSED')
    .reduce((sum, a) => sum + toCents(a.amount), 0);
}

const isBalance = (data: unknown): data is CustomerBalance =>
  typeof (data as CustomerBalance | null | undefined)?.balance === 'string';

/** `null` until it is known, and for a role the server does not tell. Its key sits under the customer's, so whatever refreshes him refreshes it. */
export function useCustomerBalance(customerId: string | undefined, enabled = true) {
  const mayRead = useCan('balance.read');
  const query = useQuery<unknown>({
    queryKey: ['customer', customerId, 'balance'],
    queryFn: () => api.get(`/customers/${customerId}/balance`).then((r) => r.data?.data ?? r.data ?? null),
    enabled: enabled && mayRead && !!customerId,
  });
  return {
    balance: isBalance(query.data) ? query.data : null,
    isLoading: query.isLoading,
    /** On its way for the first time: nothing is known yet, and nothing has failed. */
    isFirstLoad: query.isLoading && query.failureCount === 0,
    isError: query.isError,
    refetch: query.refetch,
  };
}

/** Everything on screen that a customer's money shows in. */
const MONEY_KEYS = [
  'payments',
  'payment',
  'sales',
  'sale',
  'customer',
  'customers',
  'customerBranches',
  'paymentPlans',
  'analytics',
  'ledger',
] as const;

/** Reads them all again, after money came in, was used or went back. */
export function useRefreshMoney() {
  const queryClient = useQueryClient();
  return useCallback(
    (...also: string[]) => {
      for (const key of [...MONEY_KEYS, ...also]) void queryClient.invalidateQueries({ queryKey: [key] });
    },
    [queryClient],
  );
}

/** An amount in cents as words inside a sentence: "5,000.00 EGP", kept in one piece in Arabic. */
export function useMoneyText() {
  const { locale, formatMoney } = useNumberFormat();
  return useCallback(
    (cents: number) => {
      const text = formatMoney(cents / 100);
      return locale === 'ar' ? `\u2066${text}\u2069` : text;
    },
    [locale, formatMoney],
  );
}
