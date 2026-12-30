import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { address, useAddress } from '@/test/address';
import { oneOf, useListAddress } from './list-address';

/**
 * What narrows a screen is in the address (owner 2026-12-30: "why in website cms
 * filters and sort not in url like rest of the admin"). The paged lists' own
 * tests are `server-list.test.tsx`; these are the parts a whole list and a lone
 * filter use.
 */

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => window.location.pathname,
  useSearchParams: () => useAddress(),
}));

const open = (at: string) => window.history.replaceState(null, '', at);
const show = () =>
  renderHook(() =>
    useListAddress({
      filters: { stock: oneOf('stock', ['in', 'out']), period: oneOf('period', ['month', 'quarter']), who: 'personId' },
      defaults: { period: 'quarter' },
    }),
  );

beforeEach(() => open('/en/website'));
afterEach(cleanup);

describe('useListAddress', () => {
  it('writes a filter to the address, and a second visit reads it back', () => {
    const { result, unmount } = show();
    act(() => result.current.set('stock', 'out'));
    act(() => result.current.set('who', 'p1'));
    expect(address()).toBe('/en/website?stock=out&who=p1');
    unmount();
    const again = show().result.current;
    expect(again.get('stock')).toBe('out');
    expect(again.sent).toEqual({ stock: 'out', personId: 'p1', period: 'quarter' });
    expect(again.activeFilters).toBe(2);
  });

  it('a value nobody offers is no value: nothing sent, nothing said to be on', () => {
    open('/en/website?stock=maybe&period=century');
    const { result } = show();
    expect(result.current.get('stock')).toBe('');
    expect(result.current.get('period')).toBe('quarter');
    expect(result.current.sent).toEqual({ period: 'quarter' });
    expect([result.current.activeFilters, result.current.filtered]).toEqual([0, false]);
  });

  it('two changes at once keep both, and leave what is not theirs alone', () => {
    open('/en/website?tab=shop');
    const { result } = show();
    act(() => {
      result.current.set('stock', 'in');
      result.current.set('period', 'month');
    });
    expect(address()).toBe('/en/website?tab=shop&stock=in&period=month');
    act(() => result.current.clear());
    expect(address()).toBe('/en/website?tab=shop');
  });

  it('choosing what it opens on takes it off the address', () => {
    open('/en/website?period=month');
    const { result } = show();
    act(() => result.current.set('period', 'quarter'));
    expect(address()).toBe('/en/website');
  });

  it('the search answers each key at once, and is in the address when typing rests', async () => {
    const { result } = show();
    act(() => result.current.setSearch('q'));
    act(() => result.current.setSearch('q58 & y20'));
    expect(result.current.search).toBe('q58 & y20');
    expect(address()).toBe('/en/website');
    await waitFor(() => expect(address()).toBe('/en/website?q=q58+%26+y20'));
    expect(result.current.sent.search).toBe('q58 & y20');
  });
});
