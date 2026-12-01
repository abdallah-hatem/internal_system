'use client';
import { GoodsLocationCards, GoodsLocationSkeleton } from '@/components/cycles/goods-location-cards';
import { CycleTransfersSection, MoveLeftoversButton, useCycleTransfers } from '@/components/cycles/cycle-transfers';
import { LatinText } from '@/components/ui/latin-text';
import { cachedListRow } from '@/lib/server-list';

/**
 * Everything a cycle contains, at any point in its life.
 *
 * The list gave a cycle two fates: one still in the wizard opened the wizard,
 * and one past it opened a drawer of counts — "participants: 0", "purchases:
 * 1" — with no way to see what those were. A closed cycle, the one you most
 * want to look back at, showed the least.
 *
 * This page is readable in every status. Its money in — the target, what
 * each partner paid, the contributions, the profit split and who is on the
 * cycle — is one Funding card (owner 2026-10-26, `funding-card.tsx`).
 */

import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { localName } from '@/lib/localized-name';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Money } from '../../../../../components/ui/money';
import { ShoppingCart, Boxes, Scale } from '@/components/ui/icons';
import { BackLink } from '../../../../../components/ui/back-link';
import { ContinueSetupLink } from '@/components/cycles/continue-setup';
import { CycleStatusButton } from '@/components/cycles/cycle-status-button';
import { useCodeLabel } from '../../../../../lib/labels';
import { useDateFormat } from '../../../../../lib/dates';
import { ShipmentPanel, ShipmentPanelSkeleton, useShipment } from '../../../../../components/shipment/ShipmentPanel';
import { useCan } from '@/lib/can';
import { EmptyState } from '@/components/ui/empty-state';
import { PaidByFriend } from '@/components/lenders/paid-by-friend';
import { SkeletonRegion, Skeleton, SkeletonText, repeat, type SkeletonTextSize } from '@/components/ui/skeleton';
import { viewPath } from '@/lib/page-views';
import { FundingCard, FundingCardSkeleton } from '@/components/cycles/funding-card';
import { TakeMoneyCard } from '@/components/cycles/take-money-card';
import { CycleDamagesSection, MarkDamagedButton, damageableOf, useCycleDamages } from '@/components/cycles/cycle-damages';
import { TimelineCard, TimelineCardSkeleton } from '@/components/cycles/timeline-card';
import { ProfitCard, ProfitCardSkeleton, type CycleProfit } from '@/components/cycles/profit-card';
import { KeepOpenButton } from '@/components/cycles/keep-open-dialog';
import { CyclePartPills, CyclePartTabs, useCyclePart } from '@/components/cycles/cycle-parts';
import { RemainderPanel, RemainderPanelSkeleton } from '@/components/cycles/remainder-panel';
import { hasSettlement } from '@/lib/cycle-remainder';
import type { FinancingView } from '@/components/lenders/lender-dialogs';

const num = (v: unknown) => Number(v ?? 0);

export default function CycleDetailsPage() {
  const t = useTranslations('cycles');
  const { cycleId: id, locale } = useParams<{ cycleId: string; locale: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  // The funding note's way to a friend's payment (owner 2026-10-18), now a
  // line at the top of the Funding card.
  const [financingOpen, setFinancingOpen] = useState(false);
  const [financingPrefill, setFinancingPrefill] = useState(false);
  const financingRef = useRef<HTMLDivElement>(null);
  const scrollTo = (el: HTMLElement | null) =>
    // After the render that opens it, so it lands on the open form.
    window.setTimeout(() => el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0);
  const canAddPurchase = useCan('purchase.create');
  const canFinance = useCan('lender.finance');

  const { data: cycle, isLoading } = useQuery<any>({
    queryKey: ['cycle', id],
    queryFn: () => api.get(`/cycles/${id}`).then((r) => r.data.data ?? r.data),
  });

  const codeLabel = useCodeLabel();
  const { formatDate: formatLocalDate } = useDateFormat();
  const { data: shipment } = useShipment(id);
  // Leftovers moved out of and into this cycle (§8, L5): the cards and the Transfers section.
  const { data: transfers } = useCycleTransfers(id);
  // Units damaged in storage (§3, 2026-11-28): whether the cycle takes one now.
  const { data: damages } = useCycleDamages(id);
  const { data: profitability = [] } = useQuery<CycleProfit[]>({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then((r) => r.data.data ?? r.data),
  });

  const { data: costing } = useQuery<any>({
    queryKey: ['landedCost', id],
    queryFn: () => api.get(`/costing/cycles/${id}/landed-cost`).then((r) => r.data),
    retry: false,
  });

  // Who paid the supplier for us (§18): the same query, and cache, as the
  // "Paid by a friend" section below. The funding note and the participants
  // card name him, because the partners repay him (owner 2026-10-19).
  const { data: financing } = useQuery<{ financings: FinancingView[] }>({
    queryKey: ['financing', 'cycle', id],
    queryFn: () => api.get(`/cycles/${id}/financing`).then((r) => r.data.data ?? r.data),
  });
  const lenderNames = (financing?.financings ?? []).map((f) => f.lender?.name).filter(Boolean) as string[];

  // A cycle that kept its rest open has two parts, as tabs (§8, owner
  // 2026-12-01, option A); the open one is in the address (`?part=remainder`).
  const [part, setPart] = useCyclePart();
  // A remainder's own address is its parent's page on the Remainder tab.
  const parentOfRemainder = cycle?.kind === 'REMAINDER' ? (cycle.parent?.id as string | undefined) : undefined;
  useEffect(() => {
    if (parentOfRemainder) router.replace(`/${locale}/cycles/${parentOfRemainder}/details?part=remainder`, { scroll: false });
  }, [parentOfRemainder, router, locale]);

  if (isLoading || parentOfRemainder) {
    return (
      <div className="space-y-6">
        <BackLink onClick={() => router.push(`/${locale}/cycles`)} />
        {/* The list the person came from already knows the route: a China cycle's six places, or a UAE one's four. */}
        <CycleDetailSkeleton
          direct={cachedListRow<{ id: string; originType?: string }>(queryClient, 'cycles', id)?.originType === 'UAE_DIRECT'}
          remainder={part === 'remainder' || !!parentOfRemainder}
        />
      </div>
    );
  }
  if (!cycle) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white">
        <EmptyState
          title={t('notFoundTitle')}
          description={t('notFoundHint')}
          action={{ label: t('backToCycles'), href: '/cycles' }}
        />
      </div>
    );
  }

  const participants: any[] = cycle.participants ?? [];
  const orders: any[] = cycle.purchaseOrders ?? [];
  const batches: any[] = cycle.inventoryBatches ?? [];
  const invested = participants.reduce((s, p) => s + num(p.contributionAmount), 0);
  const isClosed = cycle.status === 'CLOSED';
  // Why the funding can no longer change, from the server (§8, 2026-10-18):
  // the controls stay in sight, switched off, with this beside them.
  const fundingLock: string | null = cycle.fundingLock ?? null;
  const lockReason = fundingLock
    ? t('fundingLocked', { reason: codeLabel('fundingLock', fundingLock) })
    : undefined;
  const lenderPaid = num(costing?.totals?.lenderFinancedEgp);
  const fullyLent =
    lenderPaid >= num(costing?.totals?.cycleCostEgp ?? costing?.totals?.landedEgp) + num(costing?.totals?.transferredInEgp) + num(costing?.totals?.carriedInEgp);
  // Friends already paid the whole cost: the server would refuse another
  // friend's payment (FINANCING_EXCEEDS_CYCLE_COST), so none is offered.
  const fullyPaidByFriends = lenderPaid > 0 && fullyLent;
  const financingClosed =
    ['SETTLEMENT', 'CLOSED', 'CANCELLED'].includes(cycle.status) || !!fundingLock;
  const remainderTag = cycle.remainder ?? null;
  const showRemainder = !!remainderTag && part === 'remainder';

  return (
    <div className="space-y-6">
      <BackLink onClick={() => router.push(`/${locale}/cycles`)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-bold text-gray-900">{cycle.code}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {cycle.originType === 'CHINA' ? t('china') : t('uaeDirect')} · {cycle.currency} ·{' '}
            <span data-testid="cycle-status">{codeLabel('cycleStatus', cycle.status)}</span>
          </p>
          {remainderTag && (
            <div className="mt-2">
              <CyclePartPills mainSettled={hasSettlement(cycle.settlements, ['PAID'])} tag={remainderTag} />
            </div>
          )}
        </div>
        {/* The main part's actions; the remainder's are on its tab. */}
        {!showRemainder && (
          <div className="flex flex-wrap items-center gap-2">
            <ContinueSetupLink
              cycleId={cycle.id}
              status={cycle.status}
              className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-700 touch-manipulation"
            />
            <CycleStatusButton cycleId={cycle.id} status={cycle.status} />
            <MoveLeftoversButton cycleId={cycle.id} cycleCode={cycle.code} status={cycle.status} />
            {/* Settle the main part, keep its slow tail open (§8, 2026-12-01). */}
            <KeepOpenButton cycle={cycle} />
            <button
              type="button"
              onClick={() => router.push(`/${locale}${viewPath('settlements', { cycle: cycle.id })}`)}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Scale className="h-4 w-4" /> {t('settlement')}
            </button>
          </div>
        )}
      </div>

      {remainderTag && <CyclePartTabs value={showRemainder ? 'remainder' : 'main'} onChange={setPart} />}

      {showRemainder ? (
        <RemainderPanel parentId={cycle.id} onUndone={() => setPart('main')} />
      ) : (
      <>

      {/* Where the goods are — layout A, chosen by the owner (I3). */}
      <GoodsLocationCards originType={cycle.originType} shipment={shipment} batches={batches} transfers={transfers} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Tile label={t('participants')} value={String(participants.length)} />
        <Tile label={t('invested')} value={<Money value={invested} />} />
        <Tile label={t('purchases')} value={String(orders.length)} />
        <Tile
          label={t('landedCost')}
          value={<Money value={num(costing?.totals?.landedEgp)} />}
          // Leftovers moved in from another cycle at their cost (§8, L5): the partners fund them too.
          note={
            num(costing?.totals?.transferredInEgp) > 0 ? (
              <span data-testid="landed-moved-in">
                {t('movedInAtCost')} <Money value={num(costing?.totals?.transferredInEgp)} />
                {/* And the giving cycles' costs carried with them (§8, 2026-12-01). */}
                {num(costing?.totals?.carriedInEgp) !== 0 && (
                  <span data-testid="landed-carried-in" className="block">
                    {t('carriedInCosts')} <Money value={num(costing?.totals?.carriedInEgp)} />
                  </span>
                )}
              </span>
            ) : undefined
          }
        />
      </div>

      <ProfitCard figure={(Array.isArray(profitability) ? profitability : []).find((p) => p.cycleCode === cycle.code)} />

      {/* Leftovers moved to or from another cycle at their cost (§8, L5). */}
      <CycleTransfersSection cycleId={cycle.id} />

      <ShipmentPanel cycle={cycle} />

      {/* When each step happened and how many days each took (§1, owner 2026-11-10). */}
      <TimelineCard cycleId={cycle.id} />

      {/* The money in, in one card (owner 2026-10-26): the target and paid so
          far, the contributions, the profit split and who is on the cycle.
          After the shipment, not first on the page (owner 2026-10-26). */}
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

      {/* Money taken before settlement — profit first, then capital — in one card (§8, owner 2026-11-10). */}
      <TakeMoneyCard cycleId={cycle.id} />

      {/* A friend who paid a supplier for us (§18): who, how much, still owed. */}
      {orders.length > 0 && (
        <div ref={financingRef} className="scroll-mt-4 rounded-xl border border-border bg-card p-4 sm:p-5">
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

      <Card title={t('purchases')} icon={<ShoppingCart className="h-4 w-4 text-gray-400" />}>
        {orders.length === 0 ? (
          <EmptyState
            size="compact"
            icon={ShoppingCart}
            title={t('noPurchasesTitle')}
            description={t('noPurchasesHint')}
            action={canAddPurchase && !isClosed ? { label: t('goToPurchases'), href: viewPath('purchases') } : undefined}
          />
        ) : (
          <Rows>
            {orders.map((o) => (
              <Row key={o.id}>
                <span className="font-mono text-xs text-gray-500">{o.reference}</span>
                <span className="text-sm"><LatinText>{o.supplier?.name ?? '—'}</LatinText></span>
                <span className="text-xs text-gray-400">{formatLocalDate(o.orderedOn)}</span>
                <span className="text-sm"><bdi dir="ltr">{o.currency} @ {num(o.fxRateToEgp)}</bdi></span>
                <span className="text-xs text-gray-500">{(o.items ?? []).length} {t('items')}</span>
              </Row>
            ))}
          </Rows>
        )}
      </Card>

      <Card title={t('inventory')} icon={<Boxes className="h-4 w-4 text-gray-400" />}>
        {batches.length === 0 ? (
          <EmptyState size="compact" icon={Boxes} title={t('noBatchesTitle')} description={t('noBatchesHint')} />
        ) : (
          <Rows>
            {batches.map((b) => (
              <Row key={b.id}>
                <span className="text-sm">{localName(b.product, locale) || '—'}</span>
                <span className="text-xs text-gray-500">{t('received')} {num(b.receivedQty)}</span>
                <span data-testid="batch-remaining" className="text-xs text-gray-500">{t('remaining')} {num(b.remainingQty)}</span>
                <span className="text-sm"><Money value={num(b.landedUnitCostEgp)} /></span>
                <span className="flex flex-wrap items-center justify-between gap-1 text-xs text-gray-400">
                  {codeLabel('verificationStatus', b.verificationStatus)}
                  {/* Units that broke on the shelf (§3, owner 2026-11-28). */}
                  <MarkDamagedButton batch={b} cycleCode={cycle.code} locked={!damages || !!damages.locked} damageable={damageableOf(damages, b.id)} />
                </span>
              </Row>
            ))}
          </Rows>
        )}
      </Card>

      {/* What was written off as damaged in storage, with Undo (§3, 2026-11-28). */}
      <CycleDamagesSection cycleId={cycle.id} />
      </>
      )}
    </div>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────
// The page below, traced while the cycle loads: the code and its line, the
// actions, the four tiles, the profit card and the three lists — with their
// real titles, which need no data. Each row skeleton gives every value the
// text size its real cell has, so the rows are the real rows' height. Change
// a section, change its tracing here.

/** Rows a list section shows while the cycle loads. */
const SECTION_SKELETON_ROWS = 3;

/** One `Row`, a value per cell at the size that cell's text is. */
function DetailRowSkeleton({ sizes }: { sizes: SkeletonTextSize[] }) {
  return (
    <div data-testid="skeleton-row" className="grid grid-cols-2 items-center gap-2 py-2 sm:grid-cols-5">
      {sizes.map((size, i) => (
        <SkeletonText key={i} size={size} className={i % 2 ? 'w-16' : 'w-24'} />
      ))}
    </div>
  );
}

function SectionSkeleton({ title, icon, sizes }: { title: string; icon: React.ReactNode; sizes: SkeletonTextSize[] }) {
  return (
    <Card title={title} icon={icon}>
      <div className="divide-y divide-muted">
        {repeat(SECTION_SKELETON_ROWS, (i) => <DetailRowSkeleton key={i} sizes={sizes} />)}
      </div>
    </Card>
  );
}

function CycleDetailSkeleton({ direct, remainder = false }: { direct: boolean; remainder?: boolean }) {
  const t = useTranslations('cycles');
  const tr = useTranslations('remainder');
  return (
    <SkeletonRegion className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <SkeletonText size="2xl" className="w-48" />
          <SkeletonText className="w-44" lineClassName="mt-1" />
        </div>
        {/* Change status, Move leftovers, Settlement: bordered text-sm buttons, 38px. */}
        {!remainder && (
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-9.5 w-36 rounded-lg" />
            <Skeleton className="h-9.5 w-36 rounded-lg" />
            <Skeleton className="h-9.5 w-32 rounded-lg" />
          </div>
        )}
      </div>

      {/* Opened on the Remainder tab (§8, 2026-12-01): the tabs, then that panel's tracing. */}
      {remainder ? (
        <>
          <div className="flex gap-1 border-b border-border">
            {[tr('tabMain'), tr('tabRemainder')].map((label) => (
              <span key={label} className="px-4 py-2.5 text-sm font-medium text-muted-foreground">{label}</span>
            ))}
          </div>
          <RemainderPanelSkeleton />
        </>
      ) : (
      <>
      <GoodsLocationSkeleton direct={direct} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        {[t('participants'), t('invested'), t('purchases'), t('landedCost')].map((label) => (
          <div key={label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <SkeletonText size="lg" className="w-24" lineClassName="mt-1" />
          </div>
        ))}
      </div>

      <ProfitCardSkeleton />

      <ShipmentPanelSkeleton inside />

      <TimelineCardSkeleton />

      <FundingCardSkeleton />

      <SectionSkeleton
        title={t('purchases')}
        icon={<ShoppingCart className="h-4 w-4 text-muted-foreground" />}
        sizes={['xs', 'sm', 'xs', 'sm', 'xs']}
      />
      <SectionSkeleton
        title={t('inventory')}
        icon={<Boxes className="h-4 w-4 text-muted-foreground" />}
        sizes={['sm', 'xs', 'xs', 'sm', 'xs']}
      />
      </>
      )}
    </SkeletonRegion>
  );
}

function Tile({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-gray-900">{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900">{icon}{title}</h2>
      {children}
    </div>
  );
}

const Rows = ({ children }: { children: React.ReactNode }) => (
  <div className="divide-y divide-gray-100">{children}</div>
);
const Row = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-2 items-center gap-2 py-2 sm:grid-cols-5">{children}</div>
);
