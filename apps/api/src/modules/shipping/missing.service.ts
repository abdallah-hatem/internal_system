import { Injectable } from '@nestjs/common';
import type { MissingGoods, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PurchasesService } from '../purchases/purchases.service';
import { badRequest, notFound } from '../../common/api-error';
import { businessDay, businessToday, chosenDay } from '../../common/dates';
import { addDays } from '../../common/samples';
import { assertShipmentAccounted } from '../../common/shipment-accounted';
import { isUuid } from '../../common/uuid';
import { lossesWithRefunds } from '../../common/loss-refunds';
import {
  MISSING_HOLDERS,
  MISSING_REMINDERS,
  missingRoom,
  type MissingHolder,
  type MissingOutcome,
} from '../../common/missing-goods';
import {
  loadShipment,
  lockCycle,
  syncLegStatuses,
} from '../../common/shipment-load';
import {
  assertOpen,
  checkLines,
  DeliveriesService,
  type ShipmentLineInput,
} from './deliveries.service';
import { HandoversService } from './handovers.service';

/**
 * Missing, not sure yet (BUSINESS_LOGIC §1, owner 2026-12-30): pieces that did
 * not arrive and may still turn up, be paid for, or be lost.
 *
 * Marking them writes a note and nothing else (`common/missing-goods.ts`).
 * What became of them is then written by the services that already do it:
 * a delivery or a handover's arrival and a receipt, a loss, a loss refund.
 * Each runs in one transaction under the cycle's lock, with the note closed in
 * the same one.
 */

type Tx = Prisma.TransactionClient;
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const milli = (q: number | string | { toString(): string }) =>
  Math.round(Number(q.toString()) * 1000);
const NOTE_MAX = 500;
/** Statuses stock can be received in (§3). */
const RECEIVES = ['ARRIVED_EGYPT', 'VERIFICATION', 'SELLING'];

export interface MissingDetails {
  holder?: string;
  missingSince?: string | null;
  note?: string | null;
  remindEveryDays?: number | null;
}
export interface MissingMoney {
  amount: number;
  currency: string;
  fxRateToEgp: number;
  recordedOn?: string;
  /** Who paid; the one who had them when left out. */
  payer?: string;
  /** More is expected: keep it on the list. */
  more?: boolean;
  qty?: number;
  handoverId?: string;
  reason?: string;
}

@Injectable()
export class MissingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private deliveries: DeliveriesService,
    private handovers: HandoversService,
    private inventory: InventoryService,
    private purchases: PurchasesService,
    private notifications: NotificationsService,
  ) {}

  private details(input: MissingDetails) {
    if (!MISSING_HOLDERS.includes(input.holder as MissingHolder)) {
      throw badRequest(
        'VALIDATION_FAILED',
        'Say who had them: the shipping company or the supplier.',
        { fields: 'holder' },
      );
    }
    const every = input.remindEveryDays ?? null;
    if (
      every !== null &&
      !(MISSING_REMINDERS as readonly number[]).includes(every)
    ) {
      throw badRequest(
        'VALIDATION_FAILED',
        'A reminder is every 7, 14 or 30 days.',
        { fields: 'remindEveryDays' },
      );
    }
    const note = input.note?.trim() || null;
    if (note && note.length > NOTE_MAX) {
      throw badRequest(
        'VALIDATION_FAILED',
        `A note is at most ${NOTE_MAX} characters.`,
        { fields: 'note' },
      );
    }
    return {
      holder: input.holder!,
      missingSince: asDate(chosenDay(input.missingSince, 'GOODS_MISSING')),
      note,
      remindEveryDays: every,
    };
  }

  private async loaded(tx: Tx, cycleId: string) {
    const loaded = await loadShipment(tx, cycleId);
    if (!loaded) throw notFound('cycle');
    return loaded;
  }

  private log(tx: Tx, actorId: string, action: string, id: string, v: unknown) {
    return this.audit.log(
      {
        actorUserId: actorId,
        action,
        entityType: 'MissingGoods',
        entityId: id,
        ...(action === 'DELETE' ? { beforeJson: v } : { afterJson: v }),
      },
      tx,
    );
  }

  /** The cycle of an open record, then `work` on it under that cycle's lock. */
  private async onOpen<T>(
    id: string,
    work: (tx: Tx, row: MissingGoods, cycleId: string) => Promise<T>,
  ) {
    if (!isUuid(id)) throw notFound('missingGoods');
    const found = await this.prisma.missingGoods.findUnique({
      where: { id },
      select: { leg: { select: { cycleId: true } } },
    });
    if (!found) throw notFound('missingGoods');
    const cycleId = found.leg.cycleId;
    return this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const row = await tx.missingGoods.findUnique({ where: { id } });
      if (!row) throw notFound('missingGoods');
      if (row.closedAt) {
        throw badRequest(
          'MISSING_ALREADY_DECIDED',
          'What happened to these pieces is already recorded.',
        );
      }
      return work(tx, row, cycleId);
    });
  }

  private async frozen(tx: Tx, cycleId: string) {
    const loaded = await this.loaded(tx, cycleId);
    assertOpen(loaded.cycle);
    return loaded;
  }

  /** POST /shipping/legs/:id/missing — one record per product. */
  async mark(
    legId: string,
    body: MissingDetails & { lines: ShipmentLineInput[] },
    actorId: string,
  ) {
    const lines = checkLines(body.lines);
    const details = this.details(body);
    if (!isUuid(legId)) throw notFound('shippingLeg');
    const leg = await this.prisma.shippingLeg.findUnique({
      where: { id: legId },
      select: { cycleId: true },
    });
    if (!leg) throw notFound('shippingLeg');

    const rows = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, leg.cycleId);
      const { cycle, position } = await this.frozen(tx, leg.cycleId);
      const names = new Map(
        cycle.purchaseOrders.flatMap((po) =>
          po.items.map((i) => [i.id, i.product.name] as const),
        ),
      );
      const room = missingRoom(cycle, position, legId);
      const made: MissingGoods[] = [];
      for (const line of lines) {
        const product = names.get(line.purchaseOrderItemId);
        // Another cycle's order line is no such line here (ownership).
        if (!product) throw notFound('purchaseOrderItem');
        const free = room.free(line.purchaseOrderItemId);
        if (milli(line.qty) > free) {
          throw badRequest(
            'MISSING_EXCEEDS',
            `Only ${free / 1000} of ${product} could be missing on this leg, so ${line.qty} cannot be.`,
            { product, available: free / 1000, asked: Number(line.qty) },
          );
        }
        const row = await tx.missingGoods.create({
          data: { ...line, legId, ...details, createdBy: actorId },
        });
        await this.log(tx, actorId, 'CREATE', row.id, row);
        made.push(row);
      }
      // Two products that fit one by one and not together (a handover's count).
      await syncLegStatuses(tx, leg.cycleId);
      return made;
    });
    return { data: rows };
  }

  /** PUT /shipping/missing/:id — who had them, since when, the note, the reminder. */
  update(id: string, body: MissingDetails, actorId: string) {
    const details = this.details(body);
    return this.onOpen(id, async (tx, row) => {
      const saved = await tx.missingGoods.update({
        where: { id: row.id },
        data: details,
      });
      await this.log(tx, actorId, 'UPDATE', id, saved);
      return { data: saved };
    });
  }

  /** DELETE /shipping/missing/:id — marked by mistake: still on the way. */
  remove(id: string, actorId: string) {
    return this.onOpen(id, async (tx, row) => {
      if (row.lossId) throw this.paidFor();
      await tx.missingGoods.delete({ where: { id: row.id } });
      await this.log(tx, actorId, 'DELETE', id, row);
      return { data: { id, deleted: true } };
    });
  }

  private paidFor() {
    return badRequest(
      'MISSING_PAID_FOR',
      'These pieces were paid for, so only the rest of the money can be recorded. Undo the refund first.',
    );
  }

  /** How many this is about: all of them when not said, never more. */
  private count(row: MissingGoods, asked: number | undefined) {
    if (row.lossId) throw this.paidFor();
    const qty = asked === undefined ? Number(row.qty.toString()) : asked;
    if (!Number.isFinite(qty) || milli(qty) <= 0) {
      throw badRequest(
        'QTY_NOT_POSITIVE',
        'A quantity must be greater than zero.',
      );
    }
    if (milli(qty) > milli(row.qty)) {
      throw badRequest(
        'MISSING_COUNT_TOO_MANY',
        `Only ${row.qty.toString()} are marked missing here, not ${qty}.`,
        { available: Number(row.qty.toString()), asked: qty },
      );
    }
    return qty;
  }

  /** Close `qty` of a record; the rest of it, if any, stays open as it was. */
  private async close(
    tx: Tx,
    row: MissingGoods,
    qty: number,
    outcome: MissingOutcome,
  ) {
    const rest = milli(row.qty) - milli(qty);
    const over = { outcome, closedAt: new Date() };
    if (rest === 0) {
      return tx.missingGoods.update({ where: { id: row.id }, data: over });
    }
    await tx.missingGoods.update({
      where: { id: row.id },
      data: { qty: rest / 1000 },
    });
    return tx.missingGoods.create({
      data: {
        legId: row.legId,
        purchaseOrderItemId: row.purchaseOrderItemId,
        qty,
        holder: row.holder,
        missingSince: row.missingSince,
        note: row.note,
        remindEveryDays: row.remindEveryDays,
        createdBy: row.createdBy,
        ...over,
      },
    });
  }

  /** Of `qty` pieces, those that never came and those a delivery had brought. */
  private async parts(tx: Tx, cycleId: string, row: MissingGoods, qty: number) {
    const { cycle, position } = await this.loaded(tx, cycleId);
    const line = missingRoom(cycle, position, row.legId).lines.find(
      (l) => l.purchaseOrderItemId === row.purchaseOrderItemId,
    )!;
    const way = Math.min(milli(qty), line.way);
    const leg = cycle.shippingLegs.find((l) => l.id === row.legId)!;
    return { way, waiting: milli(qty) - way, leg };
  }

  /** POST /shipping/missing/:id/arrived — they turned up. */
  async arrived(
    id: string,
    body: { qty?: number; arrivedOn?: string; handoverId?: string },
    actorId: string,
  ) {
    const day = chosenDay(body.arrivedOn, 'DELIVERY');
    const out = await this.onOpen(id, async (tx, row, cycleId) => {
      await this.frozen(tx, cycleId);
      const qty = this.count(row, body.qty);
      const closed = await this.close(tx, row, qty, 'ARRIVED');
      const { way, leg } = await this.parts(tx, cycleId, row, qty);
      const line = {
        purchaseOrderItemId: row.purchaseOrderItemId,
        qty: way / 1000,
      };
      let changed: Awaited<ReturnType<typeof syncLegStatuses>> = [];
      let followed: Awaited<
        ReturnType<DeliveriesService['followShipment']>
      > | null = null;
      let newest: string | null = null;
      if (way > 0 && leg.usesHandovers) {
        const done = await this.handovers.arriveIn(
          tx,
          cycleId,
          row.legId,
          { handoverId: body.handoverId, arrivedOn: day, lines: [line] },
          actorId,
        );
        ({ changed, followed } = done);
        newest = done.delivery.id;
      } else if (way > 0) {
        const delivery = await this.deliveries.deliverIn(
          tx,
          cycleId,
          row.legId,
          day,
          [line],
          actorId,
        );
        newest = delivery.id;
        changed = await syncLegStatuses(tx, cycleId);
        followed = await this.deliveries.followShipment(tx, cycleId);
      }

      // On the leg that ends in Egypt they go straight into stock (§3).
      const { cycle, position } = await this.loaded(tx, cycleId);
      const pos = position.legs.find((l) => l.legId === row.legId)!;
      const receipts = [];
      if (pos.isLast && RECEIVES.includes(cycle.status)) {
        let left = milli(qty);
        const brought = pos.deliveries
          .flatMap((d) => d.lines.map((l) => ({ d, l })))
          .filter(({ l }) => l.purchaseOrderItemId === row.purchaseOrderItemId)
          .sort(
            (a, b) => Number(b.d.id === newest) - Number(a.d.id === newest),
          );
        for (const { d, l } of brought) {
          const take = Math.min(left, milli(l.qty) - milli(l.received));
          if (take <= 0) continue;
          left -= take;
          receipts.push(
            await this.inventory.receiveIn(
              tx,
              cycleId,
              {
                deliveryId: d.id,
                receivedOn: day,
                items: [{ deliveryLineId: l.id, receivedQty: take / 1000 }],
              },
              actorId,
            ),
          );
        }
      }
      await this.log(tx, actorId, 'UPDATE', closed.id, closed);
      return { cycleId, closed, changed, followed, receipts };
    });

    if (out.followed)
      await this.deliveries.announceFollow(out.followed, actorId);
    await this.deliveries.notifyArrivals(out.cycleId, out.changed);
    for (const r of out.receipts)
      await this.inventory.received(out.cycleId, r, actorId);
    return { data: out.closed, received: out.receipts.length > 0 };
  }

  /** Book `qty` of a record lost at its landed cost, and name the loss on it. */
  private async lose(
    tx: Tx,
    cycleId: string,
    row: MissingGoods,
    qty: number,
    outcome: 'PAID' | 'LOST',
    opts: { handoverId?: string; reason?: string; open?: boolean },
    actorId: string,
  ) {
    await this.frozen(tx, cycleId);
    const closed = await this.close(tx, row, qty, outcome);
    const { way, waiting, leg } = await this.parts(tx, cycleId, row, qty);
    const lines = [{ purchaseOrderItemId: row.purchaseOrderItemId, qty }];
    const reason = opts.reason?.trim() || row.note || undefined;
    let losses;
    if (leg.usesHandovers && way > 0) {
      if (waiting > 0) {
        // One loss is one handover's or nobody's: two decisions, not one.
        throw badRequest(
          'MISSING_DECIDE_APART',
          `${way / 1000} never came and ${waiting / 1000} came and were not found. Record them one after the other.`,
          { never: way / 1000, notFound: waiting / 1000 },
        );
      }
      losses = await this.handovers.loseIn(
        tx,
        cycleId,
        row.legId,
        opts.handoverId,
        lines,
        reason,
        actorId,
      );
    } else {
      losses = await this.deliveries.lossIn(
        tx,
        cycleId,
        row.legId,
        lines,
        reason,
        actorId,
      );
    }
    const saved = await tx.missingGoods.update({
      where: { id: closed.id },
      data: {
        lossId: losses[0].id,
        ...(opts.open ? { closedAt: null, outcome: null } : {}),
      },
    });
    const changed = await syncLegStatuses(tx, cycleId);
    return { saved, loss: losses[0], changed };
  }

  /** POST /shipping/missing/:id/lost — they are not coming and nobody pays. */
  async lost(
    id: string,
    body: { qty?: number; handoverId?: string; reason?: string },
    actorId: string,
  ) {
    const out = await this.onOpen(id, async (tx, row, cycleId) => {
      const qty = this.count(row, body.qty);
      const done = await this.lose(
        tx,
        cycleId,
        row,
        qty,
        'LOST',
        body,
        actorId,
      );
      await this.log(tx, actorId, 'UPDATE', done.saved.id, done.saved);
      return { ...done, cycleId };
    });
    await this.deliveries.notifyArrivals(out.cycleId, out.changed);
    return { data: { ...out.saved, costEgp: out.loss.costEgp } };
  }

  /**
   * POST /cycles/:id/missing/lost — count everything still missing as lost, so
   * the cycle can be settled. All of it or none.
   */
  async loseAll(cycleId: string, actorId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const out = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const { cycle } = await this.frozen(tx, cycleId);
      const ids = cycle.shippingLegs
        .flatMap((l) => l.missing)
        .filter((m) => m.lossId === null)
        .map((m) => m.id);
      if (ids.length === 0) {
        throw badRequest(
          'MISSING_NONE',
          `Nothing on cycle ${cycle.code} is marked missing.`,
          { cycle: cycle.code },
        );
      }
      const changed = [];
      for (const id of ids) {
        const row = await tx.missingGoods.findUniqueOrThrow({ where: { id } });
        const qty = Number(row.qty.toString());
        const done = await this.lose(
          tx,
          cycleId,
          row,
          qty,
          'LOST',
          {},
          actorId,
        );
        await this.log(tx, actorId, 'UPDATE', id, done.saved);
        changed.push(...done.changed);
      }
      // For settling: with anything else still to come nothing is booked.
      await assertShipmentAccounted(tx, cycleId);
      return { lost: ids.length, changed };
    });
    await this.deliveries.notifyArrivals(cycleId, out.changed);
    return { data: { lost: out.lost } };
  }

  /**
   * POST /shipping/missing/:id/paid — whoever had them paid, all or a part.
   * The pieces are gone, so they are a loss at their full cost with this money
   * against it (§6). With `more`, it stays on the list for the rest.
   */
  async paid(id: string, body: MissingMoney, actorId: string) {
    const out = await this.onOpen(id, async (tx, row, cycleId) => {
      const type = (body.payer ?? row.holder) as MissingHolder;
      if (!MISSING_HOLDERS.includes(type)) {
        throw badRequest(
          'VALIDATION_FAILED',
          'Say who paid: the shipping company or the supplier.',
          { fields: 'payer' },
        );
      }
      let changed: Awaited<ReturnType<typeof syncLegStatuses>> = [];
      let current = row;
      if (!row.lossId) {
        const qty = this.count(row, body.qty);
        const done = await this.lose(
          tx,
          cycleId,
          row,
          qty,
          'PAID',
          { handoverId: body.handoverId, reason: body.reason, open: true },
          actorId,
        );
        current = done.saved;
        changed = done.changed;
      }
      const loss = await tx.shipmentLoss.findUniqueOrThrow({
        where: { id: current.lossId! },
        select: {
          handover: { select: { providerId: true } },
          leg: { select: { providerId: true } },
          purchaseOrderItem: {
            select: { purchaseOrder: { select: { supplierId: true } } },
          },
        },
      });
      const payerId =
        type === 'SUPPLIER'
          ? loss.purchaseOrderItem.purchaseOrder.supplierId
          : (loss.handover?.providerId ?? loss.leg.providerId);
      if (!payerId) {
        throw badRequest(
          'MISSING_NO_COMPANY',
          'This leg has no shipping company chosen. Edit the leg and choose it, then record the money.',
        );
      }
      const booked = await this.purchases.refundLossIn(
        tx,
        current.lossId!,
        {
          amount: body.amount,
          currency: body.currency,
          fxRateToEgp: body.fxRateToEgp,
          recordedOn: body.recordedOn,
          reason: body.reason,
        },
        { type, id: payerId },
        actorId,
      );
      const left = await this.unrecovered(tx, current.lossId!);
      const saved =
        body.more && left > 0
          ? current
          : await tx.missingGoods.update({
              where: { id: current.id },
              data: { outcome: 'PAID', closedAt: new Date() },
            });
      await this.log(tx, actorId, 'UPDATE', saved.id, saved);
      return { saved, booked, changed, cycleId, left };
    });
    await this.purchases.lossRefunded(out.booked, actorId);
    await this.deliveries.notifyArrivals(out.cycleId, out.changed);
    return { data: { ...out.saved, unrecoveredEgp: out.left.toFixed(2) } };
  }

  private async unrecovered(tx: Tx, lossId: string) {
    const loss = await tx.shipmentLoss.findUniqueOrThrow({
      where: { id: lossId },
    });
    const [read] = await lossesWithRefunds(tx, [loss]);
    return Number(read.unrecoveredEgp);
  }

  /** POST /shipping/missing/:id/done — no more money is coming for these. */
  done(id: string, actorId: string) {
    return this.onOpen(id, async (tx, row) => {
      if (!row.lossId) {
        throw badRequest(
          'MISSING_NOT_DECIDED',
          'Say what happened to these pieces: they arrived, were paid for, or are lost.',
        );
      }
      const saved = await tx.missingGoods.update({
        where: { id: row.id },
        data: { outcome: 'PAID', closedAt: new Date() },
      });
      await this.log(tx, actorId, 'UPDATE', id, saved);
      return { data: saved };
    });
  }

  /**
   * The daily reminder: every active core partner hears of each open record
   * whose reminder has come round. `remindedOn` is claimed first, so two runs
   * on one day tell nobody twice.
   */
  async remind(today = businessToday()) {
    const open = await this.prisma.missingGoods.findMany({
      where: { closedAt: null, remindEveryDays: { not: null } },
      include: {
        leg: { select: { cycle: { select: { id: true, code: true } } } },
        purchaseOrderItem: { select: { product: { select: { name: true } } } },
      },
    });
    const due = open.filter(
      (m) =>
        addDays(businessDay(m.remindedOn ?? m.createdAt), m.remindEveryDays!) <=
        today,
    );
    if (due.length === 0) return { missingDue: 0, notifications: 0 };
    const partners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      select: { id: true },
    });
    const userIds = partners.map((u) => u.id);
    let notifications = 0;
    for (const m of due) {
      const claimed = await this.prisma.missingGoods.updateMany({
        where: { id: m.id, closedAt: null, remindedOn: m.remindedOn },
        data: { remindedOn: asDate(today) },
      });
      if (claimed.count === 0 || userIds.length === 0) continue;
      await this.notifications.createForMultipleUsers(userIds, {
        eventType: 'GOODS_MISSING_REMINDER',
        code: m.lossId ? 'GOODS_MISSING_MONEY' : 'GOODS_MISSING_REMINDER',
        params: {
          product: m.purchaseOrderItem.product.name,
          units: m.qty.toString(),
          cycle: m.leg.cycle.code,
        },
        payload: { cycleId: m.leg.cycle.id, cycleCode: m.leg.cycle.code },
      });
      notifications += userIds.length;
    }
    return { missingDue: due.length, notifications };
  }
}
