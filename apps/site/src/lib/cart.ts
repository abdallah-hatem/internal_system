'use client';

import { SHOP_MAX_LINES, SHOP_MAX_QTY_PER_LINE, type ShopProduct } from '@sf/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { deviceStorage } from './storage';

/**
 * The cart lives in this browser only. A line keeps the product's id, slug and
 * quantity — never a price or a name: those are read from the API every time,
 * so a price changed since the line was added, or edited in storage, is never
 * believed (plan §4).
 */
export interface CartLine {
  productId: string;
  slug: string;
  qty: number;
}

export function clampQty(qty: number): number {
  if (!Number.isFinite(qty)) return 1;
  return Math.min(SHOP_MAX_QTY_PER_LINE, Math.max(1, Math.floor(qty)));
}

/** Lines read back from storage are checked: anything malformed is dropped, quantities are capped again. */
export function sanitiseLines(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CartLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { productId, slug, qty } = item as Record<string, unknown>;
    if (typeof productId !== 'string' || typeof slug !== 'string' || typeof qty !== 'number') continue;
    if (seen.has(productId) || out.length >= SHOP_MAX_LINES) continue;
    seen.add(productId);
    out.push({ productId, slug, qty: clampQty(qty) });
  }
  return out;
}

/** `capped`: some of it went in, up to the most a line holds. `atMost`: the line was already there, so nothing did. */
export type AddResult = 'added' | 'capped' | 'atMost' | 'full';

/** A line taken out, and where it stood, so Undo can put it back. */
export interface TakenLine {
  line: CartLine;
  at: number;
}

interface CartState {
  lines: CartLine[];
  /** Adds qty of a product; the line never goes past SHOP_MAX_QTY_PER_LINE. */
  add: (product: Pick<ShopProduct, 'id' | 'slug'>, qty?: number) => AddResult;
  setQty: (productId: string, qty: number) => void;
  /** Takes a line out and hands it back for `restore`; null when it was not there. */
  remove: (productId: string) => TakenLine | null;
  /** Back at its place. A line the buyer added again meanwhile is left as it is. False when the cart filled up. */
  restore: (taken: TakenLine) => boolean;
  /** Drops lines whose product is gone; keeps the slug fresh when it changed. */
  reconcile: (gone: string[], slugs?: Record<string, string>) => void;
  clear: () => void;
}

export const CART_STORAGE_KEY = 'sf-cart';

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      add: (product, qty = 1) => {
        const lines = get().lines;
        const line = lines.find((l) => l.productId === product.id);
        if (!line) {
          if (lines.length >= SHOP_MAX_LINES) return 'full';
          const want = Math.max(1, Math.floor(qty));
          set({ lines: [...lines, { productId: product.id, slug: product.slug, qty: clampQty(want) }] });
          return want > SHOP_MAX_QTY_PER_LINE ? 'capped' : 'added';
        }
        if (line.qty >= SHOP_MAX_QTY_PER_LINE) return 'atMost';
        const want = line.qty + Math.max(1, Math.floor(qty));
        set({ lines: lines.map((l) => (l.productId === product.id ? { ...l, qty: clampQty(want) } : l)) });
        return want > SHOP_MAX_QTY_PER_LINE ? 'capped' : 'added';
      },
      setQty: (productId, qty) =>
        set({ lines: get().lines.map((l) => (l.productId === productId ? { ...l, qty: clampQty(qty) } : l)) }),
      remove: (productId) => {
        const lines = get().lines;
        const at = lines.findIndex((l) => l.productId === productId);
        if (at < 0) return null;
        set({ lines: lines.filter((_, n) => n !== at) });
        return { line: lines[at]!, at };
      },
      restore: ({ line, at }) => {
        const lines = get().lines;
        if (lines.some((l) => l.productId === line.productId)) return true;
        if (lines.length >= SHOP_MAX_LINES) return false;
        set({ lines: [...lines.slice(0, at), line, ...lines.slice(at)] });
        return true;
      },
      reconcile: (gone, slugs = {}) =>
        set({
          lines: get()
            .lines.filter((l) => !gone.includes(l.productId))
            .map((l) => (slugs[l.productId] ? { ...l, slug: slugs[l.productId]! } : l)),
        }),
      clear: () => set({ lines: [] }),
    }),
    {
      name: CART_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => deviceStorage),
      partialize: (s) => ({ lines: s.lines }),
      merge: (persisted, current) => ({
        ...current,
        lines: sanitiseLines((persisted as { lines?: unknown } | undefined)?.lines),
      }),
    },
  ),
);

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((n, l) => n + l.qty, 0);
}
