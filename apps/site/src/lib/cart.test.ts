import { SHOP_MAX_LINES, SHOP_MAX_QTY_PER_LINE } from '@sf/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CART_STORAGE_KEY, useCart } from './cart';

const p = (n: number) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, slug: `p-${n}` });

beforeEach(() => {
  useCart.setState({ lines: [] });
  localStorage.clear();
});

describe('cart', () => {
  it('caps a line at SHOP_MAX_QTY_PER_LINE however it is reached', () => {
    const { add, setQty } = useCart.getState();
    expect(add(p(1), 7)).toBe('added');
    expect(add(p(1), 5)).toBe('capped');
    expect(useCart.getState().lines[0]!.qty).toBe(SHOP_MAX_QTY_PER_LINE);
    setQty(p(1).id, 50);
    expect(useCart.getState().lines[0]!.qty).toBe(SHOP_MAX_QTY_PER_LINE);
    setQty(p(1).id, 0);
    expect(useCart.getState().lines[0]!.qty).toBe(1);
    setQty(p(1).id, -3);
    expect(useCart.getState().lines[0]!.qty).toBe(1);
  });

  it('says when nothing went in: the line was already at the most', () => {
    const { add } = useCart.getState();
    expect(add(p(1), 8)).toBe('added');
    expect(add(p(1), 3)).toBe('capped'); // two of the three went in
    expect(add(p(1))).toBe('atMost');
    expect(add(p(1), 10)).toBe('atMost');
    expect(useCart.getState().lines).toEqual([{ productId: p(1).id, slug: 'p-1', qty: SHOP_MAX_QTY_PER_LINE }]);
    expect(add(p(2), 11)).toBe('capped');
  });

  describe('putting back a line that was taken out', () => {
    const fill = (n: number) => { for (let i = 1; i <= n; i++) useCart.getState().add(p(i), i); };
    const ids = () => useCart.getState().lines.map((l) => `${l.slug}x${l.qty}`);

    it('puts it back on an iPhone from before 2022 too, which has no toSpliced', () => {
      const newer = Object.getOwnPropertyDescriptor(Array.prototype, 'toSpliced')!;
      Reflect.deleteProperty(Array.prototype, 'toSpliced');
      try {
        useCart.setState({ lines: ['a', 'b', 'c'].map((id) => ({ productId: id, slug: id, qty: 1 })) });
        const { remove, restore } = useCart.getState();
        expect(restore(remove('b')!)).toBe(true);
        expect(useCart.getState().lines.map((l) => l.productId)).toEqual(['a', 'b', 'c']);
      } finally {
        Object.defineProperty(Array.prototype, 'toSpliced', newer);
      }
    });

    it('goes back to its place with its quantity', () => {
      fill(3);
      const { remove, restore } = useCart.getState();
      const taken = remove(p(2).id)!;
      expect(ids()).toEqual(['p-1x1', 'p-3x3']);
      expect(restore(taken)).toBe(true);
      expect(ids()).toEqual(['p-1x1', 'p-2x2', 'p-3x3']);
    });

    it('works for the only line, and at the end when the cart got shorter meanwhile', () => {
      fill(3);
      const { remove, restore } = useCart.getState();
      const last = remove(p(3).id)!;
      remove(p(1).id);
      remove(p(2).id);
      expect(ids()).toEqual([]);
      restore(last);
      expect(ids()).toEqual(['p-3x3']);
    });

    it('never makes a second line, nor touches one the buyer added again', () => {
      fill(2);
      const { remove, restore, add } = useCart.getState();
      const taken = remove(p(2).id)!;
      add(p(2), 5);
      restore(taken);
      restore(taken);
      expect(ids()).toEqual(['p-1x1', 'p-2x5']);
    });

    it('does not go past the most lines a cart holds', () => {
      const { remove, restore, add } = useCart.getState();
      for (let i = 0; i < SHOP_MAX_LINES; i++) add(p(i));
      const taken = remove(p(0).id)!;
      add(p(500));
      expect(restore(taken)).toBe(false);
      expect(useCart.getState().lines).toHaveLength(SHOP_MAX_LINES);
    });

    it('nothing was there to take out: nothing to put back', () => {
      fill(1);
      expect(useCart.getState().remove(p(9).id)).toBeNull();
      expect(ids()).toEqual(['p-1x1']);
    });
  });

  it('refuses a line past SHOP_MAX_LINES', () => {
    const { add } = useCart.getState();
    for (let i = 0; i < SHOP_MAX_LINES; i++) add(p(i));
    expect(add(p(999))).toBe('full');
    expect(useCart.getState().lines).toHaveLength(SHOP_MAX_LINES);
  });

  it('survives a reload: the lines come back from what was stored', async () => {
    useCart.getState().add(p(1), 3);
    useCart.getState().add(p(2));
    // A reload: memory is gone, storage is what the cart itself wrote.
    const stored = localStorage.getItem(CART_STORAGE_KEY)!;
    useCart.setState({ lines: [] });
    localStorage.setItem(CART_STORAGE_KEY, stored);
    await useCart.persist.rehydrate();
    expect(useCart.getState().lines).toEqual([
      { productId: p(1).id, slug: 'p-1', qty: 3 },
      { productId: p(2).id, slug: 'p-2', qty: 1 },
    ]);
  });

  it('stores no price, and a tampered quantity or price in storage is not believed', async () => {
    useCart.getState().add(p(1), 2);
    const stored = localStorage.getItem(CART_STORAGE_KEY)!;
    expect(stored).not.toMatch(/price/i);
    localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify({ state: { lines: [{ productId: p(1).id, slug: 'p-1', qty: 99, priceEgp: '1.00' }, { productId: 42, slug: 'x', qty: 1 }, 'junk'] }, version: 1 }),
    );
    await useCart.persist.rehydrate();
    expect(useCart.getState().lines).toEqual([{ productId: p(1).id, slug: 'p-1', qty: SHOP_MAX_QTY_PER_LINE }]);
  });

  it('drops the lines of products that vanished', () => {
    const { add, reconcile } = useCart.getState();
    add(p(1));
    add(p(2));
    reconcile([p(1).id]);
    expect(useCart.getState().lines.map((l) => l.productId)).toEqual([p(2).id]);
  });
});

/** 2026-12-27: a headset added in one tab was lost when a bag was added in another. */
describe('one cart for every tab', () => {
  const ids = () => useCart.getState().lines.map((l) => l.productId);
  /** What another tab writes. A browser tells the other tabs; `told: false` is a phone's sleeping tab. */
  const elsewhere = (lines: { productId: string; slug: string; qty: number }[], { told = true } = {}) => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ state: { lines }, version: 1 }));
    if (told) window.dispatchEvent(new StorageEvent('storage', { key: CART_STORAGE_KEY }));
  };
  const line = (i: number, qty = 1) => ({ productId: p(i).id, slug: `p-${i}`, qty });

  it('shows what another tab added, at once', () => {
    elsewhere([line(1, 2)]);
    expect(useCart.getState().lines).toEqual([line(1, 2)]);
  });

  it('a tab that was not told adds to the cart as it is now, not as it was', () => {
    useCart.getState().add(p(1));
    elsewhere([line(1), line(2)], { told: false });
    useCart.getState().add(p(3));
    expect(ids()).toEqual([p(1).id, p(2).id, p(3).id]);
  });

  it('nor does it bring back what another tab removed or already ordered', () => {
    useCart.getState().add(p(1));
    useCart.getState().add(p(2));
    elsewhere([line(2)], { told: false });
    useCart.getState().setQty(p(2).id, 3);
    expect(useCart.getState().lines).toEqual([line(2, 3)]);
    elsewhere([], { told: false });
    useCart.getState().remove(p(2).id);
    expect(ids()).toEqual([]);
  });

  it('an order placed in one tab empties the other; so does clearing the browser', () => {
    useCart.getState().add(p(1));
    elsewhere([]);
    expect(ids()).toEqual([]);
    useCart.getState().add(p(1));
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(ids()).toEqual([]);
  });

  it('a tab waking up, or shown by the Back button, reads it again', () => {
    elsewhere([line(5)], { told: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ids()).toEqual([p(5).id]);
    elsewhere([line(6)], { told: false });
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(ids()).toEqual([p(6).id]);
  });

  it('what another tab wrote is checked like anything stored', () => {
    elsewhere([line(1, 999), { productId: 'junk' } as never]);
    expect(useCart.getState().lines).toEqual([line(1, SHOP_MAX_QTY_PER_LINE)]);
  });

  it('with storage blocked the cart still works in its own tab', () => {
    const none = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    useCart.setState({ lines: [] });
    useCart.getState().add(p(1));
    useCart.getState().add(p(2));
    expect(ids()).toEqual([p(1).id, p(2).id]);
    none.mockRestore();
  });
});
