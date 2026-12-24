'use client';

import type { ShopProduct } from '@sf/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const keyOf = (l: CartLine) => `${l.productId}:${l.slug}`;

/**
 * The cart's lines with today's products and prices, read from the API — never
 * from storage. A product the API no longer lists (404) is taken out of the
 * cart and the buyer is told how many went.
 *
 * Only a line that was not read yet is asked for, so taking one out leaves the
 * others, and their prices, on screen. One put back shows what was read before
 * and is read again behind it: it may have sold out meanwhile.
 */
export function useCartProducts() {
  const mounted = useMounted();
  const lines = useCart((s) => s.lines);
  const reconcile = useCart((s) => s.reconcile);
  const show = useNotice((s) => s.show);
  const [products, setProducts] = useState<Record<string, ShopProduct>>({});
  const [reloading, setReloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const read = useRef(new Set<string>());
  const slugKey = lines.map(keyOf).join('|');

  useEffect(() => {
    if (!mounted) return;
    const current = useCart.getState().lines;
    read.current = new Set(current.map(keyOf).filter((k) => read.current.has(k)));
    const wanted = current.filter((l) => !read.current.has(keyOf(l)));
    if (wanted.length === 0) return;
    // Every price is on screen already: a failed second read is no reason to take the cart away.
    const quiet = !reloading && wanted.every((l) => products[l.productId]);
    let alive = true;
    void Promise.all(
      wanted.map(async (l) => {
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
            read.current.add(keyOf({ ...l, slug: p.slug }));
          }
        }
        setProducts((known) => ({ ...known, ...next }));
        if (gone.length || Object.keys(slugs).length) reconcile(gone, slugs);
        if (gone.length) show('cart.removedGone', 'warn', { count: gone.length });
        setFailed(false);
        setReloading(false);
      })
      .catch(() => {
        if (!alive || quiet) return;
        setFailed(true);
        setReloading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when the set of products changes, not when a quantity does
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
  const missing = lines.some((l) => !products[l.productId]);
  const refresh = useCallback(() => {
    read.current.clear();
    setFailed(false);
    setReloading(true);
    setTick((n) => n + 1);
  }, []);
  return { mounted, lines, priced, subtotal, soldOut, loading: !mounted || (reloading && lines.length > 0) || (missing && !failed), failed, refresh };
}
