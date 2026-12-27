'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { locateGoods } from '@/components/cycles/goods-location';
import { MAIN_BUTTON } from '@/components/cycles/money-person-card';
import { MapPin, PackageCheck } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { statFrame, type StatTone } from '@/components/ui/stat-head';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { LEG_CARD } from './leg-parts';
import {
  inHandovers,
  isWaiting,
  receivableByLine,
  type Shipment,
  type ShipmentDelivery,
  type ShipmentLeg,
} from './shipment-model';

type TileKey = 'inChina' | 'toUae' | 'inUae' | 'toEgypt' | 'toReceive' | 'lost' | 'inStock';

const TILE_TONE: Record<TileKey, StatTone> = {
  inChina: 'warning',
  toUae: 'owed',
  inUae: 'warning',
  toEgypt: 'owed',
  toReceive: 'cycle',
  lost: 'loss',
  inStock: 'money',
};
/** Shown at 0 to fill the row, in this order, once every place that holds goods has its tile. */
const FILLERS: TileKey[] = ['inUae', 'toEgypt', 'lost', 'toReceive'];
const TILES_ACROSS = 4;

/**
 * The tiles over the legs, in the order goods travel: every place that holds
 * units, always In stock, and zeros only to fill the row of four.
 * `unknown` places hold a number nobody counted, so they show even at 0.
 */
export function tilesFor(units: Record<TileKey, number>, unknown: TileKey[] = []): TileKey[] {
  const order = Object.keys(TILE_TONE) as TileKey[];
  const picked = new Set(order.filter((k) => k === 'inStock' || units[k] > 0 || unknown.includes(k)));
  for (const k of FILLERS) if (picked.size < TILES_ACROSS) picked.add(k);
  return order.filter((k) => picked.has(k));
}

/** "Dubai, UAE" → "Dubai": the town alone fits over the road. */
const town = (place: string | null | undefined) => (place ?? '').split(/[,،]/)[0].trim();

/**
 * The whole shipment on one card (owner 2026-12-27, from a mockup): the road
 * with how many units are at each stop, then a tile per place that holds any.
 * Every figure is `locateGoods` over the server's position, the same one the
 * Overview tab's bar reads.
 */
export function ShipmentSummary({
  originType,
  shipment,
  total,
}: {
  originType: string;
  shipment: Shipment;
  /** What shipping cost, and Add leg. */
  total: ReactNode;
}) {
  const t = useTranslations('shipment');
  const { formatNumber } = useNumberFormat();
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const { totals, direct, withForwarderUnknown } = locateGoods({ originType, shipment, batches: [] });
  const legs = [...(shipment.legs ?? [])].sort((a, b) => a.sequence - b.sequence);
  const toEgyptLeg = legs.find((l) => l.sequence === (direct ? 1 : 2));
  const forwarder = !!toEgyptLeg && inHandovers(toEgyptLeg);
  const openLots = (toEgyptLeg?.handovers?.handovers ?? []).filter((h) => h.open).map((h) => h.number);

  // Nothing is received into stock before Egypt, so the two add up to what got there.
  const units: Record<TileKey, number> = {
    inChina: totals.inChina,
    toUae: totals.toUae,
    inUae: totals.inUae,
    toEgypt: totals.toEgypt,
    toReceive: totals.notCheckedIn,
    lost: totals.lost,
    inStock: shipment.totals.received,
  };
  const uncounted = forwarder && withForwarderUnknown > 0;

  const label = (k: TileKey) => (k === 'toEgypt' && forwarder ? t('tile.withForwarder') : t(`tile.${k}`));
  const sub = (k: TileKey): string => {
    const some = units[k] > 0;
    switch (k) {
      case 'inChina':
        return t('tileSub.notLeft');
      case 'inUae':
        return some ? t(forwarder ? 'tileSub.notHandedOver' : 'tileSub.notLeft') : t('tileSub.nothingWaiting');
      case 'toUae':
        return t('tileSub.onTheWay');
      case 'toEgypt':
        if (uncounted) return t(some ? 'tileSub.plusUncounted' : 'tileSub.uncounted');
        if (!some) return t('tileSub.nothingOnTheWay');
        return forwarder && openLots.length > 0
          ? t('tileSub.handovers', { count: openLots.length, list: openLots.join(', ') })
          : t('tileSub.onTheWay');
      case 'toReceive':
        return t(some ? 'tileSub.notCounted' : 'tileSub.nothingToCount');
      case 'lost':
        return t(some ? 'tileSub.neverArrived' : 'tileSub.none');
      case 'inStock':
        return shipment.totals.received >= shipment.totals.ordered
          ? t('tileSub.everything')
          : t('tileSub.ofOrdered', { count: n(shipment.totals.ordered) });
    }
  };

  const uae = town(toEgyptLeg?.origin ?? legs[0]?.destination);
  const egypt = town(toEgyptLeg?.destination);
  const stops = [
    ...(direct ? [] : [{ key: 'china', name: t('stop.china'), units: totals.inChina }]),
    { key: 'uae', name: !uae || uae === 'Dubai' ? t('stop.dubai') : uae, units: totals.inUae },
    { key: 'egypt', name: !egypt || egypt === 'Cairo' ? t('stop.cairo') : egypt, units: totals.inEgypt },
  ];
  const ordered = totals.ordered;
  const pct = (v: number) => (ordered > 0 ? Math.min(100, Math.max(0, (v / ordered) * 100)) : 0);
  // How much has come off each stretch of the road: past it, or lost on the way.
  const roads = [...(direct ? [] : [pct(ordered - totals.inChina - totals.toUae)]), pct(totals.inEgypt + totals.lost)];
  const tiles = tilesFor(units, uncounted ? ['toEgypt'] : []);

  return (
    <div data-testid="shipment-summary" className={cn(LEG_CARD, 'space-y-4')}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('title')}</h2>
        <div className="flex flex-wrap items-center gap-3">{total}</div>
      </div>
      {ordered > 0 && (
        <>
          <ol data-testid="shipment-road" className="flex items-center gap-2">
            {stops.map((s, i) => (
              <li key={s.key} data-stop={s.key} className={cn('flex min-w-0 items-center gap-2', i > 0 && 'flex-1')}>
                {i > 0 && (
                  <span aria-hidden="true" className="h-2.5 min-w-4 flex-1 overflow-hidden rounded-full bg-muted">
                    <span data-testid="road-done" className="block h-full rounded-full bg-success" style={{ width: `${roads[i - 1]}%` }} />
                  </span>
                )}
                <span className="max-w-24 min-w-0 text-center text-sm sm:max-w-40">
                  <span className="block truncate font-bold text-foreground" title={s.name}>
                    <LatinText>{s.name}</LatinText>
                  </span>
                  <span data-testid="stop-units" className="block text-[13px] text-muted-foreground tabular-nums">
                    {n(s.units)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <div className="@container">
            <dl
              data-testid="shipment-totals"
              className={cn(
                'grid grid-cols-2 gap-3',
                { 4: '@2xl:grid-cols-4', 5: '@2xl:grid-cols-5', 6: '@2xl:grid-cols-3', 7: '@2xl:grid-cols-4' }[tiles.length],
              )}
            >
              {tiles.map((k, i) => (
                <div
                  key={k}
                  data-testid={`tile-${k}`}
                  className={cn(
                    statFrame(units[k] > 0 || (k === 'toEgypt' && uncounted) ? TILE_TONE[k] : undefined),
                    'min-w-0 px-3.5 py-3',
                    // An odd last tile takes the whole line on a phone.
                    tiles.length % 2 === 1 && i === tiles.length - 1 && 'col-span-2 @2xl:col-span-1',
                  )}
                >
                  <dt className="text-[13px] leading-5 font-semibold text-muted-foreground">{label(k)}</dt>
                  <dd>
                    <span className="block font-display text-[1.75rem] leading-9 font-extrabold text-foreground tabular-nums">
                      <bdi dir="ltr" data-testid="tile-units">
                        {units[k] === 0 && k === 'toEgypt' && uncounted ? '—' : n(units[k])}
                      </bdi>
                    </span>
                    <span className="block text-[13px] leading-5 text-muted-foreground">{sub(k)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </div>
  );
}

/** Every delivery that reached Egypt and still has goods to be counted into stock. */
export function deliveriesToCount(shipment: Pick<Shipment, 'legs'>, originType: string, canReceive: boolean) {
  return (shipment.legs ?? []).flatMap((leg) => {
    // A China cycle whose second leg is not recorded yet: what leg 1 brought is in Dubai.
    if (!canReceive && originType !== 'UAE_DIRECT' && leg.sequence === 1) return [];
    return leg.deliveries.filter((d) => isWaiting(d, leg)).map((delivery) => ({ leg, delivery }));
  });
}

/**
 * What waits to be counted, on its own amber card so it is the first thing to
 * do (owner 2026-12-27): a line per delivery with Receive into stock — or,
 * while the cycle has not caught up, the move to Arrived Egypt that opens it.
 */
export function WaitingToCount({
  rows,
  productNames,
  onReceive,
  walk,
}: {
  rows: { leg: ShipmentLeg; delivery: ShipmentDelivery }[];
  productNames: Record<string, string>;
  /** Absent when this reader, or this cycle's status, cannot receive. */
  onReceive?: (legId: string, deliveryId: string) => void;
  walk?: { pending: boolean; onWalk: () => void };
}) {
  const t = useTranslations('shipment');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  if (rows.length === 0 && !walk) return null;
  return (
    <div data-testid="waiting-to-count" className="divide-y divide-border rounded-xl border border-warning bg-card px-4 sm:px-5">
      {rows.map(({ leg, delivery }) => {
        const left = receivableByLine(delivery, leg);
        const lines = delivery.lines.filter((l) => left[l.id] > 0);
        const units = lines.reduce((s, l) => s + Math.round(left[l.id] * 1000), 0) / 1000;
        return (
          <div key={delivery.id} data-testid="waiting-to-count-row" className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-bold text-foreground">{t('waitingToCount', { count: units, n: n(units) })}</p>
              <p className="text-[13px] text-muted-foreground">{t('waitingArrived', { date: formatDate(delivery.arrivedOn) })}</p>
              <ul className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
                {lines.map((l) => (
                  <li key={l.id} className="[overflow-wrap:anywhere]">
                    {t.rich('deliveryLine', {
                      product: productNames[l.purchaseOrderItemId] ?? '—',
                      qty: n(left[l.id]),
                      name: (chunks) => <LatinText>{chunks}</LatinText>,
                    })}
                  </li>
                ))}
              </ul>
            </div>
            {onReceive && (
              <button type="button" data-testid="receive-delivery" onClick={() => onReceive(leg.legId, delivery.id)} className={MAIN_BUTTON}>
                <PackageCheck className="size-4" aria-hidden="true" /> {t('receiveIntoStock')}
              </button>
            )}
          </div>
        );
      })}
      {walk && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="min-w-0 flex-1 basis-60 text-sm text-foreground">{t('arrivedEgyptPrompt')}</p>
          <button type="button" data-testid="walk-to-egypt" onClick={walk.onWalk} disabled={walk.pending} className={MAIN_BUTTON}>
            <MapPin className="size-4" aria-hidden="true" /> {t('arrivedEgypt')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The summary before the shipment arrives: its title, the road and the four tiles. */
export function ShipmentSummarySkeleton() {
  return (
    <div className={cn(LEG_CARD, 'space-y-4')}>
      <div className="flex items-center justify-between gap-3">
        <SkeletonText className="w-24" />
        <SkeletonText size="xs" className="w-36" />
      </div>
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className="@container">
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
          {repeat(TILES_ACROSS, (i) => (
            <div key={i} className={cn(statFrame(), 'px-3.5 py-3')}>
              <SkeletonText size="xs" className="w-20" />
              <Skeleton className="my-1 h-7 w-14 rounded" />
              <SkeletonText size="xs" className="w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

