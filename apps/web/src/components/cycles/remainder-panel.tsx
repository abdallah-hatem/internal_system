'use client';

import { useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Boxes, Receipt, Scale, Undo2, Users, Wallet } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { localName } from '@/lib/localized-name';
import { viewPath } from '@/lib/page-views';
import { useServerList } from '@/lib/server-list';
import { remainderKey, type RemainderParticipant, type RemainderView } from '@/lib/cycle-remainder';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination } from '@/components/ui/pagination';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { CarriedCostsTable } from './carried-costs-table';
import { ProfitCard, ProfitCardSkeleton, type CycleProfit } from './profit-card';
import { refreshAfterMove } from './movable-lines';

/**
 * The Remainder tab of a cycle's page (§8, owner 2026-12-01, spec 12): the
 * slow tail kept open while the main part settles — where its goods are, what
 * it cost (goods + the costs carried with them = its capital), who is on it
 * and how much of his share has arrived from the main part's payout, its
 * expenses and its profit; Settle the remainder; and Undo keep open while the
 * server allows it, or why not.
 *
 * Every figure is the server's: `GET /cycles/:parentId/remainder`, the
 * remainder's own `GET /cycles/:id` for its batches, the profitability line
 * the Analytics page reads, and the ledger list for its expenses. There is no
 * per-cycle sales list in the office, so its sales show in its profit only.
 */

interface RemainderBatch {
  id: string;
  productId: string;
  product?: { name: string; nameAr?: string | null } | null;
  receivedQty: string | number;
  remainingQty: string | number;
  atShopsQty?: string | number;
  damagedQty?: string | number;
  /** Samples written off: off the shelf, never sold (§4). */
  writtenOffQty?: string | number;
}

interface ExpenseRow {
  id: string;
  category: string;
  amount: number | string;
  currency: string;
  reason?: string | null;
  occurredOn?: string | null;
  createdAt: string;
}

const num = (v: unknown) => Number(v ?? 0);

/** Where the remainder's goods are: per product, on the shelf, at shops and sold, from its own batches. */
export function remainderGoods(batches: RemainderBatch[], locale: string) {
  const byProduct = new Map<string, { productId: string; name: string; shelf: number; atShops: number; sold: number; lost: number }>();
  for (const b of batches) {
    const shelf = num(b.remainingQty);
    const atShops = num(b.atShopsQty);
    // Damaged and written-off samples are lost, not sold: the four places add up to what was received.
    const lost = num(b.damagedQty) + num(b.writtenOffQty);
    const sold = Math.max(0, num(b.receivedQty) - shelf - atShops - lost);
    const row = byProduct.get(b.productId) ?? {
      productId: b.productId,
      name: b.product ? localName(b.product, locale) : '—',
      shelf: 0,
      atShops: 0,
      sold: 0,
      lost: 0,
    };
    row.shelf += shelf;
    row.atShops += atShops;
    row.sold += sold;
    row.lost += lost;
    byProduct.set(b.productId, row);
  }
  const products = [...byProduct.values()];
  return {
    products,
    totals: products.reduce(
      (s, p) => ({ shelf: s.shelf + p.shelf, atShops: s.atShops + p.atShops, sold: s.sold + p.sold, lost: s.lost + p.lost }),
      { shelf: 0, atShops: 0, sold: 0, lost: 0 },
    ),
  };
}

export function RemainderPanel({ parentId, onUndone }: { parentId: string; onUndone: () => void }) {
  const t = useTranslations('remainder');
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const mayUndo = useCan('cycleRemainder.undo');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const fmt = (n: number) => formatNumber(n, { maximumFractionDigits: 3 });
  const [undoing, setUndoing] = useState(false);

  const { data: r, isLoading } = useQuery<RemainderView | null>({
    queryKey: remainderKey(parentId),
    queryFn: () => api.get(`/cycles/${parentId}/remainder`).then((res) => (res.data?.data ?? null) as RemainderView | null),
  });
  const { data: rCycle } = useQuery<{ inventoryBatches?: RemainderBatch[] }>({
    queryKey: ['cycle', r?.id],
    queryFn: () => api.get(`/cycles/${r!.id}`).then((res) => res.data.data ?? res.data),
    enabled: !!r?.id,
  });
  const { data: profitability = [] } = useQuery<CycleProfit[]>({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then((res) => res.data.data ?? res.data),
  });
  const goods = useMemo(() => remainderGoods(rCycle?.inventoryBatches ?? [], locale), [rCycle, locale]);

  if (isLoading) return <RemainderPanelSkeleton />;
  if (!r) {
    return (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState size="compact" icon={Boxes} title={t('goneTitle')} description={t('goneHint')} />
      </div>
    );
  }

  const parentCode = r.parent.code;
  const why = !r.undo.allowed
    ? apiError({ response: { data: { error: { code: r.undo.code, message: '', params: r.undo.params } } } }, t('undoNotAllowed'))
    : null;
  const figure = (Array.isArray(profitability) ? profitability : []).find((p) => p.cycleId === r.id);

  return (
    <div data-testid="remainder-panel" data-remainder={r.id} className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">{t('of', { code: parentCode })}</h2>
          {(r.startedOn ?? r.movedOn) && (
            <p data-testid="remainder-kept-on" className="mt-1 break-words text-sm text-muted-foreground">
              {t('keptOnBy', { day: formatDate((r.startedOn ?? r.movedOn)!), reason: r.reason ?? '—' })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.undo.allowed && mayUndo && (
            <button
              type="button"
              data-testid="remainder-undo"
              onClick={() => setUndoing(true)}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted touch-manipulation"
            >
              <Undo2 className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {t('undo')}
            </button>
          )}
          {/* Settled after the parent is paid (REMAINDER_PARENT_NOT_PAID), by a core partner, once. */}
          {mayUndo && r.funded && r.state !== 'SETTLED' && (
            <button
              type="button"
              data-testid="remainder-settle"
              onClick={() => router.push(`/${locale}${viewPath('settlements', { cycle: r.id })}`)}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted touch-manipulation"
            >
              <Scale className="h-4 w-4" aria-hidden="true" /> {t('settle')}
            </button>
          )}
        </div>
      </div>
      {why && mayUndo && (
        <p data-testid="remainder-undo-why" className="-mt-3 text-xs text-muted-foreground">{why}</p>
      )}
      {mayUndo && (!r.funded || r.state === 'SETTLED') && (
        <p data-testid="remainder-settle-why" className="-mt-3 text-xs text-muted-foreground">
          {r.state === 'SETTLED' ? t('settleDone') : t('settleAfterParent', { code: parentCode })}
        </p>
      )}

      {/* Where its goods are: its own batches, kept open from the main part. */}
      <section data-testid="remainder-goods" aria-label={t('whereTitle')} className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('whereTitle')}</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(['shelf', 'atShops', 'sold', 'lost'] as const).map((place) => (
            <div key={place} data-testid="remainder-tile" data-place={place} className="min-w-0 rounded-xl border border-border bg-card px-3 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">{t(`place.${place}`)}</p>
              <p data-testid="remainder-tile-value" className="mt-0.5 text-xl font-semibold tabular-nums text-card-foreground">
                <bdi dir="ltr">{fmt(goods.totals[place])}</bdi>
              </p>
            </div>
          ))}
        </div>
        {goods.products.length > 0 && (
          <ul data-testid="remainder-products" className="divide-y divide-border rounded-xl border border-border bg-card px-3">
            {goods.products.map((p) => (
              <li key={p.productId} data-testid="remainder-product" data-product={p.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <p className="min-w-0 break-words text-sm font-medium text-foreground">
                  <LatinText>{p.name}</LatinText>
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {t('productLine', { shelf: fmt(p.shelf), atShops: fmt(p.atShops), sold: fmt(p.sold), lost: fmt(p.lost) })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Its cost: the goods at their landed cost and the main part's costs carried with them. */}
      <section data-testid="remainder-cost" className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Wallet className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t('costTitle')}
        </h3>
        {r.capitalEgp === null ? (
          <p className="text-sm text-muted-foreground">—</p>
        ) : (
          <p data-testid="remainder-capital" data-capital={r.capitalEgp} className="text-sm text-foreground">
            {t.rich('costLine', {
              goods: () => <Money value={r.goodsEgp ?? 0} />,
              carried: () => <Money value={r.carriedEgp ?? 0} />,
              capital: () => <strong className="font-semibold"><Money value={r.capitalEgp ?? 0} /></strong>,
            })}
          </p>
        )}
        {r.carriedCosts.length > 0 && (
          <CarriedCostsTable
            lines={r.carriedCosts}
            share={r.share === null ? null : Number(r.share)}
            totalEgp={r.carriedEgp ?? '0'}
            fromCode={parentCode}
          />
        )}
      </section>

      <RemainderPartners remainder={r} />

      <ProfitCard figure={figure} testId="remainder-profit-card" />

      <RemainderExpenses remainderId={r.id} remainderLabel={t('of', { code: parentCode })} />

      {undoing && (
        <UndoKeepOpenDialog
          parentId={parentId}
          label={t('of', { code: parentCode })}
          onClose={() => setUndoing(false)}
          onDone={() => {
            setUndoing(false);
            onUndone();
          }}
        />
      )}
    </div>
  );
}

/** Who is on the remainder: his share, his capital share, and how much of it has arrived from the main part's payout. */
function RemainderPartners({ remainder: r }: { remainder: RemainderView }) {
  const t = useTranslations('remainder');
  const { formatMoney } = useNumberFormat();
  const parentCode = r.parent.code;
  const funding = (p: RemainderParticipant) => {
    const parts: string[] = [];
    if (p.leftInEgp !== null && Number(p.leftInEgp) > 0) parts.push(t('leftIn', { cycle: parentCode }));
    if (Number(p.toComeEgp) > 0) parts.push(t('toCome', { cycle: parentCode }));
    if (Number(p.owedEgp) > 0) parts.push(t('stillOwed', { amount: formatMoney(p.owedEgp) }));
    return parts.join(' · ') || '—';
  };
  const columns: Column<RemainderParticipant>[] = [
    { key: 'name', header: t('colPartner'), width: 'auto', kind: 'name', title: (p) => p.name, cell: (p) => <bdi>{p.name}</bdi> },
    {
      key: 'share', header: t('colShare'), width: '6.5rem', kind: 'value', align: 'end',
      cell: (p) => (p.sharePct === null ? '—' : <bdi dir="ltr">{p.sharePct}%</bdi>),
    },
    { key: 'capital', header: t('colCapital'), width: '9.75rem', kind: 'value', align: 'end', cell: (p) => <Money value={p.shareEgp} /> },
    { key: 'putIn', header: t('colPutIn'), width: '9.75rem', kind: 'value', align: 'end', cell: (p) => <Money value={p.putInEgp} /> },
    {
      key: 'funding', header: t('colFunding'), width: '16rem', kind: 'name', title: funding,
      cellProps: () => ({ 'data-testid': 'remainder-partner-funding' }),
      cell: funding,
    },
  ];
  return (
    <section data-testid="remainder-partners" className="rounded-xl border border-border bg-card py-4 sm:py-5">
      <h3 className="mb-3 flex items-center gap-2 px-4 text-sm font-semibold text-foreground sm:px-5">
        <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t('partnersTitle')}
      </h3>
      <DataTable
        frame="none"
        density="dense"
        autoMin="9rem"
        columns={columns}
        rows={r.participants}
        rowKey={(p) => p.participantId}
        rowProps={(p) => ({ 'data-testid': 'remainder-partner', 'data-name': p.name })}
        empty={<p className="px-4 py-3 text-sm text-muted-foreground">{t('noPartners')}</p>}
      />
    </section>
  );
}

/** Its expenses: the ledger's own list, narrowed on the server to the remainder's expense rows, paged there. */
function RemainderExpenses({ remainderId, remainderLabel }: { remainderId: string; remainderLabel: string }) {
  const t = useTranslations('remainder');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const list = useServerList<ExpenseRow>({
    queryKey: 'ledger',
    path: '/ledger',
    fixed: { cycleId: remainderId, type: 'EXPENSE' },
  });
  const columns: Column<ExpenseRow>[] = [
    {
      key: 'date', header: t('colDate'), width: '8rem', kind: 'value', className: 'text-xs text-muted-foreground',
      skeleton: { kind: 'text', size: 'xs', share: 'w-3/4' }, cell: (e) => formatDate(e.occurredOn ?? e.createdAt),
    },
    {
      key: 'category', header: t('colCategory'), width: 'auto', kind: 'name',
      title: (e) => codeLabel('ledgerCategory', e.category), cell: (e) => <bdi>{codeLabel('ledgerCategory', e.category)}</bdi>,
    },
    {
      key: 'note', header: t('colNote'), width: '14rem', kind: 'label', className: 'text-muted-foreground',
      title: (e) => e.reason ?? '', cell: (e) => e.reason || '—',
    },
    {
      key: 'amount', header: t('colAmount'), width: '9.5rem', kind: 'value', align: 'end',
      skeleton: { kind: 'text', share: 'w-2/3' }, cell: (e) => <Money value={e.amount} currency={e.currency} />,
    },
  ];
  return (
    <section data-testid="remainder-expenses" className="rounded-xl border border-border bg-card py-4 sm:py-5">
      <h3 className="mb-3 flex items-center gap-2 px-4 text-sm font-semibold text-foreground sm:px-5">
        <Receipt className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t('expensesTitle')}
      </h3>
      <DataTable
        frame="none"
        density="dense"
        autoMin="8rem"
        columns={columns}
        rows={list.rows}
        rowKey={(e) => e.id}
        isLoading={list.isLoading}
        skeletonRows={2}
        stale={list.reloading}
        rowProps={() => ({ 'data-testid': 'remainder-expense' })}
        empty={
          <EmptyState size="compact" icon={Receipt} title={t('expensesEmpty')} description={t('expensesHint', { cycle: remainderLabel })} />
        }
      />
      {!list.isLoading && list.total > 0 && (
        <div className="px-4 pt-3 sm:px-5">
          <Pagination
            page={list.page}
            totalPages={list.totalPages}
            onPageChange={list.setPage}
            totalItems={list.total}
            pageSize={list.pageSize}
          />
        </div>
      )}
    </section>
  );
}

/** Undo keep open, with a reason (§9): the server re-checks that nothing has happened on the remainder. */
function UndoKeepOpenDialog({
  parentId,
  label,
  onClose,
  onDone,
}: {
  parentId: string;
  label: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('remainder');
  const tt = useTranslations('transfers');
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
    if (!reason.trim()) return setRefusal(tt('reasonRequired'));
    running.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/cycles/${parentId}/remainder/undo`, { reason: reason.trim() });
    } catch (err) {
      setRefusal(apiError(err, t('undoFailed')));
      running.current = false;
      setPending(false);
      return;
    }
    await refreshAfterMove(queryClient);
    toast.success(t('undoDone'));
    onDone();
  };

  return (
    <Dialog
      data-shipment-dialog="undo-keep-open"
      size="sm"
      title={t('undoTitle')}
      subtitle={label}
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
        <label htmlFor="undo-keep-open-reason" className="mb-1 block text-sm font-medium text-foreground">
          {tt('reason')}
          <span aria-hidden="true" className="ms-1 text-destructive">*</span>
        </label>
        <input
          id="undo-keep-open-reason"
          data-testid="undo-keep-open-reason"
          type="text"
          maxLength={500}
          placeholder={tph('undoKeepOpenReason')}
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

/**
 * The panel above, traced while the remainder loads: its heading and buttons,
 * the three tiles with their real labels, the cost card, the partners and the
 * profit card. Change a section, change its tracing here.
 */
export function RemainderPanelSkeleton() {
  const t = useTranslations('remainder');
  return (
    <SkeletonRegion className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SkeletonText size="lg" className="w-56" />
          <SkeletonText className="w-72" lineClassName="mt-1" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9.5 w-40 rounded-lg" />
        </div>
      </div>
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('whereTitle')}</h3>
        <div className="grid grid-cols-3 gap-3">
          {(['shelf', 'atShops', 'sold'] as const).map((place) => (
            <div key={place} data-testid="skeleton-row" className="min-w-0 rounded-xl border border-border bg-card px-3 py-2.5">
              <p className="text-xs font-medium text-muted-foreground">{t(`place.${place}`)}</p>
              <SkeletonText size="xl" className="w-10" lineClassName="mt-0.5" />
            </div>
          ))}
        </div>
      </section>
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-foreground">{t('costTitle')}</h3>
        <SkeletonText className="w-80" />
        {repeat(3, (i) => (
          <SkeletonText key={i} className="w-full" />
        ))}
      </div>
      <div className="space-y-2 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-foreground">{t('partnersTitle')}</h3>
        {repeat(3, (i) => (
          <SkeletonText key={i} className="w-full" />
        ))}
      </div>
      <ProfitCardSkeleton />
    </SkeletonRegion>
  );
}
