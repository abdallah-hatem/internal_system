'use client';

import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useListAddress, type ListAddressOptions } from './list-address';
import { PAGE_SIZE, type PageTransition } from '@/components/ui/pagination';

/**
 * An office list whose search, filters, sorting and pages run on the server
 * (owner, 2026-10-25: "this is the purpose of pagination, how can you do it
 * client from the first place").
 *
 * The URL is the list's state. `page`, `pageSize`, `q` (the search), `sort`
 * and each filter the page names are read from it and sent to the endpoint,
 * which filters, counts and pages in its query (`common/list-query.ts` in the
 * API). Changing any of them writes the URL — so a refresh, a shared link and
 * the back button all show the same rows — and a change of anything but the
 * page goes back to page 1.
 *
 * The cache is keyed by the entity, the endpoint and every parameter sent,
 * so two pages or two filters never answer for each other, and invalidating
 * the entity's key (`['sales']`) refreshes every page of it.
 *
 *   const list = useServerList<SaleOrder>({
 *     queryKey: 'sales',
 *     path: '/sales/orders',
 *     filters: { status: 'status', customer: 'customerId', from: 'from', to: 'to' },
 *   });
 *   list.rows; list.total; list.set('status', 'PAID'); list.setPage(2);
 */

type ApiParams = Record<string, string | number>;

export interface ServerListOptions extends ListAddressOptions {
  /** The entity's query key, the one mutations invalidate (`'sales'`). */
  queryKey: string;
  /** The endpoint (`'/sales/orders'`). */
  path: string;
  /** Parameters every request carries, not in the URL (a fixed scope). */
  fixed?: ApiParams;
  /** Default page size when the URL does not specify `pageSize` (e.g. 9 for 3-column card grids). */
  pageSize?: number;
  enabled?: boolean;
}

/**
 * A row any cached page of a server list holds, by id — what a detail screen
 * can know before its own request answers (the cycle page traces a China
 * cycle's six places or a UAE one's four from the list it was opened from).
 *
 * The pages are cached under `[queryKey, path, params]` and answer
 * `{ data: rows }`, so `getQueryData([queryKey])` — an exact key no page has —
 * finds nothing. Reading that key is what the cycle page did after the lists
 * moved to the server, and every UAE cycle's skeleton drew six places.
 */
export function cachedListRow<T extends { id: string }>(
  client: QueryClient,
  queryKey: string,
  id: string,
): T | undefined {
  for (const [, answer] of client.getQueriesData<Answer<T>>({ queryKey: [queryKey] })) {
    const row = answer?.data?.find((r) => r?.id === id);
    if (row) return row;
  }
  return undefined;
}

interface Answer<T> {
  data: T[];
  meta?: { total?: number; totalPages?: number; page?: number; pageSize?: number };
}

export function useServerList<T = any>( // eslint-disable-line @typescript-eslint/no-explicit-any -- the pages type their rows loosely today
  opts: ServerListOptions,
) {
  const { queryKey, path, filters, defaults, fixed, pageSize: defaultPageSize = PAGE_SIZE, enabled = true } = opts;
  const address = useListAddress({ filters, defaults });
  const { read, urlKey, latest, write, sent, search, sort } = address;
  const page = Math.max(1, Number.parseInt(read('page'), 10) || 1);
  const pageSize = Number.parseInt(read('pageSize'), 10) || defaultPageSize;
  // `fixed` is a literal at the call site, new on every render; its content is
  // what the memo below depends on.
  const fixedKey = JSON.stringify(fixed ?? {});

  /** What the endpoint is sent: only what is set. */
  const params = useMemo<ApiParams>(
    () => ({ ...(JSON.parse(fixedKey) as ApiParams), page, pageSize, ...sent }),
    [page, pageSize, sent, fixedKey],
  );

  const query = useQuery({
    queryKey: [queryKey, path, params],
    queryFn: () => api.get(path, { params }).then((r) => r.data as Answer<T>),
    placeholderData: keepPreviousData,
    // A list is read again on every visit, the cached page showing meanwhile:
    // the app's minute of freshness would otherwise show a page that another
    // screen's change (a payment reversed moves a sale's status) or another
    // partner has since made untrue, on the second visit (CLAUDE.md §0).
    staleTime: 0,
    enabled,
  });

  // Explicit paging waits for the requested URL, fresh rows and the scroll.
  // Filter changes and background refreshes keep their existing rows visible.
  const [paging, setPaging] = useState<PageTransition | null>(null);
  useEffect(() => paging?.release, [paging]);
  useEffect(() => {
    if (!paging || urlKey !== latest.current || query.isFetching) return;
    let active = true;
    void paging.scrolled.then(() => {
      if (active) setPaging(null);
    });
    return () => { active = false; };
  }, [paging, urlKey, latest, query.isFetching]);

  const total = query.data?.meta?.total ?? 0;
  const totalPages = query.data?.meta?.totalPages ?? 0;

  // A page past the end (the last row of the last page deleted, an old
  // link): go to the last page there is rather than show an empty one.
  useEffect(() => {
    if (query.isPlaceholderData || !query.data) return;
    if (page > 1 && totalPages > 0 && page > totalPages) write({ page: totalPages }, true);
  }, [page, totalPages, query.isPlaceholderData, query.data, write]);

  return {
    rows: (query.data?.data ?? NONE) as T[],
    /** Whatever else the endpoint said about the list (a cycle's status counts). */
    meta: query.data?.meta as Record<string, unknown> | undefined,
    total,
    totalPages,
    page,
    pageSize,
    isPaging: paging !== null,
    isLoading: query.isLoading || paging !== null,
    /** The rows on screen are the previous parameters' while new ones load. */
    reloading: !paging && query.isFetching && query.isPlaceholderData,
    error: query.error,
    refetch: query.refetch,
    filtered: address.filtered,
    search,
    setSearch: address.setSearch,
    sort,
    setSort: address.setSort,
    get: address.get,
    set: address.set,
    setMany: address.setMany,
    setPage: (n: number, transition?: PageTransition) => {
      write({ page: n }, true);
      setPaging(transition ?? null);
    },
    clear: address.clear,
    clearWith: address.clearWith,
    /** What `ListToolbar` says and does about the list: `<ListToolbar {...list.toolbar} …>`. */
    toolbar: {
      ...address.toolbar,
      total: query.data ? total : undefined,
      busy: query.isFetching && (query.isLoading || query.isPlaceholderData),
    },
    /** The API parameters without the page, for an export of every match. */
    exportParams: Object.fromEntries(
      Object.entries(params).filter(([name]) => name !== 'page' && name !== 'pageSize'),
    ),
  };
}

const NONE: never[] = [];

