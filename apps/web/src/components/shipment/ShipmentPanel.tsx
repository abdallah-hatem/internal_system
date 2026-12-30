'use client';
import { LatinText } from '@/components/ui/latin-text';

import { useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { useQuery } from '@tanstack/react-query';
import { PackageSearch, PackageX, Plus, Send, Trash2, Undo2, HandCoins, Truck, Edit } from '@/components/ui/icons';
import { legCostStart, legLeavesFrom, nextLegToAdd } from '@/components/cycles/leg-plan';
import { MAIN_BUTTON, QUIET_BUTTON } from '@/components/cycles/money-person-card';
import { CostPayments } from '@/components/purchases/cost-payments';
import { HandoverSection, handoverLegStatus } from './Handovers';
import { CardFold, LEG_BOX, LEG_CARD, LEG_TITLE, SplitBar, SplitLabels, StatusPill, type BarPart, type PillTone } from './leg-parts';
import { ShipmentSummary, ShipmentSummarySkeleton, WaitingToCount, deliveriesToCount } from './shipment-summary';
import { LegCreateForm, LegEditForm, type LegRow } from './LegForm';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';
import { LegRoute } from './LegRoute';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText } from '@/components/ui/skeleton';
import { DataTable, type Column } from '@/components/ui/data-table';
import { useToast } from '@/components/ui/toast';
import { statusesToWalk } from '@/components/cycles/wizard-walk';
import { useRefreshShipment } from './ShipmentDialog';
import { RecordDeliveryDialog } from './RecordDeliveryDialog';
import { RecordDepartureDialog } from './RecordDepartureDialog';
import { ReceiveDeliveryDialog } from './ReceiveDeliveryDialog';
import { MarkLostDialog } from './MarkLostDialog';
import { MarkMissingDialog, MissingCard } from './Missing';
import { RecordRefundDialog, type RefundPayer } from './RecordRefundDialog';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { UndoRefundDialog } from './UndoRefundDialog';
import {
  FROZEN_STATUSES,
  RECEIVING_STATUSES,
  hasWaitingToLeave,
  inHandovers,
  legCounts,
  legLineProgress,
  legNeedsAttention,
  losableByLine,
  lossRecovery,
  num,
  refundStands,
  type FreightPayer,
  type LegCount,
  type Shipment,
  type ShipmentDelivery,
  type ShipmentLeg,
} from './shipment-model';

/** The cycle as `GET /cycles/:id` returns it — only what the panel reads. */
export interface PanelCycle {
  id: string;
  status: string;
  originType: string;
  /** The leg rows `GET /cycles/:id` returns — the edit form starts from them. */
  shippingLegs?: (Partial<LegRow> & {
    id: string;
    providerId?: string | null;
    provider?: string | null;
    /** The leg's cost in EGP, shown in its header. */
    amountEgp?: number | string | null;
    /** The cost as entered, in its own currency — shown first when it is not pounds. */
    amount?: number | string | null;
    currency?: string;
  })[];
  purchaseOrders?: {
    supplierId?: string | null;
    supplier?: { id: string; name: string } | null;
    items?: { id: string }[];
  }[];
}

/** Which dialog is open. One value, so every way of closing clears all of it. */
type Open =
  | { kind: 'addLeg' }
  | { kind: 'editLeg'; legId: string }
  | { kind: 'departure'; legId: string }
  | { kind: 'undoDeparture'; departureId: string; toPreparing: boolean }
  | { kind: 'delivery'; legId: string }
  | { kind: 'lost'; legId: string }
  | { kind: 'missing'; legId: string }
  | { kind: 'receive'; legId: string; deliveryId: string }
  | { kind: 'deleteDelivery'; deliveryId: string }
  | { kind: 'refund'; legId: string; lossId: string }
  | { kind: 'takeBack'; lossId: string }
  | { kind: 'undoRefund'; legId: string; lossId: string; refundId: string }
  | null;

/**
 * What the signed-in person may do in the panel, one flag per button, each from
 * the endpoint's own `@Roles` (lib/permissions.ts). An investor reads the
 * shipment — every count, delivery, loss and refund — and is offered nothing
 * the server would refuse (R1b).
 */
type ShipmentPermissions = ReturnType<typeof useShipmentPermissions>;
function useShipmentPermissions() {
  return {
    transition: useCan('cycle.transition'),
    // POST /shipping/legs/:id/departures and DELETE /shipping/departures/:id (L8).
    recordDeparture: useCan('shipment.recordDeparture'),
    undoDeparture: useCan('shipment.undoDeparture'),
    createLeg: useCan('shippingLeg.create'),
    // PUT /shipping/legs/:id — the Shipments page's edit form, here too.
    editLeg: useCan('shippingLeg.edit'),
    recordDelivery: useCan('shipment.recordDelivery'),
    deleteDelivery: useCan('shipment.deleteDelivery'),
    markLost: useCan('shipment.markLost'),
    missing: useCan('shipment.missing'),
    takeBack: useCan('shipment.takeBack'),
    recordRefund: useCan('shipment.recordRefund'),
    undoRefund: useCan('shipment.undoRefund'),
    receive: useCan('inventory.receive'),
  };
}

/** The cycle's shipment, one cache entry per cycle — the inventory list reads the same one. */
export function useShipment(cycleId: string | undefined) {
  return useQuery<Shipment>({
    queryKey: ['shipment', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/shipment`).then((r) => r.data.data ?? r.data),
    enabled: !!cycleId,
  });
}

type LegLine = ShipmentLeg['lines'][number];

/**
 * A leg's product table (components/ui/data-table.tsx), shared by the panel
 * and its placeholder: the product — which takes what is left and wraps to
 * two lines — then a count per stage and the progress bar. Each count column
 * fits its title in English and Arabic ("بانتظار الاستلام" sets Waiting's).
 */
function useLegColumns(
  productNames: Record<string, string>,
  ordered: Map<string, number>,
  /** The counts this leg shows (`legCounts`); every one when absent — the placeholder. */
  counts?: LegCount[],
  /**
   * A leg in handovers (§1, 2026-11-20): per product, what has not arrived may
   * be in the UAE or with the forwarder — nobody knows which until it comes.
   */
  handover = false,
): Column<LegLine>[] {
  const t = useTranslations('shipment');
  const { formatNumber } = useNumberFormat();
  const count = (key: string, id: string, header: string, width: string, value: (l: LegLine) => number | null): Column<LegLine> => ({
    key, header, width, kind: 'value', align: 'end', className: 'text-foreground',
    cellProps: () => ({ 'data-testid': id }), skeleton: { kind: 'text', share: 'w-1/4' },
    cell: (line) => {
      const v = value(line);
      return v === null ? '—' : formatNumber(v, { maximumFractionDigits: 3 });
    },
  });
  const columns: Column<LegLine>[] = [
    {
      key: 'product', header: t('product'), width: 'auto', kind: 'name', className: 'font-medium text-foreground',
      title: (line) => productNames[line.purchaseOrderItemId], skeleton: { kind: 'text', share: 'w-2/3' },
      cell: (line) => <LatinText>{productNames[line.purchaseOrderItemId]}</LatinText>,
    },
    count('ordered', 'line-ordered', t('ordered'), '5.5rem', (l) => ordered.get(l.purchaseOrderItemId) ?? 0),
    handover
      ? count('atOrigin', 'line-at-origin', t('atOriginOrForwarderCol'), '9.5rem', (l) => num(l.atOrigin))
      : count('atOrigin', 'line-at-origin', t('atOriginCol'), '5rem', (l) => num(l.atOrigin)),
    count('delivered', 'line-delivered', t('delivered'), '5.5rem', (l) => l.delivered),
    count('received', 'line-received', t('receivedCol'), '5.5rem', (l) => l.received),
    count('waiting', 'line-waiting', t('waiting'), '6rem', (l) => l.waiting),
    count('lost', 'line-lost', t('lost'), '4.5rem', (l) => l.lost),
    count('onTheWay', 'line-on-the-way', t('onTheWay'), '5.5rem', (l) => l.onTheWay),
    {
      key: 'progress', header: t('progress'), width: '8rem', headerClassName: 'ps-4', className: 'ps-4',
      skeleton: { kind: 'custom', render: () => <Skeleton className="h-1.5 w-full rounded-full" /> },
      cell: (line) => <Progress value={legLineProgress(line)} label={t('progressLabel')} />,
    },
  ];
  return counts ? columns.filter((c) => c.key === 'product' || c.key === 'progress' || counts.includes(c.key as LegCount)) : columns;
}

/**
 * The panel before the shipment arrives, traced: the summary card, then one
 * leg's card with its bar, dates, cost and fold.
 */
function PlainFrame({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={className}>{children}</div>;
}

export function ShipmentPanelSkeleton({ inside = false }: { inside?: boolean }) {
  // Inside another skeleton (the cycle page's), that one already says "Loading".
  const Frame = inside ? PlainFrame : SkeletonRegion;
  return (
    <Frame className="space-y-4">
      <ShipmentSummarySkeleton />
      <div data-testid="skeleton-row" className={cn(LEG_CARD, 'space-y-3')}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <SkeletonText size="xs" className="w-12" />
            <Skeleton className="mt-1 h-6 w-44" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
        <Skeleton className="h-3 w-full rounded-md" />
        <div className="flex justify-between gap-3">
          <SkeletonText size="xs" className="w-24" />
          <SkeletonText size="xs" className="w-24" />
        </div>
        <Skeleton className="h-[4.25rem] w-full rounded-xl" />
        <Skeleton className="h-10 w-24 rounded-lg" />
        <SkeletonText className="w-40" />
      </div>
    </Frame>
  );
}

/**
 * The cycle page's Shipment panel (BUSINESS_LOGIC §1, §2, §3, §6 — 2026-10-10).
 *
 * The whole shipment on one card, what waits to be counted on the next, then
 * a card per leg (owner 2026-12-27, from a mockup). Under each leg, a row per product: ordered, delivered,
 * received and waiting (on the last leg), lost, on the way, with a bar for how
 * much of what entered the leg is accounted for. Then the leg's deliveries and
 * losses, each with what can be done to it. Every number is the server's
 * `shipmentPosition`; the panel adds nothing up.
 */
export function ShipmentPanel({ cycle }: { cycle: PanelCycle }) {
  const t = useTranslations('shipment');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const { data: shipment, isLoading, isError } = useShipment(cycle.id);
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const [walking, setWalking] = useState(false);
  const walkingRef = useRef(false);
  const may = useShipmentPermissions();

  const locale = useLocale();
  const productNames = useMemo(
    () => Object.fromEntries((shipment?.lines ?? []).map((l) => [l.purchaseOrderItemId, localName({ name: l.productName, nameAr: l.productNameAr }, locale) || '—'])),
    [shipment, locale],
  );
  const ordered = useMemo(
    () => new Map((shipment?.lines ?? []).map((l) => [l.purchaseOrderItemId, l.ordered])),
    [shipment],
  );

  if (isLoading) {
    return <ShipmentPanelSkeleton />;
  }
  if (isError || !shipment) {
    return <p className="rounded-xl border border-border p-5 text-sm text-muted-foreground">{t('loadFailed')}</p>;
  }

  const status = shipment.status ?? cycle.status;
  const frozen = FROZEN_STATUSES.includes(status);
  // The route's first leg not recorded yet — a China cycle's Dubai → Egypt
  // leg, added once leg 1 has left, or any leg never added. The same create
  // form as the Shipments page (§13), for this cycle.
  const nextLeg = nextLegToAdd(cycle.originType, (shipment.legs ?? []).map((l) => l.sequence));
  const canAddLeg = may.createLeg && !frozen && !!nextLeg;
  const canReceive = RECEIVING_STATUSES.includes(status);
  const legs = shipment.legs ?? [];
  // Every leg of the route is there and in: the total is what shipping cost, not what it has cost so far.
  const allArrived = !nextLeg && legs.every((l) => l.status === 'ARRIVED');
  const legById = (id: string) => legs.find((l) => l.legId === id);
  const freeOf = (id: string) => shipment.canBeMissing?.find((l) => l.legId === id)?.lines ?? [];

  // A last-leg delivery the cycle has not caught up with yet: receiving opens at
  // Arrived Egypt, so offer the walk there, through the same steps the wizard
  // takes (one definition, `statusesToWalk`), each checked again by the server.
  const walk = frozen
    ? []
    : statusesToWalk(
        cycle.originType,
        status,
        legs.map((l) => ({ sequence: l.sequence, departedOn: l.departedOn ?? null, status: l.status })),
      );
  const canWalkToEgypt = may.transition && !canReceive && walk.includes('ARRIVED_EGYPT');

  const walkToEgypt = async () => {
    if (walkingRef.current) return;
    walkingRef.current = true;
    setWalking(true);
    try {
      for (const next of walk) {
        await api.post(`/cycles/${cycle.id}/transition`, { status: next });
        if (next === 'ARRIVED_EGYPT') break;
      }
      toast.success(t('arrivedEgyptDone'));
    } catch (err) {
      toast.error(apiError(err, t('arrivedEgyptFailed')));
    } finally {
      refresh();
      walkingRef.current = false;
      setWalking(false);
    }
  };

  const payersFor = (legId: string, purchaseOrderItemId: string): RefundPayer[] => {
    const payers: RefundPayer[] = [];
    const legRow = cycle.shippingLegs?.find((l) => l.id === legId);
    if (legRow?.providerId) {
      payers.push({ type: 'SHIPPING_PROVIDER', id: legRow.providerId, name: legRow.provider ?? '—' });
    }
    const order = cycle.purchaseOrders?.find((po) => po.items?.some((i) => i.id === purchaseOrderItemId));
    const supplierId = order?.supplier?.id ?? order?.supplierId;
    if (supplierId) {
      payers.push({ type: 'SUPPLIER', id: supplierId, name: order?.supplier?.name ?? '—' });
    }
    return payers;
  };

  return (
    <section data-testid="shipment-panel" className="space-y-4">
      <ShipmentSummary
        originType={cycle.originType}
        shipment={shipment}
        total={
          <>
            {legs.length > 0 && (
              <p data-testid="shipping-total" className="text-sm text-muted-foreground">
                {t(shipment.freightEstimate ? 'shippingEstimate' : allArrived ? 'shippingTotal' : 'shippingSoFar')}{' '}
                <b className="font-bold text-foreground">
                  <Money value={(cycle.shippingLegs ?? []).reduce((sum, l) => sum + num(l.amountEgp), 0)} />
                </b>
              </p>
            )}
            {canAddLeg && legs.length > 0 && (
              <button type="button" data-testid="add-next-leg" onClick={() => setOpen({ kind: 'addLeg' })} className={QUIET_BUTTON}>
                <Plus className="size-4" aria-hidden="true" /> {t('addLeg', { leg: nextLeg!.sequence })}
              </button>
            )}
          </>
        }
      />

      <WaitingToCount
        rows={frozen ? [] : deliveriesToCount(shipment, cycle.originType, canReceive)}
        productNames={productNames}
        onReceive={may.receive && canReceive ? (legId, deliveryId) => setOpen({ kind: 'receive', legId, deliveryId }) : undefined}
        walk={canWalkToEgypt ? { pending: walking, onWalk: () => void walkToEgypt() } : undefined}
      />

      <MissingCard
        missing={shipment.missing ?? []}
        riskEgp={num(shipment.missingRiskEgp)}
        legs={legs}
        productNames={productNames}
        canDecide={may.missing}
        frozen={frozen}
      />

      {legs.length === 0 ? (
        <div className={LEG_CARD}>
        <EmptyState
          title={t('noLegs')}
          description={t('noLegsHint')}
          icon={Truck}
          // Added here, with the same form as the Shipments page (§13).
          action={canAddLeg ? { label: t('addLeg', { leg: nextLeg!.sequence }), onClick: () => setOpen({ kind: 'addLeg' }) } : undefined}
        />
        </div>
      ) : shipment.lines.length === 0 ? (
        <div className={LEG_CARD}>
          <EmptyState title={t('nothingOrdered')} icon={Truck} />
        </div>
      ) : (
        <div className="space-y-4">
          {legs.map((leg) => (
            <LegBlock
              key={leg.legId}
              cycleId={cycle.id}
              leg={leg}
              meta={cycle.shippingLegs?.find((l) => l.id === leg.legId)}
              productNames={productNames}
              ordered={ordered}
              frozen={frozen}
              may={may}
              onOpen={setOpen}
              payers={shipment.freightPayers ?? []}
              canMiss={!!freeOf(leg.legId).length}
            />
          ))}
        </div>
      )}

      {/* Dialogs portal to <body>; the ids are looked up again so they always show the latest figures. */}
      {open?.kind === 'addLeg' && nextLeg && (
        <LegCreateForm
          title={t('addLeg', { leg: nextLeg.sequence })}
          testId="add-leg"
          fixedCycleId={cycle.id}
          defaults={nextLeg}
          // Leaving China, USD and a flat amount; leaving the UAE, AED (owner 2026-10-20).
          costStart={legCostStart(cycle.originType, nextLeg.sequence)}
          // Leaving the UAE, the leg goes in handovers (owner 2026-11-20).
          handovers={legLeavesFrom(cycle.originType, nextLeg.sequence) === 'UAE'}
          onDone={close}
        />
      )}
      {open?.kind === 'editLeg' && (() => {
        const row = cycle.shippingLegs?.find((l) => l.id === open.legId);
        const position = legById(open.legId);
        if (!row || !position) return null;
        const leg: LegRow = {
          ...row,
          cycleId: cycle.id,
          sequence: position.sequence,
          origin: position.origin ?? row.origin ?? '',
          destination: position.destination ?? row.destination ?? '',
          status: position.status,
          departedOn: position.departedOn ?? null,
          arrivedOn: position.arrivedOn,
        };
        return (
          <LegEditForm
            title={t('editLegTitle', { leg: position.sequence })}
            testId="edit-leg"
            leg={leg}
            onDone={close}
            onCyclePage
          />
        );
      })()}
      {open?.kind === 'departure' && legById(open.legId) && (
        <RecordDepartureDialog leg={legById(open.legId)!} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'undoDeparture' && (
        <ConfirmActionDialog
          testId="undo-departure"
          title={t('undoDepartureTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoDepartureStops') },
            ...(open.toPreparing ? [{ kind: 'stops' as const, what: t('undoDepartureToPreparing') }] : []),
            { kind: 'stays', what: t('undoDepartureStays') },
          ]}
          note={t('undoDepartureNote')}
          confirmLabel={t('undoDeparture')}
          successMessage={t('departureUndone')}
          failMessage={t('undoDepartureFailed')}
          action={() => api.delete(`/shipping/departures/${open.departureId}`)}
          onClose={close}
        />
      )}
      {open?.kind === 'delivery' && legById(open.legId) && (
        <RecordDeliveryDialog leg={legById(open.legId)!} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'lost' && legById(open.legId) && (
        <MarkLostDialog cycleId={cycle.id} leg={legById(open.legId)!} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'missing' && legById(open.legId) && (
        <MarkMissingDialog leg={legById(open.legId)!} free={freeOf(open.legId)} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'receive' && (() => {
        const leg = legById(open.legId);
        const delivery = leg?.deliveries.find((d) => d.id === open.deliveryId);
        return leg && delivery ? (
          <ReceiveDeliveryDialog
            cycleId={cycle.id}
            leg={leg}
            delivery={delivery}
            productNames={productNames}
            onClose={close}
          />
        ) : null;
      })()}
      {open?.kind === 'deleteDelivery' && (
        <ConfirmActionDialog
          testId="delete-delivery"
          title={t('deleteDeliveryTitle')}
          outcomes={[
            { kind: 'stops', what: t('deleteDeliveryStops') },
            { kind: 'stays', what: t('deleteDeliveryStays') },
          ]}
          note={t('deleteDeliveryNote')}
          confirmLabel={t('deleteDelivery')}
          successMessage={t('deliveryDeleted')}
          failMessage={t('deleteDeliveryFailed')}
          action={() => api.delete(`/shipping/deliveries/${open.deliveryId}`)}
          onClose={close}
        />
      )}
      {open?.kind === 'takeBack' && (
        <ConfirmActionDialog
          testId="take-back-loss"
          title={t('takeBackTitle')}
          outcomes={[
            { kind: 'stops', what: t('takeBackStops') },
            { kind: 'stays', what: t('takeBackStays') },
          ]}
          note={t('takeBackNote')}
          confirmLabel={t('takeBack')}
          successMessage={t('lossTakenBack')}
          failMessage={t('takeBackFailed')}
          action={() => api.delete(`/shipping/losses/${open.lossId}`)}
          onClose={close}
        />
      )}
      {open?.kind === 'undoRefund' && (() => {
        const refund = legById(open.legId)
          ?.losses?.find((l) => l.id === open.lossId)
          ?.refunds?.find((r) => r.id === open.refundId);
        return refund ? <UndoRefundDialog refund={refund} onClose={close} /> : null;
      })()}
      {open?.kind === 'refund' && (() => {
        const loss = legById(open.legId)?.losses?.find((l) => l.id === open.lossId);
        return loss ? (
          <RecordRefundDialog
            loss={loss}
            leg={legById(open.legId)!.sequence}
            productName={productNames[loss.purchaseOrderItemId] ?? '—'}
            payers={payersFor(open.legId, loss.purchaseOrderItemId)}
            onClose={close}
          />
        ) : null;
      })()}
    </section>
  );
}

function LegBlock({
  cycleId,
  leg,
  meta,
  productNames,
  ordered,
  frozen,
  may,
  onOpen,
  payers,
  canMiss,
}: {
  cycleId: string;
  /** Some of its pieces could be marked missing (§1, 2026-12-30). */
  canMiss: boolean;
  leg: ShipmentLeg;
  /** Who a freight payment can name besides the business (§2, 2026-11-20). */
  payers: FreightPayer[];
  /** The leg row from the cycle: who carries it and what it costs. */
  meta?: NonNullable<PanelCycle['shippingLegs']>[number];
  productNames: Record<string, string>;
  ordered: Map<string, number>;
  frozen: boolean;
  may: ShipmentPermissions;
  onOpen: (open: Open) => void;
}) {
  const t = useTranslations('shipment');
  const tm = useTranslations('missing');
  const codeLabel = useCodeLabel();
  const deleteLock = (d: ShipmentDelivery) => t(`deliveryLocked.${d.deleteBlockedBy ?? 'received'}`);
  const { formatDate } = useDateFormat();
  const losable = Object.values(losableByLine(leg)).some((q) => q > 0);
  const losses = leg.losses ?? [];
  const counts = legCounts(leg);
  const shows = (c: LegCount) => counts.includes(c);
  const handover = inHandovers(leg);
  const columns = useLegColumns(productNames, ordered, counts, handover);
  const amountEgp = num(meta?.amountEgp);
  const ownCurrency = meta?.currency && meta.currency !== 'EGP' && meta.amount != null ? meta.currency : null;
  // A UAE leg in handovers (§1, 2026-11-20): its goods go and come through
  // its handovers, so the plain departure and delivery are not offered.
  const shownStatus = handover ? handoverLegStatus(leg) : leg.status;

  const heading = (
    // The leg number and the route are separate, so a Latin route cannot run
    // into the number in Arabic (UI audit #11).
    <h3 className="min-w-0">
      <span className="block text-[13px] leading-5 font-semibold text-muted-foreground">
        {t(handover ? 'legInHandovers' : 'legHeading', { leg: leg.sequence })}
      </span>
      <LegRoute origin={leg.origin} destination={leg.destination} className={cn(LEG_TITLE, '[&_svg]:size-4')} />
    </h3>
  );
  const pills = (
    <div className="flex flex-wrap gap-2">
      <LegStatusPill testId="leg-status" status={shownStatus} label={codeLabel('legStatus', shownStatus)} />
      {/* Partly arrived and partly departed at once: the status says the
          furthest thing that happened, this says the rest (L8). A handover
          leg's goods leave and arrive together: one status. */}
      {!handover && leg.status === 'PARTLY_ARRIVED' && hasWaitingToLeave(leg) && (
        <LegStatusPill testId="leg-partly-departed" status="PARTLY_DEPARTED" label={t('partlyDeparted')} />
      )}
    </div>
  );
  const editLeg = !frozen && may.editLeg && (
    <button type="button" data-testid="edit-leg" onClick={() => onOpen({ kind: 'editLeg', legId: leg.legId })} className={QUIET_BUTTON}>
      <Edit className="size-4" aria-hidden="true" /> {t('editLeg')}
    </button>
  );
  const markMissing = !frozen && may.missing && canMiss && (
    <button type="button" data-testid="mark-missing" onClick={() => onOpen({ kind: 'missing', legId: leg.legId })} className={QUIET_BUTTON}>
      <PackageSearch className="size-4" aria-hidden="true" /> {tm('mark')}
    </button>
  );
  const parts: BarPart[] = [
    { key: 'arrived', tone: 'good', units: leg.delivered, label: t('partArrived') },
    { key: 'onTheWay', tone: 'moving', units: leg.onTheWay, label: t('onTheWay') },
    { key: 'atOrigin', tone: 'waiting', units: num(leg.atOrigin), label: t('atOriginCol') },
    { key: 'lost', tone: 'bad', units: leg.lost, label: t('lost') },
  ];
  const departs = !frozen && may.recordDeparture && hasWaitingToLeave(leg);
  const delivers = !frozen && may.recordDelivery && leg.onTheWay > 0;
  const loses = !frozen && may.markLost && losable;

  // A leg still asking for something opens; a finished one is folded until
  // asked. A handover leg asks on its handovers' own cards, so its table opens
  // only for a loss not paid back, which is listed nowhere else.
  const lossOpen = losses.some((loss) => lossRecovery(loss).unrecovered > 0);
  const details = (
    <CardFold
      label={t(handover ? 'legEveryProduct' : 'legProducts')}
      startOpen={handover ? lossOpen : legNeedsAttention(leg)}
      testId="leg-details"
      toggleTestId="leg-toggle"
    >
      <div className="space-y-4">
      {/* Desktop: a table. Phone: a card per product. */}
      <DataTable
        className="hidden md:block"
        frame="none"
        density="compact"
        autoMin="10rem"
        rows={leg.lines}
        rowKey={(line) => line.purchaseOrderItemId}
        rowProps={(line) => ({ 'data-testid': 'shipment-line', 'data-product': productNames[line.purchaseOrderItemId] })}
        columns={columns}
      />
      <ul className="space-y-2 md:hidden">
        {leg.lines.map((line) => (
          <li
            key={line.purchaseOrderItemId}
            data-testid="shipment-line"
            data-product={productNames[line.purchaseOrderItemId]}
            className="rounded-lg border border-border p-3"
          >
            <p className="break-words text-sm font-medium text-foreground">{productNames[line.purchaseOrderItemId]}</p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
              <Stat id="line-ordered" label={t('ordered')} value={ordered.get(line.purchaseOrderItemId) ?? 0} />
              {shows('atOrigin') && (
                <Stat id="line-at-origin" label={t(handover ? 'atOriginOrForwarderCol' : 'atOriginCol')} value={num(line.atOrigin)} />
              )}
              <Stat id="line-delivered" label={t('delivered')} value={line.delivered} />
              {shows('onTheWay') && <Stat id="line-on-the-way" label={t('onTheWay')} value={line.onTheWay} />}
              {shows('received') && <Stat id="line-received" label={t('receivedCol')} value={line.received} />}
              {shows('waiting') && <Stat id="line-waiting" label={t('waiting')} value={line.waiting} />}
              {shows('lost') && <Stat id="line-lost" label={t('lost')} value={line.lost} />}
            </dl>
            <Progress className="mt-2" value={legLineProgress(line)} label={t('progressLabel')} />
          </li>
        ))}
      </ul>

      {/* Departures (L8): each day goods left, with Undo where the server allows it.
          A leg in handovers lists its lots above instead. */}
      {!handover && (
      <div>
        <h4 className="mb-1 text-[13px] font-semibold text-muted-foreground">{t('departures')}</h4>
        {(leg.departures ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noDepartures')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {(leg.departures ?? []).map((d) => (
              <li key={d.id} data-testid="shipment-departure" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{formatDate(d.departedOn)}</p>
                  <ul data-testid="departure-summary" className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {d.lines.map((l) => (
                      <li key={l.purchaseOrderItemId}>
                        {t.rich('departureLine', {
                          product: productNames[l.purchaseOrderItemId] ?? '—',
                          qty: l.qty,
                          name: (chunks) => <LatinText>{chunks}</LatinText>,
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
                {may.undoDeparture && !frozen && d.undoable && (
                  <button
                    type="button"
                    data-testid="undo-departure"
                    onClick={() =>
                      onOpen({
                        kind: 'undoDeparture',
                        departureId: d.id,
                        toPreparing: d.undoReturnsTo === 'PREPARING',
                      })
                    }
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-0"
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" /> {t('undoDeparture')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      {/* Deliveries */}
      <div>
        <h4 className="mb-1 text-[13px] font-semibold text-muted-foreground">{t('deliveries')}</h4>
        {leg.deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noDeliveries')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {leg.deliveries.map((d) => {
              return (
                <li key={d.id} data-testid="shipment-delivery" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{formatDate(d.arrivedOn)}</p>
                    {/* One item per product, each name isolated: joined into one
                        string, a Latin name dragged the quantities and the
                        separators to the wrong side in Arabic (UI audit #12). */}
                    <ul data-testid="delivery-summary" className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {d.lines.map((l) => {
                        const values = {
                          product: productNames[l.purchaseOrderItemId] ?? '—',
                          qty: l.qty,
                          received: l.received,
                        };
                        return (
                          <li key={l.purchaseOrderItemId}>
                            {t.rich(leg.isLast ? 'deliveryLineLast' : 'deliveryLine', {
                              ...values,
                              name: (chunks) => <LatinText>{chunks}</LatinText>,
                            })}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {may.deleteDelivery && !frozen && !handover && (
                      <button
                        type="button"
                        data-testid="delete-delivery"
                        // Switched off, with the server's reason, where the
                        // delete would be refused (owner, 2026-10-20).
                        disabled={d.deletable === false}
                        title={d.deletable === false ? deleteLock(d) : undefined}
                        aria-describedby={d.deletable === false ? `delivery-locked-${d.id}` : undefined}
                        onClick={() => onOpen({ kind: 'deleteDelivery', deliveryId: d.id })}
                        aria-label={t('deleteDelivery')}
                        className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground sm:min-h-8 sm:min-w-8"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {may.deleteDelivery && !frozen && !handover && d.deletable === false && (
                    <p id={`delivery-locked-${d.id}`} data-testid="delivery-locked" className="basis-full text-xs text-muted-foreground">
                      {deleteLock(d)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Losses */}
      {losses.length > 0 && (
        <div>
          <h4 className="mb-1 text-[13px] font-semibold text-muted-foreground">{t('losses')}</h4>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {losses.map((loss) => {
              const { cost, refunded, unrecovered, hasRefunds } = lossRecovery(loss);
              return (
                <li key={loss.id} data-testid="shipment-loss" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {t.rich('lossLine', {
                        product: productNames[loss.purchaseOrderItemId] ?? '—',
                        qty: num(loss.qty),
                        name: (chunks) => <LatinText>{chunks}</LatinText>,
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(loss.createdAt)} · {t('lossCost')} <Money value={cost} /> · {t('refundedSoFar')}{' '}
                      <Money value={refunded} /> · {t('unrecovered')}{' '}
                      <span data-testid="loss-unrecovered"><Money value={unrecovered} /></span>
                    </p>
                    {loss.reason && <p className="text-xs text-muted-foreground">{loss.reason}</p>}
                    {(loss.refunds?.length ?? 0) > 0 && (
                      <ul aria-label={t('refundsOnLoss')} className="mt-1 space-y-1">
                        {loss.refunds!.map((r) => (
                          <li
                            key={r.id}
                            data-testid="loss-refund"
                            data-reversed={r.reversedAt ? 'true' : undefined}
                            className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                          >
                            {/* The amount is `Money`, like every other amount on the
                                panel — the string used to carry its own "ج.م" (#24). */}
                            <span data-testid="loss-refund-line" className={cn(!refundStands(r) && 'line-through')}>
                              {t.rich('refundLine', {
                                amount: () => <Money value={r.amountEgp} />,
                                payer: r.payerName ?? '—',
                                date: formatDate(r.recordedOn),
                                name: (chunks) => <LatinText>{chunks}</LatinText>,
                              })}
                            </span>
                            {refundStands(r) ? (may.undoRefund && (
                              <button
                                type="button"
                                data-testid="undo-refund"
                                onClick={() =>
                                  onOpen({ kind: 'undoRefund', legId: leg.legId, lossId: loss.id, refundId: r.id })
                                }
                                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 font-medium text-muted-foreground hover:bg-muted hover:text-destructive sm:min-h-0"
                              >
                                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> {t('undoRefund')}
                              </button>
                            )) : (
                              <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                                {t('refundUndoneBadge')}
                                {r.reversalReason ? ` · ${r.reversalReason}` : ''}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {may.recordRefund && unrecovered > 0 && (
                      <button
                        type="button"
                        data-testid="record-refund"
                        onClick={() => onOpen({ kind: 'refund', legId: leg.legId, lossId: loss.id })}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted sm:min-h-0"
                      >
                        <HandCoins className="h-4 w-4" aria-hidden="true" /> {t('recordRefund')}
                      </button>
                    )}
                    {/* A refunded loss cannot be taken back (§6): the goods would be paid for twice. */}
                    {may.takeBack && !frozen && !hasRefunds && (
                      <button
                        type="button"
                        data-testid="take-back-loss"
                        onClick={() => onOpen({ kind: 'takeBack', lossId: loss.id })}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-0"
                      >
                        <Undo2 className="h-4 w-4" aria-hidden="true" /> {t('takeBack')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      </div>
    </CardFold>
  );

  return (
    <div data-testid="shipment-leg" data-leg-id={leg.legId} data-leg-sequence={leg.sequence}>
      {handover ? (
        <HandoverSection
          cycleId={cycleId}
          leg={leg}
          productNames={productNames}
          frozen={frozen}
          payers={payers}
          heading={
            <div className="min-w-0 space-y-1.5">
              {heading}
              {pills}
            </div>
          }
          actions={
            <>
              {markMissing}
              {editLeg}
            </>
          }
          details={details}
        />
      ) : (
        <div className={cn(LEG_CARD, 'space-y-3')}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            {heading}
            {pills}
          </div>
          <SplitBar parts={parts} />
          {/* All in one place, the status says it; in parts, each part is named. */}
          {parts.filter((p) => p.units > 0).length > 1 && <SplitLabels testId="leg-parts" parts={parts} />}
          {(leg.departedOn || leg.arrivedOn) && (
            <p className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted-foreground">
              {/* A leg that has not left is said once, by its status: the date only appears with a date in it. */}
              {leg.departedOn && <span data-testid="leg-departure">{t('departedOn', { date: formatDate(leg.departedOn) })}</span>}
              {leg.arrivedOn && <span>{t('arrivedOn', { date: formatDate(leg.arrivedOn) })}</span>}
            </p>
          )}
          {meta && (
            <div className={cn(LEG_BOX, 'space-y-0.5')}>
              <p data-testid={meta.provider ? 'leg-provider' : undefined} className="text-[13px] font-semibold text-muted-foreground [overflow-wrap:anywhere]">
                {meta.provider ? <LatinText>{meta.provider}</LatinText> : t('legFreight')}
              </p>
              {/* A cost of nothing on a leg that carried goods is a bill still to come, and says so. */}
              <div data-testid="leg-cost" className="flex flex-wrap items-baseline justify-between gap-x-3">
                {amountEgp === 0 ? (
                  <p data-testid="leg-no-cost" className="font-bold text-warning">{t('noCostYet')}</p>
                ) : ownCurrency ? (
                  <p className="font-bold text-foreground"><Money value={num(meta.amount)} currency={ownCurrency} /></p>
                ) : null}
                <p className={cn(amountEgp === 0 || ownCurrency ? 'text-[13px] text-muted-foreground' : 'font-bold text-foreground')}>
                  <Money value={amountEgp} />
                </p>
              </div>
            </div>
          )}
          <CostPayments cycleId={cycleId} id={leg.legId} />
          {(departs || delivers || loses || editLeg || markMissing) && (
            <div className="flex flex-wrap gap-2">
              {/* While anything waits at the leg's origin, another departure
                  (L8); while anything is on the way, a delivery. Both at once
                  when goods left in parts. */}
              {delivers && (
                <button type="button" data-testid="record-delivery" onClick={() => onOpen({ kind: 'delivery', legId: leg.legId })} className={MAIN_BUTTON}>
                  <Plus className="size-4" aria-hidden="true" /> {t('recordDelivery')}
                </button>
              )}
              {departs && (
                <button
                  type="button"
                  data-testid="record-departure"
                  onClick={() => onOpen({ kind: 'departure', legId: leg.legId })}
                  className={delivers ? QUIET_BUTTON : MAIN_BUTTON}
                >
                  <Send className="size-4 rtl:-scale-x-100" aria-hidden="true" /> {t('recordDeparture')}
                </button>
              )}
              {editLeg}
              {markMissing}
              {loses && (
                <button
                  type="button"
                  data-testid="mark-lost"
                  onClick={() => onOpen({ kind: 'lost', legId: leg.legId })}
                  className={cn(QUIET_BUTTON, 'text-destructive')}
                >
                  <PackageX className="size-4" aria-hidden="true" /> {t('markLost')}
                </button>
              )}
            </div>
          )}
          {details}
        </div>
      )}
    </div>
  );
}

/** A leg's status, by colour: arrived green, moving blue, half-way amber, not left grey. */
const STATUS_TONE: Record<string, PillTone> = {
  ARRIVED: 'good',
  IN_TRANSIT: 'moving',
  PARTLY_ARRIVED: 'waiting',
  PARTLY_DEPARTED: 'waiting',
};

function LegStatusPill({ status, label, testId }: { status: string; label: string; testId: string }) {
  return (
    <StatusPill data-testid={testId} data-status={status} tone={STATUS_TONE[status] ?? 'plain'}>
      {label}
    </StatusPill>
  );
}

function Stat({ id, label, value }: { id: string; label: string; value: number | null }) {
  const { formatNumber } = useNumberFormat();
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd data-testid={id} className="font-medium tabular-nums text-foreground">
        {value === null ? '—' : formatNumber(value, { maximumFractionDigits: 3 })}
      </dd>
    </div>
  );
}

function Progress({ value, label, className }: { value: number; label: string; className?: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div className="h-full rounded-full bg-success" style={{ width: `${value}%` }} />
    </div>
  );
}
