import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { badRequest } from '../../common/api-error';
import { scaled } from '../../common/default-price';
import { isUuid } from '../../common/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import type { PublicShopOrder } from '../../shared-contract/shop';
import {
  SHOP_VISIT_EVENT_CAP,
  SHOP_VISIT_EVENT_DAYS,
  SHOP_VISIT_IDLE_MINUTES,
  SHOP_VISIT_LATE_HOURS,
  SHOP_VISIT_MAX_BYTES,
  SHOP_VISIT_MONTHS,
  shopVisitBatchSchema,
  shopStatGuide,
  shopVisitEventSchema,
  type ShopVisitEvent,
} from '../../shared-contract/shop-stats';
import { shopPrices } from './shop-catalogue.service';
import {
  appOf,
  browserOf,
  cleanHost,
  cleanSource,
  cleanTag,
  cleanWords,
  deviceOf,
  isRobot,
  NOWHERE,
  type VisitPlace,
} from './visit-words';
import { parseOrRefuse } from './zod-refusal';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface VisitLine {
  productId: string;
  qty: number;
  priceEgp: string | null;
}
type EventRow = Prisma.ShopVisitEventCreateManyInput;
type VisitRow = Pick<
  Prisma.ShopVisitUncheckedCreateInput,
  | 'id'
  | 'visitorId'
  | 'language'
  | 'theme'
  | 'device'
  | 'browser'
  | 'country'
  | 'city'
  | 'referrer'
  | 'utmSource'
  | 'utmMedium'
  | 'utmCampaign'
>;

/** What the lines come to at the shop's own prices. A product not for sale is worth nothing here. */
function worth(lines: VisitLine[]): string {
  const cents = lines.reduce(
    (sum, l) => sum + scaled(l.priceEgp ?? '0', 2) * BigInt(l.qty),
    0n,
  );
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}
const pieces = (lines: { qty: number }[]) =>
  lines.reduce((n, l) => n + l.qty, 0);

/**
 * Counts visits to the public store (BUSINESS_LOGIC §25, owner 2026-12-27).
 *
 * The page is never believed. What it sends is one of the contract's fixed lists or it is dropped; the few free texts
 * go through `visit-words.ts`; a cart is priced here; and an order is counted by the API that placed it, never because
 * a page says so.
 */
@Injectable()
export class ShopVisitsService {
  private readonly log = new Logger(ShopVisitsService.name);

  constructor(private prisma: PrismaService) {}

  /** POST /public/shop/visits. Answers how many events were new. */
  async receive(
    body: unknown,
    userAgent: string | undefined,
    place: VisitPlace = NOWHERE,
  ): Promise<{ counted: number }> {
    if (
      Buffer.byteLength(JSON.stringify(body) ?? '', 'utf8') >
      SHOP_VISIT_MAX_BYTES
    ) {
      throw badRequest(
        'VALIDATION_FAILED',
        `body: more than ${SHOP_VISIT_MAX_BYTES} bytes`,
        { fields: 'body' },
      );
    }
    const batch = parseOrRefuse(shopVisitBatchSchema, body);
    // Answered like anybody: a robot learns nothing from being refused.
    if (isRobot(userAgent)) return { counted: 0 };
    const events = batch.events.flatMap((raw) => {
      const read = shopVisitEventSchema.safeParse(raw);
      return read.success && read.data.ago <= SHOP_VISIT_LATE_HOURS * HOUR
        ? [read.data]
        : [];
    });
    const rows = await this.rowsOf(batch.visit, events);
    if (rows.length === 0) return { counted: 0 };

    const browser = browserOf(userAgent);
    const utmSource = cleanSource(batch.from?.source);
    const counted = await this.write(
      {
        id: batch.visit,
        visitorId: batch.visitor,
        language: batch.language,
        theme: batch.theme,
        device: deviceOf(userAgent, batch.touch),
        browser,
        ...place,
        referrer:
          cleanHost(batch.from?.host) ?? (utmSource ? null : appOf(browser)),
        utmSource,
        utmMedium: cleanTag(batch.from?.medium),
        utmCampaign: cleanTag(batch.from?.campaign),
      },
      rows,
    );
    return { counted };
  }

  /**
   * An order the API has just placed, in the visit the checkout named (§25). The visit is told it ordered, how much and
   * how it is paid; the order's id and number stay out of it, and the order is told nothing of the visit.
   *
   * It stands whether the visit has been heard of yet, or its half hour has passed. Never throws: an order that is
   * placed stays placed, whatever happens to its statistics.
   */
  async ordered(
    visitId: unknown,
    order: Pick<PublicShopOrder, 'paymentMethod' | 'totalEgp'> & {
      lines: Pick<
        PublicShopOrder['lines'][number],
        'productId' | 'qty' | 'unitPriceEgp'
      >[];
    },
    from: { language: string; userAgent: string | undefined },
  ): Promise<void> {
    if (!isUuid(visitId) || isRobot(from.userAgent)) return;
    const id = visitId.toLowerCase();
    const lines: VisitLine[] = order.lines.map((l) => ({
      productId: l.productId,
      qty: l.qty,
      priceEgp: l.unitPriceEgp,
    }));
    try {
      await this.write(
        {
          id,
          // Not known here: its own id stands in until the store's own call says who.
          visitorId: id,
          language: from.language === 'en' ? 'en' : 'ar',
          theme: 'dark',
          device: deviceOf(from.userAgent),
          browser: browserOf(from.userAgent),
        },
        [
          {
            id: randomUUID(),
            visitId: id,
            at: new Date(Date.now()),
            name: 'order',
            page: '/checkout',
            target: order.paymentMethod,
            count: pieces(lines),
            lines: lines as unknown as Prisma.InputJsonValue,
            value: order.totalEgp,
          },
        ],
      );
    } catch (err) {
      this.log.warn(`an order was not counted: ${(err as Error).message}`);
    }
  }

  /** What is too old to keep, taken out a few thousand rows at a time (§25). Running twice changes nothing more. */
  async forgetOld(now = new Date()): Promise<{
    events: number;
    visits: number;
  }> {
    const eventsBefore = new Date(now.getTime() - SHOP_VISIT_EVENT_DAYS * DAY);
    const visitsBefore = new Date(now);
    visitsBefore.setUTCMonth(visitsBefore.getUTCMonth() - SHOP_VISIT_MONTHS);
    const events = await inBatches(
      5000,
      (take) => this.prisma.$executeRaw`
        DELETE FROM shop_visit_events WHERE id IN (
          SELECT id FROM shop_visit_events WHERE at < ${eventsBefore} LIMIT ${take})`,
    );
    const visits = await inBatches(
      1000,
      (take) => this.prisma.$executeRaw`
        DELETE FROM shop_visits WHERE id IN (
          SELECT id FROM shop_visits WHERE started_at < ${visitsBefore} LIMIT ${take})`,
    );
    return { events, visits };
  }

  /** The events as rows, with only products and categories the shop knows and carts at the shop's own prices. */
  private async rowsOf(
    visitId: string,
    events: ShopVisitEvent[],
  ): Promise<EventRow[]> {
    const ids = new Set<string>();
    const inCarts = new Set<string>();
    const productSlugs = new Set<string>();
    const categorySlugs = new Set<string>();
    for (const e of events) {
      if ('product' in e) ids.add(e.product);
      if ('lines' in e) for (const l of e.lines) inCarts.add(l.product);
      if ('slug' in e && e.slug && e.page === '/p') productSlugs.add(e.slug);
      if ('slug' in e && e.slug && e.page === '/c') categorySlugs.add(e.slug);
    }
    const wanted = [...new Set([...ids, ...inCarts])];
    const [products, categories, prices] = await Promise.all([
      wanted.length || productSlugs.size
        ? this.prisma.product.findMany({
            where: {
              OR: [{ id: { in: wanted } }, { slug: { in: [...productSlugs] } }],
            },
            select: { id: true, slug: true },
          })
        : [],
      categorySlugs.size
        ? this.prisma.category.findMany({
            where: { slug: { in: [...categorySlugs] } },
            select: { slug: true },
          })
        : [],
      inCarts.size
        ? shopPrices(this.prisma, { id: { in: [...inCarts] } })
        : new Map<string, string>(),
    ]);
    const known = new Set(products.map((p) => p.id));
    const bySlug = new Map(products.map((p) => [p.slug, p.id]));
    const shown = new Set(categories.map((c) => c.slug));

    const now = Date.now();
    return events.flatMap((e, seq): EventRow[] => {
      const row: EventRow = {
        id: e.id,
        visitId,
        // How long ago, off our own clock. One said to be still to come has just happened.
        at: new Date(now - Math.max(0, Math.round(e.ago))),
        seq,
        name: e.name,
        page: e.page,
      };
      const cart = (lines: { product: string; qty: number }[]) => {
        const kept: VisitLine[] = lines
          .filter((l) => known.has(l.product))
          .map((l) => ({
            productId: l.product,
            qty: l.qty,
            priceEgp: prices.get(l.product) ?? null,
          }));
        return {
          lines: kept as unknown as Prisma.InputJsonValue,
          value: worth(kept),
        };
      };
      switch (e.name) {
        case 'page':
        case 'look': {
          // A guide that is not one of ours is a page that is not there.
          const guide = e.page === '/guide' ? shopStatGuide(e.slug) : undefined;
          const place = {
            page: e.page === '/guide' && !guide ? '/not-found' : e.page,
            target: guide?.slug,
            productId: e.page === '/p' ? bySlug.get(e.slug ?? '') : undefined,
            category:
              e.page === '/c' && e.slug && shown.has(e.slug)
                ? e.slug
                : undefined,
          };
          return e.name === 'page'
            ? [{ ...row, ...place }]
            : [
                {
                  ...row,
                  ...place,
                  ms: Math.round(
                    Math.min(e.ms, SHOP_VISIT_IDLE_MINUTES * 60_000),
                  ),
                },
              ];
        }
        case 'add':
        case 'quantity':
        case 'remove':
          if (!known.has(e.product)) return [];
          return [
            { ...row, productId: e.product, count: e.qty, ...cart(e.lines) },
          ];
        case 'checkout':
          return [{ ...row, count: pieces(e.lines), ...cart(e.lines) }];
        case 'search': {
          const words = cleanWords(e.words);
          return words ? [{ ...row, words, count: e.results }] : [];
        }
        case 'button':
          return [{ ...row, target: e.button }];
        case 'sort':
          return [{ ...row, target: e.sort }];
        case 'wrong':
          return [{ ...row, target: [...new Set(e.fields)].join(',') }];
        case 'refused':
          return [{ ...row, target: e.code }];
        default:
          return [row];
      }
    });
  }

  /**
   * Adds events to a visit and works the visit out again from all it holds, so it says the same whatever order they
   * came in and however often they were sent. The visit's row is locked first: two tabs send at once.
   */
  private async write(visit: VisitRow, rows: EventRow[]): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO shop_visits (id, visitor_id, started_at, last_at, language, theme, device, browser,
                                 country, city, referrer, utm_source, utm_medium, utm_campaign)
        VALUES (${visit.id}::uuid, ${visit.visitorId}::uuid, now(), now(), ${visit.language}, ${visit.theme},
                ${visit.device}, ${visit.browser}, ${visit.country ?? null}, ${visit.city ?? null}, ${visit.referrer ?? null}, ${visit.utmSource ?? null},
                ${visit.utmMedium ?? null}, ${visit.utmCampaign ?? null})
        ON CONFLICT (id) DO UPDATE SET last_at = shop_visits.last_at`;
      if (visit.visitorId !== visit.id) {
        // The store's own word, over what an order had to make do with. Where they came from is what they said first.
        await tx.$executeRaw`
          UPDATE shop_visits v SET
            visitor_id = CASE WHEN v.visitor_id = v.id THEN ${visit.visitorId}::uuid ELSE v.visitor_id END,
            language = ${visit.language}, theme = ${visit.theme}, device = ${visit.device}, browser = ${visit.browser},
            country = CASE WHEN v.country IS NULL THEN ${visit.country ?? null} ELSE v.country END,
            city = CASE WHEN v.country IS NULL THEN ${visit.city ?? null} ELSE v.city END,
            referrer = CASE WHEN said.already THEN v.referrer ELSE ${visit.referrer ?? null} END,
            utm_source = CASE WHEN said.already THEN v.utm_source ELSE ${visit.utmSource ?? null} END,
            utm_medium = CASE WHEN said.already THEN v.utm_medium ELSE ${visit.utmMedium ?? null} END,
            utm_campaign = CASE WHEN said.already THEN v.utm_campaign ELSE ${visit.utmCampaign ?? null} END
          FROM (
            SELECT COALESCE(referrer, utm_source, utm_medium, utm_campaign) IS NOT NULL AS already
              FROM shop_visits WHERE id = ${visit.id}::uuid
          ) said
          WHERE v.id = ${visit.id}::uuid`;
      }
      const have = await tx.shopVisitEvent.count({
        where: { visitId: visit.id },
      });
      // An order is never what a full visit leaves out.
      const room =
        rows[0].name === 'order' ? 1 : Math.max(0, SHOP_VISIT_EVENT_CAP - have);
      const { count } = await tx.shopVisitEvent.createMany({
        data: rows.slice(0, room),
        skipDuplicates: true,
      });
      if (have + count === 0) {
        // All of them another visit's already: this one is no visit.
        await tx.shopVisit.delete({ where: { id: visit.id } });
      } else if (count > 0) {
        await this.workOut(tx, visit.id);
      }
      return count;
    });
  }

  private workOut(tx: Prisma.TransactionClient, id: string) {
    return tx.$executeRaw`
      UPDATE shop_visits v SET
        started_at = s.started_at, last_at = s.last_at, first_page = s.first_page, step = s.step,
        orders = s.orders, order_total = s.order_total, payment_method = s.paid_by::"ShopPaymentMethod",
        cart = COALESCE(s.cart -> 'lines', '[]'::jsonb), cart_value = COALESCE((s.cart ->> 'value')::numeric, 0),
        last_stop = s.last_stop
      FROM (
        SELECT min(at) AS started_at, max(at) AS last_at,
          (array_agg(page ORDER BY at, seq) FILTER (WHERE name = 'page'))[1] AS first_page,
          max(CASE name
            WHEN 'order' THEN 5
            WHEN 'details' THEN 4
            WHEN 'checkout' THEN 3
            WHEN 'add' THEN 2
            WHEN 'page' THEN (product_id IS NOT NULL)::int
            ELSE 0 END) AS step,
          (count(*) FILTER (WHERE name = 'order'))::int AS orders,
          sum(value) FILTER (WHERE name = 'order') AS order_total,
          (array_agg(target ORDER BY at DESC, seq DESC) FILTER (WHERE name = 'order'))[1] AS paid_by,
          (array_agg(jsonb_build_object('lines', lines, 'value', value) ORDER BY at DESC, seq DESC)
            FILTER (WHERE lines IS NOT NULL AND name <> 'order'))[1] AS cart,
          (array_agg(CASE name WHEN 'wrong' THEN 'fields:' ELSE 'refusal:' END || target ORDER BY at DESC, seq DESC)
            FILTER (WHERE name IN ('wrong', 'refused')))[1] AS last_stop
        FROM shop_visit_events WHERE visit_id = ${id}::uuid
      ) s
      WHERE v.id = ${id}::uuid`;
  }
}

async function inBatches(
  size: number,
  remove: (take: number) => Promise<number>,
): Promise<number> {
  let removed = 0;
  // Bounded: what a night leaves, the next one takes.
  for (let turn = 0; turn < 500; turn++) {
    const n = await remove(size);
    removed += n;
    if (n < size) break;
  }
  return removed;
}
