'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';

/*
 * What every shipment dialog shares besides the dialog itself — that is the
 * office's one dialog, `components/ui/dialog.tsx`, with its footer buttons.
 */

/**
 * Everything a shipment write can change on another screen: the panel, the
 * cycle and its status, stock, the "Receive stock" list, the shipments page and
 * every profit figure. Invalidated after each write, so nothing needs a reload.
 */
export const SHIPMENT_QUERY_KEYS = [
  'shipment',
  'cycle',
  'cycles',
  'inventory',
  'inventoryBatches',
  'landedCost',
  'analytics',
  // What is still to pay of a leg, and handover freight's cash (§9, 2026-12-28).
  'costPayments',
  'ledger',
  // Freight paid from partners' accounts moves their accounts and what each put in (§2, 2027-01-01).
  'account-funding',
  'partner-accounts',
  'partner-money',
  'take-money',
  'shipments',
  // What is on the way, on the product's cards and its page (§3, 2026-12-30).
  'products',
  'product',
  'website',
];

/**
 * Re-reads everything a shipment write changed. A read still on its first
 * load was asked before the write, and invalidating it only waits for that
 * answer: react-query joins a first load in flight rather than restart it.
 * The cycle page's profit card kept "No profit yet" after a receive and a loss
 * that way whenever Analytics took longer than the two writes (CI, 2s with
 * 300 cycles; TC-SHP-13). Such a read is cancelled first, then asked again.
 */
export async function refreshAfterShipmentWrite(queryClient: QueryClient) {
  await Promise.all(
    SHIPMENT_QUERY_KEYS.map(async (key) => {
      await queryClient.cancelQueries({
        queryKey: [key],
        predicate: (q) => q.state.data === undefined && q.state.fetchStatus === 'fetching',
      });
      await queryClient.invalidateQueries({ queryKey: [key] });
    }),
  );
}

export function useRefreshShipment() {
  const queryClient = useQueryClient();
  return () => void refreshAfterShipmentWrite(queryClient);
}

/** The input every quantity field uses: 16px on phones, no spinner, no wheel. */
export const qtyInputClass =
  'w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-start text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-ring md:text-sm';
