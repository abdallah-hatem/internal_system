'use client';

import { useQuery } from '@tanstack/react-query';
import { countShopOrders, shopCountsKey } from '@/lib/shop-orders';

/**
 * How many online orders wait on the office — a proof to check or a cash
 * order to call (`meta.needsAction` of the list, counted by the API). The
 * sidebar's badge reads it; it is looked at again every minute, since a rider
 * places an order without anybody in the office pressing anything.
 */
export function useShopNeedsActionCount(enabled: boolean) {
  const { data } = useQuery({
    queryKey: [...shopCountsKey, 'needs-action'],
    queryFn: () => countShopOrders().then((c) => c.needsAction),
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  return enabled ? (data ?? 0) : 0;
}
