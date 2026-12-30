import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, ShipmentLoss } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CostingService, lineEventCost } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { badRequest, notFound } from '../../common/api-error';
import { assertNotFuture, businessDay } from '../../common/dates';
import { isUuid } from '../../common/uuid';
import { COUNTING_REFUND } from '../../common/loss-refunds';
import {
  loadShipment,
  lockCycle,
  syncLegStatuses,
  type LoadedShipment,
} from '../../common/shipment-load';
import {
  departureDay,
  departureLines,
  deliveryDeleteBlock,
  departureUndoBlock,
  undoReturnsToPreparing,
} from './departure-rules';

/**
 * Deliveries and losses on a shipping leg (BUSINESS_LOGIC §1, §2, §9 —
 * 2026-10-10).
 *
 * Goods leave in departures and arrive in deliveries, each in pieces, weeks
 * apart (L8, 2026-10-12). A departure moves units from waiting at a leg's
 * origin to on the way; a delivery records goods reaching the leg's end; a
 * loss records goods a partner has decided are not coming. A delivery and a
 * loss can only take what has LEFT. All are checked against
 * `shipmentPosition` — never against a sum worked out here (rule 11).
 *
 * Every write takes the cycle's row lock first (`lockCycle`) and only then
 * reads the position it checks against, so two writes sent at once cannot
 * both spend the same units on the way. After every write the leg's stored
 * `status` and `arrivedOn` are re-derived (`syncLegStatuses`).
 */

type Tx = Prisma.TransactionClient;

export interface ShipmentLineInput {
  purchaseOrderItemId: string;
  qty: number;
}

/** Quantities compared in whole thousandths, as `shipmentPosition` sums them. */
const milli = (q: number | string | { toString(): string }) =>
  Math.round(Number(q.toString()) * 1000);

/** A cycle being settled, or settled, is frozen (§1, spec amendment 4). */
const SETTLING = ['SETTLEMENT', 'CLOSED'];

const where = (leg: { origin: string; destination: string }) =>
  `${leg.origin} → ${leg.destination}`;

/**
 * The shape every delivery and loss has to have, checked before anything is
 * read: at least one line, each order line once, and every quantity above
 * zero. These are the service's checks, not only the DTO's — the assistant
 * calls this service too (CLAUDE.md rule 3).
 */
export function checkLines(
  lines: ShipmentLineInput[] | undefined,
): ShipmentLineInput[] {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw badRequest(
      'VALIDATION_FAILED',
      'Name at least one product and how many.',
      {
        fields: 'lines',
      },
    );
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (!isUuid(line.purchaseOrderItemId)) {
      throw notFound('purchaseOrderItem');
    }
    if (seen.has(line.purchaseOrderItemId)) {
      throw badRequest(
        'VALIDATION_FAILED',
        'The same product appears twice. Put its whole quantity on one line.',
        { fields: 'lines.purchaseOrderItemId' },
      );
    }
    seen.add(line.purchaseOrderItemId);
    const qty = Number(line.qty);
    if (!Number.isFinite(qty) || milli(qty) <= 0) {
      throw badRequest(
        'QTY_NOT_POSITIVE',
        'A quantity must be greater than zero.',
      );
    }
  }
  return lines;
}

/** The arrival day of a delivery: a real date, in Cairo, not in the future. */
export function deliveryDay(value: string | undefined): string {
  if (!value || Number.isNaN(new Date(value).getTime())) {
    throw badRequest('VALIDATION_FAILED', 'arrivedOn must be a date.', {
      fields: 'arrivedOn',
    });
  }
  assertNotFuture(value, 'DELIVERY');
  return businessDay(value);
}

/** Refuse anything on a cycle that is cancelled, being settled or closed. */
export function assertOpen(cycle: { code: string; status: string }) {
  if (cycle.status === 'CANCELLED') {
    throw badRequest(
      'CYCLE_CLOSED',
      `Cycle ${cycle.code} was cancelled, so nothing can be recorded on its shipment.`,
      { cycle: cycle.code, status: cycle.status },
    );
  }
  if (SETTLING.includes(cycle.status)) {
    throw badRequest(
      'CYCLE_SETTLING',
      `Cycle ${cycle.code} is ${cycle.status}. Nothing is recorded on a cycle being settled; reverse the settlement first.`,
      { cycle: cycle.code, status: cycle.status },
    );
  }
}

/**
 * A refunded loss cannot be taken back (§1, §6): the goods turning up after
 * being paid for would be counted twice. Read under the cycle's lock, which a
 * loss refund and a refund's undo also take, so a refund and a take-back sent
 * at once cannot both succeed. The foreign key (RESTRICT) refuses it too.
 *
 * Only refunds that still count: once every refund on the loss has been
 * undone (B5b) the money is back with whoever paid it, and the loss can go.
 */
export async function assertLossNotRefunded(
  tx: Pick<Tx, 'supplierRefund'>,
  lossId: string,
) {
  const refunds = await tx.supplierRefund.count({
    where: { shipmentLossId: lossId, ...COUNTING_REFUND },
  });
  if (refunds > 0) {
    throw badRequest(
      'LOSS_REFUNDED',
      `This loss has been refunded (${refunds} refund${refunds === 1 ? '' : 's'}), so it cannot be taken back: the goods would be counted twice.`,
      { refunds },
    );
  }
}

/** The cycle's order lines by id, with a name to put in a refusal. */
function orderLines(cycle: LoadedShipment) {
  return new Map(
    cycle.purchaseOrders.flatMap((po) =>
      po.items.map((i) => [i.id, i.product.name] as const),
    ),
  );
}

/**
 * A leg in handovers records its goods leaving and arriving through its
 * handovers and their arrivals (§1, owner 2026-11-20), never through a plain
 * departure or delivery: those would carry products the forwarder's lot does
 * not, and a freight the handovers do not know.
 */
export function refuseOnHandoverLeg(leg: {
  usesHandovers: boolean;
  origin: string;
  destination: string;
}) {
  if (leg.usesHandovers) {
    throw badRequest(
      'LEG_USES_HANDOVERS',
      `${where(leg)} goes in handovers: hand goods over, and record each batch as an arrival from its handover.`,
      { leg: where(leg) },
    );
  }
}

/** A cycle with nothing ordered has nothing that can arrive or be lost. */
function assertHasOrderLines(cycle: LoadedShipment) {
  if (orderLines(cycle).size === 0) {
    throw badRequest(
      'VALIDATION_FAILED',
      `Cycle ${cycle.code} has nothing ordered, so nothing can be delivered or lost.`,
      { fields: 'lines' },
    );
  }
}

@Injectable()
export class DeliveriesService {
  private readonly logger = new Logger(DeliveriesService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
    private costing: CostingService,
    private cycles: CyclesService,
  ) {}

  /**
   * L3 (§1, 2026-10-11): after a departure or a delivery is written, move the
   * cycle to what the shipment now proves. In the caller's transaction, which
   * holds the cycle's lock; announce the steps with `announceFollow` after the
   * commit.
   */
  followShipment(tx: Tx, cycleId: string) {
    return this.cycles.followShipment(tx, cycleId);
  }

  /** The audit row and notification of each step the walk took, after commit. */
  async announceFollow(
    followed: Awaited<ReturnType<CyclesService['followShipment']>>,
    actorId: string,
  ) {
    for (const plan of followed.walked) {
      await this.cycles.announceTransition(plan, actorId);
    }
  }

  /** The leg's cycle, or a 404 — a non-uuid is "no such leg", not a 500. */
  private async legCycle(legId: string) {
    if (!isUuid(legId)) throw notFound('shippingLeg');
    const leg = await this.prisma.shippingLeg.findUnique({
      where: { id: legId },
      select: { id: true, cycleId: true },
    });
    if (!leg) throw notFound('shippingLeg');
    return leg;
  }

  // ─── Departures (L8) ───────────────────────────────────────────────────

  /**
   * POST /shipping/legs/:id/departures — goods leaving the leg's origin on one
   * day. `lines` left out means everything waiting there that could have left
   * by that day.
   *
   * The leg's first departure moves the cycle on (§1, L3) exactly as a single
   * departure date did; a later departure moves nothing.
   */
  async recordDeparture(
    legId: string,
    body: { departedOn: string; lines?: ShipmentLineInput[]; note?: string },
    actorId: string,
  ) {
    const lines = body.lines === undefined ? undefined : checkLines(body.lines);
    const day = departureDay(body.departedOn);
    const leg = await this.legCycle(legId);

    const { departure, changed, followed } = await this.prisma.$transaction(
      async (tx) => {
        await lockCycle(tx, leg.cycleId);
        const { departure, first } = await this.departIn(
          tx,
          leg.cycleId,
          legId,
          day,
          lines,
          actorId,
          body.note,
        );
        const changed = await syncLegStatuses(tx, leg.cycleId);
        // Only the first departure is news to the cycle's status (L8).
        const followed = first
          ? await this.followShipment(tx, leg.cycleId)
          : null;
        await this.audit.log(
          {
            actorUserId: actorId,
            action: 'CREATE',
            entityType: 'ShipmentDeparture',
            entityId: departure.id,
            afterJson: departure,
          },
          tx,
        );
        return { departure, changed, followed };
      },
    );

    if (followed) await this.announceFollow(followed, actorId);
    await this.notifyArrivals(leg.cycleId, changed);
    return { data: departure, cycleStatus: followed?.cycleStatus ?? null };
  }

  /**
   * Every check a departure makes, then the departure. Caller holds the lock.
   * `first` says whether the leg had no departure before this one.
   */
  async departIn(
    tx: Tx,
    cycleId: string,
    legId: string,
    day: string,
    lines: ShipmentLineInput[] | undefined,
    actorId: string,
    note?: string,
  ) {
    const loaded = await loadShipment(tx, cycleId);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;
    assertOpen(cycle);
    const legRow = cycle.shippingLegs.find((l) => l.id === legId);
    if (!legRow) throw notFound('shippingLeg');
    refuseOnHandoverLeg(legRow);
    const toWrite = departureLines(cycle, position, legId, day, lines);
    const departure = await tx.shipmentDeparture.create({
      data: {
        legId,
        departedOn: new Date(`${day}T00:00:00Z`),
        note: note ?? null,
        createdBy: actorId,
        lines: {
          create: toWrite.map((l) => ({
            purchaseOrderItemId: l.purchaseOrderItemId,
            qty: l.qty,
          })),
        },
      },
      include: { lines: true },
    });
    return { departure, first: legRow.departures.length === 0 };
  }

  /**
   * Move a departure to another day — the Shipments page's edit form and the
   * wizard correcting a leg's only departure. Its goods are checked again as
   * if it were being recorded on that day. Caller holds the lock and checks
   * that no delivery is dated before the new day.
   */
  async moveDepartureIn(
    tx: Tx,
    cycleId: string,
    legId: string,
    departureId: string,
    day: string,
  ) {
    const loaded = await loadShipment(tx, cycleId);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;
    assertOpen(cycle);
    const legPos = position.legs.find((l) => l.legId === legId);
    const own = legPos?.departures.find((d) => d.id === departureId);
    if (!own) throw notFound('shipmentDeparture');
    departureLines(
      cycle,
      position,
      legId,
      day,
      own.lines.map((l) => ({
        purchaseOrderItemId: l.purchaseOrderItemId,
        qty: l.qty,
      })),
      departureId,
    );
    return tx.shipmentDeparture.update({
      where: { id: departureId },
      data: { departedOn: new Date(`${day}T00:00:00Z`) },
    });
  }

  /**
   * DELETE /shipping/departures/:id — a departure recorded by mistake. Refused
   * with DEPARTURE_IN_USE while anything depends on it (`departureUndoBlock`):
   * goods from it were delivered or marked lost, or the cycle's status says
   * the leg has left and this is its only departure. Moves the cycle only when
   * it is the shipment's last departure: back to Preparing (§1, 2026-10-27,
   * `undoReturnsToPreparing`), said in `cycleStatus` like a forward move.
   */
  async deleteDeparture(id: string, actorId: string) {
    if (!isUuid(id)) throw notFound('shipmentDeparture');
    const found = await this.prisma.shipmentDeparture.findUnique({
      where: { id },
      select: { id: true, leg: { select: { cycleId: true } } },
    });
    if (!found) throw notFound('shipmentDeparture');
    const cycleId = found.leg.cycleId;

    const { changed, back } = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const loaded = await loadShipment(tx, cycleId);
      if (!loaded) throw notFound('cycle');
      const { cycle, position } = loaded;
      assertOpen(cycle);
      const leg = cycle.shippingLegs.find((l) =>
        l.departures.some((d) => d.id === id),
      );
      // Undone by someone else between the read and the lock.
      if (!leg) throw notFound('shipmentDeparture');
      const departure = leg.departures.find((d) => d.id === id)!;
      // A handover is undone as a handover, with its freight (§1, 2026-11-20).
      refuseOnHandoverLeg(leg);

      const block = departureUndoBlock(cycle, position, id);
      if (block) {
        throw badRequest('DEPARTURE_IN_USE', block.english, {
          why: block.why,
        });
      }
      const toPreparing = undoReturnsToPreparing(cycle, position, id);

      await tx.shipmentDeparture.delete({ where: { id } });
      const changed = await syncLegStatuses(tx, cycleId);
      const back = toPreparing
        ? await this.cycles.returnToPreparingIn(tx, cycleId)
        : null;
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'DELETE',
          entityType: 'ShipmentDeparture',
          entityId: id,
          beforeJson: departure,
        },
        tx,
      );
      return { changed, back };
    });

    if (back) await this.cycles.announceTransition(back.plan, actorId);
    await this.notifyArrivals(cycleId, changed);
    return {
      data: { id, deleted: true },
      cycleStatus: back?.cycleStatus ?? null,
    };
  }

  // ─── Deliveries ────────────────────────────────────────────────────────

  /** POST /shipping/legs/:id/deliveries */
  async recordDelivery(
    legId: string,
    body: { arrivedOn: string; lines: ShipmentLineInput[]; note?: string },
    actorId: string,
  ) {
    const lines = checkLines(body.lines);
    const day = deliveryDay(body.arrivedOn);
    const leg = await this.legCycle(legId);

    const { delivery, changed, followed } = await this.prisma.$transaction(
      async (tx) => {
        await lockCycle(tx, leg.cycleId);
        const delivery = await this.deliverIn(
          tx,
          leg.cycleId,
          legId,
          day,
          lines,
          actorId,
          body.note,
        );
        const changed = await syncLegStatuses(tx, leg.cycleId);
        // The delivery proves the goods reached the leg's end (§1, L3).
        const followed = await this.followShipment(tx, leg.cycleId);
        await this.audit.log(
          {
            actorUserId: actorId,
            action: 'CREATE',
            entityType: 'ShipmentDelivery',
            entityId: delivery.id,
            afterJson: delivery,
          },
          tx,
        );
        return { delivery, changed, followed };
      },
    );

    await this.announceFollow(followed, actorId);
    await this.notifyArrivals(leg.cycleId, changed);
    return { data: delivery, cycleStatus: followed.cycleStatus };
  }

  /**
   * "Everything still on the way on this leg arrived on `day`" — what an
   * arrival date on the old leg form means now (spec: PUT kept for
   * compatibility). Nothing left on the way → nothing written.
   *
   * Runs inside the caller's transaction, which must already hold the lock.
   */
  async deliverRemainderIn(
    tx: Tx,
    cycleId: string,
    legId: string,
    day: string,
    actorId: string,
  ) {
    const loaded = await loadShipment(tx, cycleId);
    const legPos = loaded?.position.legs.find((l) => l.legId === legId);
    const remainder = (legPos?.lines ?? [])
      .filter((l) => milli(l.onTheWay) > 0)
      .map((l) => ({
        purchaseOrderItemId: l.purchaseOrderItemId,
        qty: l.onTheWay,
      }));
    if (remainder.length === 0) return null;
    return this.deliverIn(tx, cycleId, legId, day, remainder, actorId);
  }

  /**
   * Every check a delivery makes, then the delivery. Caller holds the lock.
   * `departureId` is the handover an arrival came from (§1, 2026-11-20): only
   * the handovers service passes it, having written that handover's lines.
   */
  async deliverIn(
    tx: Tx,
    cycleId: string,
    legId: string,
    day: string,
    lines: ShipmentLineInput[],
    actorId: string,
    note?: string,
    departureId?: string,
  ) {
    const loaded = await loadShipment(tx, cycleId);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;
    const leg = cycle.shippingLegs.find((l) => l.id === legId)!;

    assertOpen(cycle);
    if (!departureId) refuseOnHandoverLeg(leg);

    // Goods cannot arrive from a journey that has not started (§1).
    const legPos = position.legs.find((l) => l.legId === legId)!;
    if (!legPos.departedOn) {
      throw badRequest(
        'LEG_NOT_DEPARTED',
        `${where(leg)} has not departed. Record the departure date on that leg first.`,
        { leg: where(leg), legId: leg.id },
      );
    }
    const departed = legPos.departedOn;
    if (day < departed) {
      throw badRequest(
        'DELIVERY_BEFORE_DEPARTURE',
        `A delivery on ${day} is before ${where(leg)} departed on ${departed}.`,
        { day, departedOn: departed, leg: where(leg) },
      );
    }

    assertHasOrderLines(cycle);
    const names = orderLines(cycle);
    for (const line of lines) {
      // An order line of another cycle is "no such line" here, not a 500 from
      // a foreign key, and never a delivery onto someone else's order.
      if (!names.has(line.purchaseOrderItemId))
        throw notFound('purchaseOrderItem');
      const onTheWay = legPos.lines.find(
        (l) => l.purchaseOrderItemId === line.purchaseOrderItemId,
      )!.onTheWay;
      if (milli(line.qty) > milli(onTheWay)) {
        throw badRequest(
          'DELIVERY_EXCEEDS_IN_TRANSIT',
          `Only ${onTheWay} of ${names.get(line.purchaseOrderItemId)} are on the way on ${where(leg)}, so a delivery of ${line.qty} cannot be recorded.`,
          {
            line: names.get(line.purchaseOrderItemId)!,
            onTheWay,
            asked: Number(line.qty),
          },
        );
      }
      // L8: on day D a delivery can only bring what had left by D.
      const lp = legPos.lines.find(
        (l) => l.purchaseOrderItemId === line.purchaseOrderItemId,
      )!;
      const leftBy = legPos.departures
        .filter((d) => d.departedOn <= day)
        .flatMap((d) => d.lines)
        .filter((l) => l.purchaseOrderItemId === line.purchaseOrderItemId)
        .reduce((s, l) => s + milli(l.qty), 0);
      const free = leftBy - milli(lp.departed) + milli(lp.onTheWay);
      if (milli(line.qty) > free) {
        const name = names.get(line.purchaseOrderItemId)!;
        throw badRequest(
          'DELIVERY_BEFORE_GOODS_LEFT',
          `Only ${Math.max(0, free) / 1000} of ${name} had left ${where(leg)} by ${day}, so a delivery of ${line.qty} that day cannot be recorded.`,
          {
            day,
            leg: where(leg),
            line: name,
            available: Math.max(0, free) / 1000,
            asked: Number(line.qty),
          },
        );
      }
    }

    return tx.shipmentDelivery.create({
      data: {
        legId,
        arrivedOn: new Date(`${day}T00:00:00Z`),
        note: note ?? null,
        createdBy: actorId,
        departureId: departureId ?? null,
        lines: {
          create: lines.map((l) => ({
            purchaseOrderItemId: l.purchaseOrderItemId,
            qty: l.qty,
          })),
        },
      },
      include: { lines: true },
    });
  }

  /**
   * DELETE /shipping/deliveries/:id — a delivery recorded by mistake.
   *
   * Refused with DELIVERY_IN_USE (spec amendment 7) when removing it would
   * leave a record the business could not have produced: stock was received
   * from it, a later leg carried its goods on, or the cycle's status says goods
   * reached a point that only this delivery shows them reaching
   * (`deliveryDeleteBlock`).
   */
  async deleteDelivery(id: string, actorId: string) {
    if (!isUuid(id)) throw notFound('shipmentDelivery');
    const found = await this.prisma.shipmentDelivery.findUnique({
      where: { id },
      select: { id: true, leg: { select: { cycleId: true } } },
    });
    if (!found) throw notFound('shipmentDelivery');
    const cycleId = found.leg.cycleId;

    const changed = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const loaded = await loadShipment(tx, cycleId);
      if (!loaded) throw notFound('cycle');
      const { cycle } = loaded;
      assertOpen(cycle);

      const leg = cycle.shippingLegs.find((l) =>
        l.deliveries.some((d) => d.id === id),
      );
      // Deleted by someone else between the read and the lock.
      if (!leg) throw notFound('shipmentDelivery');
      const delivery = leg.deliveries.find((d) => d.id === id)!;
      // An arrival is undone as an arrival: its handover's lines and the
      // leg's freight move with it (§1, 2026-11-20).
      refuseOnHandoverLeg(leg);

      const block = deliveryDeleteBlock(cycle, id);
      if (block) {
        throw badRequest('DELIVERY_IN_USE', block.english, { why: block.why });
      }

      await tx.shipmentDelivery.delete({ where: { id } });
      const changed = await syncLegStatuses(tx, cycleId);
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'DELETE',
          entityType: 'ShipmentDelivery',
          entityId: id,
          beforeJson: delivery,
        },
        tx,
      );
      return changed;
    });

    await this.notifyArrivals(cycleId, changed);
    return { data: { id, deleted: true } };
  }

  // ─── Losses ────────────────────────────────────────────────────────────

  /**
   * POST /shipping/legs/:id/losses — units a partner has decided are not
   * coming (§1). Anything not yet received can be marked lost: on the way on
   * this leg, or, on the last leg, delivered but never found when counted.
   *
   * Each loss is valued at the line's landed unit cost (§2) and is its own
   * record. No ledger row: no money moves when goods are lost (§9).
   */
  async recordLoss(
    legId: string,
    body: { lines: ShipmentLineInput[]; reason?: string },
    actorId: string,
  ) {
    const lines = checkLines(body.lines);
    const leg = await this.legCycle(legId);

    const { losses, changed } = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, leg.cycleId);
      const losses = await this.lossIn(
        tx,
        leg.cycleId,
        legId,
        lines,
        body.reason,
        actorId,
      );
      const changed = await syncLegStatuses(tx, leg.cycleId);
      return { losses, changed };
    });

    await this.notifyArrivals(leg.cycleId, changed);
    return { data: losses };
  }

  /**
   * Every check a loss makes, then the losses — each at the line's full landed
   * unit cost (§2). Caller holds the lock and syncs the leg statuses after.
   * `departureId` is the handover whose missing pieces these are (All
   * arrived, §1 2026-11-20); only the handovers service passes it.
   */
  async lossIn(
    tx: Tx,
    cycleId: string,
    legId: string,
    lines: ShipmentLineInput[],
    reason: string | undefined,
    actorId: string,
    departureId?: string,
  ): Promise<ShipmentLoss[]> {
    const loaded = await loadShipment(tx, cycleId);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;
    assertOpen(cycle);
    assertHasOrderLines(cycle);

    const names = orderLines(cycle);
    const legRow = cycle.shippingLegs.find((l) => l.id === legId)!;
    const legPos = position.legs.find((l) => l.legId === legId)!;
    for (const line of lines) {
      if (!names.has(line.purchaseOrderItemId))
        throw notFound('purchaseOrderItem');
      const lp = legPos.lines.find(
        (l) => l.purchaseOrderItemId === line.purchaseOrderItemId,
      )!;
      const available = milli(lp.onTheWay) + milli(lp.waiting ?? 0);
      if (milli(line.qty) > available) {
        throw badRequest(
          'LOSS_EXCEEDS_IN_TRANSIT',
          `Only ${available / 1000} of ${names.get(line.purchaseOrderItemId)} are still to come on ${where(legRow)}, so ${line.qty} cannot be marked lost.`,
          {
            line: names.get(line.purchaseOrderItemId)!,
            onTheWay: available / 1000,
            asked: Number(line.qty),
          },
        );
      }
    }

    // The costing service's per-ORDERED-unit figure (§2), read in this
    // transaction so a one-connection pool does not wait on itself.
    const costs = await this.costing.computeCycleLandedCosts(cycleId, {
      db: tx,
    });
    const allLosses = cycle.shippingLegs.flatMap((l) => l.losses);
    const losses: ShipmentLoss[] = [];
    for (const line of lines) {
      const item = costs.items.find(
        (i) => i.purchaseOrderItemId === line.purchaseOrderItemId,
      )!;
      // The full unit cost on any leg; the loss that accounts for the
      // line's last units takes the rounding residual (amendment 9).
      const { unitCostEgp, costEgp } = lineEventCost({
        orderedQty: item.qty,
        landedTotalEgp: item.totalLandedCostEgp,
        unitCostEgp: item.landedUnitCostEgp,
        priorReceivedQtys: cycle.inventoryBatches
          .filter((b) => b.sourcePoItemId === line.purchaseOrderItemId)
          .map((b) => b.receivedQty),
        priorLosses: allLosses.filter(
          (x) => x.purchaseOrderItemId === line.purchaseOrderItemId,
        ),
        qty: line.qty,
      });
      const loss = await tx.shipmentLoss.create({
        data: {
          legId,
          purchaseOrderItemId: line.purchaseOrderItemId,
          qty: line.qty,
          unitCostEgp,
          costEgp,
          reason: reason ?? null,
          createdBy: actorId,
          departureId: departureId ?? null,
        },
      });
      losses.push(loss);
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'CREATE',
          entityType: 'ShipmentLoss',
          entityId: loss.id,
          afterJson: loss,
        },
        tx,
      );
    }
    return losses;
  }

  /**
   * DELETE /shipping/losses/:id — the goods turned up after all. The units
   * are on the way again (§1). Refused once the cycle is being settled.
   */
  async takeBackLoss(id: string, actorId: string) {
    if (!isUuid(id)) throw notFound('shipmentLoss');
    const found = await this.prisma.shipmentLoss.findUnique({
      where: { id },
      select: { id: true, leg: { select: { cycleId: true } } },
    });
    if (!found) throw notFound('shipmentLoss');
    const cycleId = found.leg.cycleId;

    const changed = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const loaded = await loadShipment(tx, cycleId);
      if (!loaded) throw notFound('cycle');
      assertOpen(loaded.cycle);
      const loss = await tx.shipmentLoss.findUnique({ where: { id } });
      if (!loss) throw notFound('shipmentLoss');
      // Pieces a handover never brought go back with its All arrived (§1,
      // 2026-11-20): taken back alone, they would be on the way again from a
      // lot that is closed.
      const missing = await tx.missingGoods.findUnique({
        where: { lossId: id },
      });
      if (loss.departureId && !missing) {
        throw badRequest(
          'HANDOVER_LOSS_UNDO_ALL_ARRIVED',
          'These pieces were marked lost when their handover was marked all arrived. Undo All arrived on that handover instead.',
        );
      }
      await assertLossNotRefunded(tx, loss.id);
      if (missing) await this.missingAgain(tx, loaded.cycle, loss, missing.id);

      // Refunds that were undone still name the loss, and the foreign key
      // would refuse the delete. They count toward nothing now; they keep
      // their row, their reversal and both ledger rows, and let go of the
      // loss. Which loss they were for is kept in this take-back's audit.
      const undone = await tx.supplierRefund.findMany({
        where: { shipmentLossId: id, reversedAt: { not: null } },
        select: { id: true },
      });
      if (undone.length > 0) {
        await tx.supplierRefund.updateMany({
          where: { id: { in: undone.map((r) => r.id) } },
          data: { shipmentLossId: null },
        });
      }

      await tx.shipmentLoss.delete({ where: { id } });
      const changed = await syncLegStatuses(tx, cycleId);
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'DELETE',
          entityType: 'ShipmentLoss',
          entityId: id,
          beforeJson: {
            ...loss,
            undoneRefunds: undone.map((r) => r.id),
          },
        },
        tx,
      );
      return changed;
    });

    await this.notifyArrivals(cycleId, changed);
    return { data: { id, deleted: true } };
  }

  /**
   * A loss that came from the missing list goes back on it (§1, 2026-12-30):
   * nobody knows again. On a leg in handovers its pieces also come off the
   * handover's lines, which must still be open.
   */
  private async missingAgain(
    tx: Tx,
    cycle: LoadedShipment,
    loss: ShipmentLoss,
    missingId: string,
  ) {
    if (loss.departureId) {
      const lots = cycle.shippingLegs
        .find((l) => l.id === loss.legId)!
        .departures.filter((d) => d.handover);
      const at = lots.findIndex((d) => d.id === loss.departureId);
      const lot = lots[at];
      if (lot.allArrivedOn) {
        throw badRequest(
          'HANDOVER_ALL_ARRIVED',
          `Handover ${at + 1} was marked all arrived; undo that first.`,
          { handover: at + 1 },
        );
      }
      const line = lot.lines.find(
        (l) => l.purchaseOrderItemId === loss.purchaseOrderItemId,
      )!;
      const left = milli(line.qty) - milli(loss.qty);
      if (left > 0) {
        await tx.shipmentDepartureLine.update({
          where: { id: line.id },
          data: { qty: left / 1000 },
        });
      } else {
        await tx.shipmentDepartureLine.delete({ where: { id: line.id } });
      }
    }
    await tx.missingGoods.update({
      where: { id: missingId },
      data: { lossId: null, closedAt: null, outcome: null },
    });
  }

  // ─── Notifications ─────────────────────────────────────────────────────

  /** Tell the cycle's participants when a leg's goods have all arrived. */
  async notifyArrivals(
    cycleId: string,
    changed: { legId: string; from: string; to: string }[],
  ) {
    const arrived = changed.filter((c) => c.to === 'ARRIVED');
    if (arrived.length === 0) return;
    const participants = await this.prisma.cycleParticipant.findMany({
      where: { cycleId },
    });
    const userIds = participants
      .flatMap((p) => [p.partnerUserId, p.investorUserId])
      .filter(Boolean) as string[];
    if (userIds.length === 0) return;
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
      select: { code: true },
    });
    for (const c of arrived) {
      const leg = await this.prisma.shippingLeg.findUnique({
        where: { id: c.legId },
        select: { sequence: true, origin: true, destination: true },
      });
      if (!leg) continue;
      try {
        await this.notifications.createForMultipleUsers(userIds, {
          eventType: 'SHIPPING_LEG_ARRIVED',
          code: 'SHIPPING_LEG_ARRIVED',
          params: {
            sequence: leg.sequence,
            origin: leg.origin,
            destination: leg.destination,
          },
          payload: {
            legId: c.legId,
            cycleId,
            cycleCode: cycle?.code,
            sequence: leg.sequence,
          },
        });
      } catch (err) {
        this.logger.warn(
          `SHIPPING_LEG_ARRIVED notification failed for leg ${c.legId}: ${(err as Error).message}`,
        );
      }
    }
  }
}
