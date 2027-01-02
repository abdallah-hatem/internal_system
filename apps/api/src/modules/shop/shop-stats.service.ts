import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { notFound } from '../../common/api-error';
import {
  assertDayRange,
  BUSINESS_TIMEZONE,
  businessToday,
  endOfBusinessDay,
  nextDay,
  startOfBusinessDay,
} from '../../common/dates';
import { filterOf, pageOf } from '../../common/list-query';
import { daysInPeriod } from '../../common/period-buckets';
import { isUuid } from '../../common/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import {
  SHOP_LEFT_STEPS,
  SHOP_VISIT_EVENT_CAP,
  SHOP_VISIT_EVENT_DAYS,
  SHOP_VISIT_IDLE_MINUTES,
  SHOP_VISIT_STEPS,
  type ShopDevice,
  type ShopLeftStep,
  type ShopStatButton,
  type ShopStatField,
  type ShopStatPage,
  type ShopStatRefusal,
  type ShopStats,
  type ShopStatsLeftMeta,
  type ShopStatsProductName,
  type ShopStatsStop,
  type ShopStatsTotals,
  type ShopStatsVisit,
  type ShopStatsVisitStory,
  type ShopVisitEventName,
} from '../../shared-contract/shop-stats';
import { storeSales } from './shop-sales';
import type { VisitLine } from './shop-visits.service';

const DAY = 86_400_000;
/** The most lines any one table answers: past it is noise, not a shop. */
const MOST = 200;

interface Span {
  from: Date;
  until: Date;
}
type Names = Map<string, ShopStatsProductName>;

/** The place of a step in SHOP_VISIT_STEPS, as it is stored. */
const placeOf = (step: ShopLeftStep) => SHOP_VISIT_STEPS.indexOf(step);

/** `part` for every hundred of `whole`, to one place; null when there is no whole to be a part of. */
export function perHundred(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

/**
 * What the office reads of the store's visits (BUSINESS_LOGIC §25). A visit belongs to the Cairo day it began on, with
 * everything done in it: one that goes past midnight is not two, and the parts always add up to the same visits.
 */
@Injectable()
export class ShopStatsService {
  constructor(private prisma: PrismaService) {}

  /** GET /shop/stats */
  async stats(
    query: Record<string, unknown>,
    now = new Date(),
  ): Promise<ShopStats> {
    const { from, to, span } = this.period(query, now);
    const earlier = this.earlier(from, to, span, now);
    const oldestEvent = businessToday(
      new Date(now.getTime() - SHOP_VISIT_EVENT_DAYS * DAY),
    );
    const [first, totals, before, steps, left, pages, products, buttons] =
      await Promise.all([
        this.prisma.shopVisit.findFirst({
          orderBy: { startedAt: 'asc' },
          select: { startedAt: true },
        }),
        this.totals(span),
        this.totals(earlier),
        this.steps(span, now),
        this.leftSummary(span, now),
        this.pages(span),
        this.products(span),
        this.buttons(span),
      ]);
    const [kinds, sources, countries, cities, campaigns, searches, stops] =
      await Promise.all([
        this.kinds(span),
        this.sources(span),
        this.countries(span),
        this.cities(span),
        this.campaigns(span),
        this.searches(span),
        this.stops(span),
      ]);
    const kind = <K extends string>(name: string) =>
      kinds
        .filter((k) => k.kind === name)
        .map((k) => ({ key: k.key as K, visits: k.visits, ordered: k.ordered }))
        .sort((a, b) => b.visits - a.visits || a.key.localeCompare(b.key));
    const hours = new Map(kind('hour').map((h) => [Number(h.key), h.visits]));

    return {
      from,
      to,
      countingSince: first ? businessToday(first.startedAt) : null,
      detailsFrom: from <= oldestEvent ? nextDay(oldestEvent) : null,
      now: totals,
      before,
      beforeCounted:
        !!first &&
        businessToday(first.startedAt) <= businessToday(earlier.from),
      ...steps,
      left,
      pages,
      products,
      buttons,
      sources,
      countries,
      cities,
      campaigns,
      devices: kind<ShopDevice>('device').map(({ key, ...n }) => ({
        device: key,
        ...n,
      })),
      browsers: kind('browser').map(({ key, ...n }) => ({
        browser: key,
        ...n,
      })),
      languages: kind<'ar' | 'en'>('language').map(({ key, ...n }) => ({
        language: key,
        ...n,
      })),
      themes: kind<'dark' | 'light'>('theme').map(({ key, ...n }) => ({
        theme: key,
        ...n,
      })),
      hours: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        visits: hours.get(hour) ?? 0,
      })),
      searches,
      ...stops,
    };
  }

  /** GET /shop/stats/left: who put something in the cart or opened checkout, and went without ordering. */
  async left(
    query: Record<string, unknown>,
    now = new Date(),
  ): Promise<{ data: ShopStatsVisit[]; meta: ShopStatsLeftMeta }> {
    const { span } = this.period(query, now);
    const stopped = filterOf(query.stopped, 'stopped', SHOP_LEFT_STEPS);
    const paging = pageOf(query) ?? {
      page: 1,
      pageSize: 10,
      skip: 0,
      take: 10,
    };
    const gone = this.gone(span, now);
    const where: Prisma.ShopVisitWhereInput = stopped
      ? { AND: [gone, { step: placeOf(stopped) }] }
      : gone;
    const [byStep, rows] = await Promise.all([
      this.prisma.shopVisit.groupBy({
        by: ['step'],
        where: gone,
        _count: { _all: true },
      }),
      this.prisma.shopVisit.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    const at = (step: ShopLeftStep) =>
      byStep.find((s) => s.step === placeOf(step))?._count._all ?? 0;
    const counts = {
      all: byStep.reduce((n, s) => n + s._count._all, 0),
      cart: at('cart'),
      checkout: at('checkout'),
      details: at('details'),
    };
    const total = counts[stopped ?? 'all'];
    return {
      data: await this.present(rows),
      meta: {
        page: paging.page,
        pageSize: paging.pageSize,
        total,
        totalPages: Math.ceil(total / paging.pageSize),
        counts,
      },
    };
  }

  /** GET /shop/stats/visits/:id */
  async visit(id: string): Promise<ShopStatsVisitStory> {
    if (!isUuid(id)) throw notFound('shopVisit');
    const row = await this.prisma.shopVisit.findUnique({ where: { id } });
    if (!row) throw notFound('shopVisit');
    const events = await this.prisma.shopVisitEvent.findMany({
      where: { visitId: id },
      orderBy: [{ at: 'asc' }, { seq: 'asc' }, { id: 'asc' }],
      take: SHOP_VISIT_EVENT_CAP + 100,
    });
    const slugs = [...new Set(events.flatMap((e) => e.category ?? []))];
    const [[visit], names, categories] = await Promise.all([
      this.present([row]),
      this.names(events.flatMap((e) => e.productId ?? [])),
      this.categoryNames(slugs),
    ]);
    return {
      ...visit,
      events: events.map((e) => ({
        at: e.at.toISOString(),
        name: e.name as ShopVisitEventName,
        page: e.page as ShopStatPage | null,
        product: e.productId ? named(names, e.productId) : null,
        category: e.category
          ? {
              name: categories.get(e.category)?.name ?? null,
              nameAr: categories.get(e.category)?.nameAr ?? null,
            }
          : null,
        target: e.target,
        words: e.words,
        count: e.count,
        ms: e.ms,
        valueEgp: e.value?.toFixed(2) ?? null,
      })),
    };
  }

  // ─── The period ──────────────────────────────────────────────────────────

  /** `from` and `to` as Cairo days, both included. Neither: today. One alone: that day. */
  private period(query: Record<string, unknown>, now: Date) {
    const day = (v: unknown) =>
      v === undefined || v === null || v === ''
        ? undefined
        : typeof v === 'string'
          ? v
          : JSON.stringify(v);
    const given = { from: day(query.from), to: day(query.to) };
    assertDayRange(given.from, given.to);
    const from = given.from ?? given.to ?? businessToday(now);
    const to = given.to ?? from;
    return {
      from,
      to,
      span: { from: startOfBusinessDay(from), until: endOfBusinessDay(to) },
    };
  }

  /** As many days just before. A period that is not over is compared with the earlier one up to the same hour. */
  private earlier(from: string, to: string, span: Span, now: Date): Span {
    const start = startOfBusinessDay(
      new Date(Date.parse(`${from}T00:00:00Z`) - daysInPeriod(from, to) * DAY)
        .toISOString()
        .slice(0, 10),
    );
    if (span.until <= now) return { from: start, until: span.from };
    const gone = Math.max(0, now.getTime() - span.from.getTime());
    return {
      from: start,
      until: new Date(Math.min(start.getTime() + gone, span.from.getTime())),
    };
  }

  /** Left with something in the cart or checkout open, no order, and long enough ago to have gone. */
  private gone(span: Span, now: Date): Prisma.ShopVisitWhereInput {
    return {
      startedAt: { gte: span.from, lt: span.until },
      step: { gte: placeOf('cart') },
      orders: 0,
      lastAt: { lt: idleSince(now) },
    };
  }

  // ─── The figures ─────────────────────────────────────────────────────────

  private async totals(span: Span): Promise<ShopStatsTotals> {
    const [[v], orders, sales] = await Promise.all([
      this.prisma.$queryRaw<
        { visits: number; visitors: number; ordered: number }[]
      >`
        SELECT count(*)::int AS visits, count(DISTINCT visitor_id)::int AS visitors,
               (count(*) FILTER (WHERE orders > 0))::int AS ordered
          FROM shop_visits
         WHERE started_at >= ${span.from} AND started_at < ${span.until}`,
      this.prisma.shopOrder.count({
        where: { createdAt: { gte: span.from, lt: span.until } },
      }),
      storeSales(this.prisma, span.from, span.until),
    ]);
    return {
      visitors: v.visitors,
      visits: v.visits,
      orders,
      visitsOrdered: v.ordered,
      ordersPer100Visits: perHundred(v.ordered, v.visits),
      salesEgp: sales.egp,
      salesCount: sales.count,
    };
  }

  private async steps(span: Span, now: Date) {
    const rows = await this.prisma.$queryRaw<
      { step: number; visits: number; here: number }[]
    >`
      SELECT step::int AS step, count(*)::int AS visits,
             (count(*) FILTER (WHERE last_at >= ${idleSince(now)}))::int AS here
        FROM shop_visits
       WHERE started_at >= ${span.from} AND started_at < ${span.until}
       GROUP BY step`;
    return {
      steps: SHOP_VISIT_STEPS.map((step, i) => ({
        step,
        reached: rows.reduce((n, r) => (r.step >= i ? n + r.visits : n), 0),
        left:
          step === 'ordered'
            ? 0
            : rows.reduce(
                (n, r) => (r.step === i ? n + r.visits - r.here : n),
                0,
              ),
      })),
      here: rows.reduce((n, r) => n + r.here, 0),
    };
  }

  private async leftSummary(span: Span, now: Date) {
    const { _count, _sum } = await this.prisma.shopVisit.aggregate({
      where: this.gone(span, now),
      _count: { _all: true },
      _sum: { cartValue: true },
    });
    return {
      visits: _count._all,
      cartsEgp: _sum.cartValue?.toFixed(2) ?? '0.00',
    };
  }

  private async pages(span: Span): Promise<ShopStats['pages']> {
    const rows = await this.prisma.$queryRaw<
      {
        page: ShopStatPage;
        category: string | null;
        guide: string | null;
        opened: number;
        visits: number;
        visitors: number;
        ms: number | null;
        left: number;
      }[]
    >`
      WITH seen AS (
        SELECT e.visit_id, v.visitor_id, e.name, e.page, e.category, e.ms,
               CASE WHEN e.page = '/guide' THEN e.target END AS guide,
               row_number() OVER (PARTITION BY e.visit_id, e.name ORDER BY e.at DESC, e.seq DESC) AS back
          FROM shop_visit_events e JOIN shop_visits v ON v.id = e.visit_id
         WHERE v.started_at >= ${span.from} AND v.started_at < ${span.until} AND e.name IN ('page', 'look')
      )
      SELECT page, category, guide,
             (count(*) FILTER (WHERE name = 'page'))::int AS opened,
             (count(DISTINCT visit_id) FILTER (WHERE name = 'page'))::int AS visits,
             (count(DISTINCT visitor_id) FILTER (WHERE name = 'page'))::int AS visitors,
             (sum(ms) FILTER (WHERE name = 'look')
               / NULLIF(count(DISTINCT visit_id) FILTER (WHERE name = 'look'), 0))::float8 AS ms,
             (count(*) FILTER (WHERE name = 'page' AND back = 1))::int AS left
        FROM seen
       GROUP BY page, category, guide
      HAVING count(*) FILTER (WHERE name = 'page') > 0
       ORDER BY visits DESC, opened DESC, page, category, guide
       LIMIT ${MOST}`;
    const names = await this.categoryNames(
      rows.flatMap((r) => r.category ?? []),
    );
    return rows.map(({ category, ms, ...r }) => ({
      ...r,
      category: category
        ? {
            slug: category,
            name: names.get(category)?.name ?? null,
            nameAr: names.get(category)?.nameAr ?? null,
          }
        : null,
      averageMs: ms === null ? null : Math.round(ms),
    }));
  }

  /**
   * By visits. Who added a product from a list, or ordered one still in the cart from another day, had seen it: so
   * added and ordered are always part of seen.
   */
  private async products(span: Span): Promise<ShopStats['products']> {
    const rows = await this.prisma.$queryRaw<
      { id: string; seen: number; added: number; ordered: number }[]
    >`
      WITH v AS (
        SELECT id FROM shop_visits WHERE started_at >= ${span.from} AND started_at < ${span.until}
      ), hits AS (
        SELECT e.visit_id, e.product_id, e.name
          FROM shop_visit_events e JOIN v ON v.id = e.visit_id
         WHERE e.product_id IS NOT NULL AND e.name IN ('page', 'add')
        UNION ALL
        SELECT e.visit_id, (line ->> 'productId')::uuid, e.name
          FROM shop_visit_events e JOIN v ON v.id = e.visit_id, jsonb_array_elements(e.lines) line
         WHERE e.name = 'order'
      )
      SELECT product_id AS id,
             count(DISTINCT visit_id)::int AS seen,
             (count(DISTINCT visit_id) FILTER (WHERE name = 'add'))::int AS added,
             (count(DISTINCT visit_id) FILTER (WHERE name = 'order'))::int AS ordered
        FROM hits
       GROUP BY product_id
       ORDER BY seen DESC, added DESC, ordered DESC, product_id
       LIMIT ${MOST}`;
    const names = await this.names(rows.map((r) => r.id));
    return rows.map(({ id, ...r }) => ({ product: named(names, id), ...r }));
  }

  private buttons(span: Span) {
    return this.prisma.$queryRaw<
      { button: ShopStatButton; presses: number; visitors: number }[]
    >`
      SELECT e.target AS button, count(*)::int AS presses, count(DISTINCT v.visitor_id)::int AS visitors
        FROM shop_visit_events e JOIN shop_visits v ON v.id = e.visit_id
       WHERE v.started_at >= ${span.from} AND v.started_at < ${span.until} AND e.name = 'button'
       GROUP BY e.target
       ORDER BY presses DESC, visitors DESC, button`;
  }

  /** Visits by each thing a visit is: one pass over the period's visits. */
  private kinds(span: Span) {
    return this.prisma.$queryRaw<
      { kind: string; key: string; visits: number; ordered: number }[]
    >`
      WITH v AS (
        SELECT device, browser, language, theme, orders,
               extract(hour FROM started_at AT TIME ZONE ${BUSINESS_TIMEZONE})::int::text AS hour
          FROM shop_visits WHERE started_at >= ${span.from} AND started_at < ${span.until}
      )
      SELECT k.kind, k.key, count(*)::int AS visits, (count(*) FILTER (WHERE v.orders > 0))::int AS ordered
        FROM v CROSS JOIN LATERAL (VALUES
          ('device', v.device), ('browser', v.browser), ('language', v.language), ('theme', v.theme), ('hour', v.hour)
        ) AS k(kind, key)
       GROUP BY k.kind, k.key`;
  }

  private sources(span: Span) {
    return this.prisma.$queryRaw<ShopStats['sources']>`
      SELECT COALESCE(utm_source, referrer) AS source, count(*)::int AS visits,
             (count(*) FILTER (WHERE orders > 0))::int AS ordered
        FROM shop_visits
       WHERE started_at >= ${span.from} AND started_at < ${span.until}
       GROUP BY 1
       ORDER BY visits DESC, ordered DESC, source
       LIMIT ${MOST}`;
  }

  private countries(span: Span) {
    return this.prisma.$queryRaw<ShopStats['countries']>`
      SELECT country, count(*)::int AS visits,
             (count(*) FILTER (WHERE step >= ${placeOf('cart')}))::int AS carts,
             (count(*) FILTER (WHERE orders > 0))::int AS ordered
        FROM shop_visits
       WHERE started_at >= ${span.from} AND started_at < ${span.until}
       GROUP BY country
       ORDER BY country IS NULL, visits DESC, ordered DESC, country
       LIMIT ${MOST}`;
  }

  private cities(span: Span) {
    return this.prisma.$queryRaw<ShopStats['cities']>`
      SELECT city, count(*)::int AS visits,
             (count(*) FILTER (WHERE step >= ${placeOf('cart')}))::int AS carts,
             (count(*) FILTER (WHERE orders > 0))::int AS ordered
        FROM shop_visits
       WHERE started_at >= ${span.from} AND started_at < ${span.until} AND country = 'EG'
       GROUP BY city
       ORDER BY city IS NULL, visits DESC, ordered DESC, city
       LIMIT ${MOST}`;
  }

  private campaigns(span: Span) {
    return this.prisma.$queryRaw<ShopStats['campaigns']>`
      SELECT COALESCE(utm_source, referrer) AS source, utm_medium AS medium, utm_campaign AS campaign,
             count(*)::int AS visits, (count(*) FILTER (WHERE orders > 0))::int AS ordered
        FROM shop_visits
       WHERE started_at >= ${span.from} AND started_at < ${span.until} AND utm_campaign IS NOT NULL
       GROUP BY 1, 2, 3
       ORDER BY visits DESC, ordered DESC, campaign, source, medium
       LIMIT ${MOST}`;
  }

  /** `found`: the results the last time it was searched for. Those that found nothing come first. */
  private searches(span: Span) {
    return this.prisma.$queryRaw<ShopStats['searches']>`
      SELECT words, times, visitors, found FROM (
        SELECT e.words, count(*)::int AS times, count(DISTINCT v.visitor_id)::int AS visitors,
               (array_agg(e.count ORDER BY e.at DESC, e.seq DESC))[1] AS found
          FROM shop_visit_events e JOIN shop_visits v ON v.id = e.visit_id
         WHERE v.started_at >= ${span.from} AND v.started_at < ${span.until} AND e.name = 'search'
         GROUP BY e.words
      ) s
       ORDER BY (found = 0) DESC, times DESC, visitors DESC, words
       LIMIT ${MOST}`;
  }

  /** What stood in the way at checkout: each field left wrong, and each refusal. */
  private async stops(
    span: Span,
  ): Promise<Pick<ShopStats, 'fields' | 'refusals'>> {
    const rows = await this.prisma.$queryRaw<
      { name: string; what: string; times: number; visits: number }[]
    >`
      SELECT e.name, what, count(*)::int AS times, count(DISTINCT e.visit_id)::int AS visits
        FROM shop_visit_events e JOIN shop_visits v ON v.id = e.visit_id,
             unnest(string_to_array(e.target, ',')) AS what
       WHERE v.started_at >= ${span.from} AND v.started_at < ${span.until} AND e.name IN ('wrong', 'refused')
       GROUP BY e.name, what
       ORDER BY visits DESC, times DESC, what`;
    const of = (name: string) => rows.filter((r) => r.name === name);
    return {
      fields: of('wrong').map(({ what, times, visits }) => ({
        field: what as ShopStatField,
        times,
        visits,
      })),
      refusals: of('refused').map(({ what, times, visits }) => ({
        code: what as ShopStatRefusal,
        times,
        visits,
      })),
    };
  }

  // ─── Visits as they are shown ────────────────────────────────────────────

  private async present(
    rows: Prisma.ShopVisitGetPayload<object>[],
  ): Promise<ShopStatsVisit[]> {
    const carts = rows.map((r) => r.cart as unknown as VisitLine[]);
    const [names, later] = await Promise.all([
      this.names(carts.flatMap((c) => c.map((l) => l.productId))),
      this.prisma.shopVisit.findMany({
        where: {
          visitorId: { in: rows.map((r) => r.visitorId) },
          orders: { gt: 0 },
        },
        select: { visitorId: true, startedAt: true },
      }),
    ]);
    return rows.map((r, i) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      lastAt: r.lastAt.toISOString(),
      language: r.language as 'ar' | 'en',
      theme: r.theme as 'dark' | 'light',
      device: r.device as ShopDevice,
      browser: r.browser,
      country: r.country,
      city: r.city,
      source: r.utmSource ?? r.referrer,
      campaign: r.utmCampaign,
      firstPage: r.firstPage as ShopStatPage | null,
      step: SHOP_VISIT_STEPS[r.step],
      cart: carts[i].map((l) => ({
        product: named(names, l.productId),
        qty: l.qty,
        priceEgp: l.priceEgp,
      })),
      cartEgp: r.cartValue.toFixed(2),
      lastStop: stopOf(r.lastStop),
      orders: r.orders,
      orderTotalEgp: r.orderTotal?.toFixed(2) ?? null,
      paymentMethod: r.paymentMethod,
      orderedLater: later.some(
        (l) => l.visitorId === r.visitorId && l.startedAt > r.startedAt,
      ),
    }));
  }

  private async names(ids: string[]): Promise<Names> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.product.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true, nameAr: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async categoryNames(slugs: string[]) {
    if (slugs.length === 0) return new Map<string, never>();
    const rows = await this.prisma.category.findMany({
      where: { slug: { in: [...new Set(slugs)] } },
      select: { slug: true, name: true, nameAr: true },
    });
    return new Map(rows.map((r) => [r.slug!, r]));
  }
}

const idleSince = (now: Date) =>
  new Date(now.getTime() - SHOP_VISIT_IDLE_MINUTES * 60_000);

/** A product deleted since is still one line of its own, with no name. */
const named = (names: Names, id: string): ShopStatsProductName =>
  names.get(id) ?? { id, name: null, nameAr: null };

function stopOf(stored: string | null): ShopStatsStop | null {
  if (!stored) return null;
  const [kind, what = ''] = stored.split(':');
  return kind === 'fields'
    ? { fields: what.split(',') as ShopStatField[] }
    : { refusal: what as ShopStatRefusal };
}
