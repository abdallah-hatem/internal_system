'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useNumberFormat } from '@/lib/numbers';
import { moveCost, type MovableAnswer, type MovableProduct, type MovableSample, type TransferPreview } from '@/lib/stock-transfer';
import { EffectRow, QtyHeading, QtyList, QtyStepper } from '@/components/ui/form-parts';
import { EffectFigure } from '@/components/ui/popup-fields';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { fieldValue as typedOrAll, parseQty } from '@/components/shipment/shipment-model';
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

const fieldValue = (typed: Record<string, string>, prefill: Record<string, number>, id: string, fromNone: boolean) =>
  fromNone && !Object.hasOwn(typed, id) ? '0' : typedOrAll(typed, prefill, id);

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
  // "Take none" was pressed: a line not typed in stands at 0, also one that
  // turns up later, when the shelf is read again.
  const [fromNone, setFromNone] = useState(false);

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

  const productText = (productId: string) => fieldValue(typed, prefill, productId, fromNone);
  const sampleText = (key: string) => fieldValue(typedSamples, samplePrefill, key, fromNone);
  const qtyOf = (productId: string) => parseQty(productText(productId));
  const sampleQtyOf = (key: string) => parseQty(sampleText(key));

  const costOf = (line: MovableProduct | MovableSample, q: number | null) =>
    q && q > 0 ? moveCost(line, Math.min(q, Number(line.available))) : 0;
  const total =
    products.reduce((s, p) => s + costOf(p, qtyOf(p.productId)), 0) +
    samples.reduce((s, x) => s + costOf(x, sampleQtyOf(sampleKey(x))), 0);

  // How many units go, counted as their cost is: never more than there is.
  const unitsOf = (line: MovableProduct | MovableSample, q: number | null) =>
    q && q > 0 ? Math.min(q, Number(line.available)) : 0;
  const units =
    products.reduce((s, p) => s + unitsOf(p, qtyOf(p.productId)), 0) +
    samples.reduce((s, x) => s + unitsOf(x, sampleQtyOf(sampleKey(x))), 0);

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

  const start = (none: boolean) => {
    setTyped({});
    setTypedSamples({});
    setFromNone(none);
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
    /** Every line to all there is, or to none, to pick a few from. What was typed goes. */
    takeAll: () => start(false),
    takeNone: () => start(true),
    qtyOf,
    sampleQtyOf,
    costOf,
    total,
    units,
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

/** The form below while the shelf loads, traced: change one, change the other. */
export function MovableFormSkeleton() {
  return (
    <SkeletonRegion className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div>
          <SkeletonText className="w-20" />
          <Skeleton className="mt-1 h-11 w-full rounded-lg sm:h-10" />
        </div>
        <div>
          <SkeletonText className="mb-2 w-32" lineClassName="min-h-9" />
          <div className="divide-y divide-border rounded-xl border border-border">
            {repeat(MOVE_SKELETON_ROWS, (i) => (
              <div key={i} data-testid="skeleton-row" className="flex items-center justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <SkeletonText className="w-3/5" />
                  <SkeletonText size="xs" className="w-2/5" />
                </div>
                <Skeleton className="h-11 w-36 rounded-lg sm:h-9 sm:w-32" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-3 rounded-xl bg-muted p-4">
        <SkeletonText size="xl" className="w-28" />
        <Skeleton className="h-9 w-44 max-w-full" />
        <SkeletonText className="w-32" />
        <SkeletonText className="w-full" />
      </div>
    </SkeletonRegion>
  );
}

/** One product (at one shop, for samples): its name, where it is and what it costs, and how many go. */
function LineRow({
  testId,
  inputId,
  inputTestId,
  product,
  shop,
  where,
  cost,
  available,
  value,
  qty,
  onChange,
}: {
  testId: string;
  inputId: string;
  inputTestId: string;
  product: string;
  shop?: string;
  where: string;
  cost: number;
  available: number;
  value: string;
  qty: number | null;
  onChange: (value: string) => void;
}) {
  const tph = useTranslations('placeholders');
  return (
    <li data-testid={testId} data-product={product} data-shop={shop} className="flex items-center justify-between gap-3 px-3.5 py-3">
      <label htmlFor={inputId} className="min-w-0 flex-1">
        <span className="block text-sm font-semibold break-words text-foreground">
          <LatinText>{product}</LatinText>
        </span>
        <span className="block text-xs break-words text-muted-foreground">
          {where}
          {cost > 0 ? (
            <>
              {' · '}
              <Money value={cost} />
            </>
          ) : null}
        </span>
      </label>
      <QtyStepper
        id={inputId}
        of={shop ? `${product} — ${shop}` : product}
        value={value}
        onChange={onChange}
        max={available}
        invalid={qty === null || qty < 0 || qty > available}
        placeholder={tph('quantitySmall')}
        inputProps={{ 'data-testid': inputTestId, 'data-product': product, 'data-shop': shop }}
      />
    </li>
  );
}

/**
 * The quantities: a line per product on the shelf, then a line per product at
 * each shop, each with what moving it costs. "Take none" empties them all, to
 * pick a few; "Take all" puts them back. `onEdit` runs on every change (the
 * dialogs clear their refusal).
 */
export function MovableLinesFields({ form, onEdit }: { form: MovableLinesForm; onEdit?: () => void }) {
  const t = useTranslations('transfers');
  const { formatNumber } = useNumberFormat();
  const fmt = (n: number | string) => formatNumber(Number(n), { maximumFractionDigits: 3 });
  const edit = (change: () => void) => () => {
    change();
    onEdit?.();
  };

  return (
    <div>
      <QtyHeading
        label={t('qtyPerProduct')}
        action={
          form.anyChosen
            ? { label: t('takeNone'), onClick: edit(form.takeNone), testId: 'move-take-none' }
            : { label: t('takeAll'), onClick: edit(form.takeAll), testId: 'move-take-all' }
        }
      />
      {form.products.length > 0 && (
        <QtyList>
          {form.products.map((p) => {
            const q = form.qtyOf(p.productId);
            return (
              <LineRow
                key={p.productId}
                testId="move-row"
                inputId={`move-qty-${p.productId}`}
                inputTestId="move-qty"
                product={p.productName}
                where={t('onShelf', { count: fmt(p.available) })}
                cost={form.costOf(p, q)}
                available={Number(p.available)}
                value={form.productText(p.productId)}
                qty={q}
                onChange={(v) => edit(() => form.setProduct(p.productId, v))()}
              />
            );
          })}
        </QtyList>
      )}
      {form.samples.length > 0 && (
        <div data-testid="move-samples" className={form.products.length > 0 ? 'mt-4' : undefined}>
          <p className="text-sm font-medium text-foreground">{t('samplesAtShops')}</p>
          <p className="mb-2 text-xs text-muted-foreground">{t('samplesHint')}</p>
          <QtyList>
            {form.samples.map((x) => {
              const key = sampleKey(x);
              const q = form.sampleQtyOf(key);
              return (
                <LineRow
                  key={key}
                  testId="move-sample-row"
                  inputId={`move-sample-${x.orderId}-${x.productId}`}
                  inputTestId="move-sample-qty"
                  product={x.productName}
                  shop={x.shop}
                  where={t('atShop', { count: fmt(x.available), shop: x.branch ? `${x.shop} — ${x.branch}` : x.shop })}
                  cost={form.costOf(x, q)}
                  available={Number(x.available)}
                  value={form.sampleText(key)}
                  qty={q}
                  onChange={(v) => edit(() => form.setSample(key, v))()}
                />
              );
            })}
          </QtyList>
        </div>
      )}
    </div>
  );
}

/** The top of the panel beside the quantities: what they come to at landed cost, and how many units. */
export function MovingFigures({ form }: { form: MovableLinesForm }) {
  const t = useTranslations('transfers');
  const { formatNumber } = useNumberFormat();
  return (
    <>
      <EffectFigure testId="move-total" value={form.total} unit={t('egpAtLanded')} />
      <EffectRow testId="move-units" label={t('units')} value={formatNumber(form.units, { maximumFractionDigits: 3 })} />
    </>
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
      <p data-testid="carry-preview-refused" className="rounded-lg bg-card px-3 py-2 text-xs text-muted-foreground">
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
      <p className="text-foreground">
        {t.rich(gain ? 'carrySummaryGain' : 'carrySummary', {
          moved: () => <Money value={preview.totalCostEgp} />,
          goods: () => <Money value={carry.goodsCostEgp} />,
          amount: () => <Money value={Math.abs(Number(carry.totalEgp))} />,
        })}
      </p>
      <div className="rounded-lg bg-card">
        <CarriedCostsTable compact lines={carry.lines} share={Number(carry.share)} totalEgp={carry.totalEgp} fromCode={cycleCode} />
      </div>
    </div>
  );
}
