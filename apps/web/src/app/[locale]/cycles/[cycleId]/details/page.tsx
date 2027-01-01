'use client';

/**
 * Everything a cycle contains, at any point in its life — Option B ("Summary first,
 * sections as tabs"): header + status/actions, 4 Big Number KPI cards, horizontal
 * route stage track, and underline tabs (Overview · Shipment · Money · Purchases
 * & stock · Timeline). Remainders have their own linked details page.
 */

import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { api } from '../../../../../lib/api';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '../../../../../lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { viewPath } from '@/lib/page-views';
import { hasSettlement, type RemainderTag } from '@/lib/cycle-remainder';
import { cachedListRow } from '@/lib/server-list';
import { cn } from '@/lib/utils';
import { BackLink } from '../../../../../components/ui/back-link';
import { EmptyState } from '@/components/ui/empty-state';
import { ArrowRight, Boxes, Route, Scale } from '@/components/ui/icons';
import { Money } from '../../../../../components/ui/money';
import { SkeletonRegion, Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY, StatHeadSkeleton, statFrame } from '@/components/ui/stat-head';
import { ContinueSetupLink } from '@/components/cycles/continue-setup';
import { CycleResults, CycleStageTrack, CycleTabs, KpiCard, useCycleDetailTab, type CycleDetailTab } from '@/components/cycles/cycle-summary';
import { CycleStock, CycleStockSkeleton } from '@/components/cycles/cycle-stock';
import { useCycleDamages } from '@/components/cycles/cycle-damages';
import { CyclePartPills } from '@/components/cycles/cycle-parts';
import { CycleStatusButton } from '@/components/cycles/cycle-status-button';
import { CycleTransfersSection, CycleTransfersSkeleton, MoveLeftoversButton, useCycleTransfers } from '@/components/cycles/cycle-transfers';
import { FundingCard, FundingCardSkeleton } from '@/components/cycles/funding-card';
import { locateGoods } from '@/components/cycles/goods-location';
import { GoodsLocationCards, GoodsLocationSkeleton } from '@/components/cycles/goods-location-cards';
import { KeepOpenButton } from '@/components/cycles/keep-open-dialog';
import { ProfitCard, ProfitCardSkeleton, type CycleProfit } from '@/components/cycles/profit-card';
import { RemainderPanel, RemainderPanelSkeleton } from '@/components/cycles/remainder-panel';
import { TimelineCard, TimelineCardSkeleton } from '@/components/cycles/timeline-card';
import { PaidByFriend } from '@/components/lenders/paid-by-friend';
import type { FinancingView } from '@/components/lenders/lender-dialogs';
import { CycleMissingCard } from '@/components/shipment/Missing';
import { ShipmentPanel, ShipmentPanelSkeleton, useShipment } from '../../../../../components/shipment/ShipmentPanel';

const num = (v: unknown) => Number(v ?? 0);

type StockProps = ComponentProps<typeof CycleStock>;
type FundingProps = ComponentProps<typeof FundingCard>;
type CycleDetails = FundingProps['cycle'] & ComponentProps<typeof ShipmentPanel>['cycle'] & {
  kind: string;
  parent?: { id: string } | null;
  remainder?: RemainderTag | null;
  settlements?: { status: string }[];
  purchaseOrders?: StockProps['orders'];
  inventoryBatches?: StockProps['batches'];
};
export default function CycleDetailsPage() {
  const t = useTranslations('cycles');
  const { cycleId: id, locale } = useParams<{ cycleId: string; locale: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const [tab, setTab] = useCycleDetailTab();
  const { data: cycle, isLoading } = useQuery<CycleDetails>({
    queryKey: ['cycle', id],
    queryFn: () => api.get(`/cycles/${id}`).then((r) => r.data.data ?? r.data),
  });

  const legacyId = params?.get('part') === 'remainder' ? cycle?.remainder?.id : null;
  const page = params?.get('page');
  useEffect(() => {
    if (legacyId) router.replace(`/${locale}/cycles/${legacyId}/details${page ? '?page=' + encodeURIComponent(page) : ''}`);
  }, [legacyId, locale, page, router]);

  const back = <BackLink onClick={() => router.push(`/${locale}/cycles`)} />;
  if (isLoading || legacyId) {
    const cached = cachedListRow<{ id: string; originType?: string; kind?: string }>(queryClient, 'cycles', id);
    return (
      <div className="space-y-6">
        {back}
        {legacyId || cached?.kind === 'REMAINDER' ? <RemainderPanelSkeleton tab={page && !params?.get('tab') ? 'money' : tab} /> :
          <CycleDetailSkeleton direct={cached?.originType === 'UAE_DIRECT'} tab={tab} />}
      </div>
    );
  }
  const parentId = cycle?.parent?.id;
  if (!cycle || (cycle.kind === 'REMAINDER' && (!parentId || cycle.status === 'CANCELLED'))) {
    return <EmptyState title={t('notFoundTitle')} description={t('notFoundHint')} action={{ label: t('backToCycles'), href: '/cycles' }} />;
  }
  if (cycle.kind === 'REMAINDER' && parentId) {
    return (
      <div className="space-y-6">
        {back}
        <RemainderPanel key={id} parentId={parentId} expectedId={id} originType={cycle.originType} currency={cycle.currency}
          onUndone={() => router.replace(`/${locale}/cycles/${parentId}/details`)} />
      </div>
    );
  }
  return <MainCycle key={id} cycle={cycle} tab={tab} setTab={setTab} />;
}

function MainCycle({ cycle, tab, setTab }: { cycle: CycleDetails; tab: CycleDetailTab; setTab: (next: CycleDetailTab) => void }) {
  const t = useTranslations('cycles');
  const { cycleId: id, locale } = useParams<{ cycleId: string; locale: string }>();
  const router = useRouter();
  const { formatNumber } = useNumberFormat();
  const [financingOpen, setFinancingOpen] = useState(false);
  const [financingPrefill, setFinancingPrefill] = useState(false);
  const financingRef = useRef<HTMLDivElement>(null);
  const scrollTo = (el: HTMLElement | null) =>
    window.setTimeout(() => el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0);
  const canAddPurchase = useCan('purchase.create');
  const canFinance = useCan('lender.finance');

  const codeLabel = useCodeLabel();
  const { data: shipment, isLoading: shipmentLoading } = useShipment(id);
  const { data: transfers } = useCycleTransfers(id);
  const { data: damages } = useCycleDamages(id);
  const { data: profitability = [] } = useQuery<CycleProfit[]>({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then((r) => r.data.data ?? r.data),
  });

  const { data: costing } = useQuery<{ totals?: FundingProps['totals'] }>({
    queryKey: ['landedCost', id],
    queryFn: () => api.get(`/costing/cycles/${id}/landed-cost`).then((r) => r.data),
    retry: false,
  });

  const { data: financing } = useQuery<{ financings: FinancingView[] }>({
    queryKey: ['financing', 'cycle', id],
    queryFn: () => api.get(`/cycles/${id}/financing`).then((r) => r.data.data ?? r.data),
  });
  const lenderNames = (financing?.financings ?? []).map((f) => f.lender?.name).filter(Boolean) as string[];

  const remainderTag = cycle?.remainder ?? null;
  const participants = cycle?.participants ?? [];
  const orders: StockProps['orders'] = cycle.purchaseOrders ?? [];
  const batches = useMemo(() => cycle.inventoryBatches ?? [], [cycle.inventoryBatches]);

  const located = useMemo(
    () =>
      locateGoods({
        originType: cycle.originType ?? 'CHINA',
        shipment,
        batches,
        transfers,
      }),
    [cycle.originType, shipment, batches, transfers],
  );

  const invested = participants.reduce((s, p) => s + num(p.contributionAmount), 0);
  const isClosed = cycle.status === 'CLOSED';
  const fundingLock: string | null = cycle.fundingLock ?? null;
  const lockReason = fundingLock
    ? t('fundingLocked', { reason: codeLabel('fundingLock', fundingLock) })
    : undefined;
  const lenderPaid = num(costing?.totals?.lenderFinancedEgp);
  const fullyLent =
    lenderPaid >=
    num(costing?.totals?.cycleCostEgp ?? costing?.totals?.landedEgp) +
      num(costing?.totals?.transferredInEgp) +
      num(costing?.totals?.carriedInEgp);
  const fullyPaidByFriends = lenderPaid > 0 && fullyLent;
  const financingClosed = ['SETTLEMENT', 'CLOSED', 'CANCELLED'].includes(cycle.status) || !!fundingLock;

  const profitFigure = (Array.isArray(profitability) ? profitability : []).find((p) => p.cycleCode === cycle.code);
  const landedEgp = num(costing?.totals?.landedEgp);
  const fmtInt = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const fmtMoneyText = (v: number) => formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const waitingCount = located.totals.notCheckedIn;
  const onTheWayCount = located.totals.toUae + located.totals.toEgypt;
  const unitSubParts = [
    located.totals.sold > 0 ? t('kpiSoldCount', { count: fmtInt(located.totals.sold) }) : null,
    onTheWayCount > 0 ? t('kpiOnTheWayCount', { count: fmtInt(onTheWayCount) }) : null,
    located.totals.lost > 0 ? t('kpiLostCount', { count: fmtInt(located.totals.lost) }) : null,
  ].filter(Boolean);

  const visibleTabs: { key: CycleDetailTab; label: string; count?: number }[] = [
    { key: 'overview', label: t('tabOverview') },
    { key: 'shipment', label: t('tabShipment'), count: waitingCount > 0 ? waitingCount : undefined },
    { key: 'money', label: t('tabMoney') },
    { key: 'stock', label: t('tabStock') },
    { key: 'timeline', label: t('tabTimeline') },
  ];

  return (
    <div className="space-y-6">
      <BackLink onClick={() => router.push(`/${locale}/cycles`)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-bold text-foreground">
            <bdi dir="ltr">{cycle.code}</bdi>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {cycle.originType === 'CHINA' ? t('china') : t('uaeDirect')} · {cycle.currency} ·{' '}
            <span data-testid="cycle-status">{codeLabel('cycleStatus', cycle.status)}</span>
          </p>
          {remainderTag && (
            <div className="mt-2">
              <Link data-testid="open-remainder" href={`/${locale}/cycles/${remainderTag.id}/details`}
                className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-bold text-info hover:bg-muted">
                <CyclePartPills mainSettled={hasSettlement(cycle.settlements, ['PAID'])} tag={remainderTag} />
                <bdi dir="ltr">{remainderTag.code}</bdi>
                <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
              </Link>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ContinueSetupLink
            cycleId={cycle.id}
            status={cycle.status}
            className="main-button inline-flex items-center justify-center gap-1 bg-primary text-primary-foreground hover:bg-primary/90 touch-manipulation"
          />
          <CycleStatusButton cycleId={cycle.id} code={cycle.code} originType={cycle.originType} status={cycle.status} />
          <MoveLeftoversButton cycleId={cycle.id} cycleCode={cycle.code} status={cycle.status} />
          <KeepOpenButton cycle={cycle} />
          <button
            type="button"
            onClick={() => router.push(`/${locale}${viewPath('settlements', { cycle: cycle.id })}`)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground shadow-xs hover:bg-muted touch-manipulation"
          >
            <Scale className="h-4 w-4 text-muted-foreground" /> {t('settlement')}
          </button>
        </div>
      </div>

      {/* 4 Big Number KPI Cards */}
      <div data-testid="cycle-kpi-grid" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard
          tone="cycle"
          icon={Route}
          label={t('landedCost')}
          fitText={fmtMoneyText(landedEgp)}
          fitCurrency
          value={<Money value={landedEgp} currencyClassName={STAT_CURRENCY} />}
          sub={
            <div className="space-y-0.5">
              <div>
                {t('kpiPurchasesCount', { count: orders.length })} · {t('invested')} <Money value={invested} />
              </div>
              {num(costing?.totals?.transferredInEgp) > 0 && (
                <div data-testid="landed-moved-in">
                  {t('movedInAtCost')} <Money value={num(costing?.totals?.transferredInEgp)} />
                  {num(costing?.totals?.carriedInEgp) !== 0 && (
                    <span data-testid="landed-carried-in" className="block">
                      {t('carriedInCosts')} <Money value={num(costing?.totals?.carriedInEgp)} />
                    </span>
                  )}
                </div>
              )}
            </div>
          }
        />

        <CycleResults profitFigure={profitFigure} participants={participants.length} />

        <KpiCard
          tone="stock"
          icon={Boxes}
          label={t('kpiUnitsInEgypt')}
          fitText={fmtInt(located.totals.inEgypt)}
          value={<bdi dir="ltr">{fmtInt(located.totals.inEgypt)}</bdi>}
          sub={
            unitSubParts.length > 0
              ? unitSubParts.join(' · ')
              : t('kpiOrderedCount', { count: fmtInt(located.totals.ordered) })
          }
        />
      </div>

      {/* Horizontal Stage Track */}
      <CycleStageTrack
        originType={cycle.originType}
        status={cycle.status}
        cancelledLabel={codeLabel('cycleStatus', 'CANCELLED')}
      />

      <CycleTabs visibleTabs={visibleTabs} tab={tab} setTab={setTab} />

      {/* Tab Content */}
      <div role="tabpanel" aria-labelledby={`cycle-tab-${tab}`}>
        {/* Where the goods are and what is missing both come with the shipment: drawn once
            it is here, so neither lands later and pushes the profit down. */}
        {tab === 'overview' && shipmentLoading && (
          <SkeletonRegion>
            <OverviewSkeleton />
          </SkeletonRegion>
        )}
        {tab === 'overview' && !shipmentLoading && (
          <div className="space-y-6">
            <GoodsLocationCards
              originType={cycle.originType}
              shipment={shipment}
              batches={batches}
              transfers={transfers}
            />
            <CycleMissingCard shipment={shipment} cycleStatus={cycle.status} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
              <ProfitCard figure={profitFigure} missingRiskEgp={num(shipment?.missingRiskEgp)} />
              <div className="space-y-6">
                <TimelineCard cycleId={cycle.id} compact onViewAll={() => setTab('timeline')} />
                <CycleTransfersSection cycleId={cycle.id} />
              </div>
            </div>
          </div>
        )}

        {tab === 'shipment' && <ShipmentPanel cycle={cycle} />}

        {tab === 'money' && (
          <div className="space-y-6">
            <FundingCard
              cycle={cycle}
              totals={costing?.totals}
              lenderNames={lenderNames}
              canFinance={canFinance && orders.length > 0 && !financingClosed && !fullyPaidByFriends}
              onPaidByLender={() => {
                setFinancingPrefill(true);
                setFinancingOpen(true);
                scrollTo(financingRef.current);
              }}
            />
            {orders.length > 0 && (
              <div ref={financingRef} className="scroll-mt-4 overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-warning bg-card p-5">
                <PaidByFriend
                  cycleId={cycle.id}
                  orders={orders.map((o) => ({
                    id: o.id,
                    reference: o.reference,
                    currency: o.currency,
                    fxRateToEgp: o.fxRateToEgp,
                  }))}
                  closed={financingClosed}
                  fullyPaid={fullyPaidByFriends}
                  lockedReason={lockReason}
                  open={financingOpen}
                  onOpenChange={(open) => {
                    setFinancingOpen(open);
                    if (!open) setFinancingPrefill(false);
                  }}
                  prefillRemaining={financingPrefill}
                />
              </div>
            )}
          </div>
        )}

        {tab === 'stock' && (
          <CycleStock
            cycleId={cycle.id}
            cycleCode={cycle.code}
            orders={orders}
            batches={batches}
            damages={damages}
            canAddPurchase={canAddPurchase && !isClosed}
          />
        )}

        {tab === 'timeline' && <TimelineCard cycleId={cycle.id} />}

      </div>
    </div>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────

/** The Overview before its figures: inside the page's outline, and while the shipment is asked for. */
function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <GoodsLocationSkeleton />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <ProfitCardSkeleton />
        <div className="space-y-6">
          <TimelineCardSkeleton compact />
          <CycleTransfersSkeleton />
        </div>
      </div>
    </div>
  );
}

function CycleDetailSkeleton({
  direct,
  tab = 'overview',
}: {
  direct: boolean;
  tab?: CycleDetailTab;
}) {
  const t = useTranslations('cycles');
  const stepCount = direct ? 6 : 8;
  const tabLabels = [
    t('tabOverview'),
    t('tabShipment'),
    t('tabMoney'),
    t('tabStock'),
    t('tabTimeline'),
  ];

  return (
    <SkeletonRegion className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <SkeletonText size="2xl" className="w-48" />
          <SkeletonText className="w-44" lineClassName="mt-1" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9.5 w-36 rounded-lg" />
          <Skeleton className="h-9.5 w-36 rounded-lg" />
          <Skeleton className="h-9.5 w-32 rounded-lg" />
        </div>
      </div>

      {/* 4 Big Number KPI skeletons */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {repeat(4, (i) => (
          <div key={i} className={cn(statFrame(), 'flex min-w-0 flex-col')}>
            <div className="flex flex-col gap-1 px-4 pb-3.5 pt-4">
              <StatHeadSkeleton label="w-20" />
              <Skeleton className="h-8 w-28" />
              <Skeleton className="mt-1 h-4 w-36 max-w-full max-sm:h-8" />
            </div>
          </div>
        ))}
      </div>

      {/* Stage track skeleton */}
      <div className="rounded-[10px] border border-border bg-card px-4 py-3.5">
        <div className="flex gap-1.5">
          {repeat(stepCount, (i) => (
            <div key={i} className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-1.5 w-full rounded-[3px]" />
              <Skeleton className="h-4 w-10" />
            </div>
          ))}
        </div>
      </div>

      {/* Underline tabs bar */}
      <div className="scrollbar-clean flex gap-1 overflow-x-auto border-b border-border">
        {tabLabels.map((label) => (
          <span key={label} className="shrink-0 whitespace-nowrap border-b-2 border-transparent px-4 py-2.5 text-sm font-semibold text-muted-foreground">
            {label}
          </span>
        ))}
      </div>

      {/* Tab-matching skeleton body */}
      {tab === 'overview' && <OverviewSkeleton />}
      {tab === 'shipment' && <ShipmentPanelSkeleton inside />}
      {tab === 'money' && (
        <div className="space-y-6">
          <FundingCardSkeleton />
          <div className="flex items-center justify-between rounded-xl border border-t-[3px] border-border border-t-chip-warning bg-card p-5">
            <SkeletonText className="w-32" /><Skeleton className="h-8 w-24 rounded-lg" />
          </div>
        </div>
      )}
      {tab === 'stock' && <CycleStockSkeleton />}
      {tab === 'timeline' && <TimelineCardSkeleton />}
    </SkeletonRegion>
  );
}
