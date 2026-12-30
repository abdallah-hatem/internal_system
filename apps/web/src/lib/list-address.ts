'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * What narrows a screen — its search, filters, sort, period, tab — kept in the
 * address, so a refresh, a shared link and coming back show the same thing.
 *
 * Every list and filter uses this: a paged list through `useServerList`, which
 * adds the request and the pages; a list that loads whole, or one filter on a
 * page, straight from here. A filter in `useState` is lost on refresh and on
 * the way back from a record (owner 2026-12-30: "why in website cms filters and
 * sort not in url like rest of the admin"); `unit/filters-in-address.test.mjs`
 * refuses one.
 *
 *   const list = useListAddress({ filters: { stock: 'stock' } });
 *   list.search; list.setSearch('q58'); list.get('stock'); list.set('stock', 'in');
 *
 * Reads `useSearchParams`, so a page with nothing dynamic in its address wraps
 * it in a Suspense boundary, or `next build` fails on that page.
 */

/**
 * URL parameter -> API parameter, for each filter the screen offers; or
 * `{ param, toApi }` when the URL says it in the reader's terms and the API
 * in its own (a ledger type name standing for several type codes). `toApi`
 * returning null sends nothing: a value the screen does not offer.
 */
export type AddressFilters = Record<string, string | { param: string; toApi: (value: string) => string | null }>;

export interface ListAddressOptions {
  filters?: AddressFilters;
  /**
   * A filter's value when the URL does not name one (Products opens on the
   * active ones). Choosing it again takes it off the URL.
   */
  defaults?: Record<string, string>;
}

/** A filter whose words in the address are its own; anything else is no value. */
export function oneOf(param: string, offered: readonly string[]): { param: string; toApi: (value: string) => string | null } {
  return { param, toApi: (value) => (offered.includes(value) ? value : null) };
}

/** How long typing rests before the search is sent. */
export const SEARCH_DELAY_MS = 300;

export function useListAddress({ filters = {}, defaults = {} }: ListAddressOptions = {}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const filterNames = Object.keys(filters);
  const read = (name: string) => searchParams.get(name) ?? '';
  const q = read('q');
  const sort = read('sort');
  // A value the list does not offer (`?stock=maybe`, typed by hand) is no value:
  // nothing is sent for it, so nothing may say the list is narrowed by it.
  const offered = (n: string) => {
    const value = read(n);
    const spec = filters[n];
    return value && (typeof spec === 'string' || spec.toApi(value) !== null) ? value : '';
  };
  const filterValues = Object.fromEntries(filterNames.map((n) => [n, offered(n) || defaults[n] || '']));
  const filterKey = JSON.stringify(filterValues);
  // `defaults` is a literal at the call site, new on every render; its content
  // is what the memos below depend on.
  const defaultsKey = JSON.stringify(defaults);

  /** What an endpoint is sent: only what is set. */
  const sent = useMemo(() => {
    const out: Record<string, string> = {};
    if (q.trim()) out.search = q.trim();
    if (sort) out.sort = sort;
    for (const [name, value] of Object.entries(JSON.parse(filterKey) as Record<string, string>)) {
      const spec = filters[name];
      if (!value) continue;
      if (typeof spec === 'string') out[spec] = value;
      else {
        // null: the URL's value is not one the list offers — nothing is sent,
        // as when it is absent. ('' is a value: Products sends status= for All.)
        const asked = spec.toApi(value);
        if (asked !== null) out[spec.param] = asked;
      }
    }
    return out;
    // `filters` is a literal at the call site; the values it maps are in filterKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, sort, filterKey]);

  // The address as last written. A write does not land in `searchParams`
  // until Next commits it, so two writes close together — a date picked while
  // the search is still waiting to be sent — would each start from the URL
  // before the other and the second would drop the first. Each write starts
  // from this instead; the URL changing on its own (back button) resets it.
  const urlKey = searchParams.toString();
  const latest = useRef(urlKey);
  useEffect(() => {
    latest.current = urlKey;
  }, [urlKey]);

  /** Write some parameters to the URL; '' or null removes one. */
  const write = useCallback(
    (changes: Record<string, string | number | null>, keepPage = false) => {
      const next = new URLSearchParams(latest.current);
      const byDefault = JSON.parse(defaultsKey) as Record<string, string>;
      for (const [name, value] of Object.entries(changes)) {
        const gone =
          value === null ||
          value === '' ||
          value === byDefault[name] ||
          (name === 'page' && Number(value) <= 1);
        if (gone) next.delete(name);
        else next.set(name, String(value));
      }
      if (!keepPage) next.delete('page');
      const qs = next.toString();
      latest.current = qs;
      // Only the client list consumes these params. Next syncs useSearchParams
      // with the History API without navigating or remounting the page.
      const url = (qs ? `${pathname}?${qs}` : pathname) + window.location.hash;
      window.history.replaceState(null, '', url);
    },
    [pathname, defaultsKey],
  );

  // The search box answers every key at once; the URL, and so the request,
  // follows when typing rests.
  const [searchText, setSearchText] = useState(q);
  const typed = useRef(q);
  useEffect(() => {
    // The URL changed under us (back button, Clear): the box follows it.
    if (q !== typed.current) {
      typed.current = q;
      setSearchText(q);
    }
  }, [q]);
  useEffect(() => {
    if (searchText === typed.current) return;
    const send = () => {
      if (typed.current === searchText) return;
      typed.current = searchText;
      write({ q: searchText });
    };
    const timer = setTimeout(send, SEARCH_DELAY_MS);
    // A click (or Enter) before typing rests — a row opened from the results —
    // sends the search at once, before the click's own navigation, so that one
    // is the last and wins. Sent after it, the search put the list back on
    // screen (the 2026-10-28 full e2e, TC-FUND-01). The address keeps the
    // search, so Back returns to the list as it was. On the click and not on
    // the press before it: a list that changed between the two moved the row
    // from under the finger, and the tap was lost (2026-12-31).
    const now = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Enter') return;
      clearTimeout(timer);
      send();
    };
    document.addEventListener('click', now, true);
    document.addEventListener('keydown', now, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', now, true);
      document.removeEventListener('keydown', now, true);
    };
  }, [searchText, write]);

  const clearWith = (also: string[]) => {
    typed.current = '';
    setSearchText('');
    write(Object.fromEntries(['q', 'sort', ...filterNames, ...also].map((n) => [n, null])));
  };
  const clearFilters = () => write(Object.fromEntries(filterNames.map((n) => [n, null])));

  // The filters narrowing the list beyond how it opens. "All" narrows nothing,
  // whatever the list opens on; the two ends of a date range are one filter.
  const activeFilters = new Set(
    filterNames
      .filter((n) => filterValues[n] && filterValues[n] !== defaults[n] && filterValues[n].toLowerCase() !== 'all')
      .map((n) => (n === 'to' ? 'from' : n)),
  ).size;

  const filtered =
    Boolean(q.trim()) || filterNames.some((n) => filterValues[n] && filterValues[n] !== defaults[n]);

  return {
    /** A parameter as the address has it, offered or not. */
    read,
    /** The address as Next last committed it, and as last written. */
    urlKey,
    latest,
    write,
    /** The API parameters of the search, the sort and the filters. */
    sent,
    /** Any search or filter set: an empty answer means "nothing matches", not "nothing yet". */
    filtered,
    activeFilters,
    search: searchText,
    setSearch: setSearchText,
    sort,
    setSort: (value: string | null) => write({ sort: value }),
    get: (name: string) => filterValues[name] ?? '',
    set: (name: string, value: string | null) => write({ [name]: value }),
    setMany: (changes: Record<string, string | null>) => write(changes),
    /**
     * Back to how the list opens: no search, no filters, its own order (owner
     * 2026-12-22: Clear all did nothing after changing only the sort).
     */
    clear: () => clearWith([]),
    /**
     * The same, and parameters the page keeps beside them (the audit log's
     * person), in one write: a second write of the page's own would start from
     * the address before this one and put the search back.
     */
    clearWith,
    /** What `ListToolbar` says and does about them: `<ListToolbar {...list.toolbar} …>`. */
    toolbar: {
      activeFilters,
      onClear: searchText.trim() || activeFilters || sort ? () => clearWith([]) : undefined,
      onClearFilters: activeFilters ? clearFilters : undefined,
    },
  };
}
