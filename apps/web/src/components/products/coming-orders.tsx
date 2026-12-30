'use client';

import { Fragment } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { daysSince, formatDayMonth, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { ChevronRight, Truck } from '../ui/icons';
import { Skeleton, SkeletonText } from '../ui/skeleton';

/** Where pieces still to come are, as the API worked it out (common/coming-orders.ts), the closest first. */
export type ComingPlace = 'EGYPT' | 'TO_EGYPT' | 'UAE_OR_TO_EGYPT' | 'UAE' | 'TO_UAE' | 'CHINA';

export interface ComingPart {
  place: ComingPlace;
  pieces: number;
  /** The day the oldest of them got there; `sinceOrdered`: they have not moved, it is the day they were ordered. */
  since: string;
  sinceOrdered: boolean;
}

/** The part a card names, and how many pieces follow it. Null: nothing on the way; absent for an investor. */
export interface ComingFirst extends ComingPart {
  more: number;
}

export interface ComingOrder {
  cycleId: string;
  cycleCode: string;
  fromChina: boolean;
  orderedOn: string;
  ordered: number;
  received: number;
  missing: number;
  pieces: number;
  parts: ComingPart[];
}

const tone = (place: ComingPlace) => (place === 'EGYPT' ? 'text-success' : 'text-info');

/** "since Nov 20, 40 days", or "ordered 3 days ago" while they have not moved. */
function useSince() {
  const t = useTranslations('products.coming');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  return ({ since, sinceOrdered }: ComingPart) => {
    const count = daysSince(since);
    return t(sinceOrdered ? 'ordered' : 'since', { count, n: formatNumber(count), date: formatDayMonth(since, locale) });
  };
}

/** The first order to arrive, on a product's card (owner 2026-12-30, design A). */
export function ComingLine({ coming, className }: { coming: ComingFirst | null | undefined; className?: string }) {
  const t = useTranslations('products.coming');
  const { formatNumber } = useNumberFormat();
  const since = useSince();
  if (coming === undefined) return null;
  return (
    <div data-testid="coming" className={cn('text-xs text-muted-foreground', className)}>
      {coming ? (
        <>
          <p className={cn('text-[13px] font-bold leading-5', tone(coming.place))}>
            {t(`at.${coming.place}`, { n: formatNumber(coming.pieces) })}
          </p>
          <p>
            {since(coming)}
            {coming.more > 0 && <>{t('comma')}{t('more', { n: formatNumber(coming.more) })}</>}
          </p>
        </>
      ) : <p className="font-semibold">{t('none')}</p>}
    </div>
  );
}

/** How far along the road each place is, in half stretches from China. */
const REACHED: Record<ComingPlace, number> = { CHINA: 0, TO_UAE: 1, UAE: 2, UAE_OR_TO_EGYPT: 2, TO_EGYPT: 3, EGYPT: 4 };

/** The road from China to Egypt with the pieces on it. The words under it say the same. */
function Road({ place, fromChina }: { place: ComingPlace; fromChina: boolean }) {
  const t = useTranslations('products.coming.stops');
  const at = REACHED[place];
  const stops = fromChina ? (['china', 'uae', 'egypt'] as const) : (['uae', 'egypt'] as const);
  const first = fromChina ? 0 : 2;
  const fill = place === 'EGYPT' ? 'bg-success' : 'bg-info';
  return (
    <div aria-hidden="true" data-testid="coming-road">
      <div className="flex h-5 items-center">
        {stops.map((stop, i) => {
          const here = first + i * 2;
          const moving = at === here + 1;
          return (
            <Fragment key={stop}>
              <span
                className={cn(
                  'size-3 shrink-0 rounded-full border-2',
                  at >= here ? `border-transparent ${fill}` : 'border-muted-foreground/50',
                  at === here && (place === 'EGYPT' ? 'ring-4 ring-success/25' : 'ring-4 ring-info/25'),
                )}
              />
              {i < stops.length - 1 && (
                <span className="relative h-[3px] flex-1 bg-muted-foreground/30">
                  <span className={cn('absolute inset-y-0 start-0', fill, at >= here + 2 ? 'w-full' : moving ? 'w-1/2' : 'w-0')} />
                  {moving && (
                    <span className={cn('absolute start-1/2 top-1/2 grid h-4 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[5px] text-card rtl:translate-x-1/2', fill)}>
                      <ChevronRight className="size-3 rtl:rotate-180" />
                    </span>
                  )}
                </span>
              )}
            </Fragment>
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        {stops.map((stop) => <span key={stop}>{t(stop)}</span>)}
      </div>
    </div>
  );
}

const CARD = 'rounded-[10px] border border-border bg-card p-5';
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 border-t border-border/70 pt-4 md:grid-cols-[10rem_minmax(0,1fr)_9rem] md:gap-x-7';

/** Every order of the product not in stock yet, the first to arrive on top (owner 2026-12-30, layout 1). */
export function ComingOrders({ orders }: { orders: ComingOrder[] }) {
  const t = useTranslations('products.coming');
  const { formatNumber } = useNumberFormat();
  const { formatDate } = useDateFormat();
  const since = useSince();
  const b = (chunks: React.ReactNode) => <b className="text-xl font-extrabold tabular-nums text-card-foreground">{chunks}</b>;
  const all = orders.reduce((s, o) => s + o.pieces, 0);
  return (
    <section data-testid="coming-orders" className={cn(CARD, 'space-y-4')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="apex-heading flex items-center gap-2 text-base font-extrabold text-card-foreground">
          <Truck className="h-4 w-4 self-center text-primary" />
          {t('title')}
        </h2>
        <p data-testid="coming-total" className="text-sm text-muted-foreground">
          {orders.length ? t.rich('total', { b, orders: orders.length, n: formatNumber(orders.length), pieces: formatNumber(all) }) : t('none')}
        </p>
      </div>
      {orders.map((o) => (
        <div key={o.cycleId} data-testid="coming-order" className={ROW}>
          <div className="min-w-0">
            <Link href={`/cycles/${o.cycleId}/details?tab=shipment`} className="block truncate text-sm font-bold text-info hover:underline">
              <bdi>{o.cycleCode}</bdi>
            </Link>
            <p className="text-xs text-muted-foreground">{t('orderedOn', { date: formatDate(o.orderedOn) })}</p>
          </div>
          <div className="col-span-2 row-start-2 space-y-3 md:col-span-1 md:row-start-auto">
            {o.parts.map((p) => (
              <div key={p.place}>
                <Road place={p.place} fromChina={o.fromChina} />
                <p data-testid="coming-part" className="mt-1 text-sm text-muted-foreground">
                  <b className={tone(p.place)}>
                    {o.parts.length > 1 ? t(`at.${p.place}`, { n: formatNumber(p.pieces) }) : t(`where.${p.place}`)}
                  </b>
                  {t('comma')}{since(p)}
                </p>
              </div>
            ))}
          </div>
          <div className="text-end text-sm text-muted-foreground">
            <p>{t.rich('pieces', { b, n: formatNumber(o.pieces) })}</p>
            <p className="text-xs">
              {o.received > 0
                ? t('received', { received: formatNumber(o.received), ordered: formatNumber(o.ordered) })
                : t('noneReceived')}
            </p>
            {o.missing > 0 && <p className="text-xs font-semibold text-warning">{t('missing', { n: formatNumber(o.missing) })}</p>}
          </div>
        </div>
      ))}
    </section>
  );
}

/** `ComingOrders` with one order on it. */
export function ComingOrdersSkeleton() {
  return (
    <div className={cn(CARD, 'space-y-4')}>
      <div className="flex items-center justify-between">
        <SkeletonText size="base" className="w-28" />
        <SkeletonText size="lg" className="w-32" />
      </div>
      <div className={ROW}>
        <div>
          <SkeletonText className="w-28" />
          <SkeletonText size="xs" className="w-24" />
        </div>
        <Skeleton className="col-span-2 row-start-2 h-[60px] md:col-span-1 md:row-start-auto" />
        <div className="flex flex-col items-end">
          <SkeletonText size="lg" className="w-20" />
          <SkeletonText size="xs" className="w-24" />
        </div>
      </div>
    </div>
  );
}
