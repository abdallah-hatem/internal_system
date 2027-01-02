'use client';

import { useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { DateRangeFilter, type DayRange } from '@/components/ui/date-range-filter';
import { EmptyState } from '@/components/ui/empty-state';
import { Eye, Globe, HandTap, Package, Search, ShieldCheck } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { LoadError } from '@/components/ui/load-error';
import { Select } from '@/components/ui/select';
import { LoadingStatus } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useServerList } from '@/lib/server-list';
import { cn } from '@/lib/utils';
import type { ShopLeftStep, ShopStats, ShopStatsVisit } from '@/shared-contract/shop-stats';
import { Figures, FiguresSkeleton } from './figures';
import { HoursChart } from './hours-chart';
import { STATS_KEY } from './keys';
import { LEFT_ID, LeftWithoutOrdering, leftStep } from './left-without-ordering';
import { OwnVisits } from './own-visits';
import { Bar, Block, BlockSkeleton, CountShare, RankTable } from './parts';
import { PathToOrder } from './path-to-order';
import { DEFAULT_PERIOD, PERIODS, dayCount, daysOf, periodOf, type Period } from './period';
import { VisitPlaces } from './visit-places';
import { VisitStory } from './visit-story';
import { isolate, useStatWords, type StatWords } from './words';

const noSubscribe = () => () => {};

/**
 * Store stats (BUSINESS_LOGIC §25, owner 2026-12-27): who came to the store, how far they got, and who left with
 * something in the cart. Every figure is the API's (`GET /shop/stats`); only a share of two of them is worked out here,
 * and it is always written beside the count it is of. The period lives in the address, so a refresh or Back keeps it.
 */
export function StoreStats() {
  const words = useStatWords();
  const { t } = words;
  const { formatDate } = useDateFormat();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const chosen: DayRange = { from: searchParams.get('from') ?? '', to: searchParams.get('to') ?? '' };
  const period = periodOf(searchParams.get('period'), chosen);
  const today = businessToday();
  const days = daysOf(period, today, chosen);

  const query = useQuery({
    queryKey: [STATS_KEY, days.from, days.to],
    queryFn: () => api.get('/shop/stats', { params: days }).then((r) => r.data.data as ShopStats),
    // Another period keeps the last one's figures, dimmed, until its own arrive.
    placeholderData: keepPreviousData,
    // The store is open while this is read: every visit to the page asks again.
    staleTime: 0,
  });
  const stats = query.data;
  const visited = Boolean(stats && stats.now.visits > 0);
  const list = useServerList<ShopStatsVisit>({
    queryKey: STATS_KEY,
    path: '/shop/stats/left',
    filters: { stopped: { param: 'stopped', toApi: (v) => (leftStep(v) ? v : null) } },
    defaults: { stopped: 'all' },
    fixed: { from: days.from, to: days.to },
    enabled: visited,
  });

  const [opened, setOpened] = useState<ShopStatsVisit | null>(null);
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  const go = (next: Period, range?: DayRange) => {
    const q = new URLSearchParams(searchParams.toString());
    // The page of a list of other days is not a page of these.
    for (const name of ['period', 'from', 'to', 'page']) q.delete(name);
    if (next !== DEFAULT_PERIOD) q.set('period', next);
    if (next === 'custom') {
      // Chosen dates start from the days on screen, ready to change.
      const { from, to } = range ?? days;
      if (from) q.set('from', from);
      if (to) q.set('to', to);
    }
    const qs = q.toString();
    window.history.pushState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };
  const seeLeft = (step: ShopLeftStep) => {
    list.set('stopped', step);
    const heading = document.getElementById(LEFT_ID);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    heading?.closest('section')?.scrollIntoView?.({ block: 'start', behavior: still ? 'instant' : 'smooth' });
    heading?.focus({ preventScroll: true });
  };

  const range = days.from === days.to ? formatDate(days.from) : `${formatDate(days.from)} – ${formatDate(days.to)}`;
  const reloading = query.isFetching && query.isPlaceholderData;
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PhoneCluster className="space-y-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{t('title')}</h1>
            <p data-testid="store-stats-range" className="mt-1 text-sm text-muted-foreground">
              {range}
            </p>
          </div>
          <div className={cn('flex flex-col gap-2 sm:items-end', period === 'custom' && 'max-md:w-full')}>
            <Select
              kind="date"
              title={t('period')}
              placeholder={t('period')}
              searchable={false}
              className="w-full sm:w-52"
              value={period}
              onChange={(v) => v !== period && go(v as Period)}
              options={PERIODS.map((p) => ({ value: p, label: t(`periods.${p}`) }))}
            />
            {period === 'custom' && (
              <DateRangeFilter
                fieldsOnly
                idPrefix="store-stats"
                value={days}
                busy={reloading}
                onChange={(next) => (next.from || next.to ? go('custom', next) : go(DEFAULT_PERIOD))}
              />
            )}
          </div>
        </div>
        {query.isLoading && <LoadingStatus />}
        {stats ? (
          <div aria-busy={reloading || undefined} className={cn('transition-opacity', reloading && 'opacity-60')}>
            <Figures stats={stats} words={words} />
          </div>
        ) : (
          !query.isError && <FiguresSkeleton />
        )}
      </PhoneCluster>
      <PhoneSheet className="space-y-5">
        {stats && <Notes stats={stats} words={words} today={today} />}
        {query.isError && !stats ? (
          <LoadError onRetry={() => void query.refetch()} />
        ) : !stats ? (
          <StatsSkeleton />
        ) : !visited ? (
          <div className="rounded-[10px] border border-border bg-card">
            {stats.countingSince ? (
              <EmptyState
                icon={Eye}
                title={t('empty.title')}
                description={t('empty.hint')}
                action={period === 'month' ? undefined : { label: t('empty.action'), onClick: () => go('month') }}
              />
            ) : (
              <EmptyState icon={Eye} title={t('never.title')} description={t('never.hint')} />
            )}
          </div>
        ) : (
          <div aria-busy={reloading || undefined} className={cn('space-y-5 transition-opacity', reloading && 'opacity-60')}>
            <PathToOrder stats={stats} words={words} onSeeLeft={seeLeft} />
            <LeftWithoutOrdering left={stats.left} list={list} words={words} onOpen={setOpened} />
            <VisitPlaces stats={stats} words={words} />
            <Breakdowns stats={stats} words={words} />
          </div>
        )}
        <OwnVisits words={words} />
      </PhoneSheet>
      {opened && hydrated && <VisitStory key={opened.id} visit={opened} words={words} onClose={() => setOpened(null)} />}
    </div>
  );
}

/** What the figures are measured against, and why two of them may not agree. */
function Notes({ stats, words, today }: { stats: ShopStats; words: StatWords; today: string }) {
  const { t } = words;
  const { formatDate } = useDateFormat();
  const { now } = stats;
  const lines = [
    t(stats.to >= today ? 'againstSoFar' : 'against', { count: dayCount(stats) }),
    now.orders !== now.visitsOrdered && t('ordersDiffer', { orders: now.orders, ordered: now.visitsOrdered }),
    stats.detailsFrom && t('detailsFrom', { day: isolate(formatDate(stats.detailsFrom)) }),
  ].filter(Boolean);
  return (
    <div data-testid="store-stats-notes" className="space-y-1 text-xs leading-5 text-muted-foreground">
      {lines.map((line) => (
        <p key={line as string}>{line}</p>
      ))}
    </div>
  );
}

function Breakdowns({ stats, words }: { stats: ShopStats; words: StatWords }) {
  const { t, count, share } = words;
  const of = (part: number, whole: number) => <CountShare count={count(part)} share={share(part, whole)} />;
  const visits = stats.now.visits;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Block id="store-products" title={t('products.title')} hint={t('products.hint')}>
        <RankTable
          testId="stats-products"
          label={t('products.title')}
          nameHeader={t('products.product')}
          icon={Package}
          empty={t('products.none')}
          rows={stats.products}
          rowKey={(r) => r.product.id}
          name={(r) => <LatinText>{words.product(r.product)}</LatinText>}
          weight={(r) => r.seen}
          columns={[
            { key: 'seen', header: t('products.seen'), cell: (r) => <CountShare count={count(r.seen)} share="" /> },
            { key: 'added', header: t('products.added'), cell: (r) => of(r.added, r.seen) },
            { key: 'ordered', header: t('products.ordered'), cell: (r) => of(r.ordered, r.seen) },
          ]}
        />
      </Block>
      <Block id="store-pages" title={t('pages.title')} hint={t('pages.hint')}>
        <RankTable
          testId="stats-pages"
          label={t('pages.title')}
          nameHeader={t('pages.page')}
          icon={Eye}
          empty={t('pages.none')}
          rows={stats.pages}
          rowKey={(r) => `${r.page} ${r.category?.slug ?? r.guide ?? ''}`}
          name={(r) => words.page(r.page, r)}
          weight={(r) => r.visits}
          columns={[
            { key: 'visits', header: t('pages.visits'), cell: (r) => <CountShare count={count(r.visits)} share="" /> },
            { key: 'visitors', header: t('pages.visitors'), cell: (r) => count(r.visitors) },
            { key: 'time', header: t('pages.time'), cell: (r) => (r.averageMs === null ? '—' : words.time(r.averageMs)) },
            { key: 'left', header: t('pages.left'), cell: (r) => count(r.left) },
          ]}
        />
      </Block>
      <Block id="store-stops" title={t('stops.title')}>
        <div className="space-y-6">
          {[
            { kind: 'fields' as const, rows: stats.fields.map((f) => ({ key: f.field as string, name: words.field(f.field), times: f.times, visits: f.visits })) },
            { kind: 'refusals' as const, rows: stats.refusals.map((r) => ({ key: r.code as string, name: words.refusal(r.code), times: r.times, visits: r.visits })) },
          ].map(({ kind, rows }) => (
            <div key={kind}>
              <h3 className="mb-3 text-sm font-bold text-card-foreground">{t(`stops.${kind}`)}</h3>
              <RankTable
                testId={`stats-${kind}`}
                label={t(`stops.${kind}`)}
                nameHeader={t(kind === 'fields' ? 'stops.field' : 'stops.refusal')}
                icon={ShieldCheck}
                empty={t(kind === 'fields' ? 'stops.fieldsNone' : 'stops.refusalsNone')}
                rows={rows}
                rowKey={(r) => r.key}
                name={(r) => r.name}
                weight={(r) => r.times}
                columns={[
                  { key: 'times', header: t('stops.times'), cell: (r) => <CountShare count={count(r.times)} share="" /> },
                  { key: 'visits', header: t('stops.visits'), cell: (r) => count(r.visits) },
                ]}
              />
            </div>
          ))}
        </div>
      </Block>
      <Block id="store-searches" title={t('searches.title')} hint={t('searches.hint')}>
        <RankTable
          testId="stats-searches"
          label={t('searches.title')}
          nameHeader={t('searches.words')}
          icon={Search}
          empty={t('searches.none')}
          rows={stats.searches}
          rowKey={(r) => r.words}
          name={(r) => <LatinText>{r.words}</LatinText>}
          weight={(r) => r.times}
          columns={[
            { key: 'times', header: t('searches.times'), cell: (r) => <CountShare count={count(r.times)} share="" /> },
            {
              key: 'found',
              header: t('searches.found'),
              cell: (r) => (r.found === 0 ? <span className="font-semibold text-warning">{t('searches.nothing')}</span> : count(r.found)),
            },
          ]}
        />
      </Block>
      <Block id="store-sources" title={t('sources.title')} hint={t('sources.hint')}>
        <RankTable
          testId="stats-sources"
          label={t('sources.title')}
          nameHeader={t('sources.source')}
          icon={Globe}
          empty={t('sources.none')}
          rows={stats.sources}
          rowKey={(r) => r.source ?? ''}
          name={(r) => <LatinText>{words.source(r.source)}</LatinText>}
          weight={(r) => r.visits}
          columns={[
            { key: 'visits', header: t('sources.visits'), cell: (r) => of(r.visits, visits) },
            { key: 'ordered', header: t('sources.ordered'), cell: (r) => of(r.ordered, r.visits) },
          ]}
        />
        <h3 className="mb-3 mt-6 text-sm font-bold text-card-foreground">{t('sources.campaigns')}</h3>
        {stats.campaigns.length === 0 ? (
          <p className="break-words text-sm text-muted-foreground">
            {t.rich('sources.campaignsNone', { link: (text) => <span dir="ltr" className="break-all font-mono text-xs">{text}</span> })}
          </p>
        ) : (
          <RankTable
            testId="stats-campaigns"
            label={t('sources.campaigns')}
            nameHeader={t('sources.campaign')}
            icon={Globe}
            empty=""
            rows={stats.campaigns}
            rowKey={(r) => JSON.stringify([r.source, r.medium, r.campaign])}
            name={(r) => (
              <>
                <LatinText>{r.campaign}</LatinText>
                <span className="block text-xs font-normal text-muted-foreground">
                  <LatinText>{[words.source(r.source), r.medium].filter(Boolean).join(', ')}</LatinText>
                </span>
              </>
            )}
            weight={(r) => r.visits}
            columns={[
              { key: 'visits', header: t('sources.visits'), cell: (r) => <CountShare count={count(r.visits)} share="" /> },
              { key: 'ordered', header: t('sources.ordered'), cell: (r) => of(r.ordered, r.visits) },
            ]}
          />
        )}
      </Block>
      <Block id="store-buttons" title={t('buttons.title')}>
        <RankTable
          testId="stats-buttons"
          label={t('buttons.title')}
          nameHeader={t('buttons.button')}
          icon={HandTap}
          empty={t('buttons.none')}
          rows={stats.buttons}
          rowKey={(r) => r.button}
          name={(r) => words.button(r.button)}
          weight={(r) => r.presses}
          columns={[
            { key: 'presses', header: t('buttons.presses'), cell: (r) => <CountShare count={count(r.presses)} share="" /> },
            { key: 'visitors', header: t('buttons.visitors'), cell: (r) => count(r.visitors) },
          ]}
        />
      </Block>
      <HoursChart hours={stats.hours} words={words} />
      <Block id="store-devices" title={t('devices.title')}>
        <div className="grid gap-x-6 gap-y-6 sm:grid-cols-2">
          <Split title={t('devices.device')} words={words} visits={visits} rows={stats.devices.map((d) => ({ name: t(`device.${d.device}`), visits: d.visits }))} />
          <Split title={t('devices.language')} words={words} visits={visits} rows={stats.languages.map((l) => ({ name: t(`languages.${l.language}`), visits: l.visits }))} />
          <Split title={t('devices.browser')} words={words} visits={visits} rows={stats.browsers.map((b) => ({ name: b.browser, visits: b.visits }))} />
          <Split title={t('devices.theme')} words={words} visits={visits} rows={stats.themes.map((x) => ({ name: t(`themes.${x.theme}`), visits: x.visits }))} />
        </div>
      </Block>
    </div>
  );
}

/** The visits of one kind of thing, split: phone or computer, one language or the other. */
function Split({ title, rows, visits, words }: { title: string; rows: { name: string; visits: number }[]; visits: number; words: StatWords }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h3 className="text-sm font-bold text-card-foreground">{title}</h3>
      <ul className="mt-2 space-y-2.5">
        {rows.map((r) => (
          <li key={r.name}>
            <span className="flex items-baseline justify-between gap-3 text-sm text-card-foreground">
              <LatinText truncate>{r.name}</LatinText>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{words.count(r.visits)}</span>{' '}
                <span className="text-xs text-muted-foreground">{words.share(r.visits, visits)}</span>
              </span>
            </span>
            <Bar quiet part={r.visits} whole={visits} className="mt-1" />
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatsSkeleton() {
  return (
    <div data-testid="store-stats-skeleton" className="space-y-5">
      <BlockSkeleton rows={6} />
      <BlockSkeleton rows={5} />
      <BlockSkeleton rows={5} />
      <div className="grid gap-5 lg:grid-cols-2">
        <BlockSkeleton />
        <BlockSkeleton />
      </div>
    </div>
  );
}
