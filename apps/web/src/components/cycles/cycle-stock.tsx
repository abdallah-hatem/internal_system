'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { localName } from '@/lib/localized-name';
import { useNumberFormat } from '@/lib/numbers';
import { viewPath } from '@/lib/page-views';
import { cn } from '@/lib/utils';
import { ProductLink, RecordLink } from '@/components/ui/entity-link';
import { EmptyState } from '@/components/ui/empty-state';
import { Boxes, CheckCircle2, Clock, Package, ShieldAlert, ShoppingCart } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_BADGE } from '@/components/ui/stat-head';
import { CycleDamagesSection, MarkDamagedButton, damageableOf, type CycleDamages, type DamageBatch } from './cycle-damages';
import { PurchaseStatus } from './purchase-status';

interface Purchase {
  id: string;
  reference: string;
  supplier?: { name: string } | null;
  orderedOn: string;
  status: string;
  currency: string;
  fxRateToEgp: number | string;
  items?: unknown[];
}

interface Batch extends DamageBatch {
  receivedQty: number | string;
  product?: { name?: string; nameAr?: string | null; sku?: string } | null;
}

type ListKind = 'purchases' | 'inventory';

// Keep the same reading order at every width. On phones the status sits next
// to the record, and the three figures have their labels directly above them.
const grid = 'grid grid-cols-1 items-center gap-x-3 gap-y-2 px-4 @xs:grid-cols-[1.2fr_.85fr_1.35fr] @2xl:grid-cols-[minmax(0,2fr)_1.1fr_.9fr_1.3fr_1.4fr] @2xl:px-5';
const label = 'text-[11px] font-bold text-muted-foreground ltr:uppercase ltr:tracking-wide';

function useLabels(kind: ListKind) {
  const t = useTranslations();
  return kind === 'purchases'
    ? [t('purchases.supplier'), t('purchases.orderedDate'), t('purchases.items'), t('purchases.fxRate'), t('cycles.status')]
    : [t('inventory.product'), t('products.receivedQty'), t('inventory.remaining'), t('shipment.landedUnitCost'), t('inventory.verificationStatus')];
}

function StockList({ kind, count, children }: { kind: ListKind; count?: number; children?: ReactNode }) {
  const t = useTranslations('cycles');
  const { formatNumber } = useNumberFormat();
  const labels = useLabels(kind);
  const purchase = kind === 'purchases';
  const Icon = purchase ? ShoppingCart : Boxes;
  return (
    <section className={cn('@container overflow-hidden rounded-xl border border-t-[3px] border-border bg-card',
      purchase ? 'border-t-chip-info' : 'border-t-chip-stock')}>
      <h2 className="flex flex-wrap items-center gap-2.5 p-4 text-sm font-bold [overflow-wrap:anywhere] @2xl:px-5">
        <span className={cn('inline-flex size-8 items-center justify-center rounded-lg',
          purchase ? 'bg-info/12 text-info' : 'bg-stock/12 text-stock')}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        {t(kind)}
        {count !== undefined && <span className={STAT_BADGE}>{formatNumber(count)}</span>}
      </h2>
      {count !== 0 && (
        <div aria-hidden="true" className={cn(grid, label, 'hidden border-y border-border bg-muted/50 py-2 @2xl:grid')}>
          {labels.map((text, i) => <span key={text} className={i === 4 ? 'text-end' : undefined}>{text}</span>)}
        </div>
      )}
      {count === 0 ? children : (
        <ul className="divide-y divide-border border-border @max-2xl:border-t">
          {count === undefined ? repeat(3, (i) => (
            <StockRow key={i} kind={kind} record={<><SkeletonText className="w-3/4" /><SkeletonText size="xs" className="w-1/2" /></>}
              values={labels.slice(1, 4).map((text) => <SkeletonText key={text} className="w-2/3" />)}
              status={<Skeleton className="h-5 w-20 max-w-full rounded-full" />} loading />
          )) : children}
        </ul>
      )}
    </section>
  );
}

function StockRow({ kind, record, values, status, action, loading }: {
  kind: ListKind;
  record: ReactNode;
  values: ReactNode[];
  status: ReactNode;
  action?: ReactNode;
  loading?: boolean;
}) {
  const labels = useLabels(kind);
  return (
    <li data-testid={loading ? 'skeleton-row' : undefined} className="hover:bg-muted/25">
      <dl className={cn(grid, 'py-3.5 text-sm [overflow-wrap:anywhere]')}>
        <div className="min-w-0 @xs:col-span-2 @2xl:col-span-1">
          <dt className="sr-only">{labels[0]}</dt>
          <dd>{record}</dd>
        </div>
        {values.map((value, i) => (
          <div key={labels[i + 1]} className="min-w-0 @max-xs:flex @max-xs:flex-wrap @max-xs:items-center @max-xs:justify-between @max-xs:gap-x-2 @xs:@max-2xl:row-span-2 @xs:@max-2xl:grid @xs:@max-2xl:grid-rows-subgrid @xs:@max-2xl:gap-y-1">
            <dt className={cn(label, 'self-end @2xl:sr-only')}>{labels[i + 1]}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
        <div className="min-w-0 @max-2xl:contents">
          <dt className="sr-only">{labels[4]}</dt>
          <dd className="contents @2xl:flex @2xl:flex-wrap @2xl:items-center @2xl:justify-end @2xl:gap-2">
            <div className="flex min-w-0 @max-xs:row-start-2 @xs:justify-end @xs:@max-2xl:col-start-3 @xs:@max-2xl:row-start-1">
              {status}
            </div>
            {action && <div className="flex justify-end empty:hidden @max-2xl:col-span-full">{action}</div>}
          </dd>
        </div>
      </dl>
    </li>
  );
}

function Verification({ status }: { status?: string }) {
  const codeLabel = useCodeLabel();
  const verified = status === 'VERIFIED';
  const rejected = status === 'REJECTED';
  const Icon = verified ? CheckCircle2 : rejected ? ShieldAlert : Clock;
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold',
      verified ? 'bg-success/10 text-success' : rejected ? 'bg-destructive/10 text-destructive' : 'bg-warning/10 text-warning')}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {codeLabel('verificationStatus', status)}
    </span>
  );
}

export function CycleStock({ cycleId, cycleCode, orders, batches, damages, canAddPurchase }: {
  cycleId: string;
  cycleCode: string;
  orders: Purchase[];
  batches: Batch[];
  damages?: CycleDamages;
  canAddPurchase: boolean;
}) {
  const t = useTranslations('cycles');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  const { formatDate } = useDateFormat();

  return (
    <div className="space-y-6" data-testid="cycle-stock">
      <StockList kind="purchases" count={orders.length}>
        {orders.length === 0 ? (
          <EmptyState size="compact" icon={ShoppingCart} title={t('noPurchasesTitle')} description={t('noPurchasesHint')}
            action={canAddPurchase ? { label: t('goToPurchases'), href: viewPath('purchases') } : undefined} />
        ) : orders.map((order) => (
          <StockRow
            key={order.id}
            kind="purchases"
            record={
              <div className="space-y-0.5">
                <LatinText wrap className="font-bold">{order.supplier?.name ?? '—'}</LatinText>
                <RecordLink href={viewPath('purchases', { open: order.id })} label={order.reference}
                  className="cursor-pointer font-mono text-xs font-semibold text-info" />
              </div>
            }
            values={[
              <time key="date" dateTime={order.orderedOn}>{formatDate(order.orderedOn)}</time>,
              formatNumber(order.items?.length ?? 0),
              <bdi key="fx" dir="ltr"><span className="text-xs text-muted-foreground">{order.currency}</span> @ {formatNumber(order.fxRateToEgp, { maximumFractionDigits: 4 })}</bdi>,
            ]}
            status={<PurchaseStatus status={order.status} />}
          />
        ))}
      </StockList>

      <StockList kind="inventory" count={batches.length}>
        {batches.length === 0 ? (
          <EmptyState size="compact" icon={Boxes} title={t('noBatchesTitle')} description={t('noBatchesHint')} />
        ) : batches.map((batch) => {
          const received = Number(batch.receivedQty);
          const remaining = Number(batch.remainingQty);
          const percent = received > 0 ? Math.min(100, Math.max(0, remaining / received * 100)) : 0;
          return (
            <StockRow
              key={batch.id}
              kind="inventory"
              record={
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground @2xl:inline-flex">
                    <Package className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <ProductLink id={batch.productId} name={localName(batch.product, locale)} className="font-bold" />
                    {batch.product?.sku && <LatinText wrap className="font-mono text-xs text-muted-foreground">{batch.product.sku}</LatinText>}
                  </div>
                </div>
              }
              values={[
                formatNumber(received),
                <div key="remaining" className="w-full max-w-24 @max-xs:w-16 @max-xs:text-end">
                  <span data-testid="batch-remaining" className={cn('font-extrabold', remaining > 0 ? 'text-success' : 'text-muted-foreground')}>
                    {formatNumber(remaining)}
                  </span>
                  <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-success" style={{ width: `${percent}%` }} />
                  </div>
                </div>,
                <Money key="cost" value={batch.landedUnitCostEgp} currencyClassName="text-xs text-muted-foreground" />,
              ]}
              status={<Verification status={batch.verificationStatus} />}
              action={
                <MarkDamagedButton batch={batch} cycleCode={cycleCode} locked={!damages || !!damages.locked}
                  damageable={damageableOf(damages, batch.id)} />
              }
            />
          );
        })}
      </StockList>
      <CycleDamagesSection cycleId={cycleId} />
    </div>
  );
}

export function CycleStockSkeleton() {
  return (
    <div className="space-y-6">
      <StockList kind="purchases" />
      <StockList kind="inventory" />
    </div>
  );
}
