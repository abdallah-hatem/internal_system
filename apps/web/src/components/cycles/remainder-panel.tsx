'use client';

import { useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Boxes, ChevronDown, Receipt, Scale, Undo2, Wallet } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { localName } from '@/lib/localized-name';
import { viewPath } from '@/lib/page-views';
import { useServerList } from '@/lib/server-list';
import { remainderKey, type RemainderParticipant, type RemainderView } from '@/lib/cycle-remainder';
import { CycleResults, CycleStageTrack, CycleTabs, KpiCard, useCycleDetailTab, type CycleDetailTab } from './cycle-summary';
import { STAT_CURRENCY, StatHeadSkeleton, statFrame } from '@/components/ui/stat-head';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination } from '@/components/ui/pagination';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FundingProgress, FundingTitle, SectionHeading } from './funding-summary';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { CarriedCostsTable } from './carried-costs-table';
import { ProfitCard, ProfitCardSkeleton, type CycleProfit } from './profit-card';
import { refreshAfterMove } from './movable-lines';

/**
 * The linked remainder cycle page (§8, owner 2026-12-01, spec 12): the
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
  const byProduct = new Map<
    string,
    { productId: string; name: string; shelf: number; atShops: number; sold: number; lost: number }
  >();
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
      (s, p) => ({
        shelf: s.shelf + p.shelf,
        atShops: s.atShops + p.atShops,
        sold: s.sold + p.sold,
        lost: s.lost + p.lost,
      }),
      { shelf: 0, atShops: 0, sold: 0, lost: 0 },
    ),
  };
}

export function RemainderPanel({
  parentId,
  expectedId,
  originType,
  currency,
  onUndone,
}: {
  originType?: string;
  currency?: string;
  parentId: string;
  expectedId?: string;
  onUndone: () => void;
}) {
  const t = useTranslations('remainder');
  const locale = useLocale();
  const router = useRouter();
  const apiError = useApiError();
  const cycles = useTranslations('cycles');
  const codeLabel = useCodeLabel();
  const [requestedTab, setTab] = useCycleDetailTab(true);
  const tab = requestedTab === 'stock' || requestedTab === 'money' ? requestedTab : 'overview';
  const mayUndo = useCan('cycleRemainder.undo');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const fmt = (n: number) => formatNumber(n, { maximumFractionDigits: 3 });
  const [undoing, setUndoing] = useState(false);

  const { data: r, isLoading } = useQuery<RemainderView | null>({
    queryKey: remainderKey(parentId),
    queryFn: () =>
      api.get(`/cycles/${parentId}/remainder`).then((res) => (res.data?.data ?? null) as RemainderView | null),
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

  if (isLoading) return <RemainderPanelSkeleton tab={tab} />;
  if (!r || (expectedId && r.id !== expectedId)) {
    return (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState size="compact" icon={Boxes} title={t('goneTitle')} description={t('goneHint')} />
      </div>
    );
  }

  const parentCode = r.parent.code;
  const why = !r.undo.allowed
    ? apiError(
        { response: { data: { error: { code: r.undo.code, message: '', params: r.undo.params } } } },
        t('undoNotAllowed'),
      )
    : null;
  const figure = (Array.isArray(profitability) ? profitability : []).find((p) => p.cycleId === r.id);

  const places = ['shelf', 'atShops', 'sold', 'lost'] as const;
  const colors = { shelf: 'bg-primary', atShops: 'bg-info', sold: 'bg-success', lost: 'bg-destructive' };
  const total = places.reduce((sum, place) => sum + goods.totals[place], 0);
  const available = goods.totals.shelf + goods.totals.atShops;
  const capital = r.capitalEgp;
  return (
    <div data-testid="remainder-panel" data-remainder={r.id} className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-mono text-2xl font-bold text-foreground">
            <bdi dir="ltr">{r.code}</bdi>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {originType && <>{cycles(originType === 'CHINA' ? 'china' : 'uaeDirect')} · </>}
            {currency && <>{currency} · </>}
            <span data-testid="cycle-status">{codeLabel('cycleStatus', r.status)}</span>
          </p>
          <Link
            data-testid="open-parent"
            href={`/${locale}/cycles/${parentId}/details`}
            className="mt-2 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-bold text-info hover:bg-muted"
          >
            <bdi>{t('parentLink', { code: parentCode })}</bdi>
            <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.undo.allowed && mayUndo && (
            <button
              type="button"
              data-testid="remainder-undo"
              onClick={() => setUndoing(true)}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-xs hover:bg-muted touch-manipulation"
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
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-xs hover:bg-muted touch-manipulation"
            >
              <Scale className="h-4 w-4" aria-hidden="true" /> {t('settle')}
            </button>
          )}
        </div>
      </header>
      <div data-testid="cycle-kpi-grid" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard
          tone="cycle"
          icon={Wallet}
          label={t('capital')}
          fitText={
            capital == null
              ? undefined
              : formatNumber(num(capital), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          }
          fitCurrency
          value={capital == null ? '—' : <Money value={capital} currencyClassName={STAT_CURRENCY} />}
          sub={
            r.carriedEgp == null
              ? undefined
              : t.rich('includesCarried', { amount: () => <Money value={r.carriedEgp ?? 0} /> })
          }
        />
        <CycleResults profitFigure={figure} participants={r.participants.length} />
        <KpiCard
          tone="stock"
          icon={Boxes}
          label={t('unitsRemaining')}
          fitText={fmt(available)}
          value={rCycle ? <bdi dir="ltr">{fmt(available)}</bdi> : '—'}
          sub={
            rCycle &&
            [
              cycles('kpiSoldCount', { count: fmt(goods.totals.sold) }),
              goods.totals.lost ? cycles('kpiLostCount', { count: fmt(goods.totals.lost) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          }
        />
      </div>
      <CycleStageTrack
        originType="REMAINDER"
        status={r.status}
        cancelledLabel={codeLabel('cycleStatus', 'CANCELLED')}
      />
      <CycleTabs
        tab={tab}
        setTab={setTab}
        visibleTabs={[
          { key: 'overview', label: cycles('tabOverview') },
          { key: 'money', label: cycles('tabMoney') },
          { key: 'stock', label: t('stock') },
        ]}
      />
      <div role="tabpanel" aria-labelledby={`cycle-tab-${tab}`} className="space-y-6">
        {tab === 'overview' && (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="min-w-0 space-y-6">
              <section
                data-testid="remainder-goods"
                aria-label={t('whereTitle')}
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Boxes aria-hidden="true" className="size-4 text-muted-foreground" />
                    {t('whereTitle')}
                  </h2>
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1 text-sm font-semibold text-primary hover:underline"
                    onClick={() => setTab('stock')}
                  >
                    {t('stock')} <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
                  </button>
                </div>
                <div aria-hidden="true" className="my-4 flex h-2 overflow-hidden rounded-full bg-muted">
                  {places.map((place) => (
                    <div
                      key={place}
                      className={colors[place]}
                      style={{ width: total ? (100 * goods.totals[place]) / total + '%' : '0%' }}
                    />
                  ))}
                </div>
                <div className="divide-y divide-border">
                  {places.map((place) => (
                    <div
                      key={place}
                      data-testid="remainder-tile"
                      data-place={place}
                      className="flex items-center gap-2 py-2 text-sm"
                    >
                      <span aria-hidden="true" className={`size-2 rounded-full ${colors[place]}`} />
                      {t(`place.${place}`)}
                      <bdi data-testid="remainder-tile-value" dir="ltr" className="ms-auto font-bold tabular-nums">
                        {rCycle ? fmt(goods.totals[place]) : '—'}
                      </bdi>
                    </div>
                  ))}
                </div>
              </section>
              <section className="space-y-2 rounded-xl border border-border bg-card p-5">
                <h2 className="text-sm font-semibold">{t('tabRemainder')}</h2>
                {(r.startedOn ?? r.movedOn) && (
                  <p data-testid="remainder-kept-on" className="mt-1 break-words text-sm text-muted-foreground">
                    {t('keptOnBy', { day: formatDate((r.startedOn ?? r.movedOn)!), reason: r.reason ?? '—' })}
                  </p>
                )}
                {why && mayUndo && (
                  <p data-testid="remainder-undo-why" className="text-xs text-muted-foreground">
                    {why}
                  </p>
                )}
                {mayUndo && (!r.funded || r.state === 'SETTLED') && (
                  <p data-testid="remainder-settle-why" className="text-xs text-muted-foreground">
                    {r.state === 'SETTLED' ? t('settleDone') : t('settleAfterParent', { code: parentCode })}
                  </p>
                )}
              </section>
            </div>
            <ProfitCard figure={figure} testId="remainder-profit-card" />
          </div>
        )}
        {tab === 'stock' && (
          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <h2 className="p-5 text-sm font-semibold">{t('whereTitle')}</h2>
            <div className="scrollbar-clean overflow-x-auto">
              <table data-testid="remainder-products" className="w-full text-start text-sm">
                <thead className="bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3 text-start">{t('product')}</th>
                    {places.map((place) => (
                      <th key={place} className="px-4 py-3 text-end">
                        {t(`place.${place}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {goods.products.map((p) => (
                    <tr key={p.productId} data-testid="remainder-product" data-product={p.name}>
                      <th scope="row" className="min-w-40 px-5 py-3 text-start font-medium">
                        <LatinText>{p.name}</LatinText>
                      </th>
                      {places.map((place) => (
                        <td key={place} className="px-4 py-3 text-end tabular-nums">
                          {fmt(p[place])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/50 font-semibold">
                  <tr>
                    <th scope="row" className="px-5 py-3 text-start">
                      {t('total')}
                    </th>
                    {places.map((place) => (
                      <td key={place} className="px-4 py-3 text-end tabular-nums">
                        {rCycle ? fmt(goods.totals[place]) : '—'}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
        {tab === 'money' && (
          <>
            <RemainderFunding remainder={r} />
            <RemainderExpenses remainderId={r.id} remainderLabel={t('of', { code: parentCode })} />
          </>
        )}
      </div>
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

const fundingGrid =
  'grid-cols-2 items-center gap-x-3 gap-y-1 px-3.5 py-2.5 md:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_minmax(10rem,1.2fr)]';

function RemainderFunding({ remainder: r }: { remainder: RemainderView }) {
  const t = useTranslations('remainder');
  const { formatMoney } = useNumberFormat();
  const parentCode = r.parent.code;
  // A paid parent can still leave individual shares short. Sum ledger receipts in piastres.
  const paid = r.participants.reduce((sum, p) => sum + Math.round(num(p.putInEgp) * 100), 0) / 100;
  const funding = (p: RemainderParticipant) => {
    const parts: string[] = [];
    if (p.leftInEgp !== null && Number(p.leftInEgp) > 0) parts.push(t('leftIn', { cycle: parentCode }));
    if (Number(p.toComeEgp) > 0) parts.push(t('toCome', { cycle: parentCode }));
    if (Number(p.owedEgp) > 0) parts.push(t('stillOwed', { amount: formatMoney(p.owedEgp) }));
    return parts.join(' · ') || '—';
  };
  return (
    <section
      data-testid="remainder-funding"
      className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-info bg-card"
    >
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FundingTitle />
          {r.capitalEgp !== null && (
            <span className="inline-flex items-center gap-2 rounded-lg border border-border/80 bg-background/60 px-3 py-1.5 text-xs text-muted-foreground">
              {t('capital')} <Money value={r.capitalEgp} className="font-semibold text-foreground" />
            </span>
          )}
        </div>
        {r.capitalEgp !== null && num(r.capitalEgp) > 0 && (
          <div className="mt-4 rounded-xl border border-border/80 bg-background/60 p-4">
            <FundingProgress paid={paid} target={num(r.capitalEgp)} />
          </div>
        )}
      </div>
      {r.capitalEgp !== null && (
        <>
          <div data-testid="remainder-partners" className="border-t border-border bg-background/40 p-4 sm:p-5">
            <SectionHeading first>{t('partnersTitle')}</SectionHeading>
            <div className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
              {r.participants.length === 0 ? (
                <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('noPartners')}</p>
              ) : (
                <div
                  aria-hidden="true"
                  className={fundingGrid + ' hidden bg-muted/40 text-xs font-medium text-muted-foreground md:grid'}
                >
                  <span>{t('colPartner')}</span>
                  <span>{t('colCapital')}</span>
                  <span>{t('colPutIn')}</span>
                  <span>{t('colFunding')}</span>
                </div>
              )}
              {r.participants.map((p) => (
                <div
                  key={p.participantId}
                  data-testid="remainder-partner"
                  data-name={p.name}
                  className={fundingGrid + ' grid text-sm'}
                >
                  <div className="min-w-0">
                    <bdi className="block break-words font-medium">{p.name}</bdi>
                    {p.sharePct !== null && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {t('colShare')} <bdi dir="ltr">{p.sharePct}%</bdi>
                      </span>
                    )}
                  </div>
                  <div className="text-end tabular-nums md:text-start">
                    <span className="block text-xs text-muted-foreground md:sr-only">{t('colCapital')}</span>
                    <Money value={p.shareEgp} />
                  </div>
                  <div className="tabular-nums">
                    <span className="block text-xs text-muted-foreground md:sr-only">{t('colPutIn')}</span>
                    <Money value={p.putInEgp} />
                  </div>
                  <div data-testid="remainder-partner-funding" className="text-end text-xs md:text-start">
                    <span className={num(p.owedEgp) > 0 ? 'font-medium text-warning' : 'text-muted-foreground'}>
                      {funding(p)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div data-testid="remainder-cost" className="border-t border-border p-4 sm:p-5">
            <SectionHeading first>{t('costTitle')}</SectionHeading>
            <div className="mt-2 divide-y divide-border/80 rounded-lg border border-border/80 bg-background/50 px-4">
              <dl
                data-testid="remainder-capital"
                data-capital={r.capitalEgp}
                className="grid gap-3 py-3 sm:grid-cols-3"
              >
                {[
                  [t('goodsCost'), r.goodsEgp],
                  [t('carriedCosts'), r.carriedEgp],
                  [t('capital'), r.capitalEgp],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-1 sm:flex-col sm:items-start">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-sm font-semibold tabular-nums">
                      {value == null ? '—' : <Money value={value} />}
                    </dd>
                  </div>
                ))}
              </dl>
              {r.carriedCosts.length > 0 && (
                <Collapsible>
                  <CollapsibleTrigger
                    data-testid="remainder-show-costs"
                    className="group flex w-full cursor-pointer items-center justify-between gap-2 py-3 text-sm font-medium text-primary hover:underline"
                  >
                    {t('costsFrom', { code: parentCode })}
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 transition-transform group-data-[state=open]:rotate-180"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pb-4">
                    <CarriedCostsTable
                      lines={r.carriedCosts}
                      share={r.share === null ? null : Number(r.share)}
                      totalEgp={r.carriedEgp ?? '0'}
                      fromCode={parentCode}
                    />
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>
          </div>
        </>
      )}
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
      key: 'date',
      header: t('colDate'),
      width: '8rem',
      kind: 'value',
      className: 'text-xs text-muted-foreground',
      skeleton: { kind: 'text', size: 'xs', share: 'w-3/4' },
      cell: (e) => formatDate(e.occurredOn ?? e.createdAt),
    },
    {
      key: 'category',
      header: t('colCategory'),
      width: 'auto',
      kind: 'name',
      title: (e) => codeLabel('ledgerCategory', e.category),
      cell: (e) => <bdi>{codeLabel('ledgerCategory', e.category)}</bdi>,
    },
    {
      key: 'note',
      header: t('colNote'),
      width: '14rem',
      kind: 'label',
      className: 'text-muted-foreground',
      title: (e) => e.reason ?? '',
      cell: (e) => e.reason || '—',
    },
    {
      key: 'amount',
      header: t('colAmount'),
      width: '9.5rem',
      kind: 'value',
      align: 'end',
      skeleton: { kind: 'text', share: 'w-2/3' },
      cell: (e) => <Money value={e.amount} currency={e.currency} />,
    },
  ];
  return (
    <section
      data-pagination-section
      data-testid="remainder-expenses"
      className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-warning bg-card py-4 sm:py-5"
    >
      <h2 className="mb-4 flex items-center gap-2.5 px-4 text-sm font-bold text-foreground sm:px-5">
        <span
          aria-hidden="true"
          className="inline-flex size-8 items-center justify-center rounded-lg bg-warning/12 text-warning"
        >
          <Receipt className="size-4" />
        </span>
        {t('expensesTitle')}
        {list.total > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
            {list.total}
          </span>
        )}
      </h2>
      <DataTable
        frame="none"
        density="dense"
        autoMin="8rem"
        columns={columns}
        rows={list.rows}
        rowKey={(e) => e.id}
        isLoading={list.isLoading}
        skeletonRows={list.isPaging ? list.pageSize : 2}
        stale={list.reloading}
        rowProps={() => ({ 'data-testid': 'remainder-expense' })}
        empty={
          <EmptyState
            size="compact"
            icon={Receipt}
            title={t('expensesEmpty')}
            description={t('expensesHint', { cycle: remainderLabel })}
          />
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
          <span aria-hidden="true" className="ms-1 text-destructive">
            *
          </span>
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

function RemainderMoneySkeleton() {
  return (
    <div className="space-y-6" data-testid="remainder-money-skeleton">
      <div className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-info bg-card">
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-8 w-32" /><Skeleton className="h-8 w-36" />
          </div>
          <div className="mt-4 space-y-3 rounded-xl border border-border/80 bg-background/60 p-4">
            <SkeletonText className="w-36" /><Skeleton className="h-2 w-full rounded-full" />
            <SkeletonText size="xs" className="w-40" />
          </div>
        </div>
        <div className="border-t border-border bg-background/40 p-4 sm:p-5">
          <SkeletonText className="w-28" />
          <div className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border/80 bg-card">
            {repeat(4, (i) => (
              <div key={i} className={cn(fundingGrid, i ? 'grid' : 'hidden bg-muted/40 md:grid')}>
                {repeat(4, (j) => <SkeletonText key={j} size={i ? 'sm' : 'xs'} className="w-2/3" />)}
              </div>
            ))}
          </div>
        </div>
        <div className="border-t border-border p-4 sm:p-5">
          <SkeletonText className="w-24" />
          <div className="mt-2 grid gap-3 rounded-lg border border-border/80 px-4 py-3 sm:grid-cols-3">
            {repeat(3, (i) => (
              <div key={i} className="flex justify-between gap-1 sm:flex-col">
                <SkeletonText size="xs" className="w-20" /><SkeletonText className="w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="rounded-xl border border-t-[3px] border-border border-t-chip-warning bg-card p-4 sm:p-5">
        <Skeleton className="mb-4 h-8 w-36" />
        {repeat(2, (i) => (
          <div key={i} className="grid grid-cols-2 gap-3 border-t border-border py-3 md:grid-cols-4">
            {repeat(4, (j) => <SkeletonText key={j} className="w-2/3" />)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function RemainderPanelSkeleton({ tab = 'overview' }: { tab?: CycleDetailTab } = {}) {
  const t = useTranslations('remainder');
  const cycles = useTranslations('cycles');
  return (
    <SkeletonRegion className="space-y-6">
      <div className="space-y-2">
        <SkeletonText size="2xl" className="w-56" />
        <SkeletonText className="w-40" />
        <Skeleton className="h-9 w-56 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {repeat(4, (i) => (
          <div key={i} className={statFrame()}>
            <div className="space-y-2 p-4">
              <StatHeadSkeleton label="w-20" />
              <Skeleton className="h-8 w-28 max-w-full" />
              <SkeletonText className="w-24" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-card p-4">
        {repeat(3, (i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-1.5 w-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
      <div className="flex gap-6 border-b border-border p-3 text-sm font-semibold text-muted-foreground">
        <span>{cycles('tabOverview')}</span>
        <span>{cycles('tabMoney')}</span>
        <span>{t('stock')}</span>
      </div>
      {tab === 'money' ? <RemainderMoneySkeleton /> : tab === 'stock' ? (
        <div data-testid="remainder-stock-skeleton" className="overflow-hidden rounded-xl border border-border bg-card">
          <SkeletonText className="w-40" lineClassName="m-5" />
          {repeat(6, (i) => (
            <div key={i} className={cn('grid grid-cols-[2fr_repeat(4,1fr)] gap-3 px-5 py-3', i === 0 || i === 5 ? 'bg-muted' : 'border-b border-border')}>
              {repeat(5, (j) => <SkeletonText key={j} size={i ? 'sm' : 'xs'} className="w-3/4" lineClassName={j ? 'justify-end' : ''} />)}
            </div>
          ))}
        </div>
      ) : (
        <div data-testid="remainder-overview-skeleton" className="grid items-start gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex justify-between"><SkeletonText className="w-32" /><SkeletonText className="w-16" /></div>
              <Skeleton className="my-4 h-2 w-full rounded-full" />
              <div className="divide-y divide-border">
                {repeat(4, (i) => (
                  <div key={i} className="flex justify-between py-2"><SkeletonText className="w-24" /><SkeletonText className="w-12" /></div>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-border bg-card p-5">
              <SkeletonText className="w-32" /><SkeletonText className="w-3/4" />
            </div>
          </div>
          <ProfitCardSkeleton />
        </div>
      )}
    </SkeletonRegion>
  );
}
