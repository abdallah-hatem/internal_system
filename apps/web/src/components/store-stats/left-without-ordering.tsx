'use client';

import { AlertTriangle, CheckCircle, ChevronRight, ShoppingCart } from '@/components/ui/icons';
import { EmptyState } from '@/components/ui/empty-state';
import { LatinText } from '@/components/ui/latin-text';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { LoadingStatus, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useDateFormat } from '@/lib/dates';
import type { useServerList } from '@/lib/server-list';
import { cn } from '@/lib/utils';
import { SHOP_LEFT_STEPS, type ShopLeftStep, type ShopStats, type ShopStatsLeftMeta, type ShopStatsVisit } from '@/shared-contract/shop-stats';
import { Block } from './parts';
import type { StatWords } from './words';

const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 @min-[52rem]:grid-cols-[1fr_1.4fr_0.8fr_1.3fr_7.5rem_1rem] @min-[52rem]:items-center @min-[52rem]:gap-x-4';
/** Products named in a row; the rest are counted. The visit itself names them all. */
const NAMED = 2;

export const LEFT_ID = 'left-without-ordering';
/** Where a visit stopped, as the row says it. A step the list never holds is not offered. */
export const leftStep = (step: string): step is ShopLeftStep => (SHOP_LEFT_STEPS as readonly string[]).includes(step);

/** Every visit that got as far as the cart and is over with no order: what was in it, and what stood in the way. */
export function LeftWithoutOrdering({
  left,
  list,
  words,
  onOpen,
}: {
  left: ShopStats['left'];
  list: ReturnType<typeof useServerList<ShopStatsVisit>>;
  words: StatWords;
  onOpen: (visit: ShopStatsVisit) => void;
}) {
  const { t } = words;
  const { formatDate } = useDateFormat();
  const stopped = leftStep(list.get('stopped')) ? list.get('stopped') : 'all';
  const counts = (list.meta as ShopStatsLeftMeta | undefined)?.counts;
  const option = (value: 'all' | ShopLeftStep, label: string) => ({ value, label, end: counts && words.count(counts[value]) });
  return (
    <Block id={LEFT_ID} testId="left-without-ordering" title={t('left.title')} data-pagination-section="">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {left.visits > 0 && t('left.sum', { count: left.visits, amount: words.money(left.cartsEgp) })}
        </p>
        {(left.visits > 0 || stopped !== 'all') && <Select
          kind="type"
          title={t('left.filter')}
          placeholder={t('left.filter')}
          searchable={false}
          className="w-full sm:w-60"
          value={stopped}
          onChange={(v) => list.set('stopped', v)}
          options={[option('all', t('left.all')), ...SHOP_LEFT_STEPS.map((s) => option(s, t(`left.at.${s}`)))]}
        />}
      </div>

      {list.isLoading && <LoadingStatus />}
      {list.error ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : list.isLoading ? (
        <LeftSkeleton />
      ) : list.rows.length === 0 ? (
        stopped === 'all' ? (
          <EmptyState size="compact" icon={CheckCircle} title={t('left.none')} description={t('left.noneHint')} />
        ) : (
          <EmptyState size="compact" icon={ShoppingCart} title={t('left.noneAt')} action={{ label: t('left.showAll'), onClick: () => list.set('stopped', 'all') }} quietAction />
        )
      ) : (
        <div className="@container" data-testid="left-visits" aria-busy={list.reloading || undefined}>
          <div aria-hidden="true" className={cn(ROW, 'hidden border-b border-border pb-2 text-xs font-bold text-muted-foreground @min-[52rem]:grid')}>
            <span>{t('left.when')}</span>
            <span>{t('left.cart')}</span>
            <span>{t('places.city')}</span>
            <span>{t('left.stopped')}</span>
            <span className="text-end">{t('left.value')}</span>
          </div>
          <div className="space-y-3 @min-[52rem]:space-y-0">
            {list.rows.map((v) => {
              const when = formatDate(v.startedAt, { includeTime: true });
              return (
                <button
                  type="button"
                  key={v.id}
                  data-testid="left-visit"
                  onClick={() => onOpen(v)}
                  className={cn(
                    ROW,
                    'w-full cursor-pointer rounded-xl border border-border bg-card py-3.5 text-start text-sm text-card-foreground transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @min-[52rem]:rounded-none @min-[52rem]:border-0 @min-[52rem]:border-b @min-[52rem]:last:border-b-0',
                    list.reloading && 'opacity-60',
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold tabular-nums">{when}</span>
                    <span className="block text-xs text-muted-foreground">
                      {words.pair(t(`device.${v.device}`), words.source(v.source))}
                    </span>
                    <span className="block text-xs text-muted-foreground @min-[52rem]:hidden">
                      <LatinText>{words.place(v)}</LatinText>
                    </span>
                  </span>
                  <span className="col-span-full row-start-2 min-w-0 @min-[52rem]:col-span-1 @min-[52rem]:row-start-auto">
                    {v.cart.length === 0 ? (
                      <span className="text-muted-foreground">{t('left.cartEmpty')}</span>
                    ) : (
                      <>
                        {v.cart.slice(0, NAMED).map((line) => (
                          <span key={line.product.id} className="flex min-w-0 items-baseline gap-1.5">
                            {line.qty > 1 && <span className="shrink-0 tabular-nums text-muted-foreground">{words.count(line.qty)} ×</span>}
                            <LatinText truncate>{words.product(line.product)}</LatinText>
                          </span>
                        ))}
                        {v.cart.length > NAMED && (
                          <span className="block text-xs text-muted-foreground">{t('left.more', { count: v.cart.length - NAMED })}</span>
                        )}
                      </>
                    )}
                  </span>
                  <span data-testid="left-place" className={cn('hidden min-w-0 @min-[52rem]:block', !v.country && 'text-muted-foreground')}>
                    <LatinText wrap>{words.place(v)}</LatinText>
                  </span>
                  <span className="col-span-full row-start-3 min-w-0 @min-[52rem]:col-span-1 @min-[52rem]:row-start-auto">
                    <span className="block font-medium">{t(`left.at.${leftStep(v.step) ? v.step : 'cart'}`)}</span>
                    {v.lastStop && (
                      <span className="mt-0.5 flex items-start gap-1 text-xs text-warning">
                        <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                        <span className="min-w-0">{words.stop(v.lastStop)}</span>
                      </span>
                    )}
                    {v.orderedLater && (
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-success">
                        <CheckCircle aria-hidden="true" className="size-4 shrink-0" />
                        {t('left.later')}
                      </span>
                    )}
                  </span>
                  <span className="col-start-2 row-start-1 text-end @min-[52rem]:col-start-auto @min-[52rem]:row-start-auto">
                    <Money value={v.cartEgp} className="font-bold tabular-nums" currencyClassName="text-xs text-muted-foreground" />
                  </span>
                  <ChevronRight aria-hidden="true" className="hidden size-4 text-muted-foreground @min-[52rem]:block rtl:rotate-180" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {!list.isLoading && !list.error && list.total > 0 && (
        <Pagination page={list.page} totalPages={list.totalPages} onPageChange={list.setPage} totalItems={list.total} pageSize={list.pageSize} />
      )}
    </Block>
  );
}

function LeftSkeleton() {
  return (
    <SkeletonGroup testId="left-visits-skeleton" className="@container">
      <div className="space-y-3 @min-[52rem]:space-y-0">
        {repeat(5, (i) => (
          <div key={i} className={cn(ROW, 'rounded-xl border border-border py-3.5 @min-[52rem]:rounded-none @min-[52rem]:border-0 @min-[52rem]:border-b')}>
            <div>
              <SkeletonText className="w-28" />
              <SkeletonText size="xs" className="w-20" />
              <SkeletonText size="xs" className="w-16 @min-[52rem]:hidden" />
            </div>
            <div className="col-span-full row-start-2 @min-[52rem]:col-span-1 @min-[52rem]:row-start-auto">
              <SkeletonText className="w-40" />
            </div>
            <div className="hidden @min-[52rem]:block">
              <SkeletonText className="w-16" />
            </div>
            <div className="col-span-full row-start-3 @min-[52rem]:col-span-1 @min-[52rem]:row-start-auto">
              <SkeletonText className="w-24" />
            </div>
            <div className="col-start-2 row-start-1 justify-self-end @min-[52rem]:col-start-auto @min-[52rem]:row-start-auto">
              <SkeletonText className="w-20" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}
