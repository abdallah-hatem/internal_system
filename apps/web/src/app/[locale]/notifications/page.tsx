'use client';

import { Suspense, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '../../../lib/dates';
import {
  AlertTriangle, ArrowRight, Bell, BellOff, BellRing, CalendarClock, Check, CheckCheck, CreditCard, HandCoins, Layers, Package, PackageSearch,
  BadgePercent, Receipt, Route, ShoppingBag, ShoppingCart, Store, Truck,
  type IconComponent,
} from '@/components/ui/icons';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination, PAGE_SIZE } from '../../../components/ui/pagination';
import { useToast } from '@/components/ui/toast';
import { useServerList } from '@/lib/server-list';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Link } from '../../../i18n/navigation';
import { notificationHref, useNotificationText, useNotifications, type Notification } from '../../../lib/notifications';
import { notificationGo } from '@/lib/notification-href';
import { DAY_GROUPS, dayGroup } from '@/lib/notification-days';
import { isolateCodes } from '@/components/layout/isolate-codes';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';

// ─── What the API says ────────────────────────────────────────────────
/** What a notification is about; the API decides (`common/notification-kinds.ts`). */
type Kind = 'money' | 'shop' | 'stock' | 'cycle';
interface InboxRow extends Notification {
  kind?: Kind | null;
}
const FILTERS = ['unread', 'money', 'shop', 'stock', 'cycle'] as const;
type Filter = (typeof FILTERS)[number];
const isFilter = (v: string): v is Filter => (FILTERS as readonly string[]).includes(v);

const FILTER_ICONS: Record<Filter | 'all', IconComponent> = {
  all: Bell,
  unread: BellRing,
  money: CreditCard,
  shop: ShoppingBag,
  stock: Layers,
  cycle: Route,
};
/** Each kind's colour, the same as its figures elsewhere: money green, stock amber when it needs a look. */
const TONE: Record<Kind | 'none', string> = {
  money: 'bg-success/12 text-success',
  shop: 'bg-info/12 text-info',
  stock: 'bg-warning/12 text-warning',
  cycle: 'bg-primary/12 text-primary',
  none: 'bg-muted text-muted-foreground',
};
/** An event with a picture of its own; the rest take their kind's. */
const EVENT_ICONS: Record<string, IconComponent> = {
  SALE_CONFIRMED: BadgePercent,
  SALE_RETURNED: BadgePercent,
  ORDER_CANCELLED: Receipt,
  LENDER_OVERDUE: HandCoins,
  LOW_STOCK: AlertTriangle,
  LOW_STOCK_DETECTED: AlertTriangle,
  SAMPLES_REMINDER: Package,
  SHOP_SIGNED_UP: Store,
  PURCHASE_ORDER_CREATED: ShoppingCart,
  SHIPPING_LEG_ARRIVED: Truck,
  GOODS_MISSING_REMINDER: PackageSearch,
  BILL_DUE: CalendarClock,
};

// ─── Main Page ────────────────────────────────────────────────────────
/** The page, its rows and its filter live in the URL (`?page=`, `?show=`), read in the browser only. */
export default function NotificationsPage() {
  return (
    <Suspense fallback={null}>
      <NotificationsPageContent />
    </Suspense>
  );
}

/**
 * The inbox (Notifications B, owner 2026-12-22): filters by what the news is
 * about, headings by day, the place each one opens named on its row, and
 * several marked as read together.
 */
function NotificationsPageContent() {
  const t = useTranslations('notifications');
  const ti = useTranslations('notificationInbox');
  const apiError = useApiError();
  const { toast } = useToast();
  const { formatNumber } = useNumberFormat();
  const queryClient = useQueryClient();

  // The unread count is the bell's, from the query the two share.
  const { data } = useNotifications();
  const unreadCount = data?.unreadCount ?? 0;

  // A page at a time from the API, filtered there (owner 2026-10-25).
  const list = useServerList<InboxRow>({
    queryKey: 'notifications',
    path: '/notifications',
    filters: { show: { param: 'show', toApi: (v) => (isFilter(v) ? v : null) } },
  });
  const { rows, isLoading } = list;
  const asked = list.get('show');
  const filter: Filter | 'all' = isFilter(asked) ? asked : 'all';
  const counts = list.meta?.counts as Partial<Record<Filter | 'all', number>> | undefined;

  // What is ticked, of the unread rows in front of the reader: turning the
  // page or the filter, or a row being read, can never leave one ticked unseen.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const unreadHere = rows.filter((n) => !n.readAt);
  const chosen = unreadHere.filter((n) => ticked.has(n.id)).map((n) => n.id);
  const allChosen = unreadHere.length > 0 && chosen.length === unreadHere.length;
  const tick = (ids: string[], on: boolean) =>
    setTicked((was) => {
      const next = new Set(was);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });

  // ── Mutations ─────────────────────────────────────────────────────
  const done = {
    onSuccess: () => {
      setTicked(new Set());
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err: unknown) => toast.error(apiError(err, ti('markFailed'))),
  };
  const markRead = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: done.onError,
  });
  const markChosen = useMutation({ mutationFn: (ids: string[]) => api.post('/notifications/read', { ids }), ...done });
  const markAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), ...done });

  const show = (next: Filter | 'all') => {
    setTicked(new Set());
    list.set('show', next === 'all' ? null : next);
  };

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      {/* As tall as the Mark all button, so the list does not drop when it appears. */}
      <div className="flex flex-col items-start justify-between gap-4 sm:min-h-10 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          {unreadCount > 0 && (
            <span className="inline-flex items-center rounded-full bg-destructive/12 px-2.5 py-0.5 text-xs font-medium text-destructive">
              {t('unreadCount', { count: unreadCount })}
            </span>
          )}
        </div>
        {/* On a phone the button sits under the title; hold its place until we know. */}
        {isLoading && !list.isPaging && !data && <Skeleton aria-hidden="true" className="h-10 w-40 rounded-lg sm:hidden" />}
        {unreadCount > 0 && (
          <Button type="button" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
            <CheckCheck className="size-4" />
            {t('markAllRead')}
          </Button>
        )}
      </div>

      {/* One line that scrolls on a phone, bled to the screen's edges so it is plain there is more. */}
      <div
        role="group"
        aria-label={ti('filters')}
        data-testid="notification-filters"
        className="scrollbar-clean -mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {(['all', ...FILTERS] as const).map((f) => {
          const Icon = FILTER_ICONS[f];
          const on = f === filter;
          return (
            <button
              key={f}
              type="button"
              data-value={f}
              aria-pressed={on}
              onClick={() => !on && show(f)}
              className={cn(
                'flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-9',
                on ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted',
              )}
            >
              <Icon className="size-4" />
              {f === 'all' ? ti('all') : ti(`show.${f}`)}
              {counts?.[f] !== undefined && (
                <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] tabular-nums', on ? 'bg-background/20' : 'bg-muted text-muted-foreground')}>
                  {formatNumber(counts[f])}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <SkeletonRegion className="divide-y divide-border">
            {repeat(PAGE_SIZE, (i) => <NotificationRowSkeleton key={i} />)}
          </SkeletonRegion>
        </div>
      ) : list.error && rows.length === 0 ? (
        // A list that did not load is not an empty one.
        <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-destructive">
          {apiError(list.error, ti('loadFailed'))}
          <Button type="button" variant="outline" onClick={() => void list.refetch()}>{ti('tryAgain')}</Button>
        </div>
      ) : (
        <div aria-busy={list.reloading || undefined} className="overflow-hidden rounded-xl border border-border bg-card">
          {unreadHere.length > 0 && (
            <div data-testid="notification-select" className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
              <Checkbox
                className="min-h-9 cursor-pointer text-muted-foreground"
                checked={allChosen}
                mixed={chosen.length > 0}
                onChange={() => tick(unreadHere.map((n) => n.id), !allChosen)}
                label={chosen.length > 0 ? ti('selected', { count: chosen.length }) : ti('selectAll')}
              />
              {chosen.length > 0 && (
                <Button type="button" variant="outline" onClick={() => markChosen.mutate(chosen)} disabled={markChosen.isPending}>
                  <CheckCheck className="size-4" />
                  {ti('markSelected')}
                </Button>
              )}
            </div>
          )}
          {rows.length === 0 ? (
            filter === 'all' ? (
              <EmptyState icon={Bell} title={t('noNotifications')} description={t('emptyHint')} />
            ) : (
              <EmptyState
                icon={BellOff}
                title={filter === 'unread' ? ti('allRead') : ti('noneOfKind')}
                description={filter === 'unread' ? ti('allReadHint') : undefined}
                action={{ label: ti('showAll'), onClick: () => show('all') }}
              />
            )
          ) : (
            DAY_GROUPS.map((group) => {
              const items = rows.filter((n) => dayGroup(n.createdAt) === group);
              if (items.length === 0) return null;
              return (
                <section key={group} data-group={group} aria-labelledby={`notifications-${group}`}>
                  <h2 id={`notifications-${group}`} className="border-t border-border bg-background px-4 py-2.5 text-xs font-bold text-muted-foreground first:border-t-0">
                    {ti(`groups.${group}`)}
                  </h2>
                  <ul>
                    {items.map((n) => (
                      <NotificationRow
                        key={n.id}
                        notification={n}
                        ticked={ticked.has(n.id)}
                        onTick={(on) => tick([n.id], on)}
                        onRead={() => !n.readAt && markRead.mutate(n.id)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      )}

      {!isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}
    </div>
  );
}

/**
 * One notification. Where it leads is named, a real link that opens in a new
 * tab with the middle button; its area covers the row, with the tick and Mark
 * as read above it. One with nowhere to go says it is for information rather
 * than landing the reader on a dashboard to hunt for what it was about.
 */
function NotificationRow({
  notification: n,
  ticked,
  onTick,
  onRead,
}: {
  notification: InboxRow;
  ticked: boolean;
  onTick: (on: boolean) => void;
  onRead: () => void;
}) {
  const t = useTranslations('notifications');
  const ti = useTranslations('notificationInbox');
  const text = useNotificationText()(n);
  const { timeAgo, formatDate } = useDateFormat();
  const href = notificationHref(n);
  const unread = !n.readAt;
  const Icon = EVENT_ICONS[n.eventType] ?? (n.kind ? FILTER_ICONS[n.kind] : Bell);

  return (
    <li
      data-testid="notification-row"
      data-unread={unread || undefined}
      className={cn('relative flex items-start gap-3 border-t border-border px-4 py-3.5', unread && 'bg-primary/5', href && 'hover:bg-muted/60')}
    >
      {unread ? (
        <Checkbox
          className="relative z-10 -m-2.5 cursor-pointer p-2.5 pt-[1.1rem]"
          checked={ticked}
          onChange={(e) => onTick(e.target.checked)}
          label={<span className="sr-only">{ti('select', { title: text })}</span>}
        />
      ) : (
        <span aria-hidden="true" className="w-[18px] shrink-0" />
      )}
      <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-full', TONE[n.kind ?? 'none'])}>
        <Icon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('break-words text-sm', unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{isolateCodes(text)}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          <time dateTime={n.createdAt} title={formatDate(n.createdAt, { includeTime: true })} className="text-muted-foreground">
            {timeAgo(n.createdAt)}
          </time>
          {href ? (
            <Link
              href={href}
              onClick={onRead}
              className="inline-flex items-center gap-1 font-semibold text-info after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
            >
              {ti(`go.${notificationGo(href)}`)}
              <ArrowRight className="size-3.5 rtl:rotate-180" />
            </Link>
          ) : (
            <span className="text-muted-foreground">{ti('forInformation')}</span>
          )}
          {unread && (
            <button
              type="button"
              onClick={onRead}
              className="relative z-10 -my-1.5 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Check className="size-3.5" />
              {t('markRead')}
            </button>
          )}
        </div>
      </div>
      {unread && (
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
          <span className="sr-only">{t('unread')}</span>
        </span>
      )}
    </li>
  );
}

/** `NotificationRow`, traced: the tick, the round icon, the title and the line under it. */
function NotificationRowSkeleton() {
  return (
    <div data-testid="skeleton-row" className="flex items-start gap-3 px-4 py-3.5">
      <span className="w-[18px] shrink-0" />
      <Skeleton className="size-9 rounded-full" />
      <div className="min-w-0 flex-1">
        <SkeletonText className="w-3/4" />
        {/* A notification's title runs to two lines on a phone. */}
        <SkeletonText className="w-1/2" lineClassName="sm:hidden" />
        <SkeletonText size="xs" className="mt-1 w-40" />
      </div>
    </div>
  );
}
