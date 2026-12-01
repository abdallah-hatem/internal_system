'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { businessToday } from '@/lib/dates';
import { useAllRecords } from '@/lib/list-all';
import { useNumberFormat } from '@/lib/numbers';
import { moveCost, transferTargets, type MovableAnswer, type TransferPreview } from '@/lib/stock-transfer';
import { Checkbox } from '@/components/ui/checkbox';
import { CarriedCostsTable } from './carried-costs-table';
import { Link } from '@/i18n/navigation';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { fieldValue, parseQty } from '@/components/shipment/shipment-model';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { qtyInputClass } from '@/components/shipment/ShipmentDialog';

/** Everything a move changes on another screen: both cycles, stock, settlements, profit, funding. */
export const TRANSFER_QUERY_KEYS = [
  'cycle',
  'cycles',
  'cycle-transfers',
  'settlements',
  'landedCost',
  'analytics',
  'inventory',
  'inventoryBatches',
  'shipment',
];

/** The query `GET /cycles/:id/transfers/movable` is cached under. */
export const movableKey = (cycleId: string) => ['cycle-transfers', cycleId, 'movable'];

/** A samples row's key: one product on one samples order. */
const sampleKey = (s: { orderId: string; productId: string }) => `${s.orderId}|${s.productId}`;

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

/**
 * Move a cycle's leftovers to another cycle at their cost (BUSINESS_LOGIC §8,
 * L5): pick the cycle that takes them — or start a new one for them through
 * the wizard — the day, why, and per product how many. Every product starts at
 * all of it, the usual case; a number typed is never overwritten.
 *
 * The server has the last word on every rule (`StockTransfersService`); a
 * refusal is shown here, translated, with the dialog left open. When the cycle
 * cannot hand anything on at all, the dialog says why instead of a form.
 *
 * `onSaved` runs once the server accepted the move, before the dialog closes,
 * so a caller can tell a save from a cancel (the unsold-stock prompt retries
 * paying out after a save).
 */
export function MoveLeftoversDialog({
  cycleId,
  cycleCode,
  initialTargetId,
  onSaved,
  onClose,
}: {
  cycleId: string;
  cycleCode: string;
  initialTargetId?: string;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('transfers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { formatNumber } = useNumberFormat();

  const { data: movable, isLoading } = useQuery<MovableAnswer>({
    queryKey: movableKey(cycleId),
    queryFn: () => api.get(`/cycles/${cycleId}/transfers/movable`).then((r) => r.data.data ?? r.data),
  });
  const { items: cycles } = useAllRecords(['cycles'], '/cycles');
  const targets = useMemo(
    () => transferTargets((Array.isArray(cycles) ? cycles : []) as { id: string; code: string; status: string }[], cycleId),
    [cycles, cycleId],
  );

  const [toCycleId, setToCycleId] = useState(initialTargetId ?? '');
  const [movedOn, setMovedOn] = useState(() => businessToday());
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [typedSamples, setTypedSamples] = useState<Record<string, string>>({});
  // Carry their share of this cycle's costs (§8, owner 2026-12-01): on by
  // default — the owner asked for the move "all in one go".
  const [carry, setCarry] = useState(true);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const products = useMemo(() => movable?.products ?? [], [movable]);
  const prefill = useMemo(
    () => Object.fromEntries(products.map((p) => [p.productId, Number(p.available)])),
    [products],
  );
  const qtyOf = (productId: string) => parseQty(fieldValue(typed, prefill, productId));
  // Units out at shops (§8, owner 2026-12-01): every one starts at all the
  // shop holds, as the shelf does; a number typed is never overwritten.
  const samples = useMemo(() => movable?.samples ?? [], [movable]);
  const samplePrefill = useMemo(
    () => Object.fromEntries(samples.map((s) => [sampleKey(s), Number(s.available)])),
    [samples],
  );
  const sampleQtyOf = (key: string) => parseQty(fieldValue(typedSamples, samplePrefill, key));
  const total =
    products.reduce((s, p) => {
      const q = qtyOf(p.productId);
      return s + (q && q > 0 ? moveCost(p, Math.min(q, Number(p.available))) : 0);
    }, 0) +
    samples.reduce((s, x) => {
      const q = sampleQtyOf(sampleKey(x));
      return s + (q && q > 0 ? moveCost(x, Math.min(q, Number(x.available))) : 0);
    }, 0);

  // What the server would move and carry, for the table before confirming.
  // Only a preview: the move works it out again when it is made, and stores
  // what it found then (decision 2026-12-01).
  const chosen = {
    lines: products
      .map((p) => ({ productId: p.productId, qty: qtyOf(p.productId) }))
      .filter((l): l is { productId: string; qty: number } => l.qty !== null && l.qty > 0),
    samples: samples
      .map((x) => ({ orderId: x.orderId, productId: x.productId, qty: sampleQtyOf(sampleKey(x)) }))
      .filter((l): l is { orderId: string; productId: string; qty: number } => l.qty !== null && l.qty > 0),
  };
  const anyChosen = chosen.lines.length + chosen.samples.length > 0;
  // The server says the costs cannot be carried now (an approved or paid
  // settlement, no goods cost): the switch is off and says why, rather than
  // the move being refused at confirm (decision 2026-12-01).
  const carryBlocked = movable?.carryRefusal
    ? apiError({ response: { data: { error: movable.carryRefusal } } }, t('carryPreviewFailed'))
    : null;
  const carrying = carry && !carryBlocked;
  const preview = useQuery<TransferPreview>({
    queryKey: [...movableKey(cycleId), 'preview', chosen],
    queryFn: () =>
      api
        .post(`/cycles/${cycleId}/transfers/preview`, { ...chosen, carryCosts: true })
        .then((r) => r.data.data ?? r.data),
    enabled: carrying && anyChosen && !!movable && !movable.refusal,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const fmt = (n: number | string) => formatNumber(Number(n), { maximumFractionDigits: 3 });
  const cannot = movable?.refusal
    ? apiError({ response: { data: { error: movable.refusal } } }, t('cannotMove'))
    : null;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (!toCycleId) return setRefusal(t('pickTarget'));
    if (!reason.trim()) return setRefusal(t('reasonRequired'));

    const lines: { productId: string; qty: number }[] = [];
    for (const p of products) {
      const qty = qtyOf(p.productId);
      if (qty === null) return setRefusal(t('qtyNotNumber', { product: p.productName }));
      if (qty !== 0) lines.push({ productId: p.productId, qty });
    }
    const sampleLines: { orderId: string; productId: string; qty: number }[] = [];
    for (const x of samples) {
      const qty = sampleQtyOf(sampleKey(x));
      if (qty === null) return setRefusal(t('qtyNotNumber', { product: x.productName }));
      if (qty !== 0) sampleLines.push({ orderId: x.orderId, productId: x.productId, qty });
    }
    if (lines.length === 0 && sampleLines.length === 0) return setRefusal(t('nothingChosen'));

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/cycles/${cycleId}/transfers`, {
        toCycleId,
        movedOn,
        reason: reason.trim(),
        lines,
        samples: sampleLines,
        carryCosts: carrying,
      });
    } catch (err) {
      setRefusal(apiError(err, t('moveFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    for (const key of TRANSFER_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
    toast.success(t('moved'));
    onSaved?.();
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="move-leftovers"
      title={t('moveTitle')}
      subtitle={cycleCode}
      onClose={onClose}
      busy={pending}
      onSubmit={cannot ? undefined : (e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {!cannot && products.length + samples.length > 0 && <DialogPrimary pending={pending} label={t('move')} />}
        </>
      }
      bodyClassName="space-y-4"
    >
      {isLoading ? (
        <SkeletonRegion className="space-y-2">
          {repeat(MOVE_SKELETON_ROWS, (i) => <MoveRowSkeleton key={i} />)}
        </SkeletonRegion>
      ) : cannot ? (
        <p role="alert" data-testid="move-cannot" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {cannot}
        </p>
      ) : products.length + samples.length === 0 ? (
        <p data-testid="move-nothing" className="text-sm text-muted-foreground">{t('nothingOnShelf')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('moveHint')}</p>

          <div>
            <label htmlFor="move-target" className="mb-1 block text-sm font-medium text-foreground">
              {t('target')}
              <span aria-hidden="true" className="ms-1 text-destructive">*</span>
            </label>
            <Select
              id="move-target"
              value={toCycleId}
              onChange={(v) => {
                setToCycleId(v);
                setRefusal(null);
              }}
              placeholder={t('pickTarget')}
              searchPlaceholder={tph('searchCycles')}
              emptyText={t('noTargets')}
              options={targets.map((c) => ({
                value: c.id,
                label: c.code,
                hint: codeLabel('cycleStatus', c.status),
              }))}
            />
            <Link
              href={`/cycles/new?leftoversFrom=${cycleId}`}
              data-testid="move-new-cycle"
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary hover:underline sm:min-h-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> {t('newCycle')}
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('movedOn')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <DatePicker name="movedOn" required disableFuture value={movedOn} onChange={(v) => setMovedOn(v || businessToday())} />
            </div>
            <div>
              <label htmlFor="move-reason" className="mb-1 block text-sm font-medium text-foreground">
                {t('reason')}
                <span aria-hidden="true" className="ms-1 text-destructive">*</span>
              </label>
              <input
                id="move-reason"
                data-testid="move-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setRefusal(null);
                }}
                placeholder={t('reasonHint')}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
              />
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-foreground">{t('qtyPerProduct')}</p>
            <ul className="space-y-2">
              {products.map((p) => {
                const inputId = `move-qty-${p.productId}`;
                const q = qtyOf(p.productId);
                return (
                  <li key={p.productId} data-testid="move-row" data-product={p.productName} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                    <label htmlFor={inputId} className="min-w-0 text-sm">
                      <span className="block break-words font-medium text-foreground">
                        <LatinText>{p.productName}</LatinText>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {t('onShelf', { count: fmt(p.available) })}
                        {q && q > 0 ? (
                          <>
                            {' · '}
                            <Money value={moveCost(p, Math.min(q, Number(p.available)))} />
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
                      value={fieldValue(typed, prefill, p.productId)}
                      onChange={(e) => {
                        const value = e.target.value;
                        setTyped((prev) => ({ ...prev, [p.productId]: value }));
                        setRefusal(null);
                      }}
                      className={qtyInputClass}
                    />
                  </li>
                );
              })}
            </ul>
            {samples.length > 0 && (
              <div data-testid="move-samples" className="mt-4">
                <p className="mb-1 text-sm font-medium text-foreground">{t('samplesAtShops')}</p>
                <p className="mb-2 text-xs text-muted-foreground">{t('samplesHint')}</p>
                <ul className="space-y-2">
                  {samples.map((x) => {
                    const key = sampleKey(x);
                    const inputId = `move-sample-${x.orderId}-${x.productId}`;
                    const q = sampleQtyOf(key);
                    return (
                      <li key={key} data-testid="move-sample-row" data-product={x.productName} data-shop={x.shop} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                        <label htmlFor={inputId} className="min-w-0 text-sm">
                          <span className="block break-words font-medium text-foreground">
                            <LatinText>{x.productName}</LatinText>
                          </span>
                          <span className="block break-words text-xs text-muted-foreground">
                            {t('atShop', { count: fmt(x.available), shop: x.branch ? `${x.shop} — ${x.branch}` : x.shop })}
                            {q && q > 0 ? (
                              <>
                                {' · '}
                                <Money value={moveCost(x, Math.min(q, Number(x.available)))} />
                              </>
                            ) : null}
                          </span>
                        </label>
                        <input
                          id={inputId}
                          data-testid="move-sample-qty"
                          data-product={x.productName}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={tph('quantitySmall')}
                          value={fieldValue(typedSamples, samplePrefill, key)}
                          onChange={(e) => {
                            const value = e.target.value;
                            setTypedSamples((prev) => ({ ...prev, [key]: value }));
                            setRefusal(null);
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
              {t('totalCost')} <Money value={total} />
            </p>
          </div>

          <div className="space-y-2">
            <Checkbox
              data-testid="move-carry"
              checked={carrying}
              disabled={!!carryBlocked}
              onChange={(e) => {
                setCarry(e.target.checked);
                setRefusal(null);
              }}
              label={t('carryCosts', { cycle: cycleCode })}
            />
            {carryBlocked ? (
              <p data-testid="carry-blocked" className="text-xs text-muted-foreground">{carryBlocked}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{carrying ? t('carryHint') : t('carryOffHint')}</p>
            )}
            {carrying && anyChosen && (
              <CarryPreview preview={preview.data} loading={preview.isLoading} error={preview.error} cycleCode={cycleCode} />
            )}
          </div>

          <DialogAlert message={refusal} />
        </>
      )}
    </Dialog>
  );
}

/**
 * The costs the move would carry, before confirming (§8, 2026-12-01): the
 * table, or "No costs to carry", or why the server would refuse — its own
 * words. While the first answer loads, the table's shape.
 */
function CarryPreview({
  preview,
  loading,
  error,
  cycleCode,
}: {
  preview: TransferPreview | undefined;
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
