import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; quantities and costs must not become floats
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { badRequest, notFound } from '../../common/api-error';
import { assertUuid, isUuid } from '../../common/uuid';
import {
  assertInScope,
  cyclesVisibleTo,
  inScope,
  type ScopeViewer,
} from '../../common/investor-scope';
import { lockCycle } from '../../common/shipment-load';
import {
  lockBatches,
  lockBatchesOf,
  takeFromBatch,
} from '../../common/batch-stock';
import { shipmentUnaccounted } from '../../common/shipment-accounted';
import { refreshOpenSettlementStock } from '../../common/unsold-stock';
import {
  assertNotFuture,
  businessDay,
  businessToday,
} from '../../common/dates';
import {
  CARRIED_COST_CATEGORY,
  TRANSFER_CATEGORY,
} from '../../common/ledger-categories';
import { formatMoney } from '../../common/money';
import {
  carryLockedRefusal,
  fifo,
  movableOn,
  planSampleTransferLines,
  planTransferLines,
  sourceRefusal,
  targetRefusal,
  settleMoveTotal,
  transferTotalEgp,
  undoRefusal,
  type PlannedLine,
  type PlannedSampleLine,
  type ShelfBatch,
} from '../../common/stock-transfers';
import { cycleSampleDraws } from '../../common/samples-out';
import { SAMPLES_OPEN_STATUS } from '../../common/samples';
import { cycleCosts } from '../../common/cycle-costs';
import {
  goodsCostEgp,
  grossCostLines,
  movedCostEgp,
  noGoodsCostRefusal,
  planCarriedCosts,
  type PlannedCarriedLine,
} from '../../common/carried-costs';

type Db = Prisma.TransactionClient;

export interface CreateTransferInput {
  toCycleId: string;
  /** The Cairo day the units moved; today when not given. */
  movedOn?: string;
  reason: string;
  lines: { productId: string; qty: number | string }[];
  /**
   * Units out at shops moved too (§8, owner 2026-12-01), per samples order
   * and product. None when not given.
   */
  samples?: { orderId: string; productId: string; qty: number | string }[];
  /**
   * Carry the leftovers' share of this cycle's costs with them (§8, owner
   * 2026-12-01). The form's switch is on by default; a caller that says
   * nothing moves them at landed cost only, as every move did before.
   */
  carryCosts?: boolean;
}

/** What `preview` reads: the move as it would be, nothing written. */
export type PreviewTransferInput = Omit<
  CreateTransferInput,
  'reason' | 'movedOn' | 'toCycleId'
> & { toCycleId?: string };

/** A move worked out: its lines, what it costs, and what it carries. */
export interface TransferPlan {
  lines: (PlannedLine & { arrivedOn: Date | null; createdAt: Date })[];
  samples: (PlannedSampleLine & { arrivedOn: Date | null; createdAt: Date })[];
  total: Prisma.Decimal;
  carry: {
    goodsCostEgp: Prisma.Decimal;
    share: Prisma.Decimal;
    lines: PlannedCarriedLine[];
    totalEgp: Prisma.Decimal;
  } | null;
}

/** A move written: the row, both cycles, and what it was worked out to be. */
export interface MoveResult {
  transfer: { id: string; movedOn: Date };
  from: { id: string; code: string };
  to: { id: string; code: string };
  plan: TransferPlan;
  total: Prisma.Decimal;
}

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);

/** The rows a transfer's ledger pair and movements point back at. */
const REFERENCE = 'STOCK_TRANSFER';

const dayOf = (value?: string) =>
  new Date(`${value ? businessDay(value) : businessToday()}T00:00:00Z`);

/**
 * Leftover stock moved to another cycle at its cost (BUSINESS_LOGIC §8 — owner
 * 2026-10-11, built L5).
 *
 * The giving cycle's batches drop, a new batch on the receiving cycle carries
 * the same unit cost and the same check-in, and two `cycle_transfer` ledger
 * rows record that the cost moved with the goods — no cash, no income, no
 * expense. Undone, never edited (§9).
 *
 * Every write runs in one transaction holding both cycles' locks, in id order
 * so two transfers between the same pair cannot deadlock. Nothing else is
 * called from inside it (LEARNINGS: a one-connection pool); the audit row is
 * written after the commit.
 */
@Injectable()
export class StockTransfersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ─── Reads ────────────────────────────────────────────────────────────

  /**
   * Transfers out of and into a cycle, newest first, each with whether it can
   * still be undone — by the same `undoRefusal` the undo itself runs, so the
   * button is never offered for a move the server would refuse.
   */
  async forCycle(cycleId: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(cycleId)) throw notFound('cycle');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), cycleId);
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
      select: { id: true },
    });
    if (!cycle) throw notFound('cycle');

    const rows = await this.prisma.stockTransfer.findMany({
      where: { OR: [{ fromCycleId: cycleId }, { toCycleId: cycleId }] },
      orderBy: [{ movedOn: 'desc' }, { createdAt: 'desc' }],
      include: TRANSFER_INCLUDE,
    });
    const paid = await this.paidCycles(
      rows.map((r) => r.fromCycleId),
      this.prisma,
    );
    const settled = await this.settledCycles(
      rows.filter((r) => r.carriesCosts).map((r) => r.fromCycleId),
      this.prisma,
    );
    const draws = await this.movedDraws(
      this.prisma,
      rows.flatMap((r) => r.lines),
    );
    const shops = await this.shopsOf(
      this.prisma,
      rows.flatMap((r) => r.lines),
    );
    const carriedOn = await this.carriedOnFrom(this.prisma, rows);
    // An investor sees the giving cycle's goods cost and cost lines only when
    // that cycle is his too (review of PR #25; R1).
    const scope = await cyclesVisibleTo(viewer, this.prisma);

    const shape = (r: (typeof rows)[number]) => {
      const refusal = undoRefusal(
        undoInput(
          r,
          paid.has(r.fromCycleId),
          r.carriesCosts && settled.has(r.fromCycleId),
          draws,
          shops,
          carriedOn(r),
        ),
      );
      const seesGiving = inScope(scope, r.fromCycleId);
      const body = refusal?.getResponse() as
        { code: string; params?: Record<string, string | number> } | undefined;
      return {
        id: r.id,
        status: r.status,
        movedOn: r.movedOn,
        reason: r.reason,
        createdAt: r.createdAt,
        createdBy: personOf(r.actor),
        reversedAt: r.reversedAt,
        reversalReason: r.reversalReason,
        reversedBy: r.reverser ? personOf(r.reverser) : null,
        fromCycle: { id: r.fromCycle.id, code: r.fromCycle.code },
        toCycle: { id: r.toCycle.id, code: r.toCycle.code },
        /**
         * Keep the rest open (§8, 2026-12-01): the move that made the taking
         * cycle the giving one's remainder — "kept open in the remainder",
         * not "moved to another cycle". Its undo is the remainder's own.
         */
        keptOpen: r.toCycle.kind === 'REMAINDER',
        totalCostEgp: transferTotalEgp(r.lines).toFixed(2),
        lines: r.lines.map((l) => ({
          id: l.id,
          productId: l.productId,
          productName: l.product.name,
          sku: l.product.sku,
          sourceBatchId: l.sourceBatchId,
          destBatchId: l.destBatchId,
          qty: D(l.qty).toFixed(3),
          unitCostEgp: D(l.unitCostEgp).toFixed(4),
          costEgp: D(l.costEgp).toFixed(2),
          /** Units out at a shop moved with the leftovers (§8, 2026-12-01). */
          samples: l.sampleOrderId
            ? {
                orderId: l.sampleOrderId,
                shop: shops.get(l.sampleOrderId)?.shop ?? '—',
                orderNo: shops.get(l.sampleOrderId)?.orderNo ?? '',
              }
            : null,
        })),
        /** The leftovers' share of the giving cycle's costs, carried (§8, 2026-12-01). */
        carriesCosts: r.carriesCosts,
        goodsCostEgp:
          r.goodsCostEgp && seesGiving ? D(r.goodsCostEgp).toFixed(2) : null,
        carriedTotalEgp: D(r.carriedTotalEgp).toFixed(2),
        carriedCosts: (r.carriedCosts ?? []).map((c) => ({
          kind: c.kind,
          category: c.category,
          // The line on the giving cycle: that cycle's figure.
          totalEgp: seesGiving ? D(c.totalEgp).toFixed(2) : null,
          carriedEgp: D(c.carriedEgp).toFixed(2),
        })),
        undo:
          r.toCycle.kind === 'REMAINDER'
            ? {
                allowed: false,
                code: 'TRANSFER_UNDO_REMAINDER',
                params: { cycle: r.toCycle.code },
              }
            : body
              ? { allowed: false, code: body.code, params: body.params ?? {} }
              : { allowed: true },
      };
    };

    return {
      data: {
        out: rows.filter((r) => r.fromCycleId === cycleId).map(shape),
        in: rows.filter((r) => r.toCycleId === cycleId).map(shape),
      },
    };
  }

  /**
   * What `cycleId` could hand on now, per product, oldest check-in first —
   * and, when it cannot hand anything on, why (the same refusal `create`
   * throws), so the dialog says it instead of offering a form that will fail.
   */
  async movable(cycleId: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(cycleId)) throw notFound('cycle');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), cycleId);
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
      select: { id: true, code: true, status: true, kind: true },
    });
    if (!cycle) throw notFound('cycle');

    const refusal = await this.sourceGate(this.prisma, cycle);
    const shelf = await this.shelf(this.prisma, cycleId);
    const products = new Map<
      string,
      {
        productId: string;
        productName: string;
        sku: string;
        available: Prisma.Decimal;
        batches: {
          id: string;
          available: string;
          unitCostEgp: string;
          arrivedOn: Date | null;
        }[];
      }
    >();
    for (const b of shelf) {
      const free = movableOn(b);
      if (free.lte(0)) continue;
      const p = products.get(b.productId) ?? {
        productId: b.productId,
        productName: b.productName,
        sku: b.sku,
        available: D(0),
        batches: [],
      };
      p.available = p.available.add(free);
      p.batches.push({
        id: b.id,
        available: free.toFixed(3),
        unitCostEgp: D(b.landedUnitCostEgp).toFixed(4),
        arrivedOn: b.arrivedOn,
      });
      products.set(b.productId, p);
    }
    // Units out at shops (§8, owner 2026-12-01), per samples order and
    // product — the same draws the settlement gate counts.
    const atShops = new Map<
      string,
      {
        orderId: string;
        orderNo: string;
        shop: string;
        branch: string | null;
        productId: string;
        productName: string;
        sku: string;
        available: Prisma.Decimal;
        batches: { id: string; available: string; unitCostEgp: string }[];
      }
    >();
    for (const d of await cycleSampleDraws(this.prisma, cycleId)) {
      const key = `${d.orderId}|${d.productId}`;
      const s = atShops.get(key) ?? {
        orderId: d.orderId,
        orderNo: d.orderNo ?? '',
        shop: d.shop,
        branch: d.branch ?? null,
        productId: d.productId,
        productName: d.productName,
        sku: d.sku ?? '',
        available: D(0),
        batches: [],
      };
      s.available = s.available.add(D(d.qty));
      s.batches.push({
        id: d.batchId,
        available: D(d.qty).toFixed(3),
        unitCostEgp: D(d.landedUnitCostEgp).toFixed(4),
      });
      atShops.set(key, s);
    }
    const body = refusal?.getResponse() as
      | { code: string; message: string; params?: Record<string, unknown> }
      | undefined;
    return {
      data: {
        cycle: { id: cycle.id, code: cycle.code, status: cycle.status },
        refusal: body ?? null,
        products: [...products.values()].map((p) => ({
          ...p,
          available: p.available.toFixed(3),
        })),
        samples: [...atShops.values()].map((x) => ({
          ...x,
          available: x.available.toFixed(3),
        })),
        // Why its costs cannot be carried now, or null (§8, 2026-12-01): the
        // form then offers the switch off, saying why, instead of a refusal
        // at confirm.
        carryRefusal: refusal ? null : await this.carryGate(cycle),
      },
    };
  }

  /** Why `cycle`'s costs cannot be carried with its leftovers now, or null. */
  private async carryGate(cycle: { id: string; code: string }) {
    const no = (await this.settledCycles([cycle.id], this.prisma)).has(cycle.id)
      ? carryLockedRefusal(cycle.code)
      : (await goodsCostEgp(this.prisma, cycle.id)).gt(0)
        ? null
        : noGoodsCostRefusal(cycle.code);
    return (
      (no?.getResponse() as
        | { code: string; message: string; params?: Record<string, unknown> }
        | undefined) ?? null
    );
  }

  /**
   * What a move would be, worked out exactly as `create` works it out and
   * written nowhere (§8, 2026-12-01): its lines, what they cost, and — with
   * the switch on — the table of costs it would carry. The form shows it
   * before confirming; `create` works it out again under its locks and
   * stores what it found then (decision 2026-12-01: the preview is a
   * preview).
   */
  async preview(fromCycleId: string, dto: PreviewTransferInput) {
    assertUuid(fromCycleId, 'cycleId');
    const from = await this.prisma.importCycle.findUnique({
      where: { id: fromCycleId },
      select: { id: true, code: true, status: true, kind: true },
    });
    if (!from) throw notFound('cycle');
    // A remainder keeps its goods: its preview is refused like its move.
    const no = sourceRefusal(from, { paid: false });
    if (no && from.kind === 'REMAINDER') throw no;
    const plan = await this.plan(this.prisma, from, dto);
    return { data: planShape(plan) };
  }

  // ─── Writes ───────────────────────────────────────────────────────────

  async create(fromCycleId: string, dto: CreateTransferInput, actorId: string) {
    assertUuid(fromCycleId, 'cycleId');
    if (!isUuid(dto?.toCycleId)) throw notFound('cycle');
    const reason = String(dto.reason ?? '').trim();
    if (!reason) {
      throw badRequest(
        'TRANSFER_REASON_REQUIRED',
        'Say why the leftovers are moving.',
      );
    }
    assertNotFuture(dto.movedOn, 'STOCK_MOVED');
    checkIds(dto);

    const result = await this.prisma.$transaction(async (tx) => {
      for (const id of [...new Set([fromCycleId, dto.toCycleId])].sort()) {
        await lockCycle(tx, id);
      }
      const from = await tx.importCycle.findUnique({
        where: { id: fromCycleId },
        select: { id: true, code: true, status: true, kind: true },
      });
      if (!from) throw notFound('cycle');
      const to = await tx.importCycle.findUnique({
        where: { id: dto.toCycleId },
        select: { id: true, code: true, status: true, kind: true },
      });
      if (!to) throw notFound('cycle');

      const sourceNo = await this.sourceGate(tx, from);
      if (sourceNo) throw sourceNo;
      const targetNo = targetRefusal(from, to);
      if (targetNo) throw targetNo;
      return this.createIn(tx, from, to, dto, actorId, reason);
    });

    await this.logMove(result, reason, actorId);
    return this.moveAnswer(result);
  }

  /** The audit row a move writes, after its commit (LEARNINGS: one-connection pool). */
  async logMove(result: MoveResult, reason: string, actorId: string) {
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'StockTransfer',
      entityId: result.transfer.id,
      afterJson: {
        from: result.from.code,
        to: result.to.code,
        movedOn: result.transfer.movedOn,
        reason,
        totalCostEgp: result.total.toFixed(2),
        lines: [...result.plan.lines, ...result.plan.samples].map((l) => ({
          productId: l.productId,
          sourceBatchId: l.sourceBatchId,
          qty: l.qty.toFixed(3),
          unitCostEgp: l.unitCostEgp.toFixed(4),
          ...('orderId' in l ? { samplesOrderId: l.orderId } : {}),
        })),
        carriedTotalEgp: result.plan.carry?.totalEgp.toFixed(2) ?? null,
        carriedCosts:
          result.plan.carry?.lines.map((c) => ({
            kind: c.kind,
            category: c.category,
            carriedEgp: c.carriedEgp.toFixed(2),
          })) ?? null,
      },
    });
  }

  /** A move as `create` answers it. */
  moveAnswer(result: MoveResult) {
    return {
      data: {
        id: result.transfer.id,
        fromCycle: { id: result.from.id, code: result.from.code },
        toCycle: { id: result.to.id, code: result.to.code },
        ...planShape(result.plan),
      },
    };
  }

  /**
   * The move itself, inside the caller's transaction, both cycles already
   * locked and gated: `create` for Move leftovers, and Keep the rest open
   * (§8, 2026-12-01), which makes the remainder first — one implementation
   * of a move (CLAUDE.md §11). `keptOpen` only words the ledger rows.
   */
  async createIn(
    tx: Db,
    from: { id: string; code: string; status: string },
    to: { id: string; code: string; status: string },
    dto: CreateTransferInput,
    actorId: string,
    reason: string,
    opts: { keptOpen?: boolean } = {},
  ): Promise<MoveResult> {
    // Each samples order whose units move is claimed first, as the shop's
    // own decisions claim it (sales.service `claimOpenSamples`): a "They're
    // buying" or a return on it now waits for this move, and reads what
    // it left.
    for (const orderId of [
      ...new Set((dto.samples ?? []).map((w) => w.orderId)),
    ].sort()) {
      await tx.saleOrder.updateMany({
        where: { id: orderId, status: SAMPLES_OPEN_STATUS },
        data: { version: { increment: 1 } },
      });
    }
    // The batches of what is moving, after the cycles (the one order every
    // writer takes, common/batch-stock.ts): a sale or a shop's hold on them
    // now waits, so the shelf and holds read next stay true.
    await lockBatchesOf(tx, [
      ...dto.lines.map((w) => w.productId),
      ...(dto.samples ?? []).map((w) => w.productId),
    ]);
    const plan = await this.plan(tx, from, dto);
    const { lines, samples, total, carry } = plan;

    const transfer = await tx.stockTransfer.create({
      data: {
        fromCycleId: from.id,
        toCycleId: to.id,
        movedOn: dayOf(dto.movedOn),
        reason,
        createdBy: actorId,
        carriesCosts: !!carry,
        goodsCostEgp: carry ? carry.goodsCostEgp : null,
        carriedTotalEgp: carry ? carry.totalEgp : 0,
      },
    });

    for (const line of lines) {
      const source = line;
      // Guarded as well as locked: `takeFromBatch`, the one decrement.
      await takeFromBatch(tx, line.sourceBatchId, line.qty, () =>
        badRequest(
          'TRANSFER_MORE_THAN_ON_SHELF',
          `${line.productName} changed on the shelf while it was being moved; try again.`,
          {
            product: line.productName,
            available: '—',
            requested: line.qty.toFixed(3),
          },
        ),
      );
      await tx.inventoryMovement.create({
        data: {
          batchId: line.sourceBatchId,
          movementType: 'TRANSFER_OUT',
          qtyDelta: line.qty.neg(),
          referenceType: REFERENCE,
          referenceId: transfer.id,
          createdBy: actorId,
        },
      });

      // The same goods on the other cycle: same cost, same check-in, so
      // they still sell first (§3), and a link back to where they came from.
      const dest = await tx.inventoryBatch.create({
        data: {
          cycleId: to.id,
          productId: line.productId,
          transferredFromBatchId: line.sourceBatchId,
          arrivedOn: source.arrivedOn,
          createdAt: source.createdAt,
          receivedQty: line.qty,
          remainingQty: line.qty,
          saleableQty: line.qty,
          landedUnitCostEgp: line.unitCostEgp,
          verificationStatus: 'VERIFIED',
        },
      });
      await tx.inventoryMovement.create({
        data: {
          batchId: dest.id,
          movementType: 'TRANSFER_IN',
          qtyDelta: line.qty,
          referenceType: REFERENCE,
          referenceId: transfer.id,
          createdBy: actorId,
        },
      });
      await tx.stockTransferLine.create({
        data: {
          transferId: transfer.id,
          productId: line.productId,
          sourceBatchId: line.sourceBatchId,
          destBatchId: dest.id,
          qty: line.qty,
          unitCostEgp: line.unitCostEgp,
          costEgp: line.costEgp,
        },
      });
    }

    // Units out at a shop (§8, owner 2026-12-01): they stay at the shop.
    // The moved batch on the taking cycle receives them with nothing on its
    // shelf, and the shop's draw is pointed at it — so a later "They're
    // buying", return or write-off lands on the taking cycle. The giving
    // batch gives up nothing on its shelf: those units left it when they
    // went to the shop.
    // The draws written below belong to samples orders this transaction
    // claimed above (the `saleOrder.updateMany` version bump, as
    // sales.service `claimOpenSamples` does), so no shop decision reads or
    // cuts them meanwhile; their batches are locked too.
    for (const line of samples) {
      let allocationId = line.allocationId;
      if (line.qty.lt(line.drawQty)) {
        // Part of a draw: cut it, as the shop's decisions cut one, and give
        // the part that moves a draw of its own. The cost is split, not
        // rounded twice: the two parts add up to the draw's cost exactly,
        // and undo puts them back together.
        const draw = await tx.saleItemAllocation.findUniqueOrThrow({
          where: { id: line.allocationId },
          select: { saleItemId: true, unitCostEgp: true, cogsEgp: true },
        });
        const partCogs = line.qty
          .mul(draw.unitCostEgp)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        await tx.saleItemAllocation.update({
          where: { id: line.allocationId },
          data: {
            qty: line.drawQty.sub(line.qty),
            cogsEgp: D(draw.cogsEgp).sub(partCogs),
          },
        });
        const part = await tx.saleItemAllocation.create({
          data: {
            saleItemId: draw.saleItemId,
            inventoryBatchId: line.sourceBatchId,
            qty: line.qty,
            unitCostEgp: draw.unitCostEgp,
            cogsEgp: partCogs,
          },
        });
        allocationId = part.id;
      }
      const dest = await tx.inventoryBatch.create({
        data: {
          cycleId: to.id,
          productId: line.productId,
          transferredFromBatchId: line.sourceBatchId,
          arrivedOn: line.arrivedOn,
          createdAt: line.createdAt,
          receivedQty: line.qty,
          remainingQty: 0,
          saleableQty: 0,
          landedUnitCostEgp: line.unitCostEgp,
          verificationStatus: 'VERIFIED',
        },
      });
      // Its history adds up: in with the move, out at the shop.
      await tx.inventoryMovement.create({
        data: {
          batchId: dest.id,
          movementType: 'TRANSFER_IN',
          qtyDelta: line.qty,
          referenceType: REFERENCE,
          referenceId: transfer.id,
          createdBy: actorId,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          batchId: dest.id,
          movementType: 'SAMPLE_OUT',
          qtyDelta: line.qty.neg(),
          referenceType: 'SAMPLES_ORDER',
          referenceId: line.orderId,
          createdBy: actorId,
        },
      });
      await tx.saleItemAllocation.update({
        where: { id: allocationId },
        data: { inventoryBatchId: dest.id },
      });
      await tx.stockTransferLine.create({
        data: {
          transferId: transfer.id,
          productId: line.productId,
          sourceBatchId: line.sourceBatchId,
          destBatchId: dest.id,
          qty: line.qty,
          unitCostEgp: line.unitCostEgp,
          costEgp: line.costEgp,
          sampleOrderId: line.orderId,
          sampleAllocationId: allocationId,
        },
      });
    }

    // The costs carried, line by line, frozen (§8, 2026-12-01).
    if (carry) {
      let position = 0;
      for (const c of carry.lines) {
        await tx.stockTransferCarriedCost.create({
          data: {
            transferId: transfer.id,
            position: position++,
            kind: c.kind,
            category: c.category,
            totalEgp: c.totalEgp,
            carriedEgp: c.carriedEgp,
          },
        });
      }
    }

    // The cost moves with the goods: A recovers it, B takes it on. Not
    // cash, not income, not an expense (ledger-categories.ts).
    await this.ledgerPair(tx, {
      transferId: transfer.id,
      from,
      to,
      total,
      actorId,
      type: 'STOCK_TRANSFER',
      category: TRANSFER_CATEGORY,
      reason: opts.keptOpen
        ? `Leftover stock of ${from.code} kept open in its remainder ${to.code} at landed cost (${formatMoney(total)} EGP)`
        : `Leftover stock moved from ${from.code} to ${to.code} at landed cost (${formatMoney(total)} EGP)`,
    });
    // And their share of A's costs (§8, 2026-12-01), the same way: A's
    // costs down, B's up. Not cash, not income, not an expense business-
    // wide (ledger-categories.ts) — each cycle's profit reads the carry from
    // the lines above, never from these rows.
    if (carry && !carry.totalEgp.isZero()) {
      await this.ledgerPair(tx, {
        transferId: transfer.id,
        from,
        to,
        total: carry.totalEgp,
        actorId,
        type: 'STOCK_TRANSFER',
        category: CARRIED_COST_CATEGORY,
        reason: `${from.code}'s costs carried to ${to.code} with its leftovers (${formatMoney(carry.totalEgp)} EGP)`,
      });
    }

    await refreshOpenSettlementStock(tx, from.id);
    await refreshOpenSettlementStock(tx, to.id);

    return { transfer, from, to, plan, total };
  }

  /**
   * Put the units back where they came from (§8: only while none of them has
   * sold in B and A has not been paid out). B's batches go — nothing depends
   * on them, which is what the gate establishes — and the ledger pair is
   * balanced by its mirror, never edited (§9).
   */
  async undo(transferId: string, reasonIn: string, actorId: string) {
    if (!isUuid(transferId)) throw notFound('stockTransfer');
    const reason = String(reasonIn ?? '').trim();
    if (!reason) {
      throw badRequest(
        'TRANSFER_REASON_REQUIRED',
        'Say why the move is being undone.',
      );
    }
    const head = await this.prisma.stockTransfer.findUnique({
      where: { id: transferId },
      select: {
        fromCycleId: true,
        toCycleId: true,
        toCycle: { select: { code: true, kind: true } },
      },
    });
    if (!head) throw notFound('stockTransfer');
    // The move that kept a remainder open is undone with the remainder
    // (§8, 2026-12-01: Undo keep open), never on its own.
    if (head.toCycle.kind === 'REMAINDER') {
      throw keptOpenUndoRefusal(head.toCycle.code);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      for (const id of [
        ...new Set([head.fromCycleId, head.toCycleId]),
      ].sort()) {
        await lockCycle(tx, id);
      }
      return this.undoIn(tx, transferId, reason, actorId);
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'REVERSE',
      entityType: 'StockTransfer',
      entityId: result.id,
      beforeJson: { status: 'ACTIVE' },
      afterJson: { status: 'REVERSED', reason },
    });

    return { data: { id: result.id, status: 'REVERSED' } };
  }

  /**
   * The undo itself, inside the caller's transaction with both cycles
   * locked: `undo`, and Undo keep open (§8, 2026-12-01). Every refusal of
   * `undoRefusal` applies to both.
   */
  async undoIn(tx: Db, transferId: string, reason: string, actorId: string) {
    const t = await tx.stockTransfer.findUnique({
      where: { id: transferId },
      include: TRANSFER_INCLUDE,
    });
    if (!t) throw notFound('stockTransfer');
    // Samples orders whose units moved are claimed first, as the shop's
    // decisions claim them (see `create`), so none is decided underneath.
    for (const orderId of [
      ...new Set(
        t.lines.map((l) => l.sampleOrderId).filter((id): id is string => !!id),
      ),
    ].sort()) {
      await tx.saleOrder.updateMany({
        where: { id: orderId, status: SAMPLES_OPEN_STATUS },
        data: { version: { increment: 1 } },
      });
    }
    const paid = await this.paidCycles([t.fromCycleId], tx);
    const settled = t.carriesCosts
      ? await this.settledCycles([t.fromCycleId], tx)
      : new Set<string>();
    const draws = await this.movedDraws(tx, t.lines);
    const shops = await this.shopsOf(tx, t.lines);
    const carriedOn = await this.carriedOnFrom(tx, [t]);
    const refusal = undoRefusal(
      undoInput(
        t,
        paid.has(t.fromCycleId),
        settled.has(t.fromCycleId),
        draws,
        shops,
        carriedOn(t),
      ),
    );
    if (refusal) throw refusal;

    // Both sides of every line, locked once in id order before any is
    // written (§3, 2026-11-29; common/batch-stock.ts), so an undo and a sale
    // meeting on these batches queue rather than deadlock.
    await lockBatches(
      tx,
      t.lines.flatMap((l) =>
        l.destBatchId ? [l.sourceBatchId, l.destBatchId] : [l.sourceBatchId],
      ),
    );

    for (const line of t.lines) {
      const qty = D(line.qty);
      if (line.sampleAllocationId) {
        // Units out at a shop: the draw goes back to the batch it left, the
        // moved batch — holding nothing else, the gate saw — goes. Its
        // samples order was claimed above, like a shop decision claims it.
        // A draw the move cut off another is put back into it, quantity and
        // cost added exactly; otherwise it is pointed back.
        const moved = await tx.saleItemAllocation.findUniqueOrThrow({
          where: { id: line.sampleAllocationId },
          select: { saleItemId: true, qty: true, cogsEgp: true },
        });
        const sibling = await tx.saleItemAllocation.findFirst({
          where: {
            saleItemId: moved.saleItemId,
            inventoryBatchId: line.sourceBatchId,
            id: { not: line.sampleAllocationId },
          },
          select: { id: true, qty: true, cogsEgp: true },
        });
        if (sibling) {
          await tx.saleItemAllocation.update({
            where: { id: sibling.id },
            data: {
              qty: D(sibling.qty).add(moved.qty),
              cogsEgp: D(sibling.cogsEgp).add(moved.cogsEgp),
            },
          });
          await tx.saleItemAllocation.delete({
            where: { id: line.sampleAllocationId },
          });
        } else {
          await tx.saleItemAllocation.update({
            where: { id: line.sampleAllocationId },
            data: { inventoryBatchId: line.sourceBatchId },
          });
        }
        await tx.inventoryMovement.deleteMany({
          where: { batchId: line.destBatchId! },
        });
        await tx.stockTransferLine.update({
          where: { id: line.id },
          data: { destBatchId: null },
        });
        const goneSample = await tx.inventoryBatch.deleteMany({
          where: {
            id: line.destBatchId!,
            remainingQty: 0,
            saleableQty: 0,
            saleItemAllocations: { none: {} },
            reservations: { none: {} },
            damages: { none: {} },
          },
        });
        if (goneSample.count !== 1) {
          throw badRequest(
            'TRANSFER_UNDO_SAMPLES_CHANGED',
            `The ${line.product.name} moved to ${t.toCycle.code} while at a shop has been bought, returned or written off since; the move is permanent now.`,
            {
              product: line.product.name,
              shop: shops.get(line.sampleOrderId!)?.shop ?? '—',
              cycle: t.toCycle.code,
            },
          );
        }
        continue;
      }
      // Remove the moved batch only as it was made: untouched since.
      await tx.inventoryMovement.deleteMany({
        where: { batchId: line.destBatchId! },
      });
      await tx.stockTransferLine.update({
        where: { id: line.id },
        data: { destBatchId: null },
      });
      const gone = await tx.inventoryBatch.deleteMany({
        where: {
          id: line.destBatchId!,
          remainingQty: qty,
          saleableQty: qty,
          saleItemAllocations: { none: {} },
          reservations: { none: {} },
          damages: { none: {} },
        },
      });
      if (gone.count !== 1) {
        throw badRequest(
          'TRANSFER_UNITS_SOLD',
          `Some of the ${line.product.name} moved to ${t.toCycle.code} has been sold or used there; the move is permanent now.`,
          { product: line.product.name, cycle: t.toCycle.code },
        );
      }
      await tx.inventoryBatch.update({
        where: { id: line.sourceBatchId },
        data: {
          saleableQty: { increment: qty },
          remainingQty: { increment: qty },
        },
      });
      await tx.inventoryMovement.create({
        data: {
          batchId: line.sourceBatchId,
          movementType: 'TRANSFER_IN',
          qtyDelta: qty,
          referenceType: REFERENCE,
          referenceId: t.id,
          createdBy: actorId,
        },
      });
    }

    // Every pair the move wrote — its cost, and the costs it carried —
    // balanced by its mirror, in its own category.
    const originals = await tx.financialTransaction.findMany({
      where: {
        relatedType: REFERENCE,
        relatedId: t.id,
        reversalOfId: null,
        type: 'STOCK_TRANSFER',
      },
    });
    for (const o of originals) {
      await tx.financialTransaction.create({
        data: {
          type: 'STOCK_TRANSFER_REVERSAL',
          category: o.category,
          direction: o.direction === 'INFLOW' ? 'OUTFLOW' : 'INFLOW',
          amount: o.amount,
          currency: o.currency,
          cycleId: o.cycleId,
          relatedType: REFERENCE,
          relatedId: t.id,
          reversalOfId: o.id,
          reason: `Undone: ${reason}`,
          createdBy: actorId,
        },
      });
    }

    await tx.stockTransfer.update({
      where: { id: t.id },
      data: {
        status: 'REVERSED',
        reversedAt: new Date(),
        reversedBy: actorId,
        reversalReason: reason,
      },
    });

    await refreshOpenSettlementStock(tx, t.fromCycleId);
    await refreshOpenSettlementStock(tx, t.toCycleId);
    return t;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────

  /** Why this cycle cannot hand leftovers on now, or null. */
  async sourceGate(
    db: Db | PrismaService,
    cycle: { id: string; code: string; status: string; kind?: string },
  ) {
    const paid = await this.paidCycles([cycle.id], db);
    const no = sourceRefusal(cycle, { paid: paid.has(cycle.id) });
    if (no) return no;
    const open = await shipmentUnaccounted(db, cycle.id);
    if (open) {
      return badRequest(
        'TRANSFER_SOURCE_NOT_ACCOUNTED',
        `Cycle ${open.cycle} still has ${open.onTheWay} unit(s) on the way and ${open.waiting} delivered but not received; account for every unit before moving leftovers.`,
        { cycle: open.cycle, onTheWay: open.onTheWay, waiting: open.waiting },
      );
    }
    return null;
  }

  /**
   * Work a move out — shelf lines, units at shops, and what it carries —
   * reading through `db` and writing nothing. `create` runs it under its
   * locks, `preview` without; the same arithmetic either way.
   */
  async plan(
    db: Db | PrismaService,
    from: { id: string; code: string },
    dto: PreviewTransferInput,
  ): Promise<TransferPlan> {
    checkIds(dto);
    const wanted = dto.lines;
    const wantedSamples = dto.samples ?? [];
    if (wanted.length === 0 && wantedSamples.length === 0) {
      throw badRequest(
        'TRANSFER_NO_LINES',
        'Say how many of which product to move.',
      );
    }
    const shelf = await this.shelf(db, from.id);
    const byId = new Map(shelf.map((b) => [b.id, b]));
    const lines =
      wanted.length === 0
        ? []
        : planTransferLines(
            shelf,
            wanted,
            await this.productNames(
              db,
              wanted.map((w) => w.productId),
            ),
          ).map((l) => ({
            ...l,
            arrivedOn: byId.get(l.sourceBatchId)!.arrivedOn,
            createdAt: byId.get(l.sourceBatchId)!.createdAt,
          }));

    let samples: TransferPlan['samples'] = [];
    if (wantedSamples.length > 0) {
      const draws = await cycleSampleDraws(db, from.id);
      const planned = planSampleTransferLines(draws, wantedSamples);
      const batches = await db.inventoryBatch.findMany({
        where: {
          id: { in: [...new Set(planned.map((l) => l.sourceBatchId))] },
        },
        select: { id: true, arrivedOn: true, createdAt: true },
      });
      const batchOf = new Map(batches.map((b) => [b.id, b]));
      samples = planned.map((l) => ({
        ...l,
        arrivedOn: batchOf.get(l.sourceBatchId)?.arrivedOn ?? null,
        createdAt: batchOf.get(l.sourceBatchId)?.createdAt ?? new Date(),
      }));
    }
    // The lines are stored in this order: the last takes the residual.
    const total = settleMoveTotal([...lines, ...samples]);

    let carry: TransferPlan['carry'] = null;
    if (dto.carryCosts) {
      // An agreed split is not reopened by a carry (decision 2026-12-01).
      const settled = await this.settledCycles([from.id], db);
      if (settled.has(from.id)) throw carryLockedRefusal(from.code);
      const goods = await goodsCostEgp(db, from.id);
      const costs = await cycleCosts(db, from.id);
      // Every earlier move out that stands, carrying or not: this move takes
      // the slice after theirs (cumulative sizing, `planCarriedCosts`).
      const before = await db.stockTransferLine.findMany({
        where: { transfer: { fromCycleId: from.id, status: 'ACTIVE' } },
        select: { qty: true, unitCostEgp: true },
      });
      const planned = planCarriedCosts({
        lines: grossCostLines(costs.costLines),
        movedEgp: movedCostEgp([...lines, ...samples]),
        movedBeforeEgp: movedCostEgp(before),
        goodsCostEgp: goods,
        cycleCode: from.code,
      });
      carry = { goodsCostEgp: goods, ...planned };
    }
    return { lines, samples, total, carry };
  }

  /**
   * For each move, a later move out of its taking cycle that carried costs
   * and stands — that one's taking cycle code — or null (`TRANSFER_UNDO_CARRIED_ON`).
   */
  private async carriedOnFrom(
    db: Db | PrismaService,
    moves: { toCycleId: string; createdAt: Date; status: string }[],
  ) {
    const takers = [
      ...new Set(
        moves.filter((m) => m.status === 'ACTIVE').map((m) => m.toCycleId),
      ),
    ];
    const later =
      takers.length === 0
        ? []
        : await db.stockTransfer.findMany({
            where: { OR: takers.map((id) => ({ fromCycleId: id })) },
            select: {
              fromCycleId: true,
              status: true,
              carriesCosts: true,
              createdAt: true,
              toCycle: { select: { code: true } },
            },
          });
    return (m: { toCycleId: string; createdAt: Date }) =>
      later.find(
        (x) =>
          x.fromCycleId === m.toCycleId &&
          x.status === 'ACTIVE' &&
          x.carriesCosts &&
          x.createdAt > m.createdAt,
      )?.toCycle.code ?? null;
  }

  /** Cycles among `ids` with an APPROVED or PAID settlement — split agreed (§8). */
  private async settledCycles(ids: string[], db: Db | PrismaService) {
    const out = new Set<string>();
    for (const id of new Set(ids)) {
      const agreed = await db.settlement.findFirst({
        where: { cycleId: id, status: { in: ['APPROVED', 'PAID'] } },
        select: { id: true },
      });
      if (agreed) out.add(id);
    }
    return out;
  }

  /** The draws moved samples lines pointed at, as they are now (§8, 2026-12-01). */
  private async movedDraws(
    db: Db | PrismaService,
    lines: { sampleAllocationId: string | null }[],
  ) {
    const ids = lines
      .map((l) => l.sampleAllocationId)
      .filter((id): id is string => !!id);
    if (ids.length === 0) return new Map<string, MovedDraw>();
    const rows = await db.saleItemAllocation.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        qty: true,
        inventoryBatchId: true,
        saleItem: { select: { saleOrder: { select: { status: true } } } },
      },
    });
    return new Map<string, MovedDraw>(
      rows.map((r) => [
        r.id,
        {
          batchId: r.inventoryBatchId,
          qty: r.qty,
          orderStatus: r.saleItem.saleOrder.status,
        },
      ]),
    );
  }

  /** The shop each moved samples order is at, by order id. */
  private async shopsOf(
    db: Db | PrismaService,
    lines: { sampleOrderId: string | null }[],
  ) {
    const ids = [
      ...new Set(
        lines.map((l) => l.sampleOrderId).filter((id): id is string => !!id),
      ),
    ];
    if (ids.length === 0) return new Map<string, Shop>();
    const orders = await db.saleOrder.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        orderNo: true,
        customer: { select: { displayName: true } },
      },
    });
    return new Map<string, Shop>(
      orders.map((o) => [
        o.id,
        { shop: o.customer.displayName, orderNo: o.orderNo },
      ]),
    );
  }

  /** Cycles among `ids` with a PAID settlement — paid out (§8). */
  private async paidCycles(ids: string[], db: Db | PrismaService) {
    const out = new Set<string>();
    for (const id of new Set(ids)) {
      const paid = await db.settlement.findFirst({
        where: { cycleId: id, status: { in: ['PAID'] } },
        select: { id: true },
      });
      if (paid) out.add(id);
    }
    return out;
  }

  /** The cycle's verified, sellable batches, each with its live holds. */
  private async shelf(
    db: Db | PrismaService,
    cycleId: string,
  ): Promise<(ShelfBatch & { sku: string; arrivedOn: Date | null })[]> {
    const batches = await db.inventoryBatch.findMany({
      where: {
        cycleId,
        verificationStatus: 'VERIFIED',
        saleableQty: { gt: 0 },
      },
      include: { product: { select: { name: true, sku: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const holds =
      batches.length === 0
        ? []
        : await db.inventoryReservation.findMany({
            where: {
              status: 'ACTIVE',
              batchId: { in: batches.map((b) => b.id) },
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            select: {
              batchId: true,
              qty: true,
              // Whose request it is, so a refusal names the shop (spec 18).
              orderRequest: {
                select: { customer: { select: { displayName: true } } },
              },
            },
          });
    const held = new Map<string, Prisma.Decimal>();
    const heldFor = new Map<string, Set<string>>();
    for (const h of holds) {
      held.set(h.batchId, (held.get(h.batchId) ?? D(0)).add(h.qty));
      const shop = h.orderRequest?.customer?.displayName;
      if (shop) {
        heldFor.set(h.batchId, (heldFor.get(h.batchId) ?? new Set()).add(shop));
      }
    }
    return fifo(
      batches.map((b) => ({
        id: b.id,
        productId: b.productId,
        productName: b.product?.name ?? b.productId,
        sku: b.product?.sku ?? '',
        saleableQty: b.saleableQty,
        heldQty: held.get(b.id) ?? D(0),
        heldFor: [...(heldFor.get(b.id) ?? [])],
        landedUnitCostEgp: b.landedUnitCostEgp,
        createdAt: b.createdAt,
        arrivedOn: b.arrivedOn ?? null,
      })),
    );
  }

  /** Names for products the cycle has none of, so the refusal names them. */
  private async productNames(db: Db | PrismaService, ids: string[]) {
    const names = new Map<string, string>();
    for (const id of new Set(ids)) {
      const p = await db.product.findUnique({
        where: { id },
        select: { name: true },
      });
      if (!p) throw notFound('product');
      names.set(id, p.name);
    }
    return names;
  }

  private async ledgerPair(
    tx: Db,
    p: {
      transferId: string;
      from: { id: string; code: string };
      to: { id: string; code: string };
      total: Prisma.Decimal;
      actorId: string;
      type: string;
      category: string;
      reason: string;
    },
  ) {
    // A gain carried (a negative total) runs the other way round.
    const amount = p.total
      .abs()
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const giving = p.total.isNegative() ? 'OUTFLOW' : 'INFLOW';
    const taking = p.total.isNegative() ? 'INFLOW' : 'OUTFLOW';
    for (const [cycleId, direction] of [
      [p.from.id, giving],
      [p.to.id, taking],
    ] as const) {
      await tx.financialTransaction.create({
        data: {
          type: p.type,
          category: p.category,
          direction,
          amount,
          currency: 'EGP',
          cycleId,
          relatedType: REFERENCE,
          relatedId: p.transferId,
          reason: p.reason,
          createdBy: p.actorId,
        },
      });
    }
  }
}

const PERSON = {
  select: {
    id: true,
    email: true,
    partner: { select: { displayName: true } },
  },
} as const;

const TRANSFER_INCLUDE = {
  fromCycle: { select: { id: true, code: true, status: true, kind: true } },
  carriedCosts: { orderBy: { position: 'asc' } },
  toCycle: { select: { id: true, code: true, status: true, kind: true } },
  actor: PERSON,
  reverser: PERSON,
  lines: {
    orderBy: { id: 'asc' },
    include: {
      product: { select: { name: true, sku: true } },
      destBatch: {
        select: {
          remainingQty: true,
          saleableQty: true,
          reservedQty: true,
          _count: {
            select: {
              saleItemAllocations: true,
              reservations: true,
              returnItems: true,
              // Moved on again by a transfer that stands.
              transferLinesOut: { where: { transfer: { status: 'ACTIVE' } } },
              // Any damage marked on it, even one since undone: the batch has
              // history of its own (§3, GUESS 2026-11-28), and its row would
              // keep the batch from being removed.
              damages: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.StockTransferInclude;

type LoadedTransfer = Prisma.StockTransferGetPayload<{
  include: typeof TRANSFER_INCLUDE;
}>;

function personOf(u: {
  id: string;
  email: string;
  partner?: { displayName: string } | null;
}) {
  return { id: u.id, name: u.partner?.displayName ?? u.email };
}

interface MovedDraw {
  batchId: string;
  qty: Prisma.Decimal.Value;
  orderStatus: string;
}

interface Shop {
  shop: string;
  orderNo: string;
}

/** The keep-open move is undone by Undo keep open, with its remainder. */
function keptOpenUndoRefusal(code: string) {
  return badRequest(
    'TRANSFER_UNDO_REMAINDER',
    `This move kept ${code} open; undo it with "Undo keep open" on the remainder.`,
    { cycle: code },
  );
}

/** Ids the caller named are ids, before anything is read (rule: 404, never 500). */
function checkIds(dto: PreviewTransferInput) {
  if (!Array.isArray(dto?.lines)) dto.lines = [];
  for (const w of dto.lines) {
    if (!isUuid(w?.productId)) throw notFound('product');
  }
  if (dto.samples !== undefined && !Array.isArray(dto.samples)) {
    dto.samples = [];
  }
  for (const w of dto.samples ?? []) {
    if (!isUuid(w?.productId)) throw notFound('product');
    if (!isUuid(w?.orderId)) throw notFound('saleOrder');
  }
}

/** A plan as the form and the create answer show it. */
export function planShape(plan: TransferPlan) {
  const line = (l: PlannedLine) => ({
    productId: l.productId,
    productName: l.productName,
    sourceBatchId: l.sourceBatchId,
    qty: l.qty.toFixed(3),
    unitCostEgp: l.unitCostEgp.toFixed(4),
    costEgp: l.costEgp.toFixed(2),
  });
  return {
    totalCostEgp: plan.total.toFixed(2),
    lines: plan.lines.map(line),
    samples: plan.samples.map((l) => ({
      ...line(l),
      orderId: l.orderId,
      shop: l.shop,
    })),
    carry: plan.carry
      ? {
          goodsCostEgp: plan.carry.goodsCostEgp.toFixed(2),
          /** moved ÷ goods, exact to 6 places — for display; every line uses the exact ratio. */
          share: plan.carry.share.toDecimalPlaces(6).toFixed(6),
          totalEgp: plan.carry.totalEgp.toFixed(2),
          lines: plan.carry.lines.map((c) => ({
            kind: c.kind,
            category: c.category,
            totalEgp: c.totalEgp.toFixed(2),
            carriedEgp: c.carriedEgp.toFixed(2),
          })),
        }
      : null,
  };
}

/** A loaded transfer as `undoRefusal` reads it. */
function undoInput(
  t: LoadedTransfer,
  fromPaid: boolean,
  carryLocked: boolean,
  draws: Map<string, MovedDraw>,
  shops: Map<string, Shop>,
  carriedOnTo: string | null,
) {
  return {
    status: t.status,
    from: t.fromCycle,
    fromPaid,
    to: t.toCycle,
    carryLocked,
    carriedOnTo,
    lines: t.lines.map((l) => ({
      productName: l.product.name,
      qty: l.qty,
      sample: l.sampleAllocationId
        ? {
            shop: shops.get(l.sampleOrderId ?? '')?.shop ?? '—',
            draw: ((d: MovedDraw | undefined) =>
              d
                ? {
                    onMovedBatch: d.batchId === l.destBatchId,
                    qty: d.qty,
                    orderStatus: d.orderStatus,
                  }
                : null)(draws.get(l.sampleAllocationId)),
          }
        : null,
      dest: l.destBatch
        ? {
            remainingQty: l.destBatch.remainingQty,
            saleableQty: l.destBatch.saleableQty,
            reservedQty: l.destBatch.reservedQty,
            allocations: l.destBatch._count.saleItemAllocations,
            reservations: l.destBatch._count.reservations,
            returns: l.destBatch._count.returnItems,
            movedOn: l.destBatch._count.transferLinesOut,
            damages: l.destBatch._count.damages,
          }
        : null,
    })),
  };
}
