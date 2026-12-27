import {
  assertHandoverFreightPaid,
  cycleFreightIsEstimate,
} from '../../common/leg-handovers';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  PaginationDto,
  pageSize,
  cursorPage,
} from '../../common/dto/pagination.dto';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CostingService } from '../costing/costing.service';
import {
  distributeCycleProfit,
  participantInputsOf,
  summarizeCyclePnl,
  ParticipantInput,
} from './settlement-math';
import { GONE_WITH_RETURN, goneCostEgp } from '../../common/gone-with-returns';
import { formatMoney, formatQty } from '../../common/money';

import { badRequest, notFound } from '../../common/api-error';
import { fundingChangedSince } from '../../common/funding-lock';
import {
  COST_RECOVERY_CATEGORIES,
  NOT_OPERATING_EXPENSE,
  OTHER_INCOME_CATEGORIES,
} from '../../common/ledger-categories';
import { cycleWriteOffsEgp } from '../../common/cycle-losses';
import { cycleCosts } from '../../common/cycle-costs';
import { carriedCostLines, carriedCostRows } from '../../common/carried-costs';
import { STANDING_DAMAGE } from '../../common/stock-damage';
import { assertCycleHasNoSamplesOut } from '../../common/samples-out';
import { lockCycle } from '../../common/shipment-load';
import { assertShipmentAccounted } from '../../common/shipment-accounted';
import { assertLendersRepaid } from '../../common/lender-debt';
import {
  assertInScope,
  cycleIdWhere,
  cyclesVisibleTo,
  ownParticipantIds,
  type ScopeViewer,
} from '../../common/investor-scope';
import { isUuid } from '../../common/uuid';
import { ENTRY_ORDER } from '../../common/entry-order';
import { settlementWarnings } from './settlement-warnings';
import { unsoldStock } from '../../common/unsold-stock';
import { assertDayRange, businessDay, businessToday } from '../../common/dates';
import {
  STANDING_MOVEMENT,
  accountPots,
  assertUntiedCovers,
  lockAccounts,
} from '../../common/partner-account';
import {
  buildPayoutBreakdown,
  isStoredCostBreakdown,
  type CycleCostLine,
  type PayoutBreakdown,
} from '../../common/payout-breakdown';
import {
  fixRunningCostShares,
  loadRunningCosts,
  lockRunningCosts,
  periodOf,
  planRunningCostCharges,
  summariseRunningCosts,
  thisQuarter,
  type PlannedCharge,
} from '../../common/running-costs';
import { RUNNING_COST_SHARE_CATEGORY } from '../../common/ledger-categories';
import { cycleTransfersOutEgp } from '../../common/stock-transfers';
import {
  SETTLED_PART,
  dropOpenCycleParts,
  sharedRunningCosts,
} from '../../common/running-cost-allocation';
import {
  PROFIT_DRAWN_COMPONENT,
  STANDING_DRAW,
  deductionsFor,
  owedAfterPayout,
} from '../../common/profit-draws';
import { CAPITAL_TAKEN_EARLY_COMPONENT } from '../../common/capital-back-early';
import { recordContributionChange } from '../../common/contribution-ledger';
import {
  REMAINDER_OWED_COMPONENT,
  leftInFromPayout,
  remainderParentNotPaidRefusal,
  stillOwedIntoRemainder,
} from '../../common/cycle-remainder';
import {
  assertNoRemainderActivity,
  openRemainderOf,
  remainderFundedBy,
  assertRemainderSettlementCurrent,
  putInByParticipant,
  withdrawLeftIn,
} from '../../common/remainder-reads';

/**
 * What a participant is actually handed: capital back, their profit share
 * (already net of any fee charged to them), any fee they receive, and — since
 * L7 — less the running costs his payout took (RUNNING_COSTS, negative), and
 * since 2026-11-08 less the profit he already took (PROFIT_DRAWN, negative)
 * and the capital he already took back (CAPITAL_TAKEN_EARLY, negative).
 *
 * The INVESTOR_FEE line is a memo of what was deducted — the deduction is
 * already inside that participant's PROFIT_SHARE. Counting it again makes the
 * payouts disagree with both the settlement screen and settlement-math, and
 * the total stops reconciling to capital plus profit.
 */
const PAYABLE_COMPONENTS = [
  'CAPITAL_RETURN',
  'PROFIT_SHARE',
  'INVESTOR_FEE_RECEIVED',
  'RUNNING_COSTS',
  PROFIT_DRAWN_COMPONENT,
  CAPITAL_TAKEN_EARLY_COMPONENT,
  // Capital share of a remainder he never put in (§8, 2026-12-01), negative.
  REMAINDER_OWED_COMPONENT,
];

/** Sum the payable lines per participant. */
function payableByParticipant(
  lines: {
    participantId: string;
    component: string;
    amount: Prisma.Decimal.Value;
  }[],
): Map<string, Prisma.Decimal> {
  const payouts = new Map<string, Prisma.Decimal>();
  for (const line of lines) {
    if (!PAYABLE_COMPONENTS.includes(line.component)) continue;
    payouts.set(
      line.participantId,
      (payouts.get(line.participantId) ?? new Prisma.Decimal(0)).add(
        new Prisma.Decimal(line.amount),
      ),
    );
  }
  return payouts;
}

/**
 * Each core partner's payout on a settlement, by user — what his share of the
 * running costs may take from (§8, L7). A temporary investor is not in it, so
 * is never charged; nor is a core partner's own money put in as an investor.
 */
function corePartnerPayouts(
  lines: {
    participantId: string;
    component: string;
    amount: Prisma.Decimal.Value;
    participant: { participantType: string; partnerUserId: string | null };
  }[],
) {
  const payouts = payableByParticipant(lines);
  const capacities = new Map<string, Prisma.Decimal>();
  const participantOf = new Map<string, string>();
  for (const l of lines) {
    const userId = l.participant.partnerUserId;
    if (l.participant.participantType !== 'CORE_PARTNER' || !userId) continue;
    if (participantOf.has(userId)) continue;
    participantOf.set(userId, l.participantId);
    // A payout his draws took below zero has nothing to take running costs
    // from (§8, 2026-11-08); he owes the rest, it is not a negative capacity.
    const payout = payouts.get(l.participantId) ?? new Prisma.Decimal(0);
    capacities.set(userId, payout.gt(0) ? payout : new Prisma.Decimal(0));
  }
  return { capacities, participantOf };
}
/** Sale states whose stock has genuinely left the business. */
const REALISED_ORDER_STATUSES = [
  'CONFIRMED',
  'PARTIALLY_PAID',
  'PAID',
] as const;

const SETTLEMENT_INCLUDE = {
  cycle: { select: { id: true, code: true, status: true } },
  lines: {
    include: {
      participant: {
        include: {
          partner: {
            select: {
              id: true,
              email: true,
              partner: { select: { id: true, displayName: true } },
            },
          },
          investor: {
            select: {
              id: true,
              email: true,
              // An investor may also hold a partner record; prefer that
              // name so the settlement table does not show a bare email
              // next to properly named partners.
              partner: { select: { id: true, displayName: true } },
            },
          },
        },
      },
    },
  },
} as const;

@Injectable()
export class SettlementsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private costing: CostingService = new CostingService(prisma),
  ) {}

  async findAll(
    query: PaginationDto & {
      cycleId?: string;
      status?: string;
    },
    viewer: ScopeViewer = 'internal',
  ) {
    const { cursor, limit: rawLimit = 20, cycleId, status } = query;
    const limit = pageSize(rawLimit);

    const where: Prisma.SettlementWhereInput = {};
    // An investor: their cycles' settlements, and on each only their own
    // lines; the settlement's totals are the cycle's, which they may see (R1).
    const cycleFilter = cycleIdWhere(
      await cyclesVisibleTo(viewer, this.prisma),
      cycleId,
    );
    if (cycleFilter) where.cycleId = cycleFilter;
    if (status) where.status = status as Prisma.SettlementWhereInput['status'];
    const own = await ownParticipantIds(viewer, this.prisma);

    const items = await this.prisma.settlement.findMany({
      where,
      ...cursorPage(cursor, limit),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        cycle: { select: { id: true, code: true, status: true } },
        lines: {
          ...(own ? { where: { participantId: { in: [...own] } } } : {}),
          include: {
            participant: {
              include: {
                partner: {
                  select: {
                    id: true,
                    email: true,
                    partner: { select: { id: true, displayName: true } },
                  },
                },
                investor: {
                  select: {
                    id: true,
                    email: true,
                    // An investor may also hold a partner record; prefer that
                    // name so the settlement table does not show a bare email
                    // next to properly named partners.
                    partner: { select: { id: true, displayName: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    // Each payout laid out line by line (§8, L7) — an investor's only for the
    // lines he may see, which are the only ones loaded.
    const breakdowns = await this.breakdownsFor(page);
    const data = page.map((s) => ({ ...s, breakdown: breakdowns.get(s.id) }));
    return {
      data,
      meta: {
        nextCursor: hasMore ? data[data.length - 1].id : null,
        limit,
      },
    };
  }

  async findOne(id: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(id)) throw notFound('settlement');
    const own = await ownParticipantIds(viewer, this.prisma);
    const settlement = await this.prisma.settlement.findUnique({
      where: { id },
      include: {
        cycle: { select: { id: true, code: true, status: true } },
        lines: {
          ...(own ? { where: { participantId: { in: [...own] } } } : {}),
          include: {
            participant: {
              include: {
                partner: {
                  select: {
                    id: true,
                    email: true,
                    partner: { select: { id: true, displayName: true } },
                  },
                },
                investor: {
                  select: {
                    id: true,
                    email: true,
                    // An investor may also hold a partner record; prefer that
                    // name so the settlement table does not show a bare email
                    // next to properly named partners.
                    partner: { select: { id: true, displayName: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!settlement) throw notFound('settlement');
    // Another cycle's settlement reads as missing to an investor (R1).
    assertInScope(
      await cyclesVisibleTo(viewer, this.prisma),
      settlement.cycleId,
      'settlement',
    );
    const breakdowns = await this.breakdownsFor([settlement]);
    return {
      data: { ...settlement, breakdown: breakdowns.get(settlement.id) },
    };
  }

  /**
   * The cycle's profit as it stands, and how it would split today.
   *
   * Exactly the arithmetic `calculate` uses, lifted out so a cycle still
   * selling can be asked what it has earned so far without writing a
   * settlement. A projection that used its own maths would drift from the
   * settlement it is meant to predict, which is worse than not showing one.
   *
   * Nothing here writes, and it deliberately does not check for a locked
   * settlement — asking is not recalculating.
   */
  async project(
    cycleId: string,
    // A caller inside a transaction passes it: production has one connection
    // per request, so a read through this.prisma there waits for ever (P2028).
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const participants = await db.cycleParticipant.findMany({
      where: { cycleId },
      orderBy: ENTRY_ORDER,
    });
    if (participants.length === 0) return null;

    // --- Revenue and COGS from this cycle's batches ------------------------
    const allocations = await db.saleItemAllocation.findMany({
      where: {
        inventoryBatch: { cycleId },
        saleItem: {
          saleOrder: { status: { in: [...REALISED_ORDER_STATUSES] } },
        },
      },
      include: { saleItem: true },
    });

    const allocationInputs = allocations.map((a) => {
      const qty = new Prisma.Decimal(a.qty);
      const itemQty = new Prisma.Decimal(a.saleItem.quantity);
      // Use the line total so a line-level discount is reflected in revenue.
      const unitPrice = itemQty.gt(0)
        ? new Prisma.Decimal(a.saleItem.lineTotal).div(itemQty)
        : new Prisma.Decimal(0);
      return { qty, unitPrice, cogs: new Prisma.Decimal(a.cogsEgp) };
    });

    // Goods that came back. Netted as negative allocations rather than by
    // editing the sale, so history survives (BRD 9) and the arithmetic stays
    // in one place.
    //
    // A damaged return reverses the revenue but reverses no cost, because the
    // stock never went back on the shelf: cogsReversedEgp is zero for those,
    // and the cost stays spent as a write-off.
    const returnItems = await db.saleReturnItem.findMany({
      where: {
        inventoryBatch: { cycleId },
        // Must match the allocation filter above: a fully returned order is no
        // longer realised, so its revenue is already excluded and netting its
        // return too would subtract the same money twice.
        saleItem: {
          saleOrder: { status: { in: [...REALISED_ORDER_STATUSES] } },
        },
      },
      select: { qty: true, unitPrice: true, cogsReversedEgp: true },
    });

    for (const r of returnItems) {
      allocationInputs.push({
        qty: new Prisma.Decimal(r.qty).neg(),
        unitPrice: new Prisma.Decimal(r.unitPrice),
        cogs: new Prisma.Decimal(r.cogsReversedEgp).neg(),
      });
    }

    // Units damaged or lost out of an order that came back whole: the order is
    // out of both lists above, and what they cost is spent all the same (§5).
    const gone = await db.saleReturnItem.findMany({
      where: { ...GONE_WITH_RETURN, inventoryBatch: { cycleId } },
      select: { qty: true, unitCostEgp: true },
    });
    for (const g of gone) {
      allocationInputs.push({
        qty: new Prisma.Decimal(0),
        unitPrice: new Prisma.Decimal(0),
        cogs: goneCostEgp(g),
      });
    }

    // Prices lowered after the sale (§4, 2026-10-22), this cycle's share, as
    // stored — the figure the dashboard takes off too. Written as the held
    // units taken back at what was lowered and handed out again at nothing,
    // so revenue drops by exactly that and units sold and cost stay put.
    const adjustmentItems = await db.salePriceAdjustmentItem.findMany({
      where: {
        inventoryBatch: { cycleId },
        adjustment: {
          saleOrder: { status: { in: [...REALISED_ORDER_STATUSES] } },
        },
      },
      select: { qty: true, amountEgp: true },
    });
    for (const a of adjustmentItems) {
      const qty = new Prisma.Decimal(a.qty);
      if (qty.lte(0)) continue;
      allocationInputs.push(
        {
          qty: qty.neg(),
          unitPrice: new Prisma.Decimal(a.amountEgp).div(qty),
          cogs: new Prisma.Decimal(0),
        },
        { qty, unitPrice: new Prisma.Decimal(0), cogs: new Prisma.Decimal(0) },
      );
    }

    // --- Stock still on the shelf -----------------------------------------
    // Leftovers moved to another cycle (§8, L5) have left these batches, so
    // they are no longer here — and the moved batch on the cycle that took
    // them is that cycle's own stock. One reading (common/unsold-stock.ts).
    const { unitsRemaining, unsoldValue } = await unsoldStock(db, cycleId);

    // --- Everything else the cycle cost ----------------------------------
    // Expenses charged to it, recoveries, other income, write-offs, the
    // exchange difference, its part of the running costs, and costs carried
    // with leftovers (§8, 2026-12-01) — in total and line by line, from one
    // reading the move of leftovers shares (common/cycle-costs.ts).
    const costs = await cycleCosts(db, cycleId);
    const expenses = costs.expenses;
    const losses = costs.lossesEgp;
    const exchangeDiff = costs.exchangeDifferenceEgp;
    const costLines = costs.costLines;

    const pnl = summarizeCyclePnl({
      allocations: allocationInputs,
      expenses,
      unsoldValue,
      unitsRemaining,
    });

    // --- Distribute -------------------------------------------------------
    const participantInputs: ParticipantInput[] =
      participantInputsOf(participants);

    // No contributions and no agreed split refuses (`CYCLE_NOT_FUNDED`),
    // a cycle a friend paid for included (owner 2026-10-19, §18): the
    // partners' shares of repaying him are their contributions.
    const distribution = distributeCycleProfit(
      participantInputs,
      pnl.grossProfit,
    );
    return {
      pnl,
      distribution,
      participants,
      lossesEgp: losses,
      exchangeDifferenceEgp: exchangeDiff,
      costLines,
      hasAllocations: allocationInputs.length > 0,
    };
  }

  /**
   * Of these cycles, the ones with anything that can move the profit
   * `project` works out: a sale or return drawn from their stock (samples
   * written off included), a ledger row in a category it reads, goods lost on
   * the way, a repayment to a friend. Each query is a superset of what
   * `project` reads, so a cycle left out projects a profit of exactly zero —
   * and asking it costs ten queries for that zero. Four queries for the lot.
   *
   * Kept beside `project` on purpose: a new input there must be added here.
   */
  async cyclesWithProfitActivity(cycleIds: string[]): Promise<Set<string>> {
    if (cycleIds.length === 0) return new Set();
    const [batches, ledger, losses, repayments, shared, damaged, carried] =
      await Promise.all([
        this.prisma.inventoryBatch.findMany({
          where: {
            cycleId: { in: cycleIds },
            OR: [
              { saleItemAllocations: { some: {} } },
              { returnItems: { some: {} } },
              { priceAdjustmentItems: { some: {} } },
            ],
          },
          select: { cycleId: true },
          distinct: ['cycleId'],
        }),
        this.prisma.financialTransaction.findMany({
          where: {
            cycleId: { in: cycleIds },
            OR: [
              { category: { notIn: [...NOT_OPERATING_EXPENSE] } },
              { category: { in: [...OTHER_INCOME_CATEGORIES] } },
              { category: { in: [...COST_RECOVERY_CATEGORIES] } },
            ],
          },
          select: { cycleId: true },
          distinct: ['cycleId'],
        }),
        this.prisma.shipmentLoss.findMany({
          where: { leg: { cycleId: { in: cycleIds } } },
          select: { leg: { select: { cycleId: true } } },
        }),
        this.prisma.lenderRepayment.findMany({
          where: { financing: { cycleId: { in: cycleIds } } },
          select: { financing: { select: { cycleId: true } } },
        }),
        this.prisma.runningCostAllocation.findMany({
          where: { cycleId: { in: cycleIds } },
          select: { cycleId: true },
          distinct: ['cycleId'],
        }),
        // Goods damaged in storage (§3, 2026-11-28), standing.
        this.prisma.stockDamage.findMany({
          where: { ...STANDING_DAMAGE, batch: { cycleId: { in: cycleIds } } },
          select: { batch: { select: { cycleId: true } } },
        }),
        // Costs carried with leftovers, either way (§8, 2026-12-01).
        this.prisma.stockTransferCarriedCost.findMany({
          where: {
            transfer: {
              status: 'ACTIVE',
              OR: [
                { fromCycleId: { in: cycleIds } },
                { toCycleId: { in: cycleIds } },
              ],
            },
          },
          select: {
            transfer: { select: { fromCycleId: true, toCycleId: true } },
          },
        }),
      ]);
    return new Set<string>([
      ...batches.map((b) => b.cycleId),
      ...ledger.map((t) => t.cycleId as string),
      ...losses.map((l) => l.leg.cycleId),
      ...repayments.map((r) => r.financing.cycleId),
      ...shared.map((s) => s.cycleId),
      ...damaged.map((d) => d.batch.cycleId),
      ...carried.flatMap((c) => [c.transfer.fromCycleId, c.transfer.toCycleId]),
    ]);
  }

  /**
   * What `calculate` would produce, without producing it.
   *
   * Lets a cycle still selling be asked what it has earned so far — which the
   * partners page needs, and which anyone about to settle wants to see before
   * they commit to it.
   */
  async preview(cycleId: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(cycleId)) throw notFound('cycle');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), cycleId);
    const own = await ownParticipantIds(viewer, this.prisma);
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
    });
    if (!cycle) throw notFound('cycle');

    const projected = await this.project(cycleId);
    if (!projected) {
      throw badRequest(
        'CYCLE_NO_PARTICIPANTS',
        'No participants found for this cycle',
      );
    }

    return {
      data: {
        cycleId,
        cycleCode: cycle.code,
        status: cycle.status,
        revenueEgp: projected.pnl.revenue.toFixed(2),
        cogsEgp: projected.pnl.cogs.toFixed(2),
        expensesEgp: projected.pnl.expenses.toFixed(2),
        /** Goods lost on the way, already inside expensesEgp (§2). */
        lossesEgp: projected.lossesEgp.toFixed(2),
        /** Repaying friends at a moved rate (§18), already inside expensesEgp. */
        exchangeDifferenceEgp: projected.exchangeDifferenceEgp.toFixed(2),
        /** expensesEgp line by line (§8, L7); the lines sum to it. */
        costs: projected.costLines,
        grossProfitEgp: projected.pnl.grossProfit.toFixed(2),
        unsoldValueEgp: projected.pnl.unsoldValue.toFixed(2),
        fullySold: projected.pnl.fullySold,
        /** A leg's freight is still an estimate (handovers open, §2 2026-11-20): so is this profit. */
        freightEstimate: await cycleFreightIsEstimate(this.prisma, cycleId),
        // An investor: their own payout line only (R1).
        lines: projected.distribution.lines
          .filter((l) => own === null || own.includes(l.participantId))
          .map((l) => ({
            participantId: l.participantId,
            type: l.type,
            sharePct: l.sharePct.toFixed(4),
            netProfitEgp: l.netProfit.toFixed(2),
            feeReceivedEgp: l.feeReceived.toFixed(2),
            capitalReturnEgp: l.capitalReturn.toFixed(2),
            payoutEgp: l.payout.toFixed(2),
          })),
      },
    };
  }

  /**
   * Work out what each participant is owed for a cycle.
   *
   * Revenue and COGS are taken from the units actually drawn out of this
   * cycle's batches, so a sale spanning several cycles credits each one for
   * the part it supplied. Capital and profit stay separate components, and a
   * temporary investor's fee comes out of that investor's profit.
   */
  async calculate(cycleId: string, actorId?: string) {
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
    });
    if (!cycle) throw notFound('cycle');
    // A remainder settles after its parent is paid (decision 2026-12-01):
    // until then its capital is still inside the parent's payout.
    if (cycle.kind === 'REMAINDER' && !cycle.fundedBySettlementId) {
      const parent = await this.prisma.importCycle.findUnique({
        where: { id: cycle.parentCycleId ?? cycleId },
        select: { code: true },
      });
      throw remainderParentNotPaidRefusal(cycle.code, parent?.code ?? '');
    }

    const participants = await this.prisma.cycleParticipant.findMany({
      where: { cycleId },
      orderBy: ENTRY_ORDER,
    });
    if (participants.length === 0) {
      throw badRequest(
        'CYCLE_NO_PARTICIPANTS',
        'No participants found for this cycle',
      );
    }

    // A settled cycle must not be silently recalculated underneath the
    // partners; only a draft may be superseded.
    const locked = await this.prisma.settlement.findFirst({
      where: { cycleId, status: { in: ['APPROVED', 'PAID'] } },
    });
    if (locked) {
      throw badRequest(
        'SETTLEMENT_LOCKED',
        `Cycle already has a ${locked.status} settlement. Reverse it before recalculating.`,
        { status: locked.status },
      );
    }

    // Not while any of its units are out at shops as samples (DECIDED, owner
    // 2026-10-18): they are neither sold nor on the shelf, so the profit
    // would be a guess.
    await assertCycleHasNoSamplesOut(this.prisma, cycleId, cycle.code);
    // Nor while a handover's freight is still to pay (§2, GUESS 2026-11-20):
    // the profit would be split on an estimate, and a draft settlement locks
    // the leg's cost, so the payment could not be recorded after it.
    await assertHandoverFreightPaid(this.prisma, cycleId, cycle.code);

    // The same arithmetic `preview` shows, so what a partner was shown is
    // what is settled — losses on the way included (§8).
    const projected = await this.project(cycleId);
    if (!projected) {
      throw badRequest(
        'CYCLE_NO_PARTICIPANTS',
        'No participants found for this cycle',
      );
    }
    const { pnl, distribution } = projected;
    const unitsRemaining = pnl.unitsRemaining;

    const warnings = settlementWarnings({
      fullySold: pnl.fullySold,
      unitsRemaining,
      unsoldValue: pnl.unsoldValue,
      hasAllocations: projected.hasAllocations,
    });

    // --- Persist -----------------------------------------------------------
    const settlement = await this.prisma.$transaction(async (tx) => {
      // Under the cycle's lock, which Approve takes too: a Calculate and an
      // Approve racing on one cycle run one after the other, never with the
      // draft deleted underneath the approval (that answered 500, P2025).
      await lockCycle(tx, cycleId);
      // A remainder: its parent's payout still stands now that it is locked
      // (a reversal racing this Calculate takes the same lock, §8 2026-12-01).
      if (cycle.kind === 'REMAINDER') {
        const now = await tx.importCycle.findUnique({
          where: { id: cycleId },
          select: { fundedBySettlementId: true },
        });
        if (!now?.fundedBySettlementId) {
          throw remainderParentNotPaidRefusal(cycle.code, '');
        }
      }
      // Approved while this was being worked out: not superseded after all.
      const settledMeanwhile = await tx.settlement.findFirst({
        where: { cycleId, status: { in: ['APPROVED', 'PAID'] } },
        select: { status: true },
      });
      if (settledMeanwhile) {
        throw badRequest(
          'SETTLEMENT_LOCKED',
          `Cycle already has a ${settledMeanwhile.status} settlement. Reverse it before recalculating.`,
          { status: settledMeanwhile.status },
        );
      }
      // Supersede any existing draft rather than stacking duplicates.
      const drafts = await tx.settlement.findMany({
        where: { cycleId, status: 'DRAFT' },
        select: { id: true },
      });
      if (drafts.length > 0) {
        const ids = drafts.map((d) => d.id);
        await tx.settlementLine.deleteMany({
          where: { settlementId: { in: ids } },
        });
        await tx.settlement.deleteMany({ where: { id: { in: ids } } });
      }

      const created = await tx.settlement.create({
        data: {
          cycleId,
          status: 'DRAFT',
          calculatedAt: new Date(),
          revenueEgp: pnl.revenue,
          cogsEgp: pnl.cogs,
          expensesEgp: pnl.expenses,
          grossProfitEgp: pnl.grossProfit,
          unsoldValueEgp: pnl.unsoldValue,
          unitsSold: pnl.unitsSold,
          unitsRemaining: pnl.unitsRemaining,
          // Kept with the figures, so an approved or paid settlement explains
          // itself exactly as it was agreed (§8, L7).
          costBreakdown: {
            costs: projected.costLines,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      for (const line of distribution.lines) {
        await tx.settlementLine.create({
          data: {
            settlementId: created.id,
            participantId: line.participantId,
            component: 'CAPITAL_RETURN',
            amount: line.capitalReturn,
          },
        });
        await tx.settlementLine.create({
          data: {
            settlementId: created.id,
            participantId: line.participantId,
            component: 'PROFIT_SHARE',
            amount: line.netProfit,
          },
        });
        if (line.investorFee.gt(0)) {
          await tx.settlementLine.create({
            data: {
              settlementId: created.id,
              participantId: line.participantId,
              component: 'INVESTOR_FEE',
              amount: line.investorFee.neg(),
              feeAmount: line.investorFee,
            },
          });
        }
        if (line.feeReceived.gt(0)) {
          await tx.settlementLine.create({
            data: {
              settlementId: created.id,
              participantId: line.participantId,
              component: 'INVESTOR_FEE_RECEIVED',
              amount: line.feeReceived,
              feeAmount: line.feeReceived,
            },
          });
        }
      }

      // Profit each partner already took (§8, 2026-11-08): off his payout,
      // not off the cycle's profit — and anything he still owes from an
      // earlier payout with it; and the capital anyone took back early, off
      // his capital back, the split untouched. Read under the cycle's lock,
      // which a draw takes too.
      const rowOf = participantByUser(participants);
      const { byPartner, capitalByUser } = await deductionsFor(tx, cycleId, [
        ...rowOf.keys(),
      ]);
      for (const [map, component] of [
        [byPartner, PROFIT_DRAWN_COMPONENT],
        [capitalByUser, CAPITAL_TAKEN_EARLY_COMPONENT],
      ] as const) {
        for (const [userId, taken] of map) {
          if (taken.lte(0)) continue;
          await tx.settlementLine.create({
            data: {
              settlementId: created.id,
              participantId: rowOf.get(userId)!,
              component,
              amount: taken.neg(),
            },
          });
        }
      }

      // On a remainder (§8, 2026-12-01): a capital share never put in comes
      // off that participant's payout — his capital back is his share, so
      // what did not arrive is taken off it, and his profit share stands.
      if (cycle.kind === 'REMAINDER') {
        const arrived = await putInByParticipant(
          tx,
          participants.map((p) => p.id),
        );
        for (const p of participants) {
          const owed = stillOwedIntoRemainder(
            p.contributionAmount,
            arrived.get(p.id) ?? 0,
          );
          if (owed.lte(0)) continue;
          await tx.settlementLine.create({
            data: {
              settlementId: created.id,
              participantId: p.id,
              component: REMAINDER_OWED_COMPONENT,
              amount: owed.neg(),
            },
          });
        }
      }

      return tx.settlement.findUnique({
        where: { id: created.id },
        include: SETTLEMENT_INCLUDE,
      });
    });

    if (actorId) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'CALCULATE',
        entityType: 'Settlement',
        entityId: settlement!.id,
        afterJson: {
          cycleId,
          revenue: pnl.revenue.toFixed(2),
          cogs: pnl.cogs.toFixed(2),
          expenses: pnl.expenses.toFixed(2),
          grossProfit: pnl.grossProfit.toFixed(2),
        },
      });
    }

    return {
      data: settlement,
      summary: {
        revenueEgp: pnl.revenue.toFixed(2),
        cogsEgp: pnl.cogs.toFixed(2),
        expensesEgp: pnl.expenses.toFixed(2),
        /** Goods lost on the way, already inside expensesEgp (§2). */
        lossesEgp: projected.lossesEgp.toFixed(2),
        /** Repaying friends at a moved rate (§18), already inside expensesEgp. */
        exchangeDifferenceEgp: projected.exchangeDifferenceEgp.toFixed(2),
        costs: projected.costLines,
        grossProfitEgp: pnl.grossProfit.toFixed(2),
        unsoldValueEgp: pnl.unsoldValue.toFixed(2),
        unitsSold: pnl.unitsSold.toFixed(3),
        unitsRemaining: pnl.unitsRemaining.toFixed(3),
        fullySold: pnl.fullySold,
        capitalReturned: distribution.totals.capitalReturned.toFixed(2),
        feesRedistributed: distribution.totals.feesRedistributed.toFixed(2),
        totalPayout: distribution.totals.payout.toFixed(2),
      },
      warnings,
    };
  }

  /**
   * Approve the figures. The cycle moves to SETTLEMENT so it is visibly no
   * longer trading while the payout is arranged.
   */
  async approve(id: string, actorId?: string) {
    const settlement = await this.prisma.settlement.findUnique({
      where: { id },
    });
    if (!settlement) throw notFound('settlement');
    if (settlement.status !== 'DRAFT') {
      throw badRequest(
        'ONLY_DRAFT_APPROVABLE',
        'Only DRAFT settlements can be approved',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Every unit ordered received or marked lost first (§8, amendment 5):
      // the same gate the plain transition to SETTLEMENT runs, under the
      // cycle's lock so a loss taken back cannot slip in between.
      await lockCycle(tx, settlement.cycleId);
      // Read again under the lock: a Calculate that finished while this
      // waited has replaced the draft (gone: not found, with its code — the
      // new draft is the one to approve) or another Approve got there first.
      const current = await tx.settlement.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!current) throw notFound('settlement');
      if (current.status !== 'DRAFT') {
        throw badRequest(
          'ONLY_DRAFT_APPROVABLE',
          'Only DRAFT settlements can be approved',
        );
      }
      // Funding changed after this draft was calculated (owner 2026-10-18):
      // its split is no longer the cycle's. Calculating again supersedes it.
      if (
        settlement.calculatedAt &&
        (await fundingChangedSince(
          tx,
          settlement.cycleId,
          settlement.calculatedAt,
        ))
      ) {
        throw badRequest(
          'SETTLEMENT_STALE_FUNDING',
          'The funding changed after this settlement was calculated. Calculate it again before approving.',
        );
      }
      // Profit taken or undone since it was calculated (§8, 2026-11-08).
      await assertDrawsCurrent(tx, id, settlement.cycleId);
      // A remainder: its parent still paid, and its capital still owed as the
      // draft took it (§8, 2026-12-01).
      await assertRemainderSettlementCurrent(tx, settlement);
      // Running costs once shared to it are not its any more (§8, 2026-12-22):
      // gone before it settles, so they never count here and on the partners
      // both — and a draft that still has them in its figures is stale.
      await dropOpenCycleParts(tx);
      await assertSharedCostsCurrent(tx, settlement);
      // A write-off marked or undone since then — goods damaged in storage
      // above all, which can be marked while a draft stands (§3, 2026-11-28).
      await assertWriteOffsCurrent(tx, settlement);
      // Costs carried with leftovers to or from it, or a carry undone, since
      // then (§8, 2026-12-01).
      await assertCarriedCostsCurrent(tx, settlement);
      await assertShipmentAccounted(tx, settlement.cycleId);
      // And no friend still owed (§18) — the gate the transition runs too.
      const cycle = await tx.importCycle.findUnique({
        where: { id: settlement.cycleId },
        select: { code: true },
      });
      await assertLendersRepaid(
        tx,
        settlement.cycleId,
        cycle?.code ?? settlement.cycleId,
      );
      // And no handover freight still to pay (§2, GUESS 2026-11-20): what is
      // unpaid is costed at a rate nobody has paid, so the split would be of
      // an estimate. The transition to Settlement runs the same helper.
      await assertHandoverFreightPaid(
        tx,
        settlement.cycleId,
        cycle?.code ?? settlement.cycleId,
      );
      // And no samples out at a shop (§4, samples at shops).
      await assertCycleHasNoSamplesOut(
        tx,
        settlement.cycleId,
        cycle?.code ?? settlement.cycleId,
      );

      // Update the cycle first: the settlement is read back with its cycle
      // included, so doing it the other way round returns a stale status.
      await tx.importCycle.update({
        where: { id: settlement.cycleId },
        data: { status: 'SETTLEMENT' },
      });

      return tx.settlement.update({
        where: { id },
        data: { status: 'APPROVED', approvedAt: new Date() },
        include: SETTLEMENT_INCLUDE,
      });
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'APPROVE',
      entityType: 'Settlement',
      entityId: id,
      beforeJson: { status: 'DRAFT' },
      afterJson: { status: 'APPROVED' },
    });

    return { data: updated };
  }

  /**
   * Record that the participants have been paid, and close the cycle.
   *
   * Marking a settlement paid used to flip a status and nothing else, so the
   * money left the business without ever appearing in the ledger. Each
   * participant's capital return and profit share are written as outflows, in
   * the same transaction as the status change, so the two can never disagree.
   *
   * The cycle closes here. Unsold stock keeps its cost with the cycle, so
   * closing while stock remains understates what the cycle really cost;
   * `acceptRemainingStock` makes that an explicit decision rather than an
   * accident (BRD 19 leaves the policy open).
   */
  async markPaid(
    id: string,
    actorId?: string,
    opts: {
      acceptRemainingStock?: boolean;
      /** Core partners whose payout goes into their running account (§8, 2026-10-25). */
      leaveInPartnerUserIds?: string[];
    } = {},
  ) {
    const settlement = await this.prisma.settlement.findUnique({
      where: { id },
      include: {
        lines: { include: { participant: true } },
        cycle: {
          select: { id: true, code: true, currency: true, kind: true },
        },
      },
    });
    if (!settlement) throw notFound('settlement');
    if (settlement.status !== 'APPROVED') {
      throw badRequest(
        'ONLY_APPROVED_PAYABLE',
        'Only APPROVED settlements can be marked as paid',
      );
    }

    // Samples left at a shop after approval stop the payout too (§4).
    await assertCycleHasNoSamplesOut(
      this.prisma,
      settlement.cycleId,
      settlement.cycle.code,
    );

    // What the cycle holds NOW, not what it held when the figures were
    // calculated: leftovers moved to another cycle after approval (§8, L5)
    // have left, and paying out must not ask to write them off.
    const { unitsRemaining, unsoldValue } = await unsoldStock(
      this.prisma,
      settlement.cycleId,
    );
    if (unitsRemaining.gt(0) && !opts.acceptRemainingStock) {
      throw badRequest(
        'CYCLE_HAS_UNSOLD_STOCK',
        `Cycle ${settlement.cycle.code} still holds ${formatQty(unitsRemaining)} units ` +
          `worth ${formatMoney(unsoldValue)} EGP at landed cost. ` +
          'Closing now writes that cost off against this cycle. ' +
          'Sell the remaining stock first, or confirm explicitly to accept it.',
        {
          cycle: settlement.cycle.code,
          units: formatQty(unitsRemaining),
          value: formatMoney(unsoldValue),
          // So the refusal can offer "Move leftovers" for this cycle (L5).
          cycleId: settlement.cycleId,
          // A remainder cannot move its goods out (REMAINDER_NO_MOVE_OUT): the
          // screen offers selling or writing them off, not Move leftovers.
          ...(settlement.cycle.kind === 'REMAINDER' ? { remainder: 1 } : {}),
        },
      );
    }

    // A payout left in (§8, 2026-10-25, phase 2): only a core partner on this
    // settlement can leave his in, and only once.
    const leaveIn = new Set(opts.leaveInPartnerUserIds ?? []);
    if (leaveIn.size !== (opts.leaveInPartnerUserIds ?? []).length) {
      throw badRequest(
        'PAYOUT_LEFT_IN_TWICE',
        'Each partner can leave his payout in once.',
      );
    }
    const partnersHere = new Set(
      settlement.lines
        .filter((l) => l.participant.participantType === 'CORE_PARTNER')
        .map((l) => l.participant.partnerUserId),
    );
    for (const userId of leaveIn) {
      if (!partnersHere.has(userId)) {
        throw badRequest(
          'PAYOUT_LEFT_IN_NOT_A_PARTNER',
          `Only a core partner on ${settlement.cycle.code}'s settlement can leave his payout in.`,
          { cycle: settlement.cycle.code },
        );
      }
    }
    const leftIn: { partnerUserId: string; amount: string }[] = [];
    const leftInRemainder: { participantId: string; amount: string }[] = [];

    const charged: PlannedCharge[] = [];
    const payouts = new Map<string, Prisma.Decimal>();
    const carried: { partnerUserId: string; amount: string }[] = [];
    let drawsSettled = 0;

    const updated = await this.prisma.$transaction(async (tx) => {
      // One payout at a time takes running costs, and this one is still
      // payable once it holds the lock (a second click waits, then refuses).
      await lockRunningCosts(tx);
      const fresh = await tx.settlement.findUnique({
        where: { id },
        select: { status: true },
      });
      if (fresh?.status !== 'APPROVED') {
        throw badRequest(
          'ONLY_APPROVED_PAYABLE',
          'Only APPROVED settlements can be marked as paid',
        );
      }
      // A remainder (§8, 2026-12-01): under its lock — taken before the
      // accounts', the order a pay-in from an account takes too — its parent
      // still paid and its owed capital as the draft took it.
      await assertRemainderSettlementCurrent(tx, settlement);

      // The draws it takes off, as they stand now: something owed carried
      // over from a payout elsewhere since approval, or a carry undone,
      // refuses (§8, 2026-11-08). Under each core partner's account lock,
      // which a draw and a carry take too.
      const coreUsers = [
        ...new Set(
          settlement.lines
            .map((l) => userOfParticipant(l.participant))
            .filter((u): u is string => !!u),
        ),
      ];
      await lockAccounts(tx, coreUsers);
      const drawIds = await assertDrawsCurrent(tx, id, settlement.cycleId);

      // --- His share of the running costs (§8, owner 2026-12-22) ----------
      // Each core partner on this cycle: his share of the costs recorded with
      // no cycle still waiting, oldest first, as far as this payout covers —
      // what he took early is already off it. The cycle's profit is not
      // touched. Shares fixed first: a cost seen for the first time gets its
      // shares stored now, over the partners of its own day.
      const state = await fixRunningCostShares(tx);
      const { capacities, participantOf } = corePartnerPayouts(
        settlement.lines,
      );
      charged.push(...planRunningCostCharges({ ...state, capacities }));
      const costDay = new Map(state.costs.map((c) => [c.id, c.day]));
      const takenBy = new Map<string, Prisma.Decimal>();
      for (const c of charged) {
        takenBy.set(
          c.partnerUserId,
          (takenBy.get(c.partnerUserId) ?? new Prisma.Decimal(0)).add(c.amount),
        );
      }
      if (charged.length > 0) {
        await tx.runningCostCharge.createMany({
          data: charged.map((c) => ({
            costEntryId: c.costEntryId,
            settlementId: settlement.id,
            participantId: participantOf.get(c.partnerUserId)!,
            partnerUserId: c.partnerUserId,
            amount: c.amount,
          })),
        });
      }
      for (const [userId, total] of takenBy) {
        const participantId = participantOf.get(userId)!;
        const period = periodOf(
          charged
            .filter((c) => c.partnerUserId === userId)
            .map((c) => costDay.get(c.costEntryId)!),
        );
        // On the settlement, beside his capital and profit: what he is paid
        // is the sum of its payable lines (PAYABLE_COMPONENTS).
        await tx.settlementLine.create({
          data: {
            settlementId: settlement.id,
            participantId,
            component: 'RUNNING_COSTS',
            amount: total.neg(),
          },
        });
        // In the ledger: the deduction, so the payout row below (the cash
        // actually handed over) and his record agree. Not cash, not an
        // expense — the cost was an expense when it was recorded
        // (`running_cost_share`, ledger-categories.ts).
        await tx.financialTransaction.create({
          data: {
            type: 'RUNNING_COST_CHARGE',
            category: RUNNING_COST_SHARE_CATEGORY,
            direction: 'INFLOW',
            amount: total,
            currency: 'EGP',
            cycleId: settlement.cycleId,
            relatedType: 'SETTLEMENT',
            relatedId: settlement.id,
            reason:
              `Settlement of ${settlement.cycle.code}: share of running costs ` +
              `${period ? `${period.from} – ${period.to} ` : ''}taken from the partner's payout`,
            createdBy: actorId,
          },
        });
      }

      // --- What each participant is handed ---------------------------------
      const userOf = new Map(
        [...participantOf.entries()].map(([userId, pid]) => [pid, userId]),
      );

      // The cycle's remainder, kept open and not yet funded (§8, owner
      // 2026-12-01): each participant's payout leaves his capital share in
      // it — "so I can clear the big cycle". No cash moves for that part: his
      // payout row stands in full and his contribution comes in beside it.
      const found = await openRemainderOf(tx, settlement.cycleId);
      // One whose own settlement is approved or paid is past funding.
      const remainder =
        found &&
        !(await tx.settlement.findFirst({
          where: { cycleId: found.id, status: { in: ['APPROVED', 'PAID'] } },
          select: { id: true },
        }))
          ? found
          : null;
      const toFund =
        remainder && !remainder.fundedBySettlementId
          ? await tx.cycleParticipant.findMany({
              where: { cycleId: remainder.id },
              select: {
                id: true,
                participantType: true,
                partnerUserId: true,
                investorUserId: true,
                contributionAmount: true,
              },
            })
          : [];
      if (remainder && toFund.length > 0) await lockCycle(tx, remainder.id);
      const arrived = await putInByParticipant(
        tx,
        toFund.map((p) => p.id),
      );

      for (const [participantId, amount] of payableByParticipant(
        settlement.lines,
      )) {
        const userId = userOf.get(participantId);
        const taken = userId ? takenBy.get(userId) : undefined;
        let net = taken ? amount.sub(taken) : amount;
        const participant = settlement.lines.find(
          (l) => l.participantId === participantId,
        )?.participant;

        // He took more than this payout comes to (§8, 2026-11-08: "they owe
        // it back"): no cash comes in — it left with the draw or the capital
        // taken early — and what is left over comes off his next payout, on
        // whichever cycle. An investor too.
        const drawn = settlement.lines
          .filter(
            (l) =>
              l.participantId === participantId &&
              (l.component === PROFIT_DRAWN_COMPONENT ||
                l.component === CAPITAL_TAKEN_EARLY_COMPONENT),
          )
          .reduce((s, l) => s.add(l.amount), new Prisma.Decimal(0))
          .neg();
        const owed = owedAfterPayout(net, drawn);
        const owes = participant ? userOfParticipant(participant) : null;
        if (owed.gt(0) && owes) {
          await tx.profitDraw.create({
            data: {
              kind: 'CARRIED',
              cycleId: null,
              partnerUserId: owes,
              amountEgp: owed,
              drawnOn: new Date(`${businessToday()}T00:00:00Z`),
              carriedFromSettlementId: settlement.id,
              note: `Taken beyond his payout of ${settlement.cycle.code}`,
              createdBy: actorId,
            },
          });
          carried.push({
            partnerUserId: owes,
            amount: owed.toFixed(2),
          });
          net = net.add(owed);
        }
        payouts.set(participantId, net);

        // Left in the remainder (spec 8): his capital share still to come,
        // never more than this payout. It arrives as his contribution there
        // through the one contribution writer; the rest stays owed. A payout
        // of nothing (or less) leaves nothing — recorded as 0, his whole
        // share then owed — never left unrecorded.
        const who = participant ? userOfParticipant(participant) : null;
        const seat = who
          ? toFund.find((p) => (p.partnerUserId ?? p.investorUserId) === who)
          : undefined;
        let inRemainder = new Prisma.Decimal(0);
        if (remainder && seat) {
          const before = arrived.get(seat.id) ?? new Prisma.Decimal(0);
          inRemainder = leftInFromPayout(
            net,
            stillOwedIntoRemainder(seat.contributionAmount, before),
          );
          if (inRemainder.gt(0)) {
            await recordContributionChange(tx, {
              cycleId: remainder.id,
              cycleCode: remainder.code,
              participantId: seat.id,
              before,
              after: before.add(inRemainder),
              isInvestor: seat.participantType === 'TEMP_INVESTOR',
              actorId: actorId ?? '',
            });
          }
          await tx.cycleParticipant.update({
            where: { id: seat.id },
            data: { leftInEgp: inRemainder },
          });
          leftInRemainder.push({
            participantId: seat.id,
            amount: inRemainder.toFixed(2),
          });
        }
        if (net.isZero()) continue;

        await tx.financialTransaction.create({
          data: {
            type: 'SETTLEMENT_PAYOUT',
            category: 'settlement',
            // A negative net would be the participant owing the business.
            direction: net.gt(0) ? 'OUTFLOW' : 'INFLOW',
            amount: net.abs().toDecimalPlaces(2),
            currency: 'EGP',
            cycleId: settlement.cycleId,
            relatedType: 'SETTLEMENT',
            relatedId: settlement.id,
            reason:
              `Settlement of ${settlement.cycle.code}: capital and profit paid to ` +
              `${participant?.participantType === 'TEMP_INVESTOR' ? 'investor' : 'partner'}` +
              (taken ? ', less his share of running costs' : ''),
            createdBy: actorId,
          },
        });

        const handed = net.sub(inRemainder);

        // Left in his running account: the payout row above stands — the
        // business paid him — and his account holds it until he draws it into
        // a cycle or takes it out. The account is his money, not the
        // business's cash (common/partner-account.ts). What his remainder
        // kept is not his to leave in as well (never twice).
        const holder = participant?.partnerUserId;
        if (
          holder &&
          participant?.participantType === 'CORE_PARTNER' &&
          leaveIn.has(holder) &&
          handed.gt(0)
        ) {
          await tx.partnerAccountMovement.create({
            data: {
              partnerUserId: holder,
              kind: 'PAYOUT_LEFT_IN',
              amount: handed.toDecimalPlaces(2),
              amountEgp: handed.toDecimalPlaces(2),
              occurredOn: new Date(`${businessToday()}T00:00:00Z`),
              cycleId: settlement.cycleId,
              settlementId: settlement.id,
              note: `Payout of ${settlement.cycle.code} left in`,
              createdBy: actorId,
            },
          });
          leftIn.push({ partnerUserId: holder, amount: handed.toFixed(2) });
        }
      }
      if (remainder && toFund.length > 0) {
        await tx.importCycle.update({
          where: { id: remainder.id },
          data: { fundedBySettlementId: settlement.id },
        });
      }

      // The draws this payout took off are settled: no longer undone on
      // their own, and never taken off another payout.
      if (drawIds.length > 0) {
        const marked = await tx.profitDraw.updateMany({
          where: { id: { in: drawIds }, settledById: null, ...STANDING_DRAW },
          data: { settledById: settlement.id },
        });
        drawsSettled = marked.count;
      }

      await tx.importCycle.update({
        where: { id: settlement.cycleId },
        data: { status: 'CLOSED', closedOn: new Date() },
      });

      return tx.settlement.update({
        where: { id },
        data: { status: 'PAID', paidAt: new Date() },
        include: SETTLEMENT_INCLUDE,
      });
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'PAY',
      entityType: 'Settlement',
      entityId: id,
      beforeJson: { status: 'APPROVED' },
      afterJson: {
        status: 'PAID',
        cycleClosed: true,
        payouts: [...payouts.entries()].map(([participantId, amount]) => ({
          participantId,
          amount: amount.toFixed(2),
        })),
        acceptedRemainingStock: opts.acceptRemainingStock ?? false,
        payoutsLeftIn: leftIn,
        leftInRemainder,
        profitDrawsSettled: drawsSettled,
        owedCarriedOver: carried,
        runningCostsCharged: charged.map((c) => ({
          costEntryId: c.costEntryId,
          partnerUserId: c.partnerUserId,
          amount: c.amount.toFixed(2),
        })),
      },
    });

    return { data: updated };
  }

  /**
   * Undo a settlement.
   *
   * Financial history is never rewritten (BRD 10), so this writes reversing
   * entries against whatever was paid rather than deleting or editing the
   * originals, and reopens the cycle for selling.
   */
  async reverse(id: string, reason: string, actorId?: string) {
    const settlement = await this.prisma.settlement.findUnique({
      where: { id },
      include: { cycle: { select: { id: true, code: true } } },
    });
    if (!settlement) throw notFound('settlement');
    if (settlement.status === 'REVERSED') {
      throw badRequest(
        'SETTLEMENT_ALREADY_REVERSED',
        'Settlement is already reversed',
      );
    }
    if (!reason?.trim()) {
      throw badRequest(
        'SETTLEMENT_REASON_REQUIRED',
        'A reason is required to reverse a settlement',
      );
    }

    // The payouts, and the running-cost deductions taken from them (L7).
    const paid = await this.prisma.financialTransaction.findMany({
      where: {
        relatedType: 'SETTLEMENT',
        relatedId: settlement.id,
        type: { in: ['SETTLEMENT_PAYOUT', 'RUNNING_COST_CHARGE'] },
      },
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      // First, as Mark paid takes it: its charges go back to waiting below.
      await lockRunningCosts(tx);
      // The remainder its payouts funded (§8, 2026-12-01): its capital goes
      // back to "to come from the payout" — refused once anything has
      // happened on it (spec 16, `REMAINDER_HAS_ACTIVITY`).
      const funded = await remainderFundedBy(tx, settlement.id);
      for (const r of funded ? [funded] : []) {
        await lockCycle(tx, r.id);
        await assertNoRemainderActivity(tx, r);
        await withdrawLeftIn(tx, r, actorId ?? '');
      }

      // What it left a partner owing (§8, 2026-11-08) is undone with it —
      // unless a later payout already took it off, which must be undone first.
      const carriedRows = await tx.profitDraw.findMany({
        where: { carriedFromSettlementId: settlement.id, ...STANDING_DRAW },
        include: {
          settledBy: {
            select: { status: true, cycle: { select: { code: true } } },
          },
        },
      });
      const takenOn = carriedRows.find((r) => r.settledById !== null);
      if (takenOn) {
        throw badRequest(
          'SETTLEMENT_OWED_TAKEN_LATER',
          `What this settlement left a partner owing was taken off ${takenOn.settledBy?.cycle.code}'s payout. Reverse that settlement first.`,
          { cycle: takenOn.settledBy?.cycle.code ?? '' },
        );
      }
      if (carriedRows.length > 0) {
        await tx.profitDraw.updateMany({
          where: { id: { in: carriedRows.map((r) => r.id) } },
          data: {
            reversedAt: new Date(),
            reversedBy: actorId,
            reversalReason: `Settlement of ${settlement.cycle.code} reversed: ${reason}`,
          },
        });
      }
      // The draws its payouts took off stand again, to be taken off the next
      // settlement of their cycle (or, carried, of any).
      await tx.profitDraw.updateMany({
        where: { settledById: settlement.id },
        data: { settledById: null },
      });

      // Payouts left in partners' accounts come back out with the settlement —
      // never leaving an account below zero (owner 2026-10-25): once a partner
      // has drawn it into another cycle or taken it out, that comes first.
      const leftIn = await tx.partnerAccountMovement.findMany({
        where: {
          settlementId: settlement.id,
          kind: 'PAYOUT_LEFT_IN',
          ...STANDING_MOVEMENT,
        },
        include: {
          partner: {
            select: { email: true, partner: { select: { displayName: true } } },
          },
        },
      });
      if (leftIn.length > 0) {
        await lockAccounts(
          tx,
          leftIn.map((m) => m.partnerUserId),
        );
        // A payout left in is untied money; taking it back must not draw on
        // advances paid for a cycle (owner 2026-10-26, per-cycle funding).
        const pots = await accountPots(
          tx,
          leftIn.map((m) => m.partnerUserId),
        );
        for (const m of leftIn) {
          assertUntiedCovers({
            pots: pots.get(m.partnerUserId)!,
            amount: m.amountEgp,
            partner: m.partner.partner?.displayName ?? m.partner.email,
          });
        }
        await tx.partnerAccountMovement.updateMany({
          where: { id: { in: leftIn.map((m) => m.id) } },
          data: {
            reversedAt: new Date(),
            reversedBy: actorId,
            reversalReason: `Settlement of ${settlement.cycle.code} reversed: ${reason}`,
          },
        });
      }

      for (const original of paid) {
        await tx.financialTransaction.create({
          data: {
            type:
              original.type === 'RUNNING_COST_CHARGE'
                ? 'RUNNING_COST_CHARGE_REVERSAL'
                : 'SETTLEMENT_REVERSAL',
            category: original.category,
            // Mirror the original so the pair nets to zero.
            direction: original.direction === 'OUTFLOW' ? 'INFLOW' : 'OUTFLOW',
            amount: original.amount,
            currency: original.currency,
            cycleId: original.cycleId,
            relatedType: 'SETTLEMENT',
            relatedId: settlement.id,
            reason: `Reversal of ${settlement.cycle.code} settlement: ${reason}`,
            createdBy: actorId,
          },
        });
      }

      // The running costs its payouts took are waiting again (§8, L7). The
      // rows stay, marked released: history is not rewritten.
      await tx.runningCostCharge.updateMany({
        where: { settlementId: settlement.id, releasedAt: null },
        data: { releasedAt: new Date() },
      });

      // A reversed settlement means the cycle is trading again.
      await tx.importCycle.update({
        where: { id: settlement.cycleId },
        data: { status: 'SELLING', closedOn: null },
      });
      const reversed = await tx.settlement.update({
        where: { id },
        data: { status: 'REVERSED' },
        include: SETTLEMENT_INCLUDE,
      });
      // Not settled any more: a running cost it bore while costs were shared
      // to cycles is the partners' again, its shares stored (§8, 2026-12-22).
      await fixRunningCostShares(tx);
      return reversed;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'REVERSE',
      entityType: 'Settlement',
      entityId: id,
      beforeJson: { status: settlement.status },
      afterJson: { status: 'REVERSED', reason, entriesReversed: paid.length },
    });

    return { data: updated };
  }

  /**
   * Each settlement laid out line by line (§8 "a payout explains itself",
   * L7), from its own stored figures and lines — nothing recomputed beside it.
   *
   * Running costs: a paid settlement shows the charges its payouts took (a
   * reversed one, the charges it put back); a draft or approved one shows what
   * paying it now would take, through the very plan Mark paid runs.
   */
  async breakdownsFor<
    S extends {
      id: string;
      cycleId: string;
      status: string;
      revenueEgp: Prisma.Decimal | null;
      cogsEgp: Prisma.Decimal | null;
      expensesEgp: Prisma.Decimal | null;
      grossProfitEgp: Prisma.Decimal | null;
      costBreakdown: Prisma.JsonValue | null;
      lines: {
        participantId: string;
        component: string;
        amount: Prisma.Decimal;
        participant: { participantType: string; partnerUserId: string | null };
      }[];
    },
  >(settlements: S[]): Promise<Map<string, PayoutBreakdown>> {
    const out = new Map<string, PayoutBreakdown>();
    if (settlements.length === 0) return out;

    const settledIds = settlements
      .filter((s) => s.status === 'PAID' || s.status === 'REVERSED')
      .map((s) => s.id);
    const taken = settledIds.length
      ? await this.prisma.runningCostCharge.findMany({
          where: { settlementId: { in: settledIds } },
          select: {
            settlementId: true,
            participantId: true,
            amount: true,
            releasedAt: true,
            costEntry: { select: { occurredOn: true, createdAt: true } },
          },
        })
      : [];

    // Not paid yet: what paying now would take, the plan Mark paid runs.
    const state = settlements.some(
      (s) => s.status === 'DRAFT' || s.status === 'APPROVED',
    )
      ? await loadRunningCosts(this.prisma)
      : null;

    const leftovers = new Map<string, Prisma.Decimal>();
    for (const cycleId of new Set(settlements.map((s) => s.cycleId))) {
      leftovers.set(cycleId, await cycleTransfersOutEgp(this.prisma, cycleId));
    }

    // The remainder each settlement's payouts fund (§8, 2026-12-01): the one
    // a paid settlement funded, or the cycle's open one still to be funded.
    const remainderSeats = async (s: S) => {
      const found =
        s.status === 'PAID' || s.status === 'REVERSED'
          ? await remainderFundedBy(this.prisma, s.id)
          : await openRemainderOf(this.prisma, s.cycleId);
      if (!found) return null;
      // A draft or approved settlement funds only a remainder not yet funded.
      if (s.status !== 'PAID' && found.fundedBySettlementId) return null;
      const r = {
        code: found.code,
        participants: await this.prisma.cycleParticipant.findMany({
          where: { cycleId: found.id },
          select: {
            id: true,
            partnerUserId: true,
            investorUserId: true,
            contributionAmount: true,
            leftInEgp: true,
          },
        }),
      };
      const arrived = await putInByParticipant(
        this.prisma,
        r.participants.map((p) => p.id),
      );
      const parentRows = await this.prisma.cycleParticipant.findMany({
        where: {
          id: { in: [...new Set(s.lines.map((l) => l.participantId))] },
        },
        select: { id: true, partnerUserId: true, investorUserId: true },
      });
      const seats = new Map<
        string,
        { toComeEgp: Prisma.Decimal; leftInEgp: Prisma.Decimal | null }
      >();
      for (const row of parentRows) {
        const who = row.partnerUserId ?? row.investorUserId;
        const seat = r.participants.find(
          (p) => (p.partnerUserId ?? p.investorUserId) === who,
        );
        if (!seat) continue;
        const paid = s.status === 'PAID';
        seats.set(row.id, {
          toComeEgp: paid
            ? stillOwedIntoRemainder(
                seat.contributionAmount,
                arrived.get(seat.id) ?? 0,
              )
            : stillOwedIntoRemainder(seat.contributionAmount, 0),
          leftInEgp: paid ? new Prisma.Decimal(seat.leftInEgp ?? 0) : null,
        });
      }
      return { code: r.code, seats };
    };

    for (const s of settlements) {
      const running = new Map<
        string,
        { amountEgp: Prisma.Decimal; from: string | null; to: string | null }
      >();
      const add = (
        participantId: string,
        amount: Prisma.Decimal,
        day: string,
      ) => {
        const prev = running.get(participantId);
        const days = [day, prev?.from, prev?.to].filter(
          (d): d is string => !!d,
        );
        const period = periodOf(days);
        running.set(participantId, {
          amountEgp: (prev?.amountEgp ?? new Prisma.Decimal(0)).add(amount),
          from: period?.from ?? null,
          to: period?.to ?? null,
        });
      };

      if (state && (s.status === 'DRAFT' || s.status === 'APPROVED')) {
        const { capacities, participantOf } = corePartnerPayouts(s.lines);
        const dayOf = new Map(state.costs.map((c) => [c.id, c.day]));
        for (const c of planRunningCostCharges({ ...state, capacities })) {
          add(
            participantOf.get(c.partnerUserId)!,
            c.amount,
            dayOf.get(c.costEntryId)!,
          );
        }
      }
      for (const c of taken) {
        if (c.settlementId !== s.id) continue;
        // Paid: what stands. Reversed: what was put back.
        if ((s.status === 'PAID') !== (c.releasedAt === null)) continue;
        add(
          c.participantId,
          new Prisma.Decimal(c.amount),
          c.costEntry.occurredOn
            ? c.costEntry.occurredOn.toISOString().slice(0, 10)
            : businessDay(c.costEntry.createdAt),
        );
      }

      out.set(
        s.id,
        buildPayoutBreakdown({
          settlement: s,
          lines: s.lines,
          runningCosts: running,
          leftoversMovedEgp: leftovers.get(s.cycleId) ?? new Prisma.Decimal(0),
          remainder: await remainderSeats(s),
        }),
      );
    }
    return out;
  }

  /**
   * The Partners page's Running costs section (§8): for a period, what was
   * spent by category, what payouts have taken of it, what is still waiting,
   * and each core partner's share. The period is the days the costs
   * were spent, both ends included; this quarter, in Cairo, when none is given.
   */
  async runningCosts(query: { from?: string; to?: string }) {
    const { from, to } =
      query.from || query.to
        ? { from: query.from, to: query.to }
        : thisQuarter(businessToday());
    assertDayRange(from, to);

    // Every running cost, net of any undone, with its day, its shares and what
    // payouts took of them (one reading: common/running-costs.ts); the
    // period's are those whose day falls in it.
    const state = await loadRunningCosts(this.prisma);
    const costs = state.costs.filter(
      (c) => (!from || c.day >= from) && (!to || c.day <= to),
    );
    const summary = summariseRunningCosts({ ...state, costs });
    const all = summariseRunningCosts(state);
    const money = (v: Prisma.Decimal) => v.toFixed(2);

    // History: the cycles settled while running costs were shared to them
    // (2026-11-08 to 2026-12-22), each with the part its settlement took.
    const parts = costs.length
      ? await this.prisma.runningCostAllocation.findMany({
          where: {
            costEntryId: { in: costs.map((c) => c.id) },
            ...SETTLED_PART,
          },
          select: {
            amountEgp: true,
            cycle: { select: { id: true, code: true } },
          },
        })
      : [];
    const byCycle = new Map<
      string,
      { cycleId: string; code: string; sharedEgp: Prisma.Decimal }
    >();
    for (const p of parts) {
      const row = byCycle.get(p.cycle.id) ?? {
        cycleId: p.cycle.id,
        code: p.cycle.code,
        sharedEgp: new Prisma.Decimal(0),
      };
      row.sharedEgp = row.sharedEgp.add(p.amountEgp);
      byCycle.set(p.cycle.id, row);
    }

    return {
      data: {
        from: from ?? null,
        to: to ?? null,
        spentEgp: money(summary.spentEgp),
        /** Taken from the core partners' payouts so far. */
        chargedEgp: money(summary.chargedEgp),
        /** What their next payouts take. */
        waitingEgp: money(summary.waitingEgp),
        /** Everything still waiting, whatever the period. */
        waitingAllTimeEgp: money(all.waitingEgp),
        /** Borne by cycles settled while costs were shared to them (history). */
        sharedEgp: money(summary.onCyclesEgp),
        byCategory: summary.byCategory.map((c) => ({
          category: c.category,
          spentEgp: money(c.spentEgp),
        })),
        partners: summary.partners.map((p) => ({
          userId: p.userId,
          name: p.name,
          shareEgp: money(p.shareEgp),
          chargedEgp: money(p.chargedEgp),
          waitingEgp: money(p.waitingEgp),
          takesResidual: p.takesResidual,
          active: p.active,
        })),
        cycles: [...byCycle.values()]
          .sort((a, b) => a.code.localeCompare(b.code))
          .map((r) => ({ ...r, sharedEgp: money(r.sharedEgp) })),
      },
    };
  }
}

/** A participant's user: the partner's, or the investor's. */
function userOfParticipant(p: {
  partnerUserId: string | null;
  investorUserId?: string | null;
}): string | null {
  return p.partnerUserId ?? p.investorUserId ?? null;
}

/**
 * Each participant's row on the cycle, by user — where what he took early is
 * written: profit drawn (core partners), capital taken back and anything owed
 * (anyone).
 */
function participantByUser(
  participants: {
    id: string;
    partnerUserId: string | null;
    investorUserId?: string | null;
  }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of participants) {
    const userId = userOfParticipant(p);
    if (!userId) continue;
    if (!out.has(userId)) out.set(userId, p.id);
  }
  return out;
}

/**
 * Refuse a settlement whose PROFIT_DRAWN or CAPITAL_TAKEN_EARLY lines no
 * longer match what was taken as it stands (§8, 2026-11-08): profit or capital
 * taken or undone after it was calculated, or something owed from another
 * payout carried over or undone since. Calculating again writes the lines
 * afresh. Returns the rows it takes off, for paying.
 */
async function assertDrawsCurrent(
  tx: Prisma.TransactionClient,
  settlementId: string,
  cycleId: string,
): Promise<string[]> {
  const lines = await tx.settlementLine.findMany({
    where: { settlementId },
    select: {
      component: true,
      amount: true,
      participant: { select: { partnerUserId: true, investorUserId: true } },
    },
  });
  const written = new Map<string, Prisma.Decimal>();
  const writtenCapital = new Map<string, Prisma.Decimal>();
  const users = new Set<string>();
  for (const l of lines) {
    const userId = userOfParticipant(l.participant);
    if (!userId) continue;
    users.add(userId);
    const into =
      l.component === PROFIT_DRAWN_COMPONENT
        ? written
        : l.component === CAPITAL_TAKEN_EARLY_COMPONENT
          ? writtenCapital
          : null;
    if (!into) continue;
    into.set(
      userId,
      (into.get(userId) ?? new Prisma.Decimal(0)).add(
        new Prisma.Decimal(l.amount).neg(),
      ),
    );
  }
  const { byPartner, capitalByUser, drawIds } = await deductionsFor(
    tx,
    cycleId,
    [...users],
  );
  const zero = new Prisma.Decimal(0);
  for (const userId of users) {
    if (
      !(byPartner.get(userId) ?? zero).eq(written.get(userId) ?? zero) ||
      !(capitalByUser.get(userId) ?? zero).eq(
        writtenCapital.get(userId) ?? zero,
      )
    ) {
      throw badRequest(
        'SETTLEMENT_STALE_DRAWS',
        'Profit or capital taken early changed after this settlement was calculated. Calculate it again.',
      );
    }
  }
  return drawIds;
}

/**
 * Refuse approving a draft whose write-offs are not the cycle's any more
 * (§3, GUESS 2026-11-28): goods damaged in storage marked or undone after it
 * was calculated — or a loss or samples write-off, which the cycle's own gates
 * mostly stop earlier. Compared on the loss lines the draft stored, so a
 * settlement calculated before costs were itemised (none stored) is left to
 * the other checks. A draft calculated at a profit before a damage can never
 * be approved, nor therefore paid.
 */
async function assertWriteOffsCurrent(
  tx: Prisma.TransactionClient,
  settlement: { cycleId: string; costBreakdown: Prisma.JsonValue | null },
) {
  if (!isStoredCostBreakdown(settlement.costBreakdown)) return;
  const stored = settlement.costBreakdown.costs
    .filter((c) => c.kind === 'loss')
    .reduce((sum, c) => sum.add(c.amountEgp), new Prisma.Decimal(0));
  const now = (await cycleWriteOffsEgp(tx, settlement.cycleId)).total;
  if (!now.toDecimalPlaces(2).eq(stored)) {
    throw badRequest(
      'SETTLEMENT_STALE_WRITE_OFFS',
      'Goods were written off, or a write-off undone, after this settlement was calculated. Calculate it again.',
    );
  }
}

/**
 * Refuse approving a draft calculated while running costs were shared to
 * cycles (§8, 2026-11-08 to 2026-12-22) with a part of one in its figures: it
 * is the partners' now. Calculated again, the draft has none.
 */
async function assertSharedCostsCurrent(
  tx: Prisma.TransactionClient,
  settlement: { cycleId: string; costBreakdown: Prisma.JsonValue | null },
) {
  const stored = isStoredCostBreakdown(settlement.costBreakdown)
    ? settlement.costBreakdown.costs
        .filter((c) => c.kind === 'shared')
        .reduce((sum, c) => sum.add(c.amountEgp), new Prisma.Decimal(0))
    : new Prisma.Decimal(0);
  const now =
    (await sharedRunningCosts(tx, [settlement.cycleId])).get(settlement.cycleId)
      ?.totalEgp ?? new Prisma.Decimal(0);
  if (!now.eq(stored)) {
    throw badRequest(
      'SETTLEMENT_STALE_COSTS',
      'Costs shared or carried to this cycle changed after this settlement was calculated. Calculate it again.',
    );
  }
}

/**
 * Refuse approving a draft whose carried costs are not the cycle's any more
 * (§8, 2026-12-01): leftovers moved out or in with their share of costs after
 * it was calculated, or such a move undone. Compared on the carried lines the
 * draft stored, so a settlement calculated before costs could be carried
 * (none stored) compares as zero. The stale code the shared running costs
 * use (decision 2026-12-01: reuse the existing one) — the reader is told the
 * costs changed and to calculate again.
 */
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

async function assertCarriedCostsCurrent(
  tx: Prisma.TransactionClient,
  settlement: { cycleId: string; costBreakdown: Prisma.JsonValue | null },
) {
  // Line by line — which cycle, which cost, how much — not only the net: two
  // changes that cancel in total still change what the draft lists.
  const key = (c: CycleCostLine) =>
    [
      c.kind,
      c.cycle?.id ?? '',
      c.of ?? '',
      c.category ?? '',
      D(c.amountEgp).toFixed(2),
    ].join('|');
  const stored = isStoredCostBreakdown(settlement.costBreakdown)
    ? settlement.costBreakdown.costs
        .filter((c) => c.kind === 'carriedOut' || c.kind === 'carriedIn')
        .map(key)
        .sort()
    : [];
  const now = carriedCostLines(
    await carriedCostRows(tx, settlement.cycleId),
    settlement.cycleId,
  )
    .map(key)
    .sort();
  if (stored.join('\n') !== now.join('\n')) {
    throw badRequest(
      'SETTLEMENT_STALE_COSTS',
      'Costs shared or carried to this cycle changed after this settlement was calculated. Calculate it again.',
    );
  }
}
