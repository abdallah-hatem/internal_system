'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Skeleton, SkeletonRegion, SkeletonText } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { STAT_BADGE, STAT_CURRENCY } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, ChevronDown, Forklift, Info, Package, Undo2 } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { canMoveFrom, type CycleTransfers as Transfers, type Transfer } from '@/lib/stock-transfer';
import { Link } from '@/i18n/navigation';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { MoveLeftoversDialog } from './move-leftovers-dialog';
import { TRANSFER_QUERY_KEYS } from './movable-lines';
import { CarriedCostsTable } from './carried-costs-table';

/** Leftovers moved out of and into a cycle (§8, L5) — one cache entry per cycle. */
export function useCycleTransfers(cycleId: string | undefined) {
  return useQuery<Transfers>({
    queryKey: ['cycle-transfers', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/transfers`).then((r) => r.data.data ?? r.data),
    enabled: !!cycleId,
  });
}

/**
 * "Move leftovers" in a cycle's header (§8, L5): a core partner's, on a cycle
 * selling or settling — the statuses the server takes leftovers from. Whether
 * there is anything to move, and whether the cycle is paid out or still has
 * goods on the way, the dialog asks the server and says.
 */
export function MoveLeftoversButton({ cycleId, cycleCode, status }: { cycleId: string; cycleCode: string; status: string | undefined }) {
  const t = useTranslations('transfers');
  const allowed = useCan('stockTransfer.create');
  const [open, setOpen] = useState(false);

  if (!allowed || !canMoveFrom(status)) return null;
  return (
    <>
      <button
        type="button"
        data-testid="move-leftovers"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-xs hover:bg-muted touch-manipulation"
      >
        <Forklift className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {t('moveLeftovers')}
      </button>
      {open && <MoveLeftoversDialog cycleId={cycleId} cycleCode={cycleCode} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The Transfers section on a cycle's page (§8, L5): what it moved out and what
 * it took in — when, to or from which cycle, what, at what cost, who and why —
 * with Undo while the server would allow it. Whether it would is the server's
 * own `undoRefusal`, sent with each transfer, so the button is never a dead end.
 */
const transferFrame = 'min-w-0 scroll-mt-24 overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-stock bg-card';

export function CycleTransfersSkeleton() {
  return (
    <SkeletonRegion className={transferFrame} testId="cycle-transfers-skeleton">
      <div className="flex items-center gap-2.5 p-4 sm:px-5">
        <Skeleton className="size-8 rounded-lg" /><SkeletonText className="w-28" />
      </div>
      <div className="border-y border-border bg-muted/50 px-4 py-2 sm:px-5">
        <SkeletonText size="xs" className="w-24" />
      </div>
      <div className="space-y-3 p-4 sm:px-5">
        <div className="flex justify-between"><SkeletonText className="w-28" /><SkeletonText className="w-16" /></div>
        <Skeleton className="h-11 w-full rounded-lg" />
        <SkeletonText size="xs" className="w-2/3" lineClassName="border-t border-border pt-3" />
      </div>
    </SkeletonRegion>
  );
}

export function CycleTransfersSection({ cycleId }: { cycleId: string }) {
  const t = useTranslations('transfers');
  const { data, isLoading } = useCycleTransfers(cycleId);
  const [undoing, setUndoing] = useState<Transfer | null>(null);
  if (isLoading) return <CycleTransfersSkeleton />;
  const out = data?.out ?? [];
  const inn = data?.in ?? [];
  if (out.length === 0 && inn.length === 0) return null;

  return (
    <section id="transfers" data-testid="cycle-transfers" className={transferFrame}>
      <div className="flex items-center gap-2.5 p-4 sm:px-5">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-stock/12 text-stock">
          <ArrowRightLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
        </span>
        <h2 className="text-sm font-bold text-foreground">{t('title')}</h2>
      </div>
      {out.length > 0 && <TransferList heading={t('movedOut')} direction="out" rows={out} onUndo={setUndoing} />}
      {inn.length > 0 && <TransferList heading={t('movedIn')} direction="in" rows={inn} onUndo={setUndoing} />}
      {undoing && <UndoTransferDialog transfer={undoing} onClose={() => setUndoing(null)} />}
    </section>
  );
}

function TransferList({
  heading,
  direction,
  rows,
  onUndo,
}: {
  heading: string;
  direction: 'out' | 'in';
  rows: Transfer[];
  onUndo: (t: Transfer) => void;
}) {
  const { formatNumber } = useNumberFormat();
  const Arrow = direction === 'out' ? ArrowUpRight : ArrowDownRight;
  return (
    <div>
      <h3 className="flex items-center gap-2 border-y border-border bg-muted/50 px-4 py-2 text-xs font-bold sm:px-5 ltr:uppercase ltr:tracking-wide">
        <Arrow aria-hidden="true" className={cn('size-4 rtl:-scale-x-100', direction === 'out' ? 'text-destructive' : 'text-success')} />
        {heading}
        <span className={cn(STAT_BADGE, 'ms-auto bg-card')}>{formatNumber(rows.length)}</span>
      </h3>
      <ul className="divide-y divide-border">
        {rows.map((r) => <TransferRow key={r.id} r={r} direction={direction} onUndo={onUndo} />)}
      </ul>
    </div>
  );
}

function TransferRow({
  r,
  direction,
  onUndo,
}: {
  r: Transfer;
  direction: 'out' | 'in';
  onUndo: (t: Transfer) => void;
}) {
  const t = useTranslations('transfers');
  const apiError = useApiError();
  const mayUndo = useCan('stockTransfer.undo');
  const { formatDate } = useDateFormat();
  const { formatNumber, formatMoney } = useNumberFormat();
  const [showCosts, setShowCosts] = useState(false);
  const other = direction === 'out' ? r.toCycle : r.fromCycle;
  const undone = r.status === 'REVERSED';
  const why = !undone && !r.undo.allowed
    ? apiError({ response: { data: { error: { code: r.undo.code, message: '', params: r.undo.params } } } }, t('undoNotAllowed'))
    : null;
  // "Moved N units to B at cost X, with Y of costs" / "from A: N units
  // at cost X + Y of A's costs" (§8, owner 2026-12-01).
  const units = formatNumber(r.lines.reduce((s, l) => s + Number(l.qty), 0), { maximumFractionDigits: 3 });
  const carried = Number(r.carriedTotalEgp ?? 0);
  const carries = !!r.carriesCosts && (r.carriedCosts?.length ?? 0) > 0 && carried !== 0;
  // The keep-open move (§8, 2026-12-01) reads "kept open in the
  // remainder", never "moved to CYC-… · R": it is the same cycle's tail.
  const keptOpen = direction === 'out' && !!r.keptOpen;
  const summaryKey = keptOpen
    ? carries ? (carried < 0 ? 'summaryKeptOpenGain' : 'summaryKeptOpenCarried') : 'summaryKeptOpen'
    : direction === 'out'
      ? carries ? (carried < 0 ? 'summaryOutGain' : 'summaryOutCarried') : 'summaryOut'
      : carries ? (carried < 0 ? 'summaryInGain' : 'summaryInCarried') : 'summaryIn';
  const share = r.goodsCostEgp && Number(r.goodsCostEgp) > 0
    ? Number(r.totalCostEgp) / Number(r.goodsCostEgp)
    : null;
  const linkClass = 'cursor-pointer font-bold text-info underline-offset-2 hover:underline';
  return (
    <li data-testid="transfer-row" data-direction={direction} data-status={r.status} data-kept-open={keptOpen || undefined}
      className="space-y-3 p-4 text-sm [overflow-wrap:anywhere] sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-medium">
          {keptOpen ? (
            <Link href={`/cycles/${r.toCycle.id}/details`} className={linkClass}>
              {t('keptOpenInRemainder')}
            </Link>
          ) : (
            t.rich(direction === 'out' ? 'toCycle' : 'fromCycle', {
              code: () => (
                <Link href={`/cycles/${other.id}/details`} className={cn(linkClass, 'font-mono')}>
                  <bdi dir="ltr">{other.code}</bdi>
                </Link>
              ),
            })
          )}
        </span>
        <time dateTime={r.movedOn} className="text-xs tabular-nums text-muted-foreground">{formatDate(r.movedOn)}</time>
        {undone && <span data-testid="transfer-undone" className={cn(STAT_BADGE, 'px-2 py-1')}>{t('undone')}</span>}
      </div>

      {/* Read the figures as one localized sentence, including the direction and any gain. */}
      <p data-testid="transfer-summary" className="sr-only">
        {t(summaryKey, {
          count: units,
          cycle: other.code,
          cost: formatMoney(r.totalCostEgp),
          carried: formatMoney(Math.abs(carried)),
        })}
      </p>
      <div aria-hidden="true" className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{t('landedCost')}</p>
          <div data-testid="transfer-cost" className={cn('font-display text-[1.75rem] font-extrabold leading-tight tabular-nums', undone && 'text-muted-foreground line-through')}>
            <Money value={r.totalCostEgp} currencyClassName={STAT_CURRENCY} />
          </div>
        </div>
        <div className="text-end">
          <p className="text-xs font-medium text-muted-foreground">{t('units')}</p>
          <p className={cn('font-display text-[1.75rem] font-extrabold leading-tight tabular-nums', undone ? 'text-muted-foreground line-through' : 'text-stock')}>
            {units}
          </p>
        </div>
      </div>
      {carries && (
        <div>
          <button
            type="button"
            data-testid="transfer-carried-toggle"
            aria-expanded={showCosts}
            title={showCosts ? t('hideCarried') : t('showCarried', { cycle: r.fromCycle.code })}
            onClick={() => setShowCosts(!showCosts)}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-start text-xs font-semibold shadow-xs hover:bg-muted"
          >
            <span className="flex flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
              {carried < 0 ? t('gainCarried') : t('costsCarried')}
              <Money value={Math.abs(carried)} className={cn('font-bold tabular-nums', carried < 0 && 'text-success', undone && 'text-muted-foreground line-through')} />
            </span>
            <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground', showCosts && 'rotate-180')} />
          </button>
          {showCosts && (
            <div className="mt-2">
              <CarriedCostsTable compact lines={r.carriedCosts ?? []} share={share} totalEgp={r.carriedTotalEgp ?? '0'} fromCode={r.fromCycle.code} />
            </div>
          )}
        </div>
      )}

      <TransferLines lines={r.lines} />
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
        <div className="min-w-0 flex-1 basis-36">
          <p>{t('byWhy', { name: r.createdBy.name, reason: r.reason })}</p>
          {undone && r.reversalReason && <p>{t('undoneBy', { name: r.reversedBy?.name ?? '—', reason: r.reversalReason })}</p>}
        </div>
        {!undone && mayUndo && r.undo.allowed && (
          <Button type="button" variant="outline" size="sm" data-testid="transfer-undo" onClick={() => onUndo(r)}
            className="min-h-11 cursor-pointer rounded-lg text-foreground sm:min-h-9">
            <Undo2 className="size-4 rtl:-scale-x-100" aria-hidden="true" /> {t('undo')}
          </Button>
        )}
        {why && mayUndo && (
          <p data-testid="transfer-permanent" className="flex basis-full items-start gap-1.5">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{why}</span>
          </p>
        )}
      </div>
    </li>
  );
}

const PREVIEW_LINES = 3;

function TransferLines({ lines }: { lines: Transfer['lines'] }) {
  const t = useTranslations('transfers');
  const { formatNumber } = useNumberFormat();
  const [expanded, setExpanded] = useState(false);
  // Keep every shop visible even when the shelf list is folded.
  const preview = lines.filter((line, i) => i < PREVIEW_LINES || line.samples);
  return (
    <div>
      <ul className="divide-y divide-border">
        {(expanded ? lines : preview).map((line) => {
          const qty = formatNumber(line.qty, { maximumFractionDigits: 3 });
          return (
            <li key={line.id} data-testid="transfer-line" data-samples={line.samples ? 'true' : undefined}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[13px]">
              <span className="flex min-w-0 flex-1 basis-28 items-start gap-2 font-semibold">
                <Package className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <LatinText wrap>{line.productName}</LatinText>
              </span>
              <span dir="ltr" className="ms-auto text-end tabular-nums text-muted-foreground">
                <strong className="text-foreground">{qty}</strong> × <Money value={line.unitCostEgp} />
              </span>
              {line.samples && (
                <span data-testid="transfer-line-samples" className="basis-full ps-6 text-xs font-medium text-stock">
                  {t('atShopAsSamples', { count: qty, shop: line.samples.shop })}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {preview.length < lines.length && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-muted/60 px-2 text-xs font-bold hover:bg-muted">
          {expanded ? t('fewerLines') : t('allLines', { count: formatNumber(lines.length) })}
          <ChevronDown className={cn('size-4', expanded && 'rotate-180')} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Undo a move, with a reason (§9) — the server re-checks that nothing has happened to the units. */
function UndoTransferDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const t = useTranslations('transfers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (running.current) return;
    if (!reason.trim()) return setRefusal(t('reasonRequired'));
    running.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/stock-transfers/${transfer.id}/undo`, { reason: reason.trim() });
    } catch (err) {
      setRefusal(apiError(err, t('undoFailed')));
      running.current = false;
      setPending(false);
      return;
    }
    for (const key of TRANSFER_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
    toast.success(t('undoDone'));
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="undo-transfer"
      size="sm"
      title={t('undoTitle')}
      subtitle={`${transfer.fromCycle.code} → ${transfer.toCycle.code}`}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('undo')} destructive />
        </>
      }
      bodyClassName="space-y-4"
    >
      <p className="text-sm text-muted-foreground">{t('undoHint')}</p>
      <div>
        <label htmlFor="undo-reason" className="mb-1 block text-sm font-medium text-foreground">
          {t('reason')}
          <span aria-hidden="true" className="ms-1 text-destructive">*</span>
        </label>
        <input
          id="undo-reason"
          data-testid="undo-reason"
          type="text"
          maxLength={500}
          placeholder={tph('undoTransferReason')}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setRefusal(null);
          }}
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
        />
      </div>
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
