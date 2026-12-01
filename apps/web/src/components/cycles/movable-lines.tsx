'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useNumberFormat } from '@/lib/numbers';
import { moveCost, type MovableAnswer, type MovableProduct, type MovableSample, type TransferPreview } from '@/lib/stock-transfer';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { fieldValue, parseQty } from '@/components/shipment/shipment-model';
import { qtyInputClass } from '@/components/shipment/ShipmentDialog';
import { CarriedCostsTable } from './carried-costs-table';

/**
 * The pieces both dialogs that take a cycle's leftovers share — Move leftovers
 * (§8, L5) and Keep the rest open (§8, 2026-12-01): what is on the shelf and at
 * shops, read fresh; a quantity per line that starts at all of it and is never
 * overwritten once typed; the cost moving; the preview of what would be
 * carried; and the refresh after a save. Written once (CLAUDE.md §11).
 */

/** Everything a move changes on another screen: both cycles, stock, settlements, profit, funding. */
export const TRANSFER_QUERY_KEYS = [
  'cycle',
  'cycles',
  'cycle-transfers',
  'cycle-remainder',
  'settlements',
  'landedCost',
  'analytics',
  'inventory',
  'inventoryBatches',
  'shipment',
  'ledger',
];

/** The query `GET /cycles/:id/transfers/movable` is cached under. */
export const movableKey = (cycleId: string) => ['cycle-transfers', cycleId, 'movable'];

/**
 * Where a form's preview of a move is cached — outside `cycle-transfers`, so
 * refreshing the cycle's transfers after a save never asks the server again
 * for a preview of units that have just moved (spec 18, 2026-12-01).
 */
export const PREVIEW_ROOT = 'transfer-preview';
export const previewKey = (kind: 'move' | 'keep-open', cycleId: string) => [PREVIEW_ROOT, kind, cycleId];

/** A samples row's key: one product on one samples order. */
export const sampleKey = (s: { orderId: string; productId: string }) => `${s.orderId}|${s.productId}`;

export interface ChosenLines {
  lines: { productId: string; qty: number }[];
  samples: { orderId: string; productId: string; qty: number }[];
}

/**
 * What is on the shelf and at shops, as the form for it reads it.
 *
 * Read fresh on every open (spec 18, 2026-12-01): the office keeps answers a
 * minute, so a dialog reopened within one after a move showed the units it had
 * just moved and asked the server to preview them — "Only 0 … can be moved".
 * `ready` is true only once this open's own answer has landed and no read is
 * under way; the preview waits for it.
 */
export function useMovableLines(cycleId: string) {
  const query = useQuery<MovableAnswer>({
    queryKey: movableKey(cycleId),
    queryFn: () => api.get(`/cycles/${cycleId}/transfers/movable`).then((r) => r.data.data ?? r.data),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const movable = query.isFetchedAfterMount ? query.data : undefined;
  const ready = !!movable && !query.isFetching;

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [typedSamples, setTypedSamples] = useState<Record<string, string>>({});

  const products = useMemo(() => movable?.products ?? [], [movable]);
  const prefill = useMemo(
    () => Object.fromEntries(products.map((p) => [p.productId, Number(p.available)])),
    [products],
  );
  // Units out at shops (§8, owner 2026-12-01): every one starts at all the
  // shop holds, as the shelf does; a number typed is never overwritten.
  const samples = useMemo(() => movable?.samples ?? [], [movable]);
  const samplePrefill = useMemo(
    () => Object.fromEntries(samples.map((s) => [sampleKey(s), Number(s.available)])),
    [samples],
  );

  const productText = (productId: string) => fieldValue(typed, prefill, productId);
  const sampleText = (key: string) => fieldValue(typedSamples, samplePrefill, key);
  const qtyOf = (productId: string) => parseQty(productText(productId));
  const sampleQtyOf = (key: string) => parseQty(sampleText(key));

  const costOf = (line: MovableProduct | MovableSample, q: number | null) =>
    q && q > 0 ? moveCost(line, Math.min(q, Number(line.available))) : 0;
  const total =
    products.reduce((s, p) => s + costOf(p, qtyOf(p.productId)), 0) +
    samples.reduce((s, x) => s + costOf(x, sampleQtyOf(sampleKey(x))), 0);

  const chosen: ChosenLines = {
    lines: products
      .map((p) => ({ productId: p.productId, qty: qtyOf(p.productId) }))
      .filter((l): l is { productId: string; qty: number } => l.qty !== null && l.qty > 0),
    samples: samples
      .map((x) => ({ orderId: x.orderId, productId: x.productId, qty: sampleQtyOf(sampleKey(x)) }))
      .filter((l): l is { orderId: string; productId: string; qty: number } => l.qty !== null && l.qty > 0),
  };

  /**
   * What would stay behind on the giving cycle: per line, what is there less
   * what is chosen (a blank, a zero or a number that is not one leaves all of
   * it; more than there is leaves none — the server refuses that anyway).
   */
  const left = {
    shelf: products.reduce((s, p) => {
      const q = qtyOf(p.productId);
      const taken = q && q > 0 ? Math.min(q, Number(p.available)) : 0;
      return s + (Number(p.available) - taken);
    }, 0),
    shops: samples.reduce<{ shop: string; count: number }[]>((out, x) => {
      const q = sampleQtyOf(sampleKey(x));
      const taken = q && q > 0 ? Math.min(q, Number(x.available)) : 0;
      const count = Number(x.available) - taken;
      if (count <= 0) return out;
      const shop = x.branch ? `${x.shop} — ${x.branch}` : x.shop;
      const at = out.find((o) => o.shop === shop);
      if (at) at.count += count;
      else out.push({ shop, count });
      return out;
    }, []),
  };

  /**
   * Every line as the server is sent it — a zero dropped — or the product
   * whose quantity is not a number.
   */
  const collect = (): { ok: true; chosen: ChosenLines } | { ok: false; product: string } => {
    const out: ChosenLines = { lines: [], samples: [] };
    for (const p of products) {
      const qty = qtyOf(p.productId);
      if (qty === null) return { ok: false, product: p.productName };
      if (qty !== 0) out.lines.push({ productId: p.productId, qty });
    }
    for (const x of samples) {
      const qty = sampleQtyOf(sampleKey(x));
      if (qty === null) return { ok: false, product: x.productName };
      if (qty !== 0) out.samples.push({ orderId: x.orderId, productId: x.productId, qty });
    }
    return { ok: true, chosen: out };
  };

  return {
    movable,
    /** The first answer of this open has not landed: the rows' skeleton. */
    isLoading: !movable,
    ready,
    products,
    samples,
    productText,
    sampleText,
    setProduct: (productId: string, value: string) => setTyped((prev) => ({ ...prev, [productId]: value })),
    setSample: (key: string, value: string) => setTypedSamples((prev) => ({ ...prev, [key]: value })),
    qtyOf,
    sampleQtyOf,
    costOf,
    total,
    chosen,
    anyChosen: chosen.lines.length + chosen.samples.length > 0,
    left,
    collect,
  };
}

export type MovableLinesForm = ReturnType<typeof useMovableLines>;

/**
 * A preview of a move — nothing written — asked only while the form's lines
 * are this open's own and the form is not saved (spec 18). `body` is what the
 * endpoint is sent; it is part of the key.
 */
export function useMovePreview<T>({
  kind,
  cycleId,
  url,
  body,
  enabled,
}: {
  kind: 'move' | 'keep-open';
  cycleId: string;
  url: string;
  body: object;
  enabled: boolean;
}) {
  return useQuery<T>({
    queryKey: [...previewKey(kind, cycleId), body],
    queryFn: () => api.post(url, body).then((r) => r.data.data ?? r.data),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/**
 * After a move was accepted (spec 18): the form's previews are cancelled and
 * dropped first — they priced units that have just moved, and asking again
 * would be refused — then every screen the move changed is read again.
 */
export async function refreshAfterMove(queryClient: QueryClient) {
  await queryClient.cancelQueries({ queryKey: [PREVIEW_ROOT] });
  queryClient.removeQueries({ queryKey: [PREVIEW_ROOT] });
  for (const key of TRANSFER_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
}

/** Products the move list shows while the cycle's shelf loads. */
const MOVE_SKELETON_ROWS = 3;

/**
 * One `move-row` below, traced: the product and its on-shelf line beside the
 * 7rem quantity input (text-base on a phone, text-sm from md, as
 * `qtyInputClass`). Change one, change the other.
 */
function MoveRowSkeleton() {
  return (
    <div data-testid="skeleton-row" className="grid grid-cols-[1fr_7rem] items-center gap-3">
      <div className="min-w-0">
        <SkeletonText className="w-40" />
        <SkeletonText size="xs" className="w-24" />
      </div>
      <Skeleton className="h-[42px] w-full rounded-lg md:h-[38px]" />
    </div>
  );
}

export function MovableLinesSkeleton() {
  return (
    <SkeletonRegion className="space-y-2">
      {repeat(MOVE_SKELETON_ROWS, (i) => <MoveRowSkeleton key={i} />)}
    </SkeletonRegion>
  );
}

/**
 * The quantities: a line per product on the shelf, then a line per product at
 * each shop, each with what moving it costs; then the total. `onEdit` runs on
 * every keystroke (the dialogs clear their refusal).
 */
export function MovableLinesFields({
  form,
  onEdit,
  totalLabel,
}: {
  form: MovableLinesForm;
  onEdit?: () => void;
  totalLabel: string;
}) {
  const t = useTranslations('transfers');
  const tph = useTranslations('placeholders');
  const { formatNumber } = useNumberFormat();
  const fmt = (n: number | string) => formatNumber(Number(n), { maximumFractionDigits: 3 });

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">{t('qtyPerProduct')}</p>
      {form.products.length > 0 && (
        <ul className="space-y-2">
          {form.products.map((p) => {
            const inputId = `move-qty-${p.productId}`;
            const cost = form.costOf(p, form.qtyOf(p.productId));
            return (
              <li key={p.productId} data-testid="move-row" data-product={p.productName} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                <label htmlFor={inputId} className="min-w-0 text-sm">
                  <span className="block break-words font-medium text-foreground">
                    <LatinText>{p.productName}</LatinText>
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t('onShelf', { count: fmt(p.available) })}
                    {cost > 0 ? (
                      <>
                        {' · '}
                        <Money value={cost} />
                      </>
                    ) : null}
                  </span>
                </label>
                <input
                  id={inputId}
                  data-testid="move-qty"
                  data-product={p.productName}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={tph('quantitySmall')}
                  value={form.productText(p.productId)}
                  onChange={(e) => {
                    form.setProduct(p.productId, e.target.value);
                    onEdit?.();
                  }}
                  className={qtyInputClass}
                />
              </li>
            );
          })}
        </ul>
      )}
      {form.samples.length > 0 && (
        <div data-testid="move-samples" className={form.products.length > 0 ? 'mt-4' : undefined}>
          <p className="mb-1 text-sm font-medium text-foreground">{t('samplesAtShops')}</p>
          <p className="mb-2 text-xs text-muted-foreground">{t('samplesHint')}</p>
          <ul className="space-y-2">
            {form.samples.map((x) => {
              const key = sampleKey(x);
              const inputId = `move-sample-${x.orderId}-${x.productId}`;
              const cost = form.costOf(x, form.sampleQtyOf(key));
              return (
                <li key={key} data-testid="move-sample-row" data-product={x.productName} data-shop={x.shop} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                  <label htmlFor={inputId} className="min-w-0 text-sm">
                    <span className="block break-words font-medium text-foreground">
                      <LatinText>{x.productName}</LatinText>
                    </span>
                    <span className="block break-words text-xs text-muted-foreground">
                      {t('atShop', { count: fmt(x.available), shop: x.branch ? `${x.shop} — ${x.branch}` : x.shop })}
                      {cost > 0 ? (
                        <>
                          {' · '}
                          <Money value={cost} />
                        </>
                      ) : null}
                    </span>
                  </label>
                  <input
                    id={inputId}
                    data-testid="move-sample-qty"
                    data-product={x.productName}
                    data-shop={x.shop}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={tph('quantitySmall')}
                    value={form.sampleText(key)}
                    onChange={(e) => {
                      form.setSample(key, e.target.value);
                      onEdit?.();
                    }}
                    className={qtyInputClass}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p data-testid="move-total" className="mt-3 text-end text-sm text-foreground">
        {totalLabel} <Money value={form.total} />
      </p>
    </div>
  );
}

/**
 * The costs the move would carry, before confirming (§8, 2026-12-01): the
 * table, or "No costs to carry", or why the server would refuse — its own
 * words. While the first answer loads, the table's shape.
 */
export function CarryPreview({
  preview,
  loading,
  error,
  cycleCode,
}: {
  preview: Pick<TransferPreview, 'totalCostEgp' | 'carry'> | undefined;
  loading: boolean;
  error: unknown;
  cycleCode: string;
}) {
  const t = useTranslations('transfers');
  const apiError = useApiError();
  if (error) {
    return (
      <p data-testid="carry-preview-refused" className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
        {apiError(error, t('carryPreviewFailed'))}
      </p>
    );
  }
  if (loading || !preview) {
    return (
      <SkeletonRegion className="space-y-1">
        {repeat(3, (i) => (
          <SkeletonText key={i} className="w-full" />
        ))}
      </SkeletonRegion>
    );
  }
  const carry = preview.carry;
  if (!carry || carry.lines.length === 0 || Number(carry.totalEgp) === 0) {
    return (
      <p data-testid="carry-none" className="text-sm text-muted-foreground">
        {t('carryNothing')}
      </p>
    );
  }
  const gain = Number(carry.totalEgp) < 0;
  return (
    <div data-testid="carry-preview" className="space-y-2">
      <p className="text-sm text-foreground">
        {t.rich(gain ? 'carrySummaryGain' : 'carrySummary', {
          moved: () => <Money value={preview.totalCostEgp} />,
          goods: () => <Money value={carry.goodsCostEgp} />,
          amount: () => <Money value={Math.abs(Number(carry.totalEgp))} />,
        })}
      </p>
      <CarriedCostsTable lines={carry.lines} share={Number(carry.share)} totalEgp={carry.totalEgp} fromCode={cycleCode} />
    </div>
  );
}
