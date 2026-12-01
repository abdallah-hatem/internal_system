'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { ArrowRightLeft, ChevronDown } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Shipment } from '@/components/shipment/shipment-model';
import { LatinText } from '@/components/ui/latin-text';
import { useNumberFormat } from '@/lib/numbers';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { locateGoods, type GoodsBuckets, type LocationBatch, type LocationTransfer, type ProductLocation } from './goods-location';

type Place = 'inChina' | 'toUae' | 'inUae' | 'toEgypt' | 'inEgypt' | 'atShops' | 'sold' | 'lost' | 'moved';

/**
 * Each stage's colour (globals.css, `--stage-*`): the tile's top edge and the
 * chip's dot. Both legs on the road share one colour — they are the same kind
 * of stage, and the label says which.
 */
const STAGE: Record<Place, { edge: string; dot: string }> = {
  inChina: { edge: 'border-t-stage-china', dot: 'bg-stage-china' },
  toUae: { edge: 'border-t-stage-road', dot: 'bg-stage-road' },
  inUae: { edge: 'border-t-stage-uae', dot: 'bg-stage-uae' },
  toEgypt: { edge: 'border-t-stage-road', dot: 'bg-stage-road' },
  inEgypt: { edge: 'border-t-stage-egypt', dot: 'bg-stage-egypt' },
  atShops: { edge: 'border-t-stage-samples', dot: 'bg-stage-samples' },
  sold: { edge: 'border-t-stage-sold', dot: 'bg-stage-sold' },
  lost: { edge: 'border-t-stage-lost', dot: 'bg-stage-lost' },
  moved: { edge: 'border-t-stage-moved', dot: 'bg-stage-moved' },
};

/** How many product lines a phone shows before "See more" (owner 2026-10-23). */
const PHONE_FIRST_PRODUCTS = 3;

/** The tiles' grid: as many as fit at 7rem each, wrapping on a narrow screen. */
const TILE_GRID = 'grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2';

/**
 * The stages a cycle of this route shows, in the order the goods travel
 * (owner 2026-12-01, option C): every one, even at 0, so the journey reads
 * from start to end — a UAE-direct cycle has no China and no To-UAE stage.
 * Moved to another cycle (§8, L5) is not part of the journey: shown only once
 * something was.
 */
export function placesFor(direct: boolean, totals: Pick<GoodsBuckets, 'moved'>): Place[] {
  const places: Place[] = direct
    ? ['inUae', 'toEgypt', 'inEgypt', 'atShops', 'sold', 'lost']
    : ['inChina', 'toUae', 'inUae', 'toEgypt', 'inEgypt', 'atShops', 'sold', 'lost'];
  if (totals.moved > 0) places.push('moved');
  return places;
}

type T = ReturnType<typeof useTranslations<'goodsLocation'>>;

/** One coloured chip on a product's line. */
interface Chip {
  place: Place;
  /** For lost: why — on the way, or damaged in storage (§3, 2026-11-28). */
  reason?: 'onTheWay' | 'damaged';
  label: string;
}

/**
 * The chips of one product: only the stages it has units in, in travel order.
 * Lost is split by why, each on one line with its reason. With goods at the
 * forwarder (§1, 2026-11-20) nobody knows which products they are until they
 * arrive, so per product In UAE says "or with the forwarder".
 */
export function chipsFor(
  p: ProductLocation,
  places: Place[],
  t: T,
  fmt: (n: number) => string,
  forwarder: boolean,
  /** Every standing move out kept a remainder open (§8, 2026-12-01): "kept open", not "to another cycle". */
  keptOpen = false,
): Chip[] {
  const chips: Chip[] = [];
  for (const place of places) {
    if (place === 'lost') {
      const onTheWay = p.lost - p.damaged;
      if (onTheWay > 0) chips.push({ place, reason: 'onTheWay', label: t('chip.lostOnTheWay', { count: fmt(onTheWay) }) });
      if (p.damaged > 0) chips.push({ place, reason: 'damaged', label: t('chip.lostDamaged', { count: fmt(p.damaged) }) });
      continue;
    }
    const n = p[place];
    if (!(n > 0)) continue;
    let label =
      place === 'inUae' && forwarder
        ? t('chip.inUaeOrForwarder', { count: fmt(n) })
        : place === 'moved' && keptOpen
          ? t('chip.keptOpen', { count: fmt(n) })
          : t(`chip.${place}`, { count: fmt(n) });
    if (place === 'inEgypt' && p.notCheckedIn > 0) label += ` · ${t('notCheckedIn', { count: fmt(p.notCheckedIn) })}`;
    chips.push({ place, label });
  }
  return chips;
}

/**
 * Where the cycle's goods are, at the top of its page — option C, "Stage
 * totals, then products" (owner 2026-12-01; it replaced the per-product table
 * he found "looks too bad"): a tile per stage with the cycle's total, then a
 * line per product with a chip for each stage it has units in. Samples out at
 * shops are their own stage ("yes show samples as their own stage").
 *
 * Every figure is `locateGoods` over the shipment the page already holds and
 * the cycle's own batches: nothing is entered, nothing is fetched.
 */
export function GoodsLocationCards({
  originType,
  shipment,
  batches,
  transfers,
}: {
  originType: string;
  shipment: Shipment | undefined;
  batches: LocationBatch[];
  /** Leftovers moved out of and into this cycle (§8, L5) — `GET /cycles/:id/transfers`. */
  transfers?: { out: LocationTransfer[]; in: LocationTransfer[] };
}) {
  const t = useTranslations('goodsLocation');
  // A phone lists the first few products until "See more", as the dashboard's tiles do (owner 2026-10-23).
  const [allProducts, setAllProducts] = useState(false);
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const located = useMemo(
    () => locateGoods({ originType, shipment, batches, transfers }),
    [originType, shipment, batches, transfers],
  );
  if (!shipment || (located.products.length === 0 && located.fromCycles.length === 0)) return null;

  const forwarder = located.withForwarder > 0 || located.withForwarderUnknown > 0;
  const fmt = (n: number) => formatNumber(n, { maximumFractionDigits: 3 });
  const places = placesFor(located.direct, located.totals);
  const { totals } = located;
  // Samples moved in while at a shop (§8, owner 2026-12-01) are at shops
  // here too: the At shops tile counts them, and says how many came in.
  const movedInAtShops = located.fromCycles.reduce((s, f) => s + f.atShops, 0);
  const valueOf = (place: Place) => totals[place] + (place === 'atShops' ? movedInAtShops : 0);
  // Every unit moved out went into the cycle's own remainder (§8, 2026-12-01):
  // the tile says "Kept open in the remainder", not "To another cycle".
  const standingOut = (transfers?.out ?? []).filter((x) => x.status === 'ACTIVE');
  const allKeptOpen = standingOut.length > 0 && standingOut.every((x) => x.keptOpen);
  const placeLabel = (place: Place) => (place === 'moved' && allKeptOpen ? t('keptOpen') : t(place));

  return (
    <section data-testid="goods-location" aria-label={t('title')} className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{t('title')}</h2>
      {located.products.length > 0 && (
        <>
          <div data-testid="location-cards" className={TILE_GRID}>
            {places.map((place) => {
              const empty = !(valueOf(place) > 0);
              return (
                <div
                  key={place}
                  data-testid="location-card"
                  data-place={place}
                  data-empty={empty || undefined}
                  className={`min-w-0 rounded-xl border border-t-[3px] border-border ${STAGE[place].edge} bg-card px-3 py-2.5 ${empty ? 'opacity-50' : ''}`}
                >
                  <p className="text-xs font-medium text-muted-foreground">{placeLabel(place)}</p>
                  <p data-testid="location-value" className="mt-0.5 text-xl font-semibold tabular-nums text-card-foreground">
                    <bdi dir="ltr">{fmt(valueOf(place))}</bdi>
                  </p>
                  {place === 'atShops' && movedInAtShops > 0 && (
                    <p data-testid="location-at-shops-moved-in" className="text-xs text-muted-foreground">
                      {t('atShopsMovedIn', { count: fmt(movedInAtShops) })}
                    </p>
                  )}
                  {place === 'inEgypt' && totals.notCheckedIn > 0 && (
                    <p data-testid="location-not-checked-in" className="mt-0.5 text-xs text-muted-foreground">
                      {t('notCheckedIn', { count: fmt(totals.notCheckedIn) })}
                    </p>
                  )}
                  {place === 'lost' && totals.damaged > 0 && (
                    <p data-testid="location-damaged" className="mt-0.5 text-xs text-muted-foreground">
                      {t('damagedInStorage', { count: fmt(totals.damaged) })}
                    </p>
                  )}
                  {place === 'toEgypt' && located.withForwarderUnknown > 0 && (
                    <p data-testid="location-forwarder-unknown" className="mt-0.5 text-xs text-muted-foreground">
                      {t('toEgyptPlusUnknown')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* A line per product: its name and what was ordered, then a chip per stage it has units in. */}
          <ul data-testid="location-products" className="divide-y divide-border rounded-xl border border-border bg-card px-3">
            {located.products.map((p, i) => {
              const folded = !allProducts && i >= PHONE_FIRST_PRODUCTS;
              return (
                <li
                  key={p.productId}
                  data-testid="location-row"
                  data-product={p.productName}
                  className={`${folded ? 'hidden sm:flex' : 'flex'} flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5`}
                >
                  <p className="min-w-0 break-words text-sm font-medium text-foreground">
                    <LatinText>{localName({ name: p.productName, nameAr: p.productNameAr }, locale)}</LatinText>
                    <span data-place="ordered" className="ms-1.5 whitespace-nowrap text-xs font-normal text-muted-foreground">
                      · {t('orderedCount', { count: fmt(p.ordered) })}
                    </span>
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {chipsFor(p, places, t, fmt, forwarder, allKeptOpen).map((c) => (
                      <li
                        key={`${c.place}-${c.reason ?? ''}`}
                        data-testid="location-chip"
                        data-place={c.place}
                        data-reason={c.reason}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs tabular-nums text-foreground"
                      >
                        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${STAGE[c.place].dot}`} />
                        {c.label}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {forwarder && (
            <p data-testid="location-forwarder-note" className="text-xs text-muted-foreground">
              {located.withForwarder > 0
                ? t('forwarderNote', { count: fmt(located.withForwarder) })
                : t('forwarderNoteUnknown')}
            </p>
          )}
          {located.products.length > PHONE_FIRST_PRODUCTS && (
            <button
              type="button"
              data-testid="location-products-toggle"
              aria-expanded={allProducts}
              onClick={() => setAllProducts((v) => !v)}
              className="mt-2 inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card text-sm font-medium text-primary hover:bg-muted sm:hidden"
            >
              {allProducts ? t('seeLess') : t('seeMore', { count: located.products.length - PHONE_FIRST_PRODUCTS })}
              <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${allProducts ? 'rotate-180' : ''}`} />
            </button>
          )}
        </>
      )}

      {/* Leftovers another cycle moved in at their cost — not part of what this cycle ordered (§8, L5). */}
      {located.fromCycles.length > 0 && (
        <ul data-testid="location-from-cycles" className="space-y-2">
          {located.fromCycles.map((f) => (
            <li
              key={f.cycleId}
              data-testid="location-from-cycle"
              data-cycle={f.cycleCode}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 text-sm"
            >
              <ArrowRightLeft className="h-4 w-4 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
              <span className="font-medium text-foreground">
                {t.rich('fromCycle', {
                  code: () => (
                    <Link href={`/cycles/${f.cycleId}/details`} className="font-mono underline-offset-2 hover:underline">
                      <bdi dir="ltr">{f.cycleCode}</bdi>
                    </Link>
                  ),
                })}
              </span>
              <span className="text-muted-foreground">
                {t('fromCycleUnits', {
                  units: fmt(f.units),
                  onShelf: fmt(f.onShelf),
                  sold: fmt(f.sold),
                })}
              </span>
              {f.movedOn > 0 && (
                <span className="text-muted-foreground">{t('fromCycleMovedOn', { count: fmt(f.movedOn) })}</span>
              )}
              {f.atShops > 0 && (
                <span data-testid="from-cycle-at-shops" className="text-muted-foreground">
                  {t('fromCycleAtShops', { count: fmt(f.atShops) })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The section above, traced, for the cycle page while the cycle loads: the
 * heading, a tile per stage (eight on a China route, six on a UAE one — the
 * caller says which, from the cycle list it came from; China when it cannot)
 * with its real label, and a line per product with a name and two chips. Only
 * the figures and names wait.
 */
export function GoodsLocationSkeleton({ direct = false, products = 2 }: { direct?: boolean; products?: number }) {
  const t = useTranslations('goodsLocation');
  const places = placesFor(direct, { moved: 0 });
  return (
    <section aria-hidden="true" className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{t('title')}</h2>
      <div className={TILE_GRID}>
        {places.map((place) => (
          <div
            key={place}
            data-testid="skeleton-row"
            className={`min-w-0 rounded-xl border border-t-[3px] border-border ${STAGE[place].edge} bg-card px-3 py-2.5`}
          >
            <p className="text-xs font-medium text-muted-foreground">{t(place)}</p>
            <SkeletonText size="xl" className="w-10" lineClassName="mt-0.5" />
          </div>
        ))}
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card px-3">
        {repeat(products, (i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5">
            <SkeletonText className="w-40" />
            <div className="flex gap-1.5">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
