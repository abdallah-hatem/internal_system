import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CostingService } from '../costing/costing.service';
import { badRequest, notFound } from '../../common/api-error';
import { formatMoney } from '../../common/money';
import { isUuid } from '../../common/uuid';
import { lockCycle } from '../../common/shipment-load';
import { cycleFreightToPay } from '../../common/leg-handovers';
import { assertFundingOpen, fundingLockOf } from '../../common/funding-lock';
import {
  assertNotFuture,
  businessDay,
  businessToday,
  type DateField,
} from '../../common/dates';
import { parseCurrencyCode, parseRateToEgp } from '../../common/fx-rate';
import { recordContributionChange } from '../../common/contribution-ledger';
import {
  remainderParentNotPaidRefusal,
  stillOwedIntoRemainder,
} from '../../common/cycle-remainder';
import { putInByParticipant } from '../../common/remainder-reads';
import {
  agreedSplitIsEqual,
  exitedShareOf,
  profitShareOf,
  profitSplitView,
} from '../settlements/settlement-math';
import {
  STANDING_FINANCING,
  exchangeBreakdown,
  exchangeDifferenceEgp,
  repaidOnCycleEgp,
} from '../../common/lender-debt';
import {
  STANDING_MOVEMENT,
  accountPots,
  accountPotsOf,
  assertCycleCovers,
  assertUntiedCovers,
  availableTo,
  balanceOf,
  contributionShares,
  equalShareGap,
  equalShareSettleUp,
  equalShares,
  inTargetCurrency,
  isUntiedMovement,
  lockAccounts,
  potsOf,
  potsTotal,
  putInSoFar,
  signedEgp,
  untiedAvailable,
  type MovementKind,
} from '../../common/partner-account';
import { evenUp, leftOutOf } from '../../common/equal-across-cycles';
import type {
  ContributeFromAccountsDto,
  CreateAdvanceDto,
  CreateWithdrawalDto,
  FundingTargetDto,
} from './dto/partner-account.dto';

type Db = Prisma.TransactionClient;

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const m2 = (v: Prisma.Decimal.Value) => D(v).toFixed(2);

/**
 * A cycle in these states takes no advance, no contribution from an account
 * and no funding target (§8, 2026-10-25 GUESS, as for a friend's payment,
 * §18): it is being split, was split, or never ordered anything (§15).
 */
export const CLOSED_FOR_ACCOUNTS = ['SETTLEMENT', 'CLOSED', 'CANCELLED'];

/** A day as stored in a `@db.Date` column. */
const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

/**
 * Partners' running accounts (BUSINESS_LOGIC §8, owner 2026-10-25): advances
 * paid straight to suppliers, contributions drawn into cycles, money taken
 * out, and payouts left in. The balance is `common/partner-account.ts`'s,
 * never summed here.
 */
@Injectable()
export class PartnerAccountsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private costing: CostingService,
  ) {}

  // ─── Reading ─────────────────────────────────────────────────────────

  /** Every core partner's account: balance, totals by kind, movements newest first. */
  async list() {
    const holders = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', partner: { isNot: null } },
      select: {
        id: true,
        email: true,
        status: true,
        partner: {
          select: { displayName: true, active: true, createdAt: true },
        },
      },
      orderBy: [{ partner: { createdAt: 'asc' } }, { id: 'asc' }],
    });
    const movements = await this.prisma.partnerAccountMovement.findMany({
      where: { partnerUserId: { in: holders.map((h) => h.id) } },
      include: {
        cycle: { select: { id: true, code: true } },
        expenseEntry: { select: { category: true } },
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
    });
    return {
      data: holders.map((h) => {
        const mine = movements.filter((m) => m.partnerUserId === h.id);
        return {
          partnerUserId: h.id,
          name: h.partner?.displayName ?? h.email,
          email: h.email,
          active: h.status === 'ACTIVE' && h.partner?.active !== false,
          ...this.totals(mine),
          ...this.potsView(mine),
          movements: mine.map((m) => this.movementView(m)),
        };
      }),
    };
  }

  /**
   * What each core partner has in the open cycles they share equally, who is
   * behind, and who pays what is still to be paid so all come out level (§8,
   * owner 2026-12-28). Each cycle's cost and contributions are its own Funding
   * card's (`cycleFunding`), only added up here. Capital taken back early is
   * no longer in. Records nothing.
   *
   * A remainder counts like the cycle it is the rest of. Its shares were fixed
   * when it was kept open, so it asks nobody for more here; what counts is what
   * has arrived, and nothing has until its cycle is paid, when that one drops out.
   */
  async equalAcross() {
    const people = await this.prisma.user.findMany({
      where: {
        role: 'CORE_PARTNER',
        status: 'ACTIVE',
        partner: { is: { active: true } },
      },
      select: { id: true, partner: { select: { displayName: true } } },
      orderBy: [{ partner: { createdAt: 'asc' } }, { id: 'asc' }],
    });
    const open = await this.prisma.importCycle.findMany({
      where: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
      select: {
        id: true,
        code: true,
        kind: true,
        parent: {
          select: { participants: { select: { customProfitPct: true } } },
        },
        participants: {
          select: {
            id: true,
            participantType: true,
            partnerUserId: true,
            customProfitPct: true,
          },
        },
      },
      orderBy: [{ startedOn: 'asc' }, { code: 'asc' }],
    });
    const partnerIds = people.map((p) => p.id);
    const read = open.map((cycle) => ({
      cycle,
      reason: leftOutOf({
        partnerIds,
        onCycle: cycle.participants
          .filter((p) => p.participantType === 'CORE_PARTNER')
          .map((p) => p.partnerUserId ?? ''),
        splitIsEqual: agreedSplitIsEqual(
          (cycle.parent ?? cycle).participants.map((p) =>
            p.customProfitPct === null ? null : D(p.customProfitPct),
          ),
        ),
      }),
    }));
    const counted = read.filter((r) => r.reason === null).map((r) => r.cycle);
    const taken = await this.prisma.profitDraw.findMany({
      where: {
        kind: 'CAPITAL',
        reversedAt: null,
        cycleId: { in: counted.map((c) => c.id) },
        partnerUserId: { in: partnerIds },
      },
      select: { cycleId: true, partnerUserId: true, amountEgp: true },
    });

    const cycles = await Promise.all(
      counted.map(async (cycle) => {
        const { data: f } = await this.cycleFunding(cycle.id);
        const arrived =
          cycle.kind === 'REMAINDER'
            ? await putInByParticipant(
                this.prisma,
                cycle.participants.map((p) => p.id),
              )
            : null;
        const contributed = f.participants.reduce(
          (s, p) => s.add(p.contributionEgp),
          D(0),
        );
        const still = f.equalShares
          ? Prisma.Decimal.max(D(f.equalShares.ofEgp).sub(contributed), 0)
          : D(0);
        const rows = people.map((person) => {
          const on = cycle.participants.find(
            (p) => p.partnerUserId === person.id,
          )!;
          const contribution = D(
            arrived?.get(on.id) ??
              f.participants.find((p) => p.participantId === on.id)!
                .contributionEgp,
          );
          const back = taken
            .filter(
              (d) => d.cycleId === cycle.id && d.partnerUserId === person.id,
            )
            .reduce((s, d) => s.add(d.amountEgp), D(0));
          return { on, contribution, in: contribution.sub(back) };
        });
        return {
          cycle,
          closed: !!arrived || f.closed || !!f.fundingLock,
          still,
          rows,
        };
      }),
    );

    const totals = people.map((_, i) =>
      cycles.reduce((s, c) => s.add(c.rows[i].in), D(0)),
    );
    const most = totals.reduce((a, b) => Prisma.Decimal.max(a, b), D(0));
    // A cycle being settled takes no more money.
    const payable = cycles.filter((c) => !c.closed);
    const need = payable.reduce((s, c) => s.add(c.still), D(0));
    const next = evenUp(need, totals);

    return {
      data: {
        partners: people.map((p, i) => ({
          partnerUserId: p.id,
          name: p.partner?.displayName ?? '',
          totalEgp: m2(totals[i]),
          /** Less than the partner who has put in most, by this much. */
          behindEgp: m2(most.sub(totals[i])),
          /** Their part of everything still to be paid, for all to be level. */
          nextEgp: m2(next[i]),
          afterEgp: m2(totals[i].add(next[i])),
          byCycle: cycles.map((c) => ({
            cycleId: c.cycle.id,
            egp: m2(c.rows[i].in),
          })),
        })),
        stillToPayEgp: m2(need),
        cycles: cycles.map((c) => {
          const add = evenUp(c.closed ? 0 : c.still, totals);
          return {
            cycleId: c.cycle.id,
            code: c.cycle.code,
            stillToPayEgp: m2(c.closed ? 0 : c.still),
            /** What Even up fills in on this cycle: each contribution as it would become. */
            evenUp: people.map((p, i) => ({
              participantId: c.rows[i].on.id,
              partnerUserId: p.id,
              name: p.partner?.displayName ?? '',
              addEgp: m2(add[i]),
              contributionEgp: m2(c.rows[i].contribution.add(add[i])),
            })),
          };
        }),
        leftOut: read
          .filter((r) => r.reason !== null)
          .map((r) => ({
            cycleId: r.cycle.id,
            code: r.cycle.code,
            reason: r.reason!,
          })),
      },
    };
  }

  private totals(
    movements: {
      kind: string;
      amountEgp: Prisma.Decimal;
      reversedAt: Date | null;
    }[],
  ) {
    const by = (kind: MovementKind) =>
      m2(
        movements
          .filter((m) => m.kind === kind && !m.reversedAt)
          .reduce((s, m) => s.add(m.amountEgp), D(0)),
      );
    return {
      balanceEgp: m2(balanceOf(movements)),
      advancedEgp: by('ADVANCE'),
      leftInEgp: by('PAYOUT_LEFT_IN'),
      expensesPaidEgp: by('EXPENSE_PAID'),
      contributedEgp: by('CONTRIBUTION'),
      withdrawnEgp: by('WITHDRAWAL'),
    };
  }

  /**
   * His balance by pot (owner 2026-10-26, "each cycle has its own funding"):
   * untied money any cycle can draw, and each cycle's undrawn advances, which
   * only that cycle can.
   */
  private potsView(
    movements: {
      kind: string;
      amountEgp: Prisma.Decimal;
      cycleId: string | null;
      reversedAt: Date | null;
      cycle?: { id: string; code: string } | null;
    }[],
  ) {
    const pots = potsOf(movements);
    const codeOf = (id: string) =>
      movements.find((m) => m.cycleId === id)?.cycle?.code ?? '';
    return {
      untiedEgp: m2(pots.untied),
      byCycle: [...pots.byCycle.entries()]
        .map(([cycleId, amount]) => ({
          cycleId,
          cycleCode: codeOf(cycleId),
          amountEgp: m2(amount),
        }))
        .sort((a, b) => a.cycleCode.localeCompare(b.cycleCode)),
    };
  }

  private movementView(m: {
    id: string;
    kind: string;
    amountEgp: Prisma.Decimal;
    amount: Prisma.Decimal;
    currency: string;
    fxRateToEgp: Prisma.Decimal;
    occurredOn: Date;
    cycleId: string | null;
    settlementId: string | null;
    expenseEntryId?: string | null;
    note: string | null;
    createdAt: Date;
    reversedAt: Date | null;
    reversalReason: string | null;
    cycle?: { id: string; code: string } | null;
    expenseEntry?: { category: string } | null;
  }) {
    return {
      id: m.id,
      kind: m.kind,
      amountEgp: m2(m.amountEgp),
      /** Signed: what it did to the balance. */
      signedEgp: m2(signedEgp(m)),
      amount: m2(m.amount),
      currency: m.currency,
      fxRateToEgp: m.fxRateToEgp.toString(),
      occurredOn: m.occurredOn.toISOString().slice(0, 10),
      cycleId: m.cycleId,
      cycleCode: m.cycle?.code ?? null,
      settlementId: m.settlementId,
      /** The expense he paid (EXPENSE_PAID): its ledger row and category. */
      expenseEntryId: m.expenseEntryId ?? null,
      expenseCategory: m.expenseEntry?.category ?? null,
      note: m.note,
      createdAt: m.createdAt,
      reversedAt: m.reversedAt,
      reversalReason: m.reversalReason,
    };
  }

  /**
   * A cycle's funding panel: its target, what each partner has put in so far
   * (his contribution and his undrawn advances on this cycle, `putInSoFar`),
   * what each paid as advances, each core partner's account, what is still to
   * be contributed, and — on a cycle a friend paid — what the partners repaid
   * him and the exchange difference on it (owner 2026-10-26).
   */
  async cycleFunding(cycleId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
      select: {
        id: true,
        code: true,
        status: true,
        currency: true,
        fundingTargetAmount: true,
        fundingTargetCurrency: true,
        fundingTargetRate: true,
        settlements: {
          where: { status: { in: ['APPROVED', 'PAID'] } },
          select: { status: true },
        },
        participants: {
          select: {
            id: true,
            participantType: true,
            partnerUserId: true,
            investorUserId: true,
            contributionAmount: true,
            customProfitPct: true,
            investorFeePct: true,
            createdAt: true,
            exitedOn: true,
            exitCapitalEgp: true,
            exitGrossProfitEgp: true,
            exitFeeEgp: true,
            exitProfitEgp: true,
            exitSharePct: true,
            exitPaidEgp: true,
            partner: {
              select: {
                email: true,
                partner: { select: { displayName: true } },
              },
            },
            investor: {
              select: {
                email: true,
                partner: { select: { displayName: true } },
              },
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!cycle) throw notFound('cycle');

    const advances = await this.prisma.partnerAccountMovement.findMany({
      where: { cycleId, kind: 'ADVANCE', ...STANDING_MOVEMENT },
      include: {
        partner: {
          select: { email: true, partner: { select: { displayName: true } } },
        },
      },
      orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
    });
    const fromAccounts = await this.prisma.partnerAccountMovement.findMany({
      where: { cycleId, kind: 'CONTRIBUTION', ...STANDING_MOVEMENT },
      select: { partnerUserId: true, amountEgp: true },
    });

    const target =
      cycle.fundingTargetAmount && cycle.fundingTargetCurrency
        ? {
            amount: m2(cycle.fundingTargetAmount),
            currency: cycle.fundingTargetCurrency,
            fxRateToEgp: D(cycle.fundingTargetRate ?? 1).toString(),
            amountEgp: m2(
              D(cycle.fundingTargetAmount)
                .mul(D(cycle.fundingTargetRate ?? 1))
                .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
            ),
          }
        : null;
    const toTarget = (a: (typeof advances)[number]) =>
      target
        ? inTargetCurrency(a, {
            currency: target.currency,
            rate: target.fxRateToEgp,
          })
        : null;

    const payers = new Map<
      string,
      {
        name: string;
        totalEgp: Prisma.Decimal;
        inTarget: Prisma.Decimal;
        advances: unknown[];
      }
    >();
    for (const a of advances) {
      const p = payers.get(a.partnerUserId) ?? {
        name: a.partner.partner?.displayName ?? a.partner.email,
        totalEgp: D(0),
        inTarget: D(0),
        advances: [],
      };
      p.totalEgp = p.totalEgp.add(a.amountEgp);
      p.inTarget = p.inTarget.add(toTarget(a) ?? 0);
      p.advances.push(this.movementView(a));
      payers.set(a.partnerUserId, p);
    }
    const paidEgp = advances.reduce((s, a) => s.add(a.amountEgp), D(0));
    const paidInTarget = advances.reduce(
      (s, a) => s.add(toTarget(a) ?? 0),
      D(0),
    );

    const core = cycle.participants.filter(
      (p) => p.participantType === 'CORE_PARTNER' && p.partnerUserId,
    );
    // What THIS cycle can draw from each account: its own advances not yet
    // drawn, and untied money — never another cycle's advance (owner
    // 2026-10-26, "each cycle has its own funding").
    // Payers too: an advance may be recorded for someone not on the cycle.
    const pots = await accountPots(this.prisma, [
      ...new Set([...core.map((p) => p.partnerUserId!), ...payers.keys()]),
    ]);
    const investorsEgp = cycle.participants
      .filter((p) => p.participantType !== 'CORE_PARTNER')
      .reduce((s, p) => s.add(p.contributionAmount), D(0));
    const partnersEgp = core.reduce(
      (s, p) => s.add(p.contributionAmount),
      D(0),
    );
    const { toFund, financed } = await this.costing.fundingFor(cycleId);
    // A friend who paid the supplier (§18): who, what the partners have
    // repaid him in pounds, and the exchange difference on it — the same
    // readers settlement and profit use (`common/lender-debt.ts`, rule 11).
    const financings = await this.prisma.lenderFinancing.findMany({
      where: { cycleId, ...STANDING_FINANCING },
      select: { lender: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const friendNames = [...new Set(financings.map((f) => f.lender.name))];
    const repaidEgp =
      financings.length > 0
        ? await repaidOnCycleEgp(this.prisma, cycleId)
        : D(0);
    const exchangeEgp =
      financings.length > 0
        ? await exchangeDifferenceEgp(this.prisma, cycleId)
        : D(0);
    // Why it is that figure, repayment by repayment (owner 2026-11-14).
    const exchangeRows =
      financings.length > 0
        ? await exchangeBreakdown(this.prisma, cycleId)
        : [];
    const still = D(toFund).sub(investorsEgp).sub(partnersEgp);
    const availableOf = (p: (typeof core)[number]) =>
      availableTo(pots.get(p.partnerUserId!)!, cycleId);
    // The Funding card's shares (owner 2026-10-26/27): of the target, or of
    // the cost to fund when there is none or it is lower; on a cycle a friend
    // paid, of what was repaid him or everything put in, whichever is more;
    // each partner's own contribution when they make up the partners' part.
    const shares = contributionShares({
      targetEgp: target ? target.amountEgp : null,
      toFundEgp: toFund,
      repaidEgp,
      investorsEgp,
      partners: core.map((p) => ({
        availableEgp: availableOf(p),
        contributionEgp: p.contributionAmount,
      })),
    });
    const split = profitSplitView(
      cycle.participants.map((p) => ({
        type: p.participantType,
        contribution: D(p.contributionAmount),
        customProfitPct:
          p.customProfitPct === null ? null : D(p.customProfitPct),
        exited: exitedShareOf(p),
      })),
    );
    // Everyone shares equally by the agreed split, investors too (owner
    // 2026-11-20): how far each one's contribution is from an equal share of
    // what funds the cycle — the card's own figure, `shares.ofEgp`.
    const equalGap = agreedSplitIsEqual(
      cycle.participants.map((p) =>
        p.customProfitPct === null ? null : D(p.customProfitPct),
      ),
    )
      ? equalShareGap({
          ofEgp: shares.ofEgp,
          costToFundEgp: toFund,
          participants: cycle.participants.map((p) => ({
            contributionEgp: p.contributionAmount,
          })),
        })
      : null;
    // Who pays whom to make it equal (owner 2026-11-27): the part of the
    // shortfall that is handover freight still to pay goes to the forwarder.
    const freightToPay = equalGap
      ? await cycleFreightToPay(this.prisma, cycleId)
      : null;
    const settleUp = equalGap
      ? equalShareSettleUp({
          differences: equalGap.lines.map((l) => l.difference),
          unpaidFreightEgp: freightToPay!.egp,
        })
      : [];
    const personName = (p: (typeof cycle.participants)[number]) =>
      p.partner?.partner?.displayName ??
      p.investor?.partner?.displayName ??
      p.partner?.email ??
      p.investor?.email ??
      '';

    // ── Put in so far, per partner (owner 2026-10-26) ──────────────────
    const fromAccountOf = (partnerUserId: string) =>
      fromAccounts
        .filter((m) => m.partnerUserId === partnerUserId)
        .reduce((s, m) => s.add(m.amountEgp), D(0));
    const toTargetEgp = (egp: Prisma.Decimal) =>
      target
        ? target.currency === 'EGP'
          ? egp
          : egp
              .div(D(target.fxRateToEgp))
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        : D(0);
    const putInRow = (
      partnerUserId: string,
      name: string,
      contributionEgp: Prisma.Decimal.Value,
      participantType: 'CORE_PARTNER' | 'TEMP_INVESTOR' | null,
    ) => {
      const paid = payers.get(partnerUserId);
      const undrawn = pots.get(partnerUserId)?.byCycle.get(cycleId) ?? D(0);
      const parts = putInSoFar({
        contributionEgp,
        fromAccountEgp: fromAccountOf(partnerUserId),
        undrawnAdvancesEgp: undrawn,
      });
      // In the target's currency (GUESS 2026-10-26): his contribution at the
      // target's rate, and his undrawn advances as the share of his advances'
      // face value still undrawn — all of it when nothing is drawn, so an
      // advance paid in the target's currency still counts at face.
      const undrawnInTarget =
        paid && paid.totalEgp.gt(0)
          ? paid.inTarget
              .mul(parts.undrawnAdvancesEgp)
              .div(paid.totalEgp)
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
          : D(0);
      const inTarget = toTargetEgp(
        parts.enteredEgp.add(parts.fromAccountEgp),
      ).add(undrawnInTarget);
      return {
        partnerUserId,
        name,
        /** On the cycle as a core partner or an investor; null for someone not on it who paid for it. */
        participantType,
        /** Everything he has put into this cycle: his contribution + his undrawn advances on it. */
        totalEgp: m2(parts.totalEgp),
        inTargetCurrency: target ? m2(inTarget) : null,
        /** His contribution on this cycle (his capital in it). */
        contributionEgp: m2(parts.enteredEgp.add(parts.fromAccountEgp)),
        /** Of it, entered directly — on a cycle a friend paid, his share of repaying him. */
        enteredEgp: m2(parts.enteredEgp),
        /** Of it, drawn from his account. */
        fromAccountEgp: m2(parts.fromAccountEgp),
        /** His advances on this cycle not yet drawn into a contribution. */
        undrawnAdvancesEgp: m2(parts.undrawnAdvancesEgp),
        /** Every standing advance he made on this cycle, with its day. */
        advances: paid?.advances ?? [],
        _inTarget: inTarget,
        _total: parts.totalEgp,
      };
    };
    // Every participant's money, investors' too (owner 2026-10-27: "they
    // should be added to funding as well right?"): the partners first, then
    // the investors — what they put in is their contribution — then anyone
    // not on the cycle who paid for it.
    const investorRows = cycle.participants.filter(
      (p) => p.participantType !== 'CORE_PARTNER',
    );
    const onCycle = new Set(
      [
        ...core.map((p) => p.partnerUserId),
        ...investorRows.map((p) => p.investorUserId),
      ].filter((id): id is string => !!id),
    );
    const putInRows = [
      ...core.map((p) =>
        putInRow(
          p.partnerUserId!,
          p.partner?.partner?.displayName ?? p.partner?.email ?? '',
          p.contributionAmount,
          'CORE_PARTNER',
        ),
      ),
      ...investorRows.map((p) =>
        putInRow(
          p.investorUserId ?? p.id,
          personName(p),
          p.contributionAmount,
          'TEMP_INVESTOR',
        ),
      ),
      // Someone not on the cycle may have paid for it: his advances only.
      ...[...payers.entries()]
        .filter(([id]) => !onCycle.has(id))
        .map(([id, p]) => putInRow(id, p.name, 0, null)),
    ];

    // ── The exchange difference on repaying friends (owner 2026-10-26) ──
    // Each one's part: the profit split's (`profitShareOf`), since
    // settlement takes it off the profit before splitting what is left.
    const exchangeSplit = profitShareOf(
      cycle.participants.map((p) => ({
        id: p.id,
        type:
          p.participantType === 'TEMP_INVESTOR'
            ? ('TEMP_INVESTOR' as const)
            : ('CORE_PARTNER' as const),
        contribution: D(p.contributionAmount),
        customProfitPct:
          p.customProfitPct === null ? null : D(p.customProfitPct),
        investorFeePct: null,
      })),
      exchangeEgp,
    );

    return {
      data: {
        cycleId: cycle.id,
        code: cycle.code,
        status: cycle.status,
        currency: cycle.currency,
        fundingLock: fundingLockOf(cycle.status, cycle.settlements),
        closed: CLOSED_FOR_ACCOUNTS.includes(cycle.status),
        target,
        putIn: {
          totalEgp: m2(putInRows.reduce((s, r) => s.add(r._total), D(0))),
          inTargetCurrency: target
            ? m2(putInRows.reduce((s, r) => s.add(r._inTarget), D(0)))
            : null,
          byPartner: putInRows.map(({ _inTarget, _total, ...r }) => r),
        },
        /** Friends who paid the supplier for this cycle (§18); null when none did. */
        friends:
          financings.length === 0
            ? null
            : {
                names: friendNames,
                /** What they paid, in pounds at their rates. */
                financedEgp: m2(financed),
                /** What the partners repaid them, in pounds actually paid. */
                repaidEgp: m2(repaidEgp),
                /** Pounds repaid − what that cleared at their rates (`exchangeDifferenceEgp`): + a cost, − a gain. */
                exchangeDifferenceEgp: m2(exchangeEgp),
                /** Its breakdown: each friend's payment and every standing repayment on it (`exchangeBreakdown`); the rows sum to the figure. */
                exchangeBreakdown: exchangeRows,
                /** Each participant's part of it, by the profit split; null when settling could not split. */
                exchangeSplit: exchangeSplit
                  ? cycle.participants.map((p, i) => ({
                      participantId: p.id,
                      participantType: p.participantType,
                      name: personName(p),
                      amountEgp: m2(exchangeSplit[i]),
                    }))
                  : null,
              },
        paidSoFar: {
          totalEgp: m2(paidEgp),
          inTargetCurrency: target ? m2(paidInTarget) : null,
          byPartner: [...payers.entries()].map(([partnerUserId, p]) => ({
            partnerUserId,
            name: p.name,
            totalEgp: m2(p.totalEgp),
            inTargetCurrency: target ? m2(p.inTarget) : null,
            /** Of what he paid on this cycle, how much his contributions to it drew: into capital. */
            intoCapitalEgp: m2(
              pots.get(partnerUserId)?.intoCapital.get(cycleId) ?? 0,
            ),
            advances: p.advances,
          })),
        },
        /** The cycle's core partners, in the order an equal split takes them (its last absorbs the residual). */
        partners: core.map((p, i) => {
          const his = pots.get(p.partnerUserId!)!;
          const available = availableOf(p);
          const line = shares.lines[i];
          return {
            /** His share: his contribution when `shares.agreed`, else an equal share (`shares.basis` says of what). */
            shareEgp: m2(line.share),
            /** His share less what he has contributed, never below zero. */
            stillToGiveEgp: m2(line.stillToGive),
            /** What this cycle can draw for him less that: covered (≥ 0, left over) or short (< 0). */
            coverEgp: m2(line.cover),
            partnerUserId: p.partnerUserId!,
            participantId: p.id,
            name: p.partner?.partner?.displayName ?? p.partner?.email ?? '',
            /** What this cycle can draw from his account: the figure Contribute shows and checks. */
            availableEgp: m2(available),
            /** Of that, his advances on this cycle not yet drawn into it. */
            ownAdvancesEgp: m2(his.byCycle.get(cycleId) ?? 0),
            /** Of that, money tied to no cycle (payouts left in). */
            untiedEgp: m2(untiedAvailable(his)),
            /** Advanced for other cycles: in his account, not this cycle's to draw. */
            elsewhereEgp: m2(
              [...his.byCycle.entries()]
                .filter(([id]) => id !== cycleId)
                .reduce((s, [, v]) => s.add(v), D(0)),
            ),
            /** His whole account. */
            balanceEgp: m2(potsTotal(his)),
            contributionEgp: m2(p.contributionAmount),
            fromAccountEgp: m2(
              fromAccounts
                .filter((m) => m.partnerUserId === p.partnerUserId)
                .reduce((s, m) => s.add(m.amountEgp), D(0)),
            ),
          };
        }),
        toFundEgp: m2(toFund),
        investorsEgp: m2(investorsEgp),
        partnersContributedEgp: m2(partnersEgp),
        /** What the partners have still to contribute: the cost to fund less investors' money and theirs, never below zero. */
        stillToContributeEgp: m2(Prisma.Decimal.max(still, 0)),
        /** What the partners' part is of: the target, the cost to fund, what was repaid to friends, or everything put in. */
        shares: {
          basis: shares.basis,
          ofEgp: m2(shares.ofEgp),
          partnersEgp: m2(shares.partnersEgp),
          /** Every partner's share is his own contribution: all entered, and together the partners' part. */
          agreed: shares.agreed,
          /** What "Contribute equal thirds" draws by default: every partner's still to give. */
          stillEgp: m2(
            shares.lines.reduce((s, l) => s.add(l.stillToGive), D(0)),
          ),
        },
        /** Everyone on the cycle, in order, with the profit split (`profitSplitView`). */
        participants: cycle.participants.map((p, i) => ({
          participantId: p.id,
          participantType: p.participantType,
          name: personName(p),
          contributionEgp: m2(p.contributionAmount),
          customProfitPct:
            p.customProfitPct === null ? null : D(p.customProfitPct).toFixed(2),
          investorFeePct:
            p.investorFeePct === null ? null : D(p.investorFeePct).toFixed(2),
          profitPct: split.pcts[i],
          /** Paid out and taken off the cycle before it settled (§8, 2026-11-27); null while on it. */
          exit: p.exitedOn
            ? {
                exitedOn: p.exitedOn.toISOString().slice(0, 10),
                paidEgp: m2(p.exitPaidEgp ?? 0),
                capitalEgp: m2(p.exitCapitalEgp ?? 0),
                profitEgp: m2(p.exitProfitEgp ?? 0),
              }
            : null,
        })),
        profitSplit: {
          basis: split.basis,
          equal: split.equal,
          problem: split.problem,
        },
        /**
         * The agreed split gives everyone the same share (§8, owner
         * 2026-11-20): each one's equal share of what funds the cycle, what
         * he contributed and the difference — over, short or even. Null
         * otherwise. Display only.
         */
        equalShares: equalGap
          ? {
              basis: shares.basis,
              ofEgp: m2(equalGap.ofEgp),
              lines: cycle.participants.map((p, i) => {
                const line = equalGap.lines[i];
                return {
                  participantId: p.id,
                  participantType: p.participantType,
                  name: personName(p),
                  shareEgp: m2(line.share),
                  contributedEgp: m2(line.contributed),
                  /** Contributed less share: + over, − short. */
                  differenceEgp: m2(line.difference),
                  state: line.difference.gt(0)
                    ? ('OVER' as const)
                    : line.difference.lt(0)
                      ? ('SHORT' as const)
                      : ('EVEN' as const),
                };
              }),
              /** Handover freight still to pay, per currency and in pounds at the rate it is counted at. */
              freightToPay: {
                egp: m2(freightToPay!.egp),
                byCurrency: freightToPay!.byCurrency,
              },
              /**
               * Who pays whom to make it equal (`equalShareSettleUp`): the
               * short pay toward the freight still to pay, into the cycle, or
               * to those over; those over with nobody left to pay them take
               * it back. Display only.
               */
              settleUp: settleUp.map((x) => {
                const from = cycle.participants[x.from];
                const to = x.to === null ? null : cycle.participants[x.to];
                return {
                  fromParticipantId: from.id,
                  fromParticipantType: from.participantType,
                  fromName: personName(from),
                  toKind: x.kind,
                  toParticipantId: to?.id ?? null,
                  toName: to ? personName(to) : null,
                  amountEgp: m2(x.amount),
                };
              }),
            }
          : null,
      },
    };
  }

  /**
   * One partner's money in one cycle — the Funding card's Details (owner
   * 2026-11-14, from an approved mockup): what he paid for this cycle, the
   * untied money it drew or can still draw, what went into its capital and
   * what is left. Every figure is the pots' (`potsOf`), never a second sum
   * of the rules:
   *
   * - **paid for this cycle** — his advances on it, reversed ones listed but
   *   not counted;
   * - **untied** — his movements tied to no cycle (`isUntiedMovement`), what
   *   this cycle drew of them (`fromUntied`), what other cycles drew, and what
   *   is still untied (`untiedAvailable`);
   * - **total available** = paid for this cycle + untied drawn here + still
   *   untied; **into capital** = his contributions drawn into it from the
   *   account; **left** = the total less that, which is this cycle's pot plus
   *   untied money — exactly what the cycle can still draw (`availableTo`);
   * - **entered directly** — the part of his contribution not drawn from the
   *   account, so the totals explain the row's "Put in" (`putInSoFar`).
   */
  async partnerMoney(cycleId: string, partnerUserId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
      select: { id: true, code: true },
    });
    if (!cycle) throw notFound('cycle');
    // Checked before any query takes it: a malformed id is a 404, never a 500.
    const holder = await this.holder(partnerUserId);
    const onCycle = await this.prisma.cycleParticipant.findMany({
      where: { cycleId, participantType: 'CORE_PARTNER', partnerUserId },
      select: { contributionAmount: true },
    });
    const movements = await this.prisma.partnerAccountMovement.findMany({
      where: { partnerUserId },
      include: {
        cycle: { select: { id: true, code: true } },
        expenseEntry: { select: { category: true } },
      },
      orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
    });
    const pots = potsOf(movements);
    const standing = (m: (typeof movements)[number]) => !m.reversedAt;
    const here = (m: (typeof movements)[number]) =>
      m.cycleId === cycleId && !isUntiedMovement(m);

    const forCycle = movements.filter((m) => here(m) && m.kind === 'ADVANCE');
    const forCycleEgp = forCycle
      .filter(standing)
      .reduce((s, m) => s.add(m.amountEgp), D(0));
    const fromAccountEgp = movements
      .filter((m) => here(m) && m.kind === 'CONTRIBUTION' && standing(m))
      .reduce((s, m) => s.add(m.amountEgp), D(0));

    const untiedMoves = movements.filter((m) => isUntiedMovement(m));
    const untiedNetEgp = untiedMoves
      .filter(standing)
      .reduce((s, m) => s.add(signedEgp(m)), D(0));
    const drawnHereEgp = pots.fromUntied.get(cycleId) ?? D(0);
    const stillUntiedEgp = untiedAvailable(pots);
    // What every other cycle drew from untied money: its net less this
    // cycle's draw and what is untied now (raw, so a pre-2026-10-26 negative
    // balance still adds up).
    const otherCyclesEgp = untiedNetEgp.sub(drawnHereEgp).sub(pots.untied);
    const untiedPartEgp = drawnHereEgp.add(stillUntiedEgp);

    const availableEgp = forCycleEgp.add(untiedPartEgp);
    const potHere = pots.byCycle.get(cycleId) ?? D(0);
    const contributionEgp = onCycle.reduce(
      (s, p) => s.add(p.contributionAmount),
      D(0),
    );
    const parts = putInSoFar({
      contributionEgp,
      fromAccountEgp,
      undrawnAdvancesEgp: potHere,
    });

    return {
      data: {
        cycleId: cycle.id,
        cycleCode: cycle.code,
        partnerUserId: holder.id,
        name: holder.name,
        /** On the cycle as a core partner. */
        onCycle: onCycle.length > 0,
        forCycle: {
          /** His advances on this cycle, oldest first; reversed ones listed, not counted. */
          movements: forCycle.map((m) => this.movementView(m)),
          totalEgp: m2(forCycleEgp),
        },
        untied: {
          /** Shown when this cycle drew untied money or can still draw some. */
          shown: untiedPartEgp.gt(0),
          /** His movements tied to no cycle, oldest first; reversed ones listed, not counted. */
          movements: untiedMoves.map((m) => this.movementView(m)),
          /** What they add up to, signed. */
          netEgp: m2(untiedNetEgp),
          /** What this cycle's contributions drew from it (beyond its own advances). */
          drawnHereEgp: m2(drawnHereEgp),
          /** What other cycles' contributions drew from it. */
          otherCyclesEgp: m2(otherCyclesEgp),
          /** Untied money in his account now, which this cycle may still draw. */
          stillUntiedEgp: m2(stillUntiedEgp),
          /** Its part of the total available: drawn here + still untied. */
          totalEgp: m2(untiedPartEgp),
        },
        totals: {
          /** Paid for this cycle + untied money drawn here or still untied. */
          availableEgp: m2(availableEgp),
          /** His contributions to this cycle drawn from his account, as a negative. */
          intoCapitalEgp: m2(
            fromAccountEgp.isZero() ? 0 : fromAccountEgp.neg(),
          ),
          /** What this cycle can still draw of him: its pot + untied money. */
          leftEgp: m2(availableEgp.sub(fromAccountEgp)),
          /** Of it, this cycle's own undrawn advances. */
          leftForCycleEgp: m2(potHere),
          /** Of it, untied money. */
          leftUntiedEgp: m2(stillUntiedEgp),
          /** His contribution entered by hand, not drawn from the account. */
          enteredEgp: m2(parts.enteredEgp),
          /** The Funding card row's "Put in": contribution + undrawn advances. */
          putInEgp: m2(parts.totalEgp),
        },
      },
    };
  }

  // ─── Writing ─────────────────────────────────────────────────────────

  /** He paid a supplier for a cycle from his own pocket. Not cash in the business. */
  async recordAdvance(
    partnerUserId: string,
    dto: CreateAdvanceDto,
    actorId: string,
  ) {
    const holder = await this.holder(partnerUserId);
    if (!isUuid(dto.cycleId)) throw notFound('cycle');
    const amount = positive(dto.amount);
    const day = pastDay(dto.paidOn, 'ADVANCE_PAID');
    const askedCurrency = parseCurrencyCode(dto.currency) ?? 'EGP';
    const askedRate = parseRateToEgp(dto.fxRateToEgp);

    const created = await this.prisma.$transaction(async (tx) => {
      const cycle = await this.openCycle(tx, dto.cycleId);
      const rate = await rateFor(tx, askedCurrency, askedRate, cycle.currency);
      const amountEgp = amount
        .mul(rate)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (amountEgp.lte(0)) throw amountNotPositive();
      return tx.partnerAccountMovement.create({
        data: {
          partnerUserId: holder.id,
          kind: 'ADVANCE',
          amount,
          currency: askedCurrency,
          fxRateToEgp: rate,
          amountEgp,
          occurredOn: dayDate(day),
          cycleId: cycle.id,
          note: dto.note?.trim() || null,
          createdBy: actorId,
        },
        include: { cycle: { select: { id: true, code: true } } },
      });
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'ACCOUNT_ADVANCE',
      entityType: 'PartnerAccountMovement',
      entityId: created.id,
      afterJson: this.movementView(created),
    });
    return { data: this.movementView(created) };
  }

  /** Money he took out of his account, never more than it holds. */
  async withdraw(
    partnerUserId: string,
    dto: CreateWithdrawalDto,
    actorId: string,
  ) {
    const holder = await this.holder(partnerUserId);
    const amount = positive(dto.amountEgp);
    const day = pastDay(dto.takenOn, 'ACCOUNT_WITHDRAWN');
    const created = await this.prisma.$transaction(async (tx) => {
      await lockAccounts(tx, [holder.id]);
      // Only untied money comes out: an advance paid a cycle's supplier.
      assertUntiedCovers({
        pots: await accountPotsOf(tx, holder.id),
        amount,
        partner: holder.name,
      });
      return tx.partnerAccountMovement.create({
        data: {
          partnerUserId: holder.id,
          kind: 'WITHDRAWAL',
          amount,
          amountEgp: amount,
          occurredOn: dayDate(day),
          note: dto.note?.trim() || null,
          createdBy: actorId,
        },
      });
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'ACCOUNT_WITHDRAWAL',
      entityType: 'PartnerAccountMovement',
      entityId: created.id,
      afterJson: this.movementView(created),
    });
    return { data: this.movementView(created) };
  }

  /**
   * Draw contributions to a cycle from the partners' accounts: `totalEgp` in
   * equal shares among its core partners (the default, owner 2026-10-25), or
   * one line per partner. All or nothing: one partner short refuses the lot.
   */
  async contribute(
    cycleId: string,
    dto: ContributeFromAccountsDto,
    actorId: string,
  ) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const hasTotal = dto.totalEgp !== undefined && dto.totalEgp !== null;
    const hasLines = Array.isArray(dto.lines) && dto.lines.length > 0;
    if (hasTotal === hasLines) {
      throw badRequest(
        'CONTRIBUTION_TOTAL_OR_LINES',
        'Give either a total to split equally or an amount per partner, not both or neither.',
      );
    }
    const total = hasTotal ? positive(dto.totalEgp) : undefined;
    const asked = hasLines
      ? dto.lines!.map((l) => {
          if (!isUuid(l.partnerUserId)) throw notFound('partner');
          return {
            partnerUserId: l.partnerUserId,
            amount: positive(l.amountEgp),
          };
        })
      : [];
    if (new Set(asked.map((l) => l.partnerUserId)).size !== asked.length) {
      throw badRequest(
        'CONTRIBUTION_PARTNER_TWICE',
        'Each partner can appear once in a contribution.',
      );
    }
    const day = pastDay(dto.contributedOn, 'ACCOUNT_CONTRIBUTED');

    const written = await this.prisma.$transaction(async (tx) => {
      const cycle = await this.openCycle(tx, cycleId);
      const core = await tx.cycleParticipant.findMany({
        where: {
          cycleId,
          participantType: 'CORE_PARTNER',
          partnerUserId: { not: null },
        },
        include: {
          partner: {
            select: { email: true, partner: { select: { displayName: true } } },
          },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (core.length === 0) {
        throw badRequest(
          'CYCLE_HAS_NO_PARTNERS',
          `Cycle ${cycle.code} has no core partner to contribute.`,
          { cycle: cycle.code },
        );
      }
      const nameOf = (p: (typeof core)[number]) =>
        p.partner?.partner?.displayName ?? p.partner?.email ?? '';

      let lines: {
        participant: (typeof core)[number];
        amount: Prisma.Decimal;
      }[];
      if (total) {
        const shares = equalShares(total, core.length);
        lines = core.map((participant, i) => ({
          participant,
          amount: shares[i],
        }));
      } else {
        lines = asked.map((l) => {
          const participant = core.find(
            (p) => p.partnerUserId === l.partnerUserId,
          );
          if (!participant) {
            throw badRequest(
              'PARTNER_NOT_ON_CYCLE',
              `That partner is not on cycle ${cycle.code}; add him to the cycle first.`,
              { cycle: cycle.code },
            );
          }
          return { participant, amount: l.amount };
        });
      }
      lines = lines.filter((l) => l.amount.gt(0));

      await lockAccounts(
        tx,
        lines.map((l) => l.participant.partnerUserId!),
      );
      // Each share comes from this cycle's own advances and untied money,
      // never another cycle's advance (owner 2026-10-26) — whatever the
      // client sent: it names no pot, the server decides.
      const pots = await accountPots(
        tx,
        lines.map((l) => l.participant.partnerUserId!),
      );
      for (const l of lines) {
        assertCycleCovers({
          pots: pots.get(l.participant.partnerUserId!)!,
          cycleId,
          cycleCode: cycle.code,
          amount: l.amount,
          partner: nameOf(l.participant),
        });
      }

      const out: {
        partnerUserId: string;
        name: string;
        amountEgp: string;
        movementId: string;
      }[] = [];
      // A remainder's share still owed (§8, 2026-12-01): what is paid in
      // arrives against his fixed share, never above it.
      const arrived =
        cycle.kind === 'REMAINDER'
          ? await putInByParticipant(
              tx,
              lines.map((l) => l.participant.id),
            )
          : null;
      for (const l of lines) {
        if (arrived) {
          const putIn = arrived.get(l.participant.id) ?? D(0);
          const owed = stillOwedIntoRemainder(
            l.participant.contributionAmount,
            putIn,
          );
          if (l.amount.gt(owed)) {
            throw badRequest(
              'REMAINDER_PAID_IN_MORE_THAN_OWED',
              `${nameOf(l.participant)} owes ${formatMoney(owed)} EGP into ${cycle.code}; ${formatMoney(l.amount)} EGP is more than that.`,
              {
                partner: nameOf(l.participant),
                cycle: cycle.code,
                owed: formatMoney(owed),
                amount: formatMoney(l.amount),
              },
            );
          }
          await recordContributionChange(tx, {
            cycleId,
            cycleCode: cycle.code,
            participantId: l.participant.id,
            before: putIn,
            after: putIn.add(l.amount),
            isInvestor: false,
            actorId,
          });
        } else {
          const before = l.participant.contributionAmount;
          const after = D(before).add(l.amount);
          await tx.cycleParticipant.update({
            where: { id: l.participant.id },
            data: { contributionAmount: after },
          });
          await recordContributionChange(tx, {
            cycleId,
            cycleCode: cycle.code,
            participantId: l.participant.id,
            before,
            after,
            isInvestor: false,
            actorId,
          });
        }
        const m = await tx.partnerAccountMovement.create({
          data: {
            partnerUserId: l.participant.partnerUserId!,
            kind: 'CONTRIBUTION',
            amount: l.amount,
            amountEgp: l.amount,
            occurredOn: dayDate(day),
            cycleId,
            participantId: l.participant.id,
            note: dto.note?.trim() || null,
            createdBy: actorId,
          },
        });
        out.push({
          partnerUserId: l.participant.partnerUserId!,
          name: nameOf(l.participant),
          amountEgp: m2(l.amount),
          movementId: m.id,
        });
      }
      return { cycleCode: cycle.code, lines: out };
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'ACCOUNT_CONTRIBUTION',
      entityType: 'ImportCycle',
      entityId: cycleId,
      afterJson: { ...written, split: total ? 'EQUAL' : 'LINES' },
    });
    return {
      data: {
        ...written,
        totalEgp: m2(written.lines.reduce((s, l) => s.add(l.amountEgp), D(0))),
      },
    };
  }

  /** Set the cycle's funding target, or clear it (`amount` null). */
  async setTarget(cycleId: string, dto: FundingTargetDto, actorId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const clearing = dto.amount === null || dto.amount === undefined;
    const amount = clearing ? null : positive(dto.amount);
    const askedCurrency = parseCurrencyCode(dto.currency);
    const askedRate = parseRateToEgp(dto.fxRateToEgp);
    const updated = await this.prisma.$transaction(async (tx) => {
      const cycle = await this.openCycle(tx, cycleId);
      if (clearing) {
        return tx.importCycle.update({
          where: { id: cycleId },
          data: {
            fundingTargetAmount: null,
            fundingTargetCurrency: null,
            fundingTargetRate: null,
          },
        });
      }
      const currency = askedCurrency ?? cycle.currency;
      const rate = await rateFor(
        tx,
        currency,
        askedRate,
        cycle.currency,
        'TARGET',
      );
      return tx.importCycle.update({
        where: { id: cycleId },
        data: {
          fundingTargetAmount: amount,
          fundingTargetCurrency: currency,
          fundingTargetRate: rate,
        },
      });
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'FUNDING_TARGET',
      entityType: 'ImportCycle',
      entityId: cycleId,
      afterJson: {
        amount: updated.fundingTargetAmount?.toString() ?? null,
        currency: updated.fundingTargetCurrency,
        rate: updated.fundingTargetRate?.toString() ?? null,
      },
    });
    return this.cycleFunding(cycleId);
  }

  /**
   * Undo a movement, once, with a reason (§9: history is never rewritten; the
   * row stays, marked reversed). Never when it would leave the account below
   * zero. A payout left in is undone by reversing its settlement.
   */
  async reverse(
    partnerUserId: string,
    movementId: string,
    reason: string,
    actorId: string,
  ) {
    const holder = await this.holder(partnerUserId);
    if (!isUuid(movementId)) throw notFound('accountMovement');
    if (!reason?.trim()) {
      throw badRequest(
        'REVERSAL_REASON_REQUIRED',
        'A reason is required to reverse this entry.',
      );
    }
    const done = await this.prisma.$transaction(async (tx) => {
      const found = await tx.partnerAccountMovement.findUnique({
        where: { id: movementId },
        select: { cycleId: true, partnerUserId: true },
      });
      // Another partner's movement is not found under this partner's account.
      if (!found || found.partnerUserId !== holder.id) {
        throw notFound('accountMovement');
      }
      if (found.cycleId) await lockCycle(tx, found.cycleId);
      await lockAccounts(tx, [holder.id]);
      const m = await tx.partnerAccountMovement.findUniqueOrThrow({
        where: { id: movementId },
        include: {
          cycle: { select: { id: true, code: true, status: true, kind: true } },
          participant: true,
        },
      });
      if (m.reversedAt) {
        throw badRequest(
          'ACCOUNT_MOVEMENT_ALREADY_REVERSED',
          'This entry was already reversed.',
        );
      }
      if (m.kind === 'PAYOUT_LEFT_IN') {
        throw badRequest(
          'ACCOUNT_PAYOUT_REVERSE_SETTLEMENT',
          `A payout left in comes out by reversing the settlement of ${m.cycle?.code ?? 'its cycle'}.`,
          { cycle: m.cycle?.code ?? '' },
        );
      }
      if (m.kind === 'EXPENSE_PAID') {
        // The credit is the expense's: undone on its own, the ledger would
        // keep an expense paid by him that nobody owes him for (§9 "Paid by").
        throw badRequest(
          'ACCOUNT_EXPENSE_REVERSE_ON_LEDGER',
          'An expense he paid comes out of his account by reversing the expense in the ledger.',
        );
      }
      if (m.kind === 'ADVANCE' && m.cycleId) {
        // Taking an advance back out must not leave its cycle's pot below
        // zero — what a contribution to that cycle drew from it comes out
        // first. Other cycles' pots, and untied money, are not touched
        // (owner 2026-10-26, "each cycle has its own funding").
        const pot =
          (await accountPotsOf(tx, holder.id)).byCycle.get(m.cycleId) ?? D(0);
        if (m.amountEgp.gt(pot)) {
          const drawn = m.amountEgp.sub(pot);
          throw badRequest(
            'ADVANCE_ALREADY_DRAWN',
            `${formatMoney(drawn)} EGP of this payment was already drawn into ${m.cycle?.code ?? 'its cycle'}; reverse that contribution first.`,
            {
              partner: holder.name,
              cycle: m.cycle?.code ?? '',
              drawn: formatMoney(drawn),
              amount: formatMoney(m.amountEgp),
            },
          );
        }
      }
      if (m.kind === 'CONTRIBUTION') {
        if (!m.cycle || !m.participant) throw notFound('participant');
        if (CLOSED_FOR_ACCOUNTS.includes(m.cycle.status))
          throw closedCycle(m.cycle);
        if (m.cycle.kind === 'REMAINDER') {
          // A share still owed into a remainder, paid in from his account
          // (§8, 2026-12-01): taking it back leaves his share as it was and
          // the ledger's put-in lower — owed again.
          await assertRemainderSettlementOpen(tx, m.cycle);
          const putIn =
            (await putInByParticipant(tx, [m.participant.id])).get(
              m.participant.id,
            ) ?? D(0);
          await recordContributionChange(tx, {
            cycleId: m.cycle.id,
            cycleCode: m.cycle.code,
            participantId: m.participant.id,
            before: putIn,
            after: putIn.sub(m.amountEgp),
            isInvestor: false,
            actorId,
          });
          return tx.partnerAccountMovement.update({
            where: { id: movementId },
            data: {
              reversedAt: new Date(),
              reversedBy: actorId,
              reversalReason: reason.trim(),
            },
            include: { cycle: { select: { id: true, code: true } } },
          });
        }
        await assertFundingOpen(tx, m.cycle.id);
        const before = m.participant.contributionAmount;
        if (D(before).lt(m.amountEgp)) {
          throw badRequest(
            'CONTRIBUTION_ALREADY_LOWERED',
            `${holder.name}'s contribution to ${m.cycle.code} is ${formatMoney(before)} EGP, less than the ${formatMoney(m.amountEgp)} EGP this entry put in; it was lowered by hand.`,
            {
              cycle: m.cycle.code,
              contribution: formatMoney(before),
              amount: formatMoney(m.amountEgp),
            },
          );
        }
        const after = D(before).sub(m.amountEgp);
        await tx.cycleParticipant.update({
          where: { id: m.participant.id },
          data: { contributionAmount: after },
        });
        await recordContributionChange(tx, {
          cycleId: m.cycle.id,
          cycleCode: m.cycle.code,
          participantId: m.participant.id,
          before,
          after,
          isInvestor: false,
          actorId,
        });
      }
      return tx.partnerAccountMovement.update({
        where: { id: movementId },
        data: {
          reversedAt: new Date(),
          reversedBy: actorId,
          reversalReason: reason.trim(),
        },
        include: { cycle: { select: { id: true, code: true } } },
      });
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'ACCOUNT_REVERSE',
      entityType: 'PartnerAccountMovement',
      entityId: movementId,
      afterJson: { kind: done.kind, amountEgp: m2(done.amountEgp), reason },
    });
    return { data: this.movementView(done) };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────

  /** The account's holder: a core partner with a partner record. */
  private async holder(partnerUserId: string) {
    if (!isUuid(partnerUserId)) throw notFound('partner');
    const user = await this.prisma.user.findUnique({
      where: { id: partnerUserId },
      select: {
        id: true,
        role: true,
        email: true,
        partner: { select: { displayName: true } },
      },
    });
    if (!user || user.role !== 'CORE_PARTNER' || !user.partner) {
      throw notFound('partner');
    }
    return { id: user.id, name: user.partner.displayName ?? user.email };
  }

  /** The cycle, locked, refused when it is being settled, settled or cancelled, or its funding is locked. */
  private async openCycle(tx: Db, cycleId: string) {
    // Locked first, then read: an approval waiting on the lock cannot slip in
    // between the status read and the write.
    await lockCycle(tx, cycleId);
    const cycle = await tx.importCycle.findUnique({
      where: { id: cycleId },
      select: {
        id: true,
        code: true,
        status: true,
        currency: true,
        kind: true,
        parentCycleId: true,
        fundedBySettlementId: true,
      },
    });
    if (!cycle) throw notFound('cycle');
    if (CLOSED_FOR_ACCOUNTS.includes(cycle.status)) throw closedCycle(cycle);
    if (cycle.kind === 'REMAINDER') {
      // Into a remainder only a capital share still owed is paid in, once
      // the parent's payout has left in what it could (decision 2026-12-01).
      if (!cycle.fundedBySettlementId) {
        const parent = await tx.importCycle.findUnique({
          where: { id: cycle.parentCycleId ?? cycleId },
          select: { code: true },
        });
        throw remainderParentNotPaidRefusal(cycle.code, parent?.code ?? '');
      }
      await assertRemainderSettlementOpen(tx, cycle);
      return cycle;
    }
    await assertFundingOpen(tx, cycleId);
    return cycle;
  }
}

/**
 * A remainder whose own settlement is approved or paid takes no more capital
 * in and gives none back: its split is agreed (§8, 2026-10-18 rule, applied
 * to a remainder 2026-12-01).
 */
async function assertRemainderSettlementOpen(
  tx: Db,
  cycle: { id: string; code: string },
) {
  const agreed = await tx.settlement.findFirst({
    where: { cycleId: cycle.id, status: { in: ['APPROVED', 'PAID'] } },
    select: { status: true },
  });
  if (agreed) {
    throw badRequest(
      'FUNDING_LOCKED_AFTER_SETTLEMENT',
      `Cycle ${cycle.code}'s settlement is ${agreed.status === 'PAID' ? 'paid' : 'approved'}; its funding can no longer change. Reverse the settlement first.`,
      {
        cycle: cycle.code,
        reason:
          agreed.status === 'PAID' ? 'SETTLEMENT_PAID' : 'SETTLEMENT_APPROVED',
      },
    );
  }
}

function amountNotPositive() {
  return badRequest(
    'ACCOUNT_AMOUNT_NOT_POSITIVE',
    'The amount must be greater than zero.',
  );
}

/** Money above zero, at most two decimals — or ACCOUNT_AMOUNT_NOT_POSITIVE. */
function positive(value: unknown): Prisma.Decimal {
  let d: Prisma.Decimal;
  try {
    d = new Prisma.Decimal(
      typeof value === 'number' || typeof value === 'string' ? value : NaN,
    );
  } catch {
    throw amountNotPositive();
  }
  if (!d.isFinite() || d.lte(0)) throw amountNotPositive();
  return d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** The day it happened: today in Cairo when left out, never later. */
function pastDay(value: string | undefined, field: DateField): string {
  assertNotFuture(value, field);
  return value ? businessDay(value) : businessToday();
}

function closedCycle(cycle: { code: string; status: string }) {
  return badRequest(
    'CYCLE_CLOSED_FOR_ACCOUNTS',
    `Cycle ${cycle.code} is ${cycle.status}; its funding from the partners' accounts cannot change.`,
    { cycle: cycle.code, status: cycle.status },
  );
}

/**
 * The rate an advance (or a target) is recorded at: EGP is 1; any other
 * currency needs that day's rate typed (`ACCOUNT_RATE_REQUIRED` — the page's
 * rate is today's, not his day's, so it only prefills) and must be the
 * cycle's own or one the business keeps a rate for.
 */
async function rateFor(
  tx: Db,
  currency: string,
  asked: Prisma.Decimal | undefined,
  cycleCurrency: string,
  what: 'ADVANCE' | 'TARGET' = 'ADVANCE',
): Promise<Prisma.Decimal> {
  if (currency === 'EGP') {
    if (asked && !asked.eq(1)) {
      throw badRequest(
        'BASE_CURRENCY_RATE_FIXED',
        'EGP is the base currency — its rate is 1 by definition and cannot be changed.',
        { currency: 'EGP' },
      );
    }
    return D(1);
  }
  if (currency !== cycleCurrency) {
    const known = await tx.currencyRate.findUnique({
      where: { code: currency },
      select: { rateToEgp: true },
    });
    if (!known || known.rateToEgp === null) {
      throw badRequest(
        'NO_RATE_RECORDED',
        `No exchange rate has been recorded for ${currency}.`,
        { currency },
      );
    }
  }
  if (!asked) {
    throw badRequest(
      'ACCOUNT_RATE_REQUIRED',
      what === 'TARGET'
        ? `Say what ${currency} is worth in pounds for this target.`
        : `Say what ${currency} was worth in pounds on the day he paid.`,
      { currency },
    );
  }
  return asked;
}
