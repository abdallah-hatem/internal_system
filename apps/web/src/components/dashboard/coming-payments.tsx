'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check, CalendarClock, Factory, HandCoins, Plane, Ship, Truck, type IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { viewPath } from '@/lib/page-views';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { statIconTone, type StatTone } from '@/components/ui/stat-head';
import { billHref, daysUntil, showBills, useComingPayments, type ComingRow } from '@/components/bills/bills';
import { COMING_SKELETON_ROWS } from '@/components/dashboard/dashboard-model';
import { CategoryIcon } from '@/components/ledger/category-tiles';
import { cn } from '@/lib/utils';

const LOOK: Record<ComingRow['kind'], { icon: IconComponent; tone: StatTone }> = {
  SUPPLIER: { icon: Factory, tone: 'owed' },
  SHIPPING: { icon: Truck, tone: 'owed' },
  HANDOVER: { icon: Ship, tone: 'owed' },
  LENDER: { icon: HandCoins, tone: 'debt' },
  BILL: { icon: CalendarClock, tone: 'debt' },
  ONWARD_FREIGHT: { icon: Plane, tone: 'warning' },
};

/** Where each is paid. */
function placeOf(r: ComingRow): string {
  switch (r.kind) {
    case 'BILL':
      return billHref(r.id);
    case 'LENDER':
      return `/lenders/${r.lenderId}`;
    case 'SUPPLIER':
      return viewPath('purchases', { open: r.id });
    default:
      return `/cycles/${r.cycle?.id}/details?tab=shipment`;
  }
}

/** A bill's window opens over this page at once; a new tab still follows the link. */
export const openBillHere = (id: string) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  showBills({ bill: id });
};

/** One line, from wide to narrow: on a phone the day goes under the name, and the whole line is the way there. */
const ROW =
  'grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3 @[44rem]:grid-cols-[2.25rem_minmax(0,1fr)_9rem_11rem_4.5rem] @[44rem]:gap-x-4';
const FIGURES = 'grid grid-cols-2 gap-x-4 gap-y-3 pb-4 @[44rem]:grid-cols-4';
/** A customer's down payment is not the partners' money: said under a figure, never in it. */
const UNDER = 'mt-0.5 text-xs text-muted-foreground';
/** As many lines as the card shows before "Show all": the soonest come first. */
const SHOWN = 6;

/**
 * What is still to pay, and what the partners' accounts would hold after it
 * (§12 "Coming payments", owner 2027-01-01, design A). Every figure is the
 * server's; nothing is entered or added up here. A line opens the place it is
 * paid at, and is gone once it is.
 */
export function ComingPayments() {
  const t = useTranslations('comingPayments');
  const { data, isPending, isError, refetch } = useComingPayments(true);
  const [all, setAll] = useState(false);
  const { formatNumber } = useNumberFormat();
  const rows = data?.rows ?? [];
  const short = Number(data?.afterEgp) < 0;
  const down = Number(data?.downPaymentsEgp) > 0;
  const plain = (v: string) => <b className="font-semibold text-card-foreground"><bdi dir="ltr">{formatNumber(Math.abs(Number(v)), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi></b>;

  return (
    <section
      data-testid="coming-payments"
      aria-labelledby="coming-payments-title"
      className="@container rounded-[10px] border border-border bg-card p-5 sm:p-6"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2
          id="coming-payments-title"
          className="apex-heading flex min-w-0 items-center gap-2 text-lg font-extrabold text-card-foreground"
        >
          <CalendarClock aria-hidden="true" className="size-5 shrink-0 text-primary" />
          {t('title')}
        </h2>
        <button
          type="button"
          data-testid="open-bills"
          onClick={() => showBills('list')}
          className="-my-2 min-h-11 shrink-0 cursor-pointer text-sm font-bold text-info hover:underline"
        >
          {t('bills')}
        </button>
      </div>

      {isPending ? (
        <SkeletonGroup>
          <div className={FIGURES}>
            {repeat(4, (i) => (
              <div key={i}>
                <SkeletonText size="xs" className="w-20" />
                <Skeleton className="mt-1 h-7 w-28" />
                {/* The down payments' line, unseen: it wraps as the real one will, so the list does not move when it comes. */}
                {i > 1 && (
                  <p aria-hidden="true" className={cn(UNDER, 'invisible')}>
                    {t.rich(i === 2 ? 'downPayments' : 'withThem', { amount: () => plain('100000') })}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="divide-y divide-border border-t border-border">
            {repeat(COMING_SKELETON_ROWS, (i) => (
              <div key={i} data-testid="skeleton-row" className={ROW}>
                <Skeleton className="size-9 rounded-full" />
                <div>
                  <SkeletonText className="w-36" />
                  <SkeletonText size="xs" className="w-28" />
                </div>
                {/* Its own box: hidden on a phone, where the day has no column. */}
                <div className="hidden @[44rem]:block">
                  <SkeletonText className="w-20" />
                </div>
                <div>
                  <SkeletonText lineClassName="justify-end" className="w-24" />
                  <SkeletonText size="xs" lineClassName="justify-end" className="w-20" />
                </div>
              </div>
            ))}
          </div>
        </SkeletonGroup>
      ) : !data || isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
          {t('failed')}
          <Button type="button" variant="outline" className="min-h-11 cursor-pointer bg-card" onClick={() => void refetch()}>
            {t('tryAgain')}
          </Button>
        </div>
      ) : (
        <>
          <dl className={FIGURES}>
            <Figure testId="coming-owed" label={t('toPay')} value={data.owedEgp} />
            <Figure testId="coming-expected" label={t('expected')} value={data.expectedEgp} />
            <Figure testId="coming-accounts" label={t('inAccounts')} value={data.accountsEgp}>
              {down && <dd data-testid="coming-down" className={UNDER}>{t.rich('downPayments', { amount: () => plain(data.downPaymentsEgp) })}</dd>}
            </Figure>
            <Figure
              testId="coming-after"
              label={short ? t('short') : t('leftAfter')}
              value={data.afterEgp.replace(/^-/, '')}
              className={short ? 'text-destructive' : 'text-success'}
            >
              {down && (
                <dd data-testid="coming-after-with" className={UNDER}>
                  {t.rich(short && Number(data.afterWithDownPaymentsEgp) >= 0 ? 'leftWithThem' : 'withThem', { amount: () => plain(data.afterWithDownPaymentsEgp) })}
                </dd>
              )}
            </Figure>
          </dl>
          {data.missingRate && (
            <p data-testid="coming-no-rate" className="-mt-1 pb-3 text-xs font-medium text-destructive">{t('noRateNote')}</p>
          )}
          {rows.length === 0 ? (
            <EmptyState
              size="compact"
              className="border-t border-border"
              icon={<Check className="size-4 text-success" />}
              title={t('none')}
              description={t('noneHint')}
            />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
                <li key={`${r.kind}-${r.id}`}>
                  <ComingLine row={r} />
                </li>
              ))}
            </ul>
          )}
          {!all && rows.length > SHOWN && (
            <button
              type="button"
              data-testid="coming-all"
              onClick={() => setAll(true)}
              className="-mb-2 min-h-11 w-full cursor-pointer border-t border-border pt-2 text-sm font-bold text-info hover:underline"
            >
              {t('showAll', { n: formatNumber(rows.length) })}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Figure({ testId, label, value, className, children }: { testId: string; label: string; value: string; className?: string; children?: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('font-display text-2xl leading-8 font-bold tabular-nums text-card-foreground', className)}>
        <Money value={value} currencyClassName="text-xs font-semibold" />
      </dd>
      {children}
    </div>
  );
}

function ComingLine({ row: r }: { row: ComingRow }) {
  const t = useTranslations('comingPayments');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const { icon: Icon, tone } = LOOK[r.kind];

  const away = r.dueOn ? daysUntil(r.dueOn) : 0;
  const day = r.dueOn ? formatDate(r.dueOn) : t(r.kind === 'ONWARD_FREIGHT' ? 'notBooked' : 'noDay');
  const howFar = !r.dueOn
    ? null
    : away === 0
      ? t('today')
      : t(away > 0 ? 'inDays' : 'daysLate', { count: Math.abs(away), n: formatNumber(Math.abs(away)) });

  const what: ReactNode[] = [
    r.kind === 'ONWARD_FREIGHT' ? t('waiting', { count: r.pieces ?? 0, n: formatNumber(r.pieces ?? 0) }) : null,
    r.kind === 'HANDOVER' || r.kind === 'ONWARD_FREIGHT' ? null : r.kind === 'BILL' ? t(`what.BILL.${r.every ?? 'MONTH'}`) : t(`what.${r.kind}`),
    r.cycle ? <LatinText key="cycle">{r.cycle.code}</LatinText> : null,
  ].filter((x) => x !== null);

  return (
    <Link
      href={placeOf(r)}
      onClick={r.kind === 'BILL' ? openBillHere(r.id) : undefined}
      data-testid="coming-row"
      data-kind={r.kind}
      data-late={r.late || undefined}
      className={cn(
        ROW,
        'cursor-pointer touch-manipulation transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('inline-flex size-9 items-center justify-center rounded-full', statIconTone(tone))}
      >
        {r.kind === 'BILL' ? <CategoryIcon category={r.category} className="size-5" /> : <Icon className="size-5" />}
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-card-foreground">
          <span data-testid="coming-name" className="min-w-0 [overflow-wrap:anywhere]">
            {r.kind === 'HANDOVER' ? (
              t('handover', { number: r.number ?? 1 })
            ) : r.kind === 'ONWARD_FREIGHT' ? (
              t('onward')
            ) : (
              <LatinText>{r.name}</LatinText>
            )}
          </span>
          {r.estimate && (
            <span data-testid="coming-about" className="rounded-full bg-warning/12 px-2 text-xs leading-5 font-bold text-warning">
              {t('about')}
            </span>
          )}
        </span>
        <span data-testid="coming-what" className="block text-xs text-muted-foreground">
          {what.map((w, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              {w}
            </span>
          ))}
        </span>
        {howFar && (
          <span className={cn('block text-xs @[44rem]:hidden', r.late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
            {day} · {howFar}
          </span>
        )}
      </span>
      <span data-testid="coming-day" className="hidden text-sm text-card-foreground @[44rem]:block">
        {day}
        {howFar && (
          <span className={cn('block text-xs', r.late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{howFar}</span>
        )}
      </span>
      <span className="text-end">
        <span className="block text-sm font-semibold text-card-foreground">
          <Money value={r.amount} currency={r.currency} />
        </span>
        {r.currency !== 'EGP' && (
          <span className="block text-xs text-muted-foreground">
            {r.amountEgp === null ? t('noRate') : <Money value={r.amountEgp} />}
          </span>
        )}
      </span>
      <span className="hidden text-end text-sm font-bold text-info @[44rem]:block">{t(r.kind === 'BILL' ? 'pay' : 'open')}</span>
    </Link>
  );
}
