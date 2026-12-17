'use client';

import type { ShopProduct } from '@sf/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, isNotFound } from './api';
import { useCart, type CartLine } from './cart';
import { toPiastres } from './money';
import { useNotice } from './notice';
import { useMounted } from './use-mounted';

export interface PricedLine {
  line: CartLine;
  product: ShopProduct;
  lineTotal: number; // piastres
}

/**
 * The cart's lines with today's products and prices, read from the API — never
 * from storage. A product the API no longer lists (404) is taken out of the
 * cart and the buyer is told how many went.
 */
export function useCartProducts() {
  const mounted = useMounted();
  const lines = useCart((s) => s.lines);
  const reconcile = useCart((s) => s.reconcile);
  const show = useNotice((s) => s.show);
  const [products, setProducts] = useState<Record<string, ShopProduct>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const slugKey = lines.map((l) => `${l.productId}:${l.slug}`).join('|');

  useEffect(() => {
    if (!mounted) return;
    let alive = true;
    const current = useCart.getState().lines;
    if (current.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the fetch below is the external system; an empty cart ends it before it starts
      setLoading(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    void Promise.all(
      current.map(async (l) => {
        try {
          return { l, p: await api.product(l.slug) };
        } catch (err) {
          if (isNotFound(err)) return { l, p: null as ShopProduct | null };
          throw err;
        }
      }),
    )
      .then((results) => {
        if (!alive) return;
        const next: Record<string, ShopProduct> = {};
        const gone: string[] = [];
        const slugs: Record<string, string> = {};
        for (const { l, p } of results) {
          if (!p || p.id !== l.productId) gone.push(l.productId);
          else {
            next[l.productId] = p;
            if (p.slug !== l.slug) slugs[l.productId] = p.slug;
          }
        }
        setProducts(next);
        if (gone.length) {
          reconcile(gone, slugs);
          show('cart.removedGone', 'warn', { count: gone.length });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch when the set of products changes, not when a quantity does
  }, [mounted, slugKey, tick]);

  const priced: PricedLine[] = useMemo(
    () =>
      lines
        .filter((l) => products[l.productId])
        .map((l) => ({ line: l, product: products[l.productId]!, lineTotal: toPiastres(products[l.productId]!.priceEgp) * l.qty })),
    [lines, products],
  );
  const subtotal = priced.reduce((s, p) => s + p.lineTotal, 0);
  const soldOut = priced.filter((p) => p.product.stockBand === 'OUT_OF_STOCK');
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { mounted, lines, priced, subtotal, soldOut, loading: !mounted || loading, failed, refresh };
}
