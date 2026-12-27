import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { isRefusal } from '../../common/api-error';
import { businessHour } from '../../common/dates';
import { PrismaService } from '../../prisma/prisma.service';
import {
  SHOP_CONFIRM_DAYS,
  type ShopOrderStatus,
} from '../../shared-contract/shop';
import { NotificationsService } from '../notifications/notifications.service';
import { ShopOfficeService } from './shop-office.service';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * How long an order may wait for the office before the partners are reminded,
 * counted from when it got its status. GUESS 2026-12-27, told to the owner.
 */
export const SHOP_WAITS = [
  { eventType: 'SHOP_PAYMENT_WAITING', in: ['PAYMENT_SUBMITTED'], ms: HOUR },
  {
    eventType: 'SHOP_CONFIRM_WAITING',
    in: ['AWAITING_CONFIRMATION'],
    ms: DAY,
  },
  { eventType: 'SHOP_SHIP_WAITING', in: ['PAID', 'CONFIRMED'], ms: DAY },
  { eventType: 'SHOP_DELIVERY_WAITING', in: ['SHIPPED'], ms: 7 * DAY },
] as const satisfies readonly {
  eventType: string;
  in: readonly ShopOrderStatus[];
  ms: number;
}[];
/** Again after this long, until somebody acts. */
export const REMIND_AGAIN_MS = DAY;
/** Nobody is woken: from 09:00 until 22:00 in Cairo. */
const isAwake = (now: Date) => {
  const hour = businessHour(now);
  return hour >= 9 && hour < 22;
};

/**
 * Orders nobody acts on (BUSINESS_LOGIC §24, owner 2026-12-27: "yes we need
 * reminders"). Run by the shop's five-minute job, so everything here is safe to
 * run twice, or in two places at once.
 */
@Injectable()
export class ShopFollowUpService {
  private readonly log = new Logger(ShopFollowUpService.name);

  constructor(
    private prisma: PrismaService,
    private office: ShopOfficeService,
    private notifications: NotificationsService,
  ) {}

  /** Cash orders nobody confirmed for SHOP_CONFIRM_DAYS end, and their buyers are told. */
  async cancelUnanswered(now = new Date()): Promise<number> {
    const waiting = await this.prisma.shopOrder.findMany({
      where: {
        status: 'AWAITING_CONFIRMATION',
        createdAt: { lte: new Date(now.getTime() - SHOP_CONFIRM_DAYS * DAY) },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, number: true, version: true, locale: true },
      take: 200,
    });
    let cancelled = 0;
    for (const o of waiting) {
      try {
        await this.office.cancelByClock(o);
        cancelled++;
      } catch (err) {
        // Confirmed, cancelled or corrected since it was read: theirs stands, and the next run looks again.
        const moved =
          isRefusal(err, 'STALE_VERSION') ||
          isRefusal(err, 'SHOP_ORDER_WRONG_STATUS');
        if (!moved)
          this.log.error(
            `${o.number} not cancelled by the clock: ${(err as Error).message}`,
          );
      }
    }
    return cancelled;
  }

  /**
   * One alert per kind of waiting to every active core partner: how many wait
   * too long, and the oldest. All of those are then marked reminded, so the
   * next alert comes when another one is late, or a day later.
   *
   * The mark and the alert are one transaction, one run at a time: two servers
   * send it once, and a restart in between loses neither.
   */
  async remind(now = new Date()): Promise<number> {
    if (!isAwake(now)) return 0;
    const pushes = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('shop-reminders'))`;
      const partners = await tx.user.findMany({
        where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
        select: { id: true },
      });
      // Nobody to tell: not marked, or the first partner back would hear nothing for a day.
      if (partners.length === 0) return [];
      const push: (() => Promise<void>)[] = [];
      for (const wait of SHOP_WAITS) {
        const late = await this.lateOnes(tx, wait, now);
        if (!late.some((o) => o.due)) continue;
        const [oldest] = late;
        push.push(
          await this.notifications.createWithin(
            tx,
            partners.map((p) => p.id),
            {
              eventType: wait.eventType,
              code: wait.eventType,
              params: {
                count: late.length,
                number: oldest.number,
                buyer: oldest.buyer,
              },
              // One of them: the alert opens it. More: the list of its kind.
              payload: late.length === 1 ? { shopOrderId: oldest.id } : {},
              push: { tag: wait.eventType },
            },
          ),
        );
        await tx.$executeRaw`
          UPDATE shop_orders SET reminded_at = ${now}
           WHERE id = ANY(${late.map((o) => o.id)}::uuid[])`;
      }
      return push;
    });
    for (const push of pushes) await push();
    return pushes.length;
  }

  /** The orders of a kind waiting too long, oldest first. `due`: not reminded of since it got this status, or a day ago. */
  private lateOnes(
    tx: Prisma.TransactionClient,
    wait: (typeof SHOP_WAITS)[number],
    now: Date,
  ) {
    return tx.$queryRaw<
      { id: string; number: string; buyer: string; due: boolean }[]
    >`
      SELECT w.id, w.number, w.buyer,
             (w.reminded_at IS NULL OR w.reminded_at < w.since
               OR w.reminded_at <= ${new Date(now.getTime() - REMIND_AGAIN_MS)}) AS due
        FROM (
          SELECT o.id, o.number, o.buyer_name AS buyer, o.reminded_at,
                 -- A corrected phone is written under the status it left alone: not a new start.
                 (SELECT MAX(e.at) FROM shop_order_events e
                   WHERE e.shop_order_id = o.id AND e.status = o.status
                     AND e.changed_from IS NULL) AS since
            FROM shop_orders o
           WHERE o.status::text = ANY(${[...wait.in]})
        ) w
       WHERE w.since <= ${new Date(now.getTime() - wait.ms)}
       ORDER BY w.since, w.id`;
  }
}
