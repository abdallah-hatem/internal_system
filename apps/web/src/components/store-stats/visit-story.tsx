'use client';

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from '@/components/ui/dialog';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  Check,
  CreditCard,
  FileText,
  HandTap,
  MinusCircle,
  PackageCheck,
  Plus,
  Search,
  Send,
  ShoppingCart,
  type IconComponent,
} from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { localName } from '@/lib/localized-name';
import { cn } from '@/lib/utils';
import type { ShopStatsVisit, ShopStatsVisitStory } from '@/shared-contract/shop-stats';
import { STATS_KEY } from './keys';
import { isolate, type StatWords } from './words';

type Event = ShopStatsVisitStory['events'][number];
export interface StoryStep {
  event: Event;
  /** How long they looked at the page this step opened. */
  lookedMs: number;
}

/**
 * The steps as a person reads them: the time a page was looked at is said on the line that opened it, not on one of
 * its own. A time whose page was never counted keeps its line, so nothing is left out.
 */
export function storySteps(events: readonly Event[]): StoryStep[] {
  const steps: StoryStep[] = [];
  for (const event of events) {
    if (event.name === 'look') {
      const opened = steps.findLast((s) => s.event.name === 'page');
      if (opened && opened.event.page === event.page && opened.event.product?.id === event.product?.id) {
        opened.lookedMs += event.ms ?? 0;
        continue;
      }
      steps.push({ event: { ...event, name: 'page' }, lookedMs: event.ms ?? 0 });
      continue;
    }
    steps.push({ event, lookedMs: 0 });
  }
  return steps;
}

const MARK: Record<Exclude<Event['name'], 'look'>, { icon: IconComponent; tone?: string }> = {
  page: { icon: FileText },
  button: { icon: HandTap },
  add: { icon: Plus },
  quantity: { icon: ShoppingCart },
  remove: { icon: MinusCircle },
  search: { icon: Search },
  sort: { icon: ArrowUpDown },
  checkout: { icon: CreditCard },
  details: { icon: Check },
  wrong: { icon: AlertTriangle, tone: 'bg-warning/12 text-warning' },
  refused: { icon: Ban, tone: 'bg-destructive/12 text-destructive' },
  transfer: { icon: Send, tone: 'bg-success/12 text-success' },
  order: { icon: PackageCheck, tone: 'bg-success/12 text-success' },
};

/** One visit, from its first page to its last touch. */
export function VisitStory({ visit, words, onClose }: { visit: ShopStatsVisit; words: StatWords; onClose: () => void }) {
  const { t } = words;
  const codeLabel = useCodeLabel();
  const { formatDate, formatTime } = useDateFormat();
  const query = useQuery({
    queryKey: [STATS_KEY, 'visit', visit.id],
    queryFn: () => api.get(`/shop/stats/visits/${visit.id}`).then((r) => r.data.data as ShopStatsVisitStory),
  });
  const story = query.data;
  // What the list knows is shown at once; the steps come after it.
  const v = story ?? visit;
  const method = (code: string | null) => (code ? codeLabel('shopPaymentMethod', code) : '');

  const say = (e: Event): string => {
    const product = isolate(words.product(e.product));
    const n = e.count ?? 0;
    switch (e.name) {
      case 'page':
      case 'look':
        // A product and a category by their own names; any other page by what it is called.
        if (e.product) return t('story.page', { page: product });
        if (e.category) return t('story.page', { page: isolate(localName(e.category, words.locale) || words.page('/c')) });
        return t('story.plain', { page: words.page(e.page ?? 'other', { guide: e.page === '/guide' ? e.target : null }) });
      case 'button':
        return t('story.button', { button: words.button(e.target ?? '') });
      case 'add':
        return t('story.add', { product, count: n });
      case 'quantity':
        return t('story.quantity', { product, count: words.count(n) });
      case 'remove':
        return t('story.remove', { product });
      case 'search':
        return t('story.search', { words: isolate(e.words ?? ''), count: n });
      case 'sort':
        return t('story.sort', { sort: words.sort(e.target ?? '') });
      case 'checkout':
        return t('story.checkout', { count: n, amount: words.money(e.valueEgp ?? '0') });
      case 'details':
        return t('story.details');
      case 'wrong':
        return t('story.wrong', { fields: words.fields((e.target ?? '').split(',').filter(Boolean)) });
      case 'refused':
        return t('story.refused', { reason: words.refusal(e.target ?? 'OTHER') });
      case 'transfer':
        return t('story.transfer');
      case 'order':
        return t('story.order', { amount: words.money(e.valueEgp ?? '0'), method: method(e.target) });
    }
  };

  const facts: { label: string; value: ReactNode }[] = [
    { label: t('story.result'), value: t(`step.${v.step}`) },
    { label: t('story.place'), value: <LatinText>{words.place(v)}</LatinText> },
    { label: t('story.came'), value: <LatinText>{words.source(v.source)}</LatinText> },
    ...(v.campaign ? [{ label: t('story.campaign'), value: <LatinText>{v.campaign}</LatinText> }] : []),
    { label: t('story.device'), value: words.pair(t(`device.${v.device}`), v.browser) },
    { label: t('story.language'), value: t(`languages.${v.language}`) },
  ];
  const steps = story ? storySteps(story.events) : [];

  return (
    <Dialog
      size="lg"
      title={t('story.title', { when: isolate(formatDate(v.startedAt, { includeTime: true })) })}
      subtitle={t('story.lasted', { time: words.time(Date.parse(v.lastAt) - Date.parse(v.startedAt)) })}
      onClose={onClose}
      data-testid="visit-story"
    >
      <div className="space-y-5 pb-2">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="break-words text-sm font-semibold text-foreground">{f.value}</dd>
            </div>
          ))}
        </dl>

        {v.lastStop && (
          <p className="flex items-start gap-2 rounded-lg bg-warning/12 px-3 py-2.5 text-sm font-medium text-warning">
            <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
            <span>{words.stop(v.lastStop)}</span>
          </p>
        )}

        {v.cart.length > 0 && (
          <section aria-label={t('story.cart')}>
            <h3 className="text-sm font-bold text-foreground">{t('story.cart')}</h3>
            <ul className="mt-1.5 divide-y divide-border rounded-lg border border-border text-sm">
              {v.cart.map((line) => (
                <li key={line.product.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="shrink-0 tabular-nums text-muted-foreground">{words.count(line.qty)} ×</span>
                    <LatinText wrap>{words.product(line.product)}</LatinText>
                  </span>
                  {line.priceEgp !== null && <Money value={Number(line.priceEgp) * line.qty} className="shrink-0 tabular-nums" />}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label={t('story.steps')}>
          <h3 className="text-sm font-bold text-foreground">{t('story.steps')}</h3>
          {query.isError ? (
            <div className="mt-2">
              <LoadError onRetry={() => void query.refetch()} />
            </div>
          ) : !story ? (
            <SkeletonGroup testId="visit-story-skeleton" className="mt-3 space-y-4">
              {repeat(6, (i) => (
                <SkeletonText key={i} className="w-3/4" />
              ))}
            </SkeletonGroup>
          ) : steps.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t('story.noSteps')}</p>
          ) : (
            <ol className="mt-3">
              {steps.map(({ event, lookedMs }, i) => {
                const { icon: Icon, tone } = MARK[event.name === 'look' ? 'page' : event.name];
                return (
                  <li key={i} data-testid="story-step" data-name={event.name} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < steps.length - 1 && <span aria-hidden="true" className="absolute bottom-0 start-[13px] top-7 w-0.5 bg-border" />}
                    <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-full', tone ?? 'bg-muted text-muted-foreground')}>
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 pt-1 text-sm leading-5 text-foreground">
                      <span className="block break-words">{say(event)}</span>
                      {lookedMs > 0 && <span className="block text-xs text-muted-foreground">{t('story.looked', { time: words.time(lookedMs) })}</span>}
                    </span>
                    <time dateTime={event.at} className="shrink-0 pt-1 text-xs leading-5 tabular-nums text-muted-foreground">
                      {formatTime(event.at)}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </Dialog>
  );
}
