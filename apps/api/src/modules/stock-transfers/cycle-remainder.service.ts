import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { badRequest, notFound } from '../../common/api-error';
import { assertUuid, isUuid } from '../../common/uuid';
import {
  assertInScope,
  cyclesVisibleTo,
  type ScopeViewer,
} from '../../common/investor-scope';
import { movedCostEgp } from '../../common/carried-costs';
import { lockCycle } from '../../common/shipment-load';
import { assertNotFuture, businessToday } from '../../common/dates';
import {
  OPEN_REMAINDER,
  remainderCapitalEgp,
  remainderCapitalShares,
  remainderCode,
  remainderCreateRefusal,
  remainderLockedRefusal,
  remainderNothingLeftRefusal,
  stillOwedIntoRemainder,
} from '../../common/cycle-remainder';
import {
  assertNoRemainderActivity,
  openRemainderOf,
  putInByParticipant,
  remainderActivity,
} from '../../common/remainder-reads';
import {
  assignWaitingRunningCosts,
  releaseRunningCost,
} from '../../common/running-cost-allocation';
import { participantInputsOf } from '../settlements/settlement-math';
import {
  planShape,
  StockTransfersService,
  type CreateTransferInput,
  type MoveResult,
  type PreviewTransferInput,
} from './stock-transfers.service';

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);

/** What Keep the rest open is asked: the move's lines, without a target. */
export type KeepOpenInput = Omit<CreateTransferInput, 'toCycleId'>;

const PARTICIPANT_SELECT = {
  id: true,
  participantType: true,
  partnerUserId: true,
  investorUserId: true,
  contributionAmount: true,
  customProfitPct: true,
  investorFeePct: true,
  leftInEgp: true,
  exitedOn: true,
  exitGrossProfitEgp: true,
  exitFeeEgp: true,
  exitProfitEgp: true,
  exitSharePct: true,
  partner: {
    select: { email: true, partner: { select: { displayName: true } } },
  },
  investor: {
    select: { email: true, partner: { select: { displayName: true } } },
  },
} satisfies Prisma.CycleParticipantSelect;

type ParticipantRow = Prisma.CycleParticipantGetPayload<{
  select: typeof PARTICIPANT_SELECT;
}>;

const nameOf = (p: ParticipantRow) => {
  const u = p.partner ?? p.investor;
  return u?.partner?.displayName ?? u?.email ?? '—';
};

/**
 * A cycle's remainder (BUSINESS_LOGIC §8 — owner 2026-12-01: "so i move to a
 * smaller section just so I can clear the big cycle"): the slow tail of a
 * cycle, kept open while its main part settles.
 *
 * Keep the rest open makes the remainder — a cycle row with the parent's
 * participants still on it, each with his capital share as his contribution —
 * and moves the chosen goods into it through the one move there is
 * (`StockTransfersService.createIn`: the shelf, the samples at shops, and their
 * share of the parent's costs). Undo keep open undoes that move
 * (`undoIn`) and marks the remainder CANCELLED. Every write runs in one
 * transaction holding the parent's lock, then the remainder's; nothing else
 * is called from inside it (LEARNINGS: one-connection pool).
 */
@Injectable()
export class CycleRemainderService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private transfers: StockTransfersService,
  ) {}

  // ─── Reads ────────────────────────────────────────────────────────────

  /**
   * What keeping these goods open would be, nothing written: the move as it
   * would be made, the capital it leaves open and each participant's share —
   * or the refusal Keep the rest open would give.
   */
  async preview(parentId: string, dto: PreviewTransferInput) {
    assertUuid(parentId, 'cycleId');
    const parent = await this.loadParent(this.prisma, parentId);
    const chosen = chosenOf(dto, parent.code);
    const plan = await this.transfers.plan(this.prisma, parent, chosen);
    const goods = movedCostEgp([...plan.lines, ...plan.samples]);
    const capital = remainderCapitalEgp(
      [...plan.lines, ...plan.samples],
      plan.carry?.totalEgp ?? 0,
    );
    const shares = remainderCapitalShares(
      participantInputsOf(parent.participants),
      capital,
    );
    return {
      data: {
        ...planShape(plan),
        goodsEgp: goods.toFixed(2),
        carriedEgp: (plan.carry?.totalEgp ?? D(0)).toFixed(2),
        capitalEgp: capital.toFixed(2),
        shares: shares.map((s) => {
          const p = parent.participants.find((x) => x.id === s.participantId)!;
          return {
            participantId: p.id,
            userId: p.partnerUserId ?? p.investorUserId,
            name: nameOf(p),
            type: p.participantType,
            sharePct: pctOf(s.shareEgp, capital),
            shareEgp: s.shareEgp.toFixed(2),
          };
        }),
      },
    };
  }

  /**
   * The parent's remainder as its page reads it (spec 12): what it holds at
   * cost, the costs carried, each participant's capital share and how much
   * of it has arrived, and whether it can still be undone. Null when the
   * cycle has none. Scoped like the cycle (R1).
   */
  async forParent(parentId: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(parentId)) throw notFound('cycle');
    const scope = await cyclesVisibleTo(viewer, this.prisma);
    assertInScope(scope, parentId);
    const parent = await this.prisma.importCycle.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        code: true,
        status: true,
        kind: true,
        parentCycleId: true,
        settlements: { select: { status: true } },
      },
    });
    if (!parent) throw notFound('cycle');
    const r = await this.prisma.importCycle.findFirst({
      where: { parentCycleId: parentId, ...OPEN_REMAINDER },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        status: true,
        createdAt: true,
        startedOn: true,
        remainderTransferId: true,
        fundedBySettlementId: true,
        remainderTransfer: {
          select: {
            movedOn: true,
            reason: true,
            carriesCosts: true,
            carriedTotalEgp: true,
            goodsCostEgp: true,
            carriedCosts: { orderBy: { position: 'asc' } },
            lines: {
              select: {
                costEgp: true,
                qty: true,
                unitCostEgp: true,
                sampleOrderId: true,
              },
            },
          },
        },
        participants: {
          select: PARTICIPANT_SELECT,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
        settlements: { select: { id: true, status: true } },
      },
    });
    if (!r) return { data: null };
    // An investor not on the remainder sees that it exists, never its money.
    const own = scope === null || scope.includes(r.id);
    const t = r.remainderTransfer;
    const goods = movedCostEgp(t?.lines ?? []);
    const carried = D(t?.carriedTotalEgp);
    const capital = remainderCapitalEgp(t?.lines ?? [], carried);
    const putIn = await putInByParticipant(
      this.prisma,
      r.participants.map((p) => p.id),
    );
    const parentPaid = parent.settlements.some((s) => s.status === 'PAID');
    const parentLocked = parent.settlements.some((s) =>
      ['APPROVED', 'PAID'].includes(s.status),
    );
    const activity = await this.prisma.$transaction((tx) =>
      remainderActivity(tx, r),
    );
    const settled = r.settlements.some((s) => s.status === 'PAID');
    return {
      data: {
        id: r.id,
        code: r.code,
        status: r.status,
        createdAt: r.createdAt,
        // The day it was kept open: what REMAINDER_DATE_BEFORE reads too.
        startedOn: r.startedOn,
        parent: { id: parent.id, code: parent.code, status: parent.status },
        state: settled ? 'SETTLED' : 'OPEN',
        settlementStatus:
          r.settlements.find((s) => s.status !== 'REVERSED')?.status ?? null,
        movedOn: t?.movedOn ?? null,
        reason: t?.reason ?? null,
        units: (t?.lines ?? [])
          .filter((l) => !l.sampleOrderId)
          .reduce((s, l) => s.add(D(l.qty)), D(0))
          .toFixed(3),
        samplesUnits: (t?.lines ?? [])
          .filter((l) => !!l.sampleOrderId)
          .reduce((s, l) => s.add(D(l.qty)), D(0))
          .toFixed(3),
        goodsEgp: own ? goods.toFixed(2) : null,
        carriedEgp: own ? carried.toFixed(2) : null,
        capitalEgp: own ? capital.toFixed(2) : null,
        carriedCosts: own
          ? (t?.carriedCosts ?? []).map((c) => ({
              kind: c.kind,
              category: c.category,
              totalEgp: D(c.totalEgp).toFixed(2),
              carriedEgp: D(c.carriedEgp).toFixed(2),
            }))
          : [],
        share: t?.goodsCostEgp ? goods.div(D(t.goodsCostEgp)).toFixed(6) : null,
        funded: !!r.fundedBySettlementId,
        participants: own
          ? r.participants.map((p) => {
              const arrived = putIn.get(p.id) ?? D(0);
              return {
                participantId: p.id,
                userId: p.partnerUserId ?? p.investorUserId,
                name: nameOf(p),
                type: p.participantType,
                sharePct: pctOf(p.contributionAmount, capital),
                shareEgp: D(p.contributionAmount).toFixed(2),
                leftInEgp:
                  p.leftInEgp === null ? null : D(p.leftInEgp).toFixed(2),
                putInEgp: arrived.toFixed(2),
                // Before the parent is paid it is all to come from that payout.
                toComeEgp: r.fundedBySettlementId
                  ? '0.00'
                  : stillOwedIntoRemainder(
                      p.contributionAmount,
                      arrived,
                    ).toFixed(2),
                owedEgp: r.fundedBySettlementId
                  ? stillOwedIntoRemainder(
                      p.contributionAmount,
                      arrived,
                    ).toFixed(2)
                  : '0.00',
              };
            })
          : [],
        // Activity first: reversing the parent's settlement is refused for it
        // too (S29), so "reverse the settlement first" would be a dead end.
        undo: activity
          ? {
              allowed: false,
              code: 'REMAINDER_HAS_ACTIVITY',
              params: { cycle: r.code, what: activity },
            }
          : parentLocked || parentPaid
            ? {
                allowed: false,
                code: 'REMAINDER_PARENT_LOCKED',
                params: { cycle: parent.code },
              }
            : { allowed: true },
      },
    };
  }

  // ─── Writes ───────────────────────────────────────────────────────────

  /**
   * Keep the rest open (spec 4, 5): the remainder made, the chosen goods
   * kept in it at cost with their share of the parent's costs, each
   * participant still on the parent given his capital share as his
   * contribution — to come from the parent's payout (spec 8).
   */
  async create(parentId: string, dto: KeepOpenInput, actorId: string) {
    assertUuid(parentId, 'cycleId');
    const reason = String(dto?.reason ?? '').trim();
    if (!reason) {
      throw badRequest(
        'TRANSFER_REASON_REQUIRED',
        'Say why the rest is being kept open.',
      );
    }
    assertNotFuture(dto.movedOn, 'STOCK_MOVED');

    const result = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, parentId);
      const parent = await this.loadParent(tx, parentId);
      const chosen = chosenOf(dto, parent.code);
      const sourceNo = await this.transfers.sourceGate(tx, parent);
      if (sourceNo) throw sourceNo;

      const code = remainderCode(parent.code);
      const r = await tx.importCycle.create({
        data: {
          code,
          kind: 'REMAINDER',
          parentCycleId: parent.id,
          status: 'SELLING',
          originType: parent.originType,
          currency: parent.currency,
          startedOn: new Date(`${businessToday()}T00:00:00Z`),
        },
      });
      await lockCycle(tx, r.id);
      const moved: MoveResult = await this.transfers.createIn(
        tx,
        parent,
        { id: r.id, code: r.code, status: r.status },
        { ...chosen, reason, movedOn: dto.movedOn, toCycleId: r.id },
        actorId,
        reason,
        { keptOpen: true },
      );
      const capital = remainderCapitalEgp(
        [...moved.plan.lines, ...moved.plan.samples],
        moved.plan.carry?.totalEgp ?? 0,
      );
      const shares = remainderCapitalShares(
        participantInputsOf(parent.participants),
        capital,
      );
      // In the parent's order, a millisecond apart: the remainder's own
      // split reads them oldest first and the last takes the residual.
      const base = Date.now();
      let i = 0;
      for (const s of shares) {
        if (s.shareEgp.lte(0)) continue;
        const p = parent.participants.find((x) => x.id === s.participantId)!;
        await tx.cycleParticipant.create({
          data: {
            cycleId: r.id,
            participantType: p.participantType,
            partnerUserId: p.partnerUserId,
            investorUserId: p.investorUserId,
            // His capital share: the basis of the remainder's split
            // (decision 2026-12-01), arriving when the parent is paid.
            contributionAmount: s.shareEgp,
            investorFeePct: p.investorFeePct,
            createdAt: new Date(base + i++),
          },
        });
      }
      await tx.importCycle.update({
        where: { id: r.id },
        data: { remainderTransferId: moved.transfer.id },
      });
      // It takes no share of the running costs (decision 2026-12-01, GUESS
      // flagged to the owner): `loadCycleHistories` reads main cycles only.
      return { r, moved, capital, parent };
    });

    await this.transfers.logMove(result.moved, reason, actorId);
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'CycleRemainder',
      entityId: result.r.id,
      afterJson: {
        parent: result.parent.code,
        code: result.r.code,
        transferId: result.moved.transfer.id,
        capitalEgp: result.capital.toFixed(2),
      },
    });
    return this.forParent(parentId);
  }

  /**
   * Undo keep open (spec 15): while the parent's split is not agreed and
   * nothing has happened on the remainder, the goods go back to the parent
   * through the move's own undo, its running-cost parts are shared again, and
   * the remainder is CANCELLED — gone from the page, the lists and pickers.
   */
  async undo(parentId: string, reasonIn: string, actorId: string) {
    assertUuid(parentId, 'cycleId');
    const reason = String(reasonIn ?? '').trim();
    if (!reason) {
      throw badRequest(
        'TRANSFER_REASON_REQUIRED',
        'Say why the remainder is being undone.',
      );
    }
    const done = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, parentId);
      const parent = await tx.importCycle.findUnique({
        where: { id: parentId },
        select: {
          id: true,
          code: true,
          settlements: { select: { status: true } },
        },
      });
      if (!parent) throw notFound('cycle');
      const r = await openRemainderOf(tx, parentId);
      if (!r) throw notFound('remainder');
      await lockCycle(tx, r.id);
      if (
        parent.settlements.some((s) => ['APPROVED', 'PAID'].includes(s.status))
      ) {
        throw remainderLockedRefusal(parent.code);
      }
      await assertNoRemainderActivity(tx, r);

      // A remainder takes no running costs (decision 2026-12-01); should one
      // hold a part all the same (one kept open before that rule), it goes
      // back to be shared again under the existing rules.
      const parts = await tx.runningCostAllocation.findMany({
        where: { cycleId: r.id },
        select: { costEntryId: true },
      });
      for (const costId of new Set(parts.map((p) => p.costEntryId))) {
        await releaseRunningCost(tx, costId);
      }
      if (r.remainderTransferId) {
        await this.transfers.undoIn(tx, r.remainderTransferId, reason, actorId);
      }
      // Its capital shares were never put in (the parent is not paid), so
      // nothing in the ledger to mirror; the code is freed for a next one.
      await tx.cycleParticipant.updateMany({
        where: { cycleId: r.id },
        data: { contributionAmount: 0, leftInEgp: null },
      });
      await tx.importCycle.update({
        where: { id: r.id },
        data: {
          status: 'CANCELLED',
          closedOn: new Date(),
          code: `${r.code} · undone ${r.id.slice(0, 8)}`,
        },
      });
      await assignWaitingRunningCosts(tx);
      return r;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'REVERSE',
      entityType: 'CycleRemainder',
      entityId: done.id,
      beforeJson: { status: done.status },
      afterJson: { status: 'CANCELLED', reason },
    });
    return { data: { id: done.id, status: 'CANCELLED' } };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────

  /** The parent, its participants, and why it cannot keep its rest open now. */
  private async loadParent(db: Db | PrismaService, parentId: string) {
    const parent = await db.importCycle.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        code: true,
        status: true,
        kind: true,
        originType: true,
        currency: true,
        settlements: { select: { status: true } },
        participants: {
          select: PARTICIPANT_SELECT,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!parent) throw notFound('cycle');
    const openRemainders = await db.importCycle.count({
      where: { parentCycleId: parentId, ...OPEN_REMAINDER },
    });
    const no = remainderCreateRefusal({
      parent,
      settlements: parent.settlements,
      openRemainders,
    });
    if (no) throw no;
    return parent;
  }
}

/**
 * The lines chosen, a zero dropped (a line set to 0 keeps nothing open); none
 * left is `REMAINDER_NOTHING_LEFT` (spec 14). Anything else — negative, more
 * than there is — is the move's own refusal.
 */
function chosenOf(
  dto: PreviewTransferInput | undefined,
  parentCode: string,
): PreviewTransferInput {
  const isZero = (q: unknown) => {
    try {
      return new Prisma.Decimal(q as Prisma.Decimal.Value).isZero();
    } catch {
      return false;
    }
  };
  const lines = (Array.isArray(dto?.lines) ? dto.lines : []).filter(
    (l) => !isZero(l?.qty),
  );
  const samples = (Array.isArray(dto?.samples) ? dto.samples : []).filter(
    (l) => !isZero(l?.qty),
  );
  if (lines.length === 0 && samples.length === 0) {
    throw remainderNothingLeftRefusal(parentCode);
  }
  return { lines, samples, carryCosts: dto?.carryCosts === true };
}

/** A share of the capital in percent, to four places — display only. */
function pctOf(share: Prisma.Decimal.Value, capital: Prisma.Decimal) {
  return capital.isZero()
    ? null
    : D(share).div(capital).mul(100).toDecimalPlaces(4).toFixed(4);
}
