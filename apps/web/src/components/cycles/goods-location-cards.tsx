'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { ArrowRightLeft, ChevronDown } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Shipment } from '@/components/shipment/shipment-model';
import { LatinText } from '@/components/ui/latin-text';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { locateGoods, type GoodsBuckets, type LocationBatch, type LocationTransfer, type ProductLocation } from './goods-location';

type Place = 'inChina' | 'toUae' | 'inUae' | 'toEgypt' | 'inEgypt' | 'atShops' | 'sold' | 'lost' | 'moved';

/**
 * Each stage's colour (globals.css, `--stage-*`): its part of the bar and its
 * dot, and the words that read on it. Both legs on the road share one colour —
 * they are the same kind of stage, and the label says which.
 */
const ON_STAGE = 'text-banner-dark';
const STAGE: Record<Place, { fill: string; ink: string }> = {
  inChina: { fill: 'bg-stage-china', ink: ON_STAGE },
  toUae: { fill: 'bg-stage-road', ink: ON_STAGE },
  inUae: { fill: 'bg-stage-uae', ink: ON_STAGE },
  toEgypt: { fill: 'bg-stage-road', ink: ON_STAGE },
  inEgypt: { fill: 'bg-stage-egypt', ink: ON_STAGE },
  atShops: { fill: 'bg-stage-samples', ink: ON_STAGE },
  sold: { fill: 'bg-stage-sold', ink: ON_STAGE },
  // Dark enough in the light theme that only white reads on them.
  lost: { fill: 'bg-stage-lost', ink: 'text-white dark:text-banner-dark' },
  moved: { fill: 'bg-stage-moved', ink: 'text-white dark:text-banner-dark' },
};

/** How many product lines a phone shows before "See more" (owner 2026-10-23). */
const PHONE_FIRST_PRODUCTS = 3;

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

/** A bar cut by stage, each part as wide as its units. The words under it say the figures, so it is hidden from a screen reader. */
function StageBar({ parts, className }: { parts: { place: Place; units: number; label?: string }[]; className: string }) {
  return (
    <div data-testid="stage-bar" aria-hidden="true" className={cn('flex gap-0.5 overflow-hidden bg-muted', className)}>
      {parts.map(({ place, units, label }) => (
        <span
          key={place}
          data-testid="stage-bar-part"
          data-place={place}
          // A few units among a thousand still show as a sliver.
          className={cn('flex h-full min-w-1 basis-0 flex-wrap overflow-hidden', STAGE[place].fill, STAGE[place].ink)}
          style={{ flexGrow: units }}
        >
          {label && (
            <>
              {/* A label wider than its part drops to a second line, which the bar cuts off: shown whole or not at all. */}
              <span className="h-full w-px" />
              <span className="flex h-full items-center px-2.5 text-sm font-bold whitespace-nowrap">{label}</span>
            </>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Where the cycle's goods are, at the top of its page — "One bar, no empty
 * boxes" (owner 2026-12-27, from a mockup; it replaced a tile per stage, most
 * of them zero): the cycle's units as one bar cut by stage, a label for each
 * stage that holds any, then every product with its own bar and figures.
 * Samples out at shops are their own stage ("yes show samples as their own
 * stage", 2026-12-01).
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

  // Only what holds units — and To Egypt when a handover with no count put an unknown number there.
  const shown = places.filter((place) => valueOf(place) > 0 || (place === 'toEgypt' && located.withForwarderUnknown > 0));

  return (
    <section data-testid="goods-location" aria-label={t('title')} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('title')}</h2>
        {located.products.length > 0 && (
          <span data-testid="location-ordered" className="text-sm text-muted-foreground tabular-nums">
            {t('orderedCount', { count: fmt(totals.ordered) })}
          </span>
        )}
      </div>
      {located.products.length > 0 && (
        <>
          <StageBar
            className="h-11.5 rounded-lg"
            parts={shown
              .filter((place) => valueOf(place) > 0)
              .map((place) => ({ place, units: valueOf(place), label: `${placeLabel(place)} ${fmt(valueOf(place))}` }))}
          />
          <ul data-testid="location-cards" className="flex flex-wrap gap-2">
            {shown.map((place) => (
              <li
                key={place}
                data-testid="location-card"
                data-place={place}
                className="flex min-w-0 flex-wrap items-center gap-x-1.5 rounded-2xl bg-muted px-3 py-1 text-sm text-foreground"
              >
                <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', STAGE[place].fill)} />
                <span className="font-medium">{placeLabel(place)}</span>
                <bdi dir="ltr" data-testid="location-value" className="font-bold tabular-nums">
                  {fmt(valueOf(place))}
                </bdi>
                {place === 'atShops' && movedInAtShops > 0 && (
                  <span data-testid="location-at-shops-moved-in" className="text-xs text-muted-foreground">
                    {t('atShopsMovedIn', { count: fmt(movedInAtShops) })}
                  </span>
                )}
                {place === 'inEgypt' && totals.notCheckedIn > 0 && (
                  <span data-testid="location-not-checked-in" className="text-xs text-muted-foreground">
                    {t('notCheckedIn', { count: fmt(totals.notCheckedIn) })}
                  </span>
                )}
                {place === 'lost' && totals.damaged > 0 && (
                  <span data-testid="location-damaged" className="text-xs text-muted-foreground">
                    {t('damagedInStorage', { count: fmt(totals.damaged) })}
                  </span>
                )}
                {place === 'toEgypt' && located.withForwarderUnknown > 0 && (
                  <span data-testid="location-forwarder-unknown" className="text-xs text-muted-foreground">
                    {t('toEgyptPlusUnknown')}
                  </span>
                )}
              </li>
            ))}
          </ul>

          {/* Each product: how much of it is sold, its own bar, and its units per stage. */}
          <div className="@container">
            <ul data-testid="location-products" className="grid grid-cols-1 gap-x-8 gap-y-4 @2xl:grid-cols-2">
              {located.products.map((p, i) => {
                const folded = !allProducts && i >= PHONE_FIRST_PRODUCTS;
                return (
                  <li
                    key={p.productId}
                    data-testid="location-row"
                    data-product={p.productName}
                    className={cn('min-w-0 space-y-1.5', folded && 'hidden sm:block')}
                  >
                    <p className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                        <LatinText>{localName({ name: p.productName, nameAr: p.productNameAr }, locale)}</LatinText>
                      </span>
                      <span data-place="ordered" className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {t('soldOf', { sold: fmt(p.sold), ordered: fmt(p.ordered) })}
                      </span>
                    </p>
                    <StageBar className="h-3 rounded-md" parts={places.filter((place) => p[place] > 0).map((place) => ({ place, units: p[place] }))} />
                    <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {chipsFor(p, places, t, fmt, forwarder, allKeptOpen).map((c) => (
                        <li
                          key={`${c.place}-${c.reason ?? ''}`}
                          data-testid="location-chip"
                          data-place={c.place}
                          data-reason={c.reason}
                          className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
                        >
                          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', STAGE[c.place].fill)} />
                          {c.label}
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </div>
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
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted sm:hidden"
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
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-3.5 py-2.5 text-sm"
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

/** The card above while the cycle loads: its real title, the bar, a few stages and a bar per product. */
export function GoodsLocationSkeleton({ products = 4 }: { products?: number }) {
  const t = useTranslations('goodsLocation');
  return (
    <section aria-hidden="true" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('title')}</h2>
        <SkeletonText className="w-20" />
      </div>
      <Skeleton className="h-11.5 w-full rounded-lg" />
      <div className="flex flex-wrap gap-2">
        {repeat(3, (i) => (
          <Skeleton key={i} className="h-7 w-28 rounded-full" />
        ))}
      </div>
      <div className="@container">
        <div className="grid grid-cols-1 gap-x-8 gap-y-4 @2xl:grid-cols-2">
          {repeat(products, (i) => (
            <div key={i} data-testid="skeleton-row" className="space-y-1.5">
              <div className="flex justify-between gap-3">
                <SkeletonText className="w-40" />
                <SkeletonText size="xs" className="w-20" />
              </div>
              <Skeleton className="h-3 w-full rounded-md" />
              <SkeletonText size="xs" className="w-32" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
