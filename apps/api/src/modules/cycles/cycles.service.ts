import { HttpException, Injectable, Logger } from '@nestjs/common';
import { dropOpenCycleParts } from '../../common/running-cost-allocation';
import { PrismaService } from '../../prisma/prisma.service';
import {
  lockReferenceSeries,
  nextReferenceNumber,
  pad,
} from '../../common/references';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  filterOf,
  listRows,
  type ListQuery,
  searchOf,
  sortOf,
} from '../../common/list-query';
import { searchIds } from '../../common/repositories/list-search';
import {
  CycleOriginType,
  CycleStatus,
  Prisma,
  ParticipantType,
} from '@prisma/client';

import { STANDING_COST_PAYMENT } from '../../common/cost-payments';
import { badRequest, notFound } from '../../common/api-error';
import { isUUID } from 'class-validator';
import {
  assertNotFuture,
  businessDay,
  businessToday,
  startOfBusinessDay,
} from '../../common/dates';
import {
  STATUS_HISTORY_BEGAN,
  cycleTimeline,
} from '../../common/cycle-timeline';
import {
  positionDay,
  type ShipmentPosition,
} from '../../common/shipment-position';
import { missingRoom } from '../../common/missing-goods';
import { assertUuid, isUuid } from '../../common/uuid';
import {
  legsThatMustHaveDelivered,
  loadShipment,
  lockCycle,
  type LoadedShipment,
} from '../../common/shipment-load';
import { assertShipmentAccounted } from '../../common/shipment-accounted';
import {
  assertCycleHasNoSamplesOut,
  unitsAtShopsByProduct,
  unitsWrittenOffByBatch,
} from '../../common/samples-out';
import { assertFundingOpen, fundingLockOf } from '../../common/funding-lock';
import {
  OPEN_REMAINDER,
  REMAINDER_TAG_SELECT,
  remainderTag,
} from '../../common/cycle-remainder';
import { recordContributionChange } from '../../common/contribution-ledger';
import {
  STANDING_FINANCING,
  assertLendersRepaid,
} from '../../common/lender-debt';
import { STANDING_MOVEMENT } from '../../common/partner-account';
import { lossesWithRefunds } from '../../common/loss-refunds';
import {
  assertHandoverFreightPaid,
  freightIsEstimate,
  handedOver,
  legHandovers,
} from '../../common/leg-handovers';
import { owedOn } from '../../common/lender-math';
import { legLeavesFrom } from '../../common/cycle-routes';
import {
  deliveryDeleteBlock,
  departureUndoBlock,
  undoReturnsToPreparing,
} from '../shipping/departure-rules';
import { CostingService } from '../costing/costing.service';
import { planRecost } from '../costing/leg-recost';
import {
  assertInScope,
  cyclesVisibleTo,
  participantFilter,
  type ScopeViewer,
} from '../../common/investor-scope';

/** A client to read and write in: the service's own, or a caller's transaction. */
type Db = Prisma.TransactionClient;
import { expectedLegs, isCycleRoute } from '../../common/cycle-routes';
import { assertCanParticipate } from './participant-eligibility';
import { splitEntries } from './profit-split';
import {
  assertCustomSplit,
  equalSplit,
  exitedShareOf,
  isDefaultEqualSplit,
} from '../settlements/settlement-math';
import { VALID_TRANSITIONS } from '../../common/cycle-transitions';
import {
  statusProvenByShipment,
  stepsToward,
} from '../../common/status-follows-shipping';

/** The Cycles list's orders; the first is the default. Each ends on `id`. */
const CYCLE_SORTS = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
} satisfies Record<string, Prisma.ImportCycleOrderByWithRelationInput[]>;

/** Accept only the two participant kinds the business recognises. */
/** An investor paid out and taken off the cycle (§8, 2026-11-27): frozen. */
function exitedRefusal(exitedOn: Date) {
  const day = exitedOn.toISOString().slice(0, 10);
  return badRequest(
    'EXIT_PARTICIPANT_EXITED',
    `This investor was paid out and removed from the cycle on ${day}; his figures can no longer change.`,
    { day },
  );
}

function assertParticipantType(value: string): ParticipantType {
  if (value === 'CORE_PARTNER' || value === 'TEMP_INVESTOR') return value;
  throw badRequest(
    'BAD_PARTICIPANT_TYPE',
    `participantType must be CORE_PARTNER or TEMP_INVESTOR (received "${value}")`,
    { value: String(value) },
  );
}

@Injectable()
export class CyclesService {
  private readonly logger = new Logger(CyclesService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationsService,
    /**
     * Whether a leg's cost may still change (§2, 2026-10-17). Stateless over
     * the same database, so a caller constructing this by hand need not pass it.
     */
    private costing: CostingService = new CostingService(prisma),
  ) {}

  async findAll(
    query: ListQuery & {
      status?: string;
      originType?: string;
      includeRemainders?: string;
    },
    viewer: ScopeViewer = 'internal',
  ) {
    const status = filterOf(query.status, 'status', Object.values(CycleStatus));
    const originType = filterOf(
      query.originType,
      'originType',
      Object.values(CycleOriginType),
    );
    const search = searchOf(query);
    const { orderBy } = sortOf(query, CYCLE_SORTS);
    const includeRemainders =
      filterOf(query.includeRemainders, 'includeRemainders', [
        'true',
        'false',
      ]) === 'true';
    const scope = await cyclesVisibleTo(viewer, this.prisma);
    // Pickers already expand the parent's tag. Only the office list requests
    // independent rows. Apply scope to each row before counting and paging.
    const visible: Prisma.ImportCycleWhereInput = {
      ...(scope === null ? {} : { id: { in: [...scope] } }),
      ...(includeRemainders
        ? { OR: [{ kind: 'MAIN' }, OPEN_REMAINDER] }
        : { kind: 'MAIN' }),
    };
    const where: Prisma.ImportCycleWhereInput = { AND: [visible] };
    if (status) where.status = status;
    if (originType) {
      where.originType = originType;
    }
    // A remainder code finds its own row in the office, its parent in pickers.
    if (search) {
      const ids = await searchIds(
        this.prisma,
        `import_cycles t`,
        [`t.code`],
        search,
      );
      const match = { id: { in: ids } };
      where.AND = [
        visible,
        includeRemainders
          ? match
          : {
              OR: [
                match,
                { remainders: { some: { ...match, ...OPEN_REMAINDER } } },
              ],
            },
      ];
    }
    const ownRows = participantFilter(viewer);

    const { rows: data, meta } = await listRows(query, {
      rows: (window) =>
        this.prisma.importCycle.findMany({
          where,
          orderBy,
          include: {
            // An investor sees their own participation, never another
            // participant's contribution (BUSINESS_LOGIC roles, 2026-10-10).
            participants: ownRows ? { where: ownRows } : true,
            purchaseOrders: true,
            shippingLegs: true,
            parent: includeRemainders
              ? { select: { id: true, code: true } }
              : false,
            // Its remainder, for the "Remainder open" tag and the pickers'
            // "<code> · Remainder" option (§8, 2026-12-01).
            remainders: {
              where: OPEN_REMAINDER,
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: REMAINDER_TAG_SELECT,
            },
          },
          ...window,
        }),
      count: () => this.prisma.importCycle.count({ where }),
    }).then(({ rows, meta }) => ({
      meta,
      rows: rows.map(({ remainders, ...row }) => ({
        ...row,
        remainder: remainders?.[0] ? remainderTag(remainders[0]) : null,
      })),
    }));
    if (meta.page === undefined) return { data, meta };
    // The status pills' counts: every cycle the reader may see, by status —
    // not only the page's, which is all the browser has now.
    const byStatus = await this.prisma.importCycle.groupBy({
      by: ['status'],
      where: visible,
      _count: { _all: true },
    });
    const counts: Record<string, number> = Object.fromEntries(
      byStatus.map((g) => [g.status, g._count._all]),
    );
    return {
      data,
      meta: { ...meta, statusCounts: counts },
    };
  }

  async findById(id: string, viewer: ScopeViewer = 'internal') {
    // Not a uuid → no such cycle, rather than a cast failing deep in Prisma.
    if (!isUuid(id)) throw notFound('cycle');
    // Outside an investor's cycles → 404, as if it did not exist (R1).
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), id);
    const ownRows = participantFilter(viewer);
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id },
      include: {
        // Named fields, not `include: true`: those relations are User records,
        // and including them whole sent every participant's bcrypt password
        // hash to the browser with the cycle.
        participants: {
          ...(ownRows ? { where: ownRows } : {}),
          include: {
            partner: {
              select: {
                id: true,
                email: true,
                role: true,
                partner: { select: { displayName: true } },
              },
            },
            investor: {
              select: {
                id: true,
                email: true,
                role: true,
                partner: { select: { displayName: true } },
              },
            },
          },
        },
        purchaseOrders: {
          include: {
            items: { include: { product: true } },
            supplier: true,
          },
        },
        shippingLegs: true,
        inventoryBatches: {
          include: {
            product: true,
            // Units damaged in storage that stand (§3, 2026-11-28): off the
            // shelf and not sold — "where the goods are" counts them apart.
            damages: { where: { undoneAt: null }, select: { qty: true } },
          },
        },
        settlements: true,
      },
    });
    if (!cycle) throw notFound('cycle');
    // Units of each batch out at shops on open samples orders (§4, owner
    // 2026-12-01: "yes show samples as their own stage"): off the shelf and
    // not sold, so "where the goods are" shows them as At shops, not Sold.
    // The one definition of samples out — the same count Inventory's "At
    // shops" and the settlement gate read (CLAUDE.md §11). No batches, no read.
    const atShops = cycle.inventoryBatches?.length
      ? (await unitsAtShopsByProduct(this.prisma, { cycleId: id })).byBatch
      : new Map<string, Prisma.Decimal>();
    // Samples written off (§4): off the shelf and never sold — lost, so the
    // Remainder tab's tiles add up to what was kept open.
    const writtenOff = cycle.inventoryBatches?.length
      ? await unitsWrittenOffByBatch(this.prisma, { cycleId: id })
      : new Map<string, Prisma.Decimal>();
    // Why the funding can no longer change, if it cannot (§8, 2026-10-18):
    // the page shows it beside the locked controls.
    return {
      data: {
        ...cycle,
        inventoryBatches: cycle.inventoryBatches?.map(({ damages, ...b }) => ({
          ...b,
          // A fake or an older read may send no `damages`: none stand.
          damagedQty: (damages ?? [])
            .reduce((sum, d) => sum + Number(d.qty), 0)
            .toString(),
          atShopsQty: (atShops.get(b.id) ?? new Prisma.Decimal(0)).toString(),
          writtenOffQty: (
            writtenOff.get(b.id) ?? new Prisma.Decimal(0)
          ).toString(),
        })),
        fundingLock: fundingLockOf(cycle.status, cycle.settlements, cycle.kind),
        // A remainder's parent, and a parent's remainder (§8, 2026-12-01):
        // the two detail pages link to one another.
        parent: cycle.parentCycleId
          ? await this.prisma.importCycle.findUnique({
              where: { id: cycle.parentCycleId },
              select: { id: true, code: true, status: true },
            })
          : null,
        // Only a main cycle has one (a remainder never has its own).
        remainder:
          cycle.kind === 'MAIN'
            ? await this.prisma.importCycle
                .findFirst({
                  where: { parentCycleId: id, ...OPEN_REMAINDER },
                  orderBy: { createdAt: 'desc' },
                  select: REMAINDER_TAG_SELECT,
                })
                .then((r) => (r ? remainderTag(r) : null))
            : null,
      },
    };
  }

  /**
   * One cycle by its id or its code, as a person would name it.
   *
   * Partners say "CYC-2026-0003", not a uuid, and say it in whatever case they
   * typed it. An exact code wins; otherwise the code is matched ignoring case.
   * Codes may be entered by hand, so "cyc-7" and "CYC-7" can both exist — then
   * a case-blind match is two cycles, and picking one would be a guess.
   *
   * Something that is not a uuid is never looked up as an id: Postgres refuses
   * it as a uuid, and that surfaces as a 500 rather than "no such cycle".
   */
  async findByRef(ref: string) {
    const key = ref.trim();
    if (!key) throw notFound('cycle');

    if (isUUID(key)) {
      const byId = await this.prisma.importCycle.findUnique({
        where: { id: key },
        select: { id: true },
      });
      if (byId) return this.findById(byId.id);
    }

    const exact = await this.prisma.importCycle.findUnique({
      where: { code: key },
      select: { id: true },
    });
    if (exact) return this.findById(exact.id);

    const matches = await this.prisma.importCycle.findMany({
      where: { code: { equals: key, mode: 'insensitive' } },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
      take: 5,
    });
    if (matches.length === 1) return this.findById(matches[0].id);
    if (matches.length > 1) {
      const codes = matches.map((m) => m.code).join(', ');
      throw badRequest(
        'CYCLE_CODE_AMBIGUOUS',
        `"${key}" matches more than one cycle when case is ignored: ${codes}. Give the code exactly.`,
        { code: key, matches: codes },
      );
    }
    throw notFound('cycle');
  }

  /**
   * Where every ordered unit of the cycle is: per leg and order line, what
   * entered, was delivered, received, lost, and is still on the way or waiting
   * to be received (§1, §3, §8). The arithmetic is `shipmentPosition`'s; this
   * only loads the rows it reads.
   */
  async getShipment(id: string, viewer: ScopeViewer = 'internal') {
    // Not a uuid → no such cycle, rather than a cast failing deep in Prisma.
    if (!isUuid(id)) throw notFound('cycle');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), id);
    const loaded = await loadShipment(this.prisma, id);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;

    const legMeta = new Map(cycle.shippingLegs.map((l) => [l.id, l]));
    const cost = await planRecost(this.prisma, this.costing, cycle, position);
    const losses = await lossesWithRefunds(
      this.prisma,
      cycle.shippingLegs.flatMap((l) => l.losses),
    );
    const handovers = await this.handoverViews(cycle, position);
    // A leg in handovers, or a UAE leg its first handover would put in them.
    const usesHandovers = cycle.shippingLegs.some(
      (l) =>
        l.usesHandovers ||
        (legLeavesFrom(cycle.originType, l.sequence) === 'UAE' &&
          l.departures.length === 0 &&
          l.deliveries.length === 0 &&
          l.losses.length === 0),
    );
    return {
      data: {
        cycleId: cycle.id,
        code: cycle.code,
        status: cycle.status,
        ...position,
        /** A leg in handovers whose freight is not final yet (§2, 2026-11-20). */
        freightEstimate: freightIsEstimate(cycle, position),
        /**
         * Pieces handed to the forwarder and not arrived yet (§1, 2026-11-20):
         * on the way to Egypt, not "not left yet" — `atOrigin` counts them
         * there because a handover writes no departure lines (`handedOver`).
         */
        handedOver: handedOver(cycle, position),
        /**
         * Who a freight payment can name as paying besides the business (§2,
         * §18 — 2026-11-20): the active core partners, and this cycle's
         * investors. Only on a cycle with a UAE leg, which is where they pay.
         */
        freightPayers: usesHandovers ? await this.freightPayers(id) : [],
        legs: position.legs.map((p) => {
          const leg = legMeta.get(p.legId)!;
          return {
            ...p,
            origin: leg.origin,
            destination: leg.destination,
            departedOn: leg.departedOn,
            /** The leg goes in handovers (§1, owner 2026-11-20), and what they add up to. */
            usesHandovers: leg.usesHandovers,
            /**
             * A leg leaving the UAE with nothing recorded the old way: its
             * first handover would put it in handovers.
             */
            handoverReady:
              !leg.usesHandovers &&
              legLeavesFrom(cycle.originType, leg.sequence) === 'UAE' &&
              leg.departures.length === 0 &&
              leg.deliveries.length === 0 &&
              leg.losses.length === 0,
            handovers: handovers.get(p.legId) ?? null,
            // Whether each departure can be undone, and why not (L8): the
            // panel offers Undo only where the server would accept it.
            departures: p.departures.map((d) => {
              const block = departureUndoBlock(cycle, position, d.id);
              return {
                ...d,
                undoable: !block,
                undoBlockedBy: block?.why ?? null,
                // The shipment's last departure: undoing it takes the cycle
                // back to Preparing (§1, 2026-10-27), which the panel says.
                undoReturnsTo:
                  !block && undoReturnsToPreparing(cycle, position, d.id)
                    ? 'PREPARING'
                    : null,
              };
            }),
            // Whether each delivery can be deleted, and why not (owner,
            // 2026-10-20): the same check `deleteDelivery` refuses with.
            deliveries: p.deliveries.map((d) => {
              const block = deliveryDeleteBlock(cycle, d.id);
              return {
                ...d,
                deletable: !block,
                deleteBlockedBy: block?.why ?? null,
              };
            }),
            losses: losses.filter((x) => x.legId === p.legId),
          };
        }),
        /** Every loss on the cycle, with what has been refunded on it (§6). */
        losses,
        /** Pieces nobody knows the fate of yet (§1, 2026-12-30). */
        ...(await this.missingViews(cycle, position, losses)),
        /**
         * Whether the legs' cost can be changed now, and the refusal's code
         * when not (§2, 2026-10-17) — the server's own check, so the edit form
         * offers the fields exactly when a save would be accepted.
         */
        costEditable: cost.state.editable,
        costLockedReason: cost.state.reason,
        costLockedParams: cost.state.params,
        /** A cost change now re-prices the cycle's received units, sold ones too. */
        costChangeRecosts: cost.state.recosts,
      },
    };
  }

  /**
   * The open missing records: what each piece costs, what could still be lost
   * (or, once paid for in part, what is still waited for), and how many more
   * of each product could be marked on each leg.
   */
  private async missingViews(
    cycle: LoadedShipment,
    position: ShipmentPosition,
    losses: Awaited<ReturnType<typeof lossesWithRefunds>>,
  ) {
    const open = cycle.shippingLegs.flatMap((l) => l.missing ?? []);
    const costs = open.some((m) => m.lossId === null)
      ? (await this.costing.computeCycleLandedCosts(cycle.id)).items
      : [];
    const missing = open.map((m) => {
      const loss = losses.find((x) => x.id === m.lossId);
      const unit = costs.find(
        (c) => c.purchaseOrderItemId === m.purchaseOrderItemId,
      )?.landedUnitCostEgp;
      const cost = loss
        ? loss.costEgp
        : new Prisma.Decimal(unit ?? 0).mul(m.qty).toFixed(2);
      return {
        id: m.id,
        legId: m.legId,
        purchaseOrderItemId: m.purchaseOrderItemId,
        qty: Number(m.qty.toString()),
        holder: m.holder,
        missingSince: m.missingSince.toISOString().slice(0, 10),
        note: m.note,
        remindEveryDays: m.remindEveryDays,
        costEgp: cost,
        /** Set once they were paid for in part: the rest is waited for. */
        paidEgp: loss ? loss.refundedEgp : null,
        leftEgp: loss ? loss.unrecoveredEgp : cost,
      };
    });
    return {
      missing,
      /** Not in the cycle's profit yet: what it falls by if none come back. */
      missingRiskEgp: missing
        .filter((m) => m.paidEgp === null)
        .reduce((s, m) => s.add(m.leftEgp), new Prisma.Decimal(0))
        .toFixed(2),
      canBeMissing: cycle.shippingLegs.map((l) => {
        const room = missingRoom(cycle, position, l.id);
        return {
          legId: l.id,
          lines: room.lines
            .map((x) => ({
              purchaseOrderItemId: x.purchaseOrderItemId,
              qty: room.free(x.purchaseOrderItemId) / 1000,
            }))
            .filter((x) => x.qty > 0),
        };
      }),
    };
  }

  /**
   * Each handover leg's summary (`legHandovers`) with the names a screen
   * shows: the forwarder, who paid each payment of its freight and what a
   * partner is still owed for it, and who can be named as paying (§2, §18 —
   * 2026-11-20: the business, an active core partner, an investor in this
   * cycle).
   */
  private async handoverViews(
    cycle: Parameters<typeof legHandovers>[0],
    position: Parameters<typeof legHandovers>[1],
  ) {
    const out = new Map<string, unknown>();
    const summaries = cycle.shippingLegs
      .map((l) => legHandovers(cycle, position, l.id))
      .filter((x) => x !== null);
    if (summaries.length === 0) return out;
    const all = summaries.flatMap((s) => s.handovers);
    const payments = all.flatMap((h) => h.payments);
    const nameOf = (u: {
      email: string;
      partner: { displayName: string | null } | null;
    }) => u.partner?.displayName ?? u.email;
    const [providers, people, financings, drawn] = await Promise.all([
      this.prisma.provider.findMany({
        where: {
          id: { in: all.map((h) => h.providerId).filter((x) => x !== null) },
        },
        select: { id: true, name: true },
      }),
      this.prisma.user.findMany({
        where: {
          id: {
            in: payments.map((p) => p.paidByUserId).filter((x) => x !== null),
          },
        },
        select: {
          id: true,
          email: true,
          role: true,
          partner: { select: { displayName: true } },
        },
      }),
      this.prisma.lenderFinancing.findMany({
        where: {
          freightPaymentId: { in: payments.map((p) => p.id) },
          ...STANDING_FINANCING,
        },
        select: {
          id: true,
          freightPaymentId: true,
          amount: true,
          currency: true,
          repayments: {
            where: { reversedAt: null },
            select: { cleared: true },
          },
        },
      }),
      // Paid from partners' accounts (§2, owner 2027-01-01).
      this.prisma.partnerAccountMovement.findMany({
        where: {
          freightPaymentId: { in: payments.map((p) => p.id) },
          ...STANDING_MOVEMENT,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          freightPaymentId: true,
          partnerUserId: true,
          amountEgp: true,
          partner: {
            select: { email: true, partner: { select: { displayName: true } } },
          },
        },
      }),
    ]);
    for (const s of summaries) {
      out.set(s.legId, {
        ...s,
        handovers: s.handovers.map((h) => {
          const view = h.payments.map((p) => {
            const who = people.find((u) => u.id === p.paidByUserId);
            const f = financings.find((x) => x.freightPaymentId === p.id);
            return {
              ...p,
              paidBy: who
                ? {
                    id: who.id,
                    name: nameOf(who),
                    kind:
                      who.role === 'CORE_PARTNER'
                        ? ('PARTNER' as const)
                        : ('INVESTOR' as const),
                  }
                : null,
              /** Whose accounts paid it, and how much each; empty when none did. */
              fromAccounts: drawn
                .filter((m) => m.freightPaymentId === p.id)
                .map((m) => ({
                  partnerUserId: m.partnerUserId,
                  name: nameOf(m.partner),
                  amountEgp: m.amountEgp.toFixed(2),
                })),
              /** What the business still owes the partner who paid it, in its currency. */
              owed: f
                ? {
                    financingId: f.id,
                    currency: f.currency,
                    owed: owedOn(f.amount, f.repayments).toFixed(2),
                  }
                : null,
            };
          });
          return {
            ...h,
            provider:
              providers.find((p) => p.id === h.providerId)?.name ?? null,
            payments: view,
          };
        }),
      });
    }
    return out;
  }

  /** The active core partners and this cycle's investors, for "Paid by" on freight. */
  private async freightPayers(cycleId: string) {
    const nameOf = (u: {
      email: string;
      partner: { displayName: string | null } | null;
    }) => u.partner?.displayName ?? u.email;
    const [partners, investors] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          role: 'CORE_PARTNER',
          status: 'ACTIVE',
          partner: { active: true },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          email: true,
          partner: { select: { displayName: true } },
        },
      }),
      this.prisma.cycleParticipant.findMany({
        where: { cycleId, investorUserId: { not: null } },
        orderBy: { createdAt: 'asc' },
        select: {
          investor: {
            select: {
              id: true,
              email: true,
              partner: { select: { displayName: true } },
            },
          },
        },
      }),
    ]);
    return [
      ...partners.map((u) => ({
        id: u.id,
        name: nameOf(u),
        kind: 'PARTNER' as const,
      })),
      ...investors
        .map((p) => p.investor)
        .filter((u) => u !== null)
        .map((u) => ({ id: u.id, name: nameOf(u), kind: 'INVESTOR' as const })),
    ];
  }

  /**
   * When each step of the cycle happened and how many days each took (§1,
   * owner 2026-11-10): ordered, each leg's departures and deliveries, received
   * into stock, selling, settlement, closed. The arithmetic is
   * `cycleTimeline`'s; this only loads the days it reads.
   *
   * A malformed id is a 400 (the shape is wrong), an unknown one a 404.
   */
  async getTimeline(id: string, viewer: ScopeViewer = 'internal') {
    assertUuid(id, 'id');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), id);
    const loaded = await loadShipment(this.prisma, id);
    if (!loaded) throw notFound('cycle');
    const { cycle, position } = loaded;

    const [orders, receipts, changes] = await Promise.all([
      // An order is placed once it is confirmed: a draft has not been sent to
      // anyone, and a cancelled one never went (CLAUDE.md §4).
      this.prisma.purchaseOrder.findMany({
        where: { cycleId: id, status: { notIn: ['DRAFT', 'CANCELLED'] } },
        select: { orderedOn: true },
      }),
      // Stock this cycle received itself; units moved in from another cycle
      // were received there.
      this.prisma.inventoryBatch.findMany({
        where: { cycleId: id, transferredFromBatchId: null },
        select: { createdAt: true },
      }),
      this.prisma.cycleStatusChange.findMany({
        where: { cycleId: id },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
        select: { toStatus: true, changedAt: true },
      }),
    ]);

    const positionByLeg = new Map(position.legs.map((l) => [l.legId, l]));
    // A leg in handovers: what was handed to the forwarder has left, though
    // no departure line says so (§1, 2026-11-20). An open handover with no
    // count may hold the rest, so nothing reads as still to leave (GUESS).
    const handed = new Map(
      handedOver(cycle, position).legs.map((l) => [l.legId, l]),
    );
    const waitingToLeave = (legId: string, atOrigin: number) => {
      const h = handed.get(legId);
      if (!h) return atOrigin > 0;
      return h.stillInUae > 0 && h.withForwarderUnknown === 0;
    };
    const historyBegan = startOfBusinessDay(STATUS_HISTORY_BEGAN);
    const timeline = cycleTimeline({
      originType: cycle.originType,
      status: cycle.status,
      orderedOn: orders.map((o) => positionDay(o.orderedOn)),
      legs: cycle.shippingLegs.map((leg) => {
        const p = positionByLeg.get(leg.id);
        return {
          sequence: leg.sequence,
          origin: leg.origin,
          destination: leg.destination,
          departures: leg.departures.map((d) => positionDay(d.departedOn)),
          deliveries: leg.deliveries.map((d) => positionDay(d.arrivedOn)),
          waitingToLeave: waitingToLeave(leg.id, p?.atOrigin ?? 0),
          complete: !!p?.arrivedOn,
        };
      }),
      // A receipt is stored at its day's instant (`instantOfDay`): its day
      // in Cairo is the day chosen.
      receivedOn: receipts.map((b) => businessDay(b.createdAt)),
      statusChanges: changes.map((c) => ({
        toStatus: c.toStatus,
        day: businessDay(c.changedAt),
        recorded: c.changedAt < historyBegan,
      })),
      today: businessToday(),
    });
    return { data: { cycleId: cycle.id, code: cycle.code, ...timeline } };
  }

  /**
   * Everything `create` decides before it writes, and nothing written.
   *
   * The assistant previews a new cycle from this and `create` builds the cycle
   * from it, so what the partner is shown and what is saved come from one
   * piece of code. The code shown is the next free one at the time of asking;
   * a cycle created by someone else in between moves it on by one.
   */
  async planCreate(
    data: {
      code?: string;
      originType?: string;
      origin?: string;
      currency?: string;
      startedOn?: string;
      participants?: unknown[];
    },
    db: Pick<Prisma.TransactionClient, 'importCycle' | 'user'> = this.prisma,
  ) {
    // Support both 'origin' and 'originType' field names
    const originType = data.originType || data.origin;
    if (!originType) {
      throw badRequest(
        'ORIGIN_TYPE_REQUIRED',
        'originType (or origin) is required',
      );
    }
    // An unknown route used to reach the database's enum and fail there as a 500.
    if (!isCycleRoute(originType)) {
      throw badRequest(
        'ORIGIN_TYPE_REQUIRED',
        `originType must be CHINA or UAE_DIRECT (received "${originType}")`,
      );
    }

    // A cycle starts when it is set up, so the wizard does not ask. The field
    // stays accepted for a back-dated import, which is the only case where the
    // two differ — and the only way to set it, since a cycle has no update
    // endpoint. Back-dated, never forward: a cycle has not started next week.
    assertNotFuture(data.startedOn, 'CYCLE_START');

    // Generate cycle code: CYC-YYYY-XXXX (or use provided code)
    let code = data.code;
    if (!code) {
      const year = new Date().getFullYear();
      const last = await db.importCycle.findFirst({
        // A remainder takes its parent's code plus " · R" and consumes no
        // number (§8, 2026-12-01).
        where: { code: { startsWith: `CYC-${year}` }, kind: 'MAIN' },
        orderBy: { code: 'desc' },
        select: { code: true },
      });
      code = `CYC-${year}-${pad(nextReferenceNumber(last?.code, 4), 4)}`;
    }

    const defaultPartners =
      !data.participants || data.participants.length === 0
        ? await db.user.findMany({
            where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
            select: {
              id: true,
              email: true,
              partner: { select: { displayName: true } },
            },
            orderBy: { createdAt: 'asc' },
          })
        : null;

    return {
      code,
      originType,
      currency: data.currency || 'EGP',
      startedOn: data.startedOn ? new Date(data.startedOn) : new Date(),
      expectedLegs: expectedLegs(originType),
      /** Null when participants were given; otherwise who joins by default. */
      defaultPartners,
      /**
       * Each default partner's profit percentage, in the same order: equal
       * shares of 100 (§8, owner 2026-12-16). Empty when participants were
       * given — they bring their own.
       */
      defaultSplit: equalSplit(defaultPartners?.length ?? 0),
    };
  }

  async create(
    data: {
      code?: string;
      originType?: string;
      origin?: string;
      currency?: string;
      startedOn?: string;
      participants?: Array<{
        participantType: ParticipantType;
        partnerUserId?: string;
        investorUserId?: string;
        contributionAmount: number;
        customProfitPct?: number;
        investorFeePct?: number;
      }>;
    },
    actorId: string,
  ) {
    // One cycle numbered at a time: two saved in the same moment both read the
    // same last code, and the second was a 500 (found 2026-12-22).
    const { plan, cycle } = await this.prisma.$transaction(async (tx) => {
      await lockReferenceSeries(tx, 'import-cycle-code');
      const plan = await this.planCreate(data, tx);
      const cycle = await tx.importCycle.create({
        data: {
          code: plan.code,
          originType: plan.originType,
          currency: plan.currency,
          status: 'PLANNING',
          startedOn: plan.startedOn,
        },
      });
      return { plan, cycle };
    });

    // The three partners fund a cycle equally unless someone says otherwise,
    // so a new cycle starts with them on it. Before this, every cycle began
    // with nobody on it and settling reported "No participants found" — the
    // common case took the most work and the default was to get it wrong.
    //
    // Contributions start at zero because the capital is not known yet: a
    // cycle costs what its goods and shipping come to, which is decided over
    // the next few steps. "Split equally" on the cycle fills them in once it
    // is.
    //
    // The profit is split equally from the start (§8, owner 2026-12-16: "we 4
    // always take 25% until we say otherwise"), whatever each partner ends up
    // putting in — capital still comes back by contribution. `equalSplit`
    // gives the last partner to join the odd ten-thousandth, so the shares
    // add up to exactly 100. Change split on the cycle is "otherwise".
    if (plan.defaultPartners) {
      for (const [i, partner] of plan.defaultPartners.entries()) {
        await this.prisma.cycleParticipant.create({
          data: {
            cycleId: cycle.id,
            participantType: 'CORE_PARTNER',
            partnerUserId: partner.id,
            contributionAmount: 0,
            customProfitPct: plan.defaultSplit[i],
          },
        });
      }
    }

    // Create inline participants if provided
    if (data.participants && data.participants.length > 0) {
      for (const p of data.participants) {
        const type = assertParticipantType(p.participantType);
        await assertCanParticipate(
          this.prisma,
          (type === 'TEMP_INVESTOR' ? p.investorUserId : p.partnerUserId)!,
          type,
        );
        // The participant row and the money arriving are one fact, so they are
        // written together — a contribution recorded without its ledger entry
        // is the gap this whole thing exists to close.
        const participant = await this.prisma.$transaction(async (tx) => {
          const created = await tx.cycleParticipant.create({
            data: {
              cycleId: cycle.id,
              participantType: type,
              partnerUserId: p.partnerUserId,
              investorUserId: p.investorUserId,
              contributionAmount: p.contributionAmount,
              customProfitPct: p.customProfitPct,
              investorFeePct: p.investorFeePct,
            },
          });
          await recordContributionChange(tx, {
            cycleId: cycle.id,
            cycleCode: cycle.code,
            participantId: created.id,
            before: 0,
            after: p.contributionAmount,
            isInvestor: type === 'TEMP_INVESTOR',
            actorId,
          });
          return created;
        });

        // Notify each participant
        const notifyUserId = p.partnerUserId || p.investorUserId;
        if (notifyUserId) {
          try {
            await this.notifications.create({
              userId: notifyUserId,
              eventType: 'ADDED_TO_CYCLE',
              code: 'ADDED_TO_CYCLE',
              params: { cycleCode: cycle.code },
              payload: {
                cycleId: cycle.id,
                cycleCode: cycle.code,
                contribution: p.contributionAmount,
              },
            });
          } catch (err) {
            this.logger.warn(
              `ADDED_TO_CYCLE notification failed for ${cycle.code}: ${(err as Error).message}`,
            );
          }
        }
      }
    }

    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'ImportCycle',
      entityId: cycle.id,
      afterJson: cycle,
    });

    // Notify all core partners
    const corePartners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
    });
    if (corePartners.length > 0) {
      try {
        await this.notifications.createForMultipleUsers(
          corePartners.map((u) => u.id),
          {
            eventType: 'CYCLE_CREATED',
            code: 'CYCLE_CREATED',
            params: { cycleCode: cycle.code },
            payload: { cycleId: cycle.id, cycleCode: cycle.code },
          },
        );
      } catch (err) {
        this.logger.warn(
          `CYCLE_CREATED notification failed for ${cycle.code}: ${(err as Error).message}`,
        );
      }
    }

    return { data: cycle };
  }

  /**
   * Refuse a cycle step the shipping has not actually reached.
   *
   * Completing the wizard used to walk a cycle from PLANNING to VERIFICATION in
   * one click and receive the stock, so goods "departed", "arrived" and landed
   * in inventory in the same instant, with no departure or arrival date ever
   * recorded. A cycle that had been approved a moment ago had sellable stock.
   *
   * What was recorded decides (§1, 2026-10-10). Goods arrive in deliveries, and
   * the cycle can move on as soon as **some** of them reach a point:
   *
   *   In transit (China)    leg 1 has departed
   *   Arrived UAE (China)   leg 1 has at least one delivery
   *   In transit to Egypt   the last leg has departed
   *   Arrived Egypt         the last leg has at least one delivery
   *
   *   China cycle:  leg 1 is China→UAE, leg 2 is UAE→Egypt
   *   UAE direct:   leg 1 is UAE→Egypt
   *
   * Which legs need a delivery for which status is `legsThatMustHaveDelivered`,
   * the same answer deleting a delivery reads.
   */
  private async assertShippingReached(
    db: Pick<Db, 'shippingLeg'>,
    cycleId: string,
    originType: string,
    targetStatus: string,
  ) {
    const legs = await db.shippingLeg.findMany({
      where: { cycleId },
      orderBy: { sequence: 'asc' },
      select: {
        id: true,
        sequence: true,
        status: true,
        departedOn: true,
        origin: true,
        destination: true,
        _count: { select: { deliveries: true } },
      },
    });

    // Nothing to check before the legs are recorded — they are added part-way
    // through the wizard, and the early steps happen before that.
    if (legs.length === 0) return;

    const lastSequence = expectedLegs(originType).length;
    const where = (l: { origin: string; destination: string }) =>
      `${l.origin} → ${l.destination}`;

    const departed = (sequence: number) => {
      const l = legs.find((x) => x.sequence === sequence);
      if (!l || l.departedOn || l.status !== 'PENDING') return;
      throw badRequest(
        'LEG_NOT_DEPARTED',
        `${where(l)} has not departed. Record the departure date on that leg first.`,
        // The id lets the cycle page offer the fix for this exact leg (I3).
        { leg: where(l), legId: l.id },
      );
    };

    const delivered = (l: (typeof legs)[number] | undefined) => {
      if (!l || l._count.deliveries > 0) return;
      throw badRequest(
        'LEG_NOT_ARRIVED',
        `${where(l)} has not arrived: no delivery has been recorded on it. Record the arrival on that leg first.`,
        // The id lets the cycle page offer the fix for this exact leg (I3).
        { leg: where(l), legId: l.id },
      );
    };

    if (targetStatus === 'IN_TRANSIT') departed(1);
    if (targetStatus === 'IN_TRANSIT_TO_EGYPT') departed(lastSequence);

    // The last leg recorded, so a China cycle whose second leg was never added
    // still needs its one leg to have brought something.
    const need = legsThatMustHaveDelivered(originType, targetStatus);
    if (need.includes('first'))
      delivered(legs[0].sequence === 1 ? legs[0] : undefined);
    if (need.includes('last')) delivered(legs[legs.length - 1]);
  }

  /**
   * Preparing (§1, owner 2026-10-27): the order is confirmed and the supplier
   * is preparing it, before anything leaves.
   *
   * - Into Preparing needs an order to prepare: at least one purchase order
   *   line on the cycle. Leaving Purchasing is what confirms the drafts (§15),
   *   so a cycle with nothing ordered has nothing to confirm (GUESS).
   * - Back to Purchasing only while nothing has departed: once goods have left
   *   a supplier the order is not being put together any more (GUESS).
   */
  private async assertPreparingRules(
    db: Pick<Db, 'purchaseOrderItem' | 'shipmentDeparture'>,
    cycle: { id: string; code: string; status: string },
    targetStatus: string,
  ) {
    if (targetStatus === 'PREPARING') {
      const lines = await db.purchaseOrderItem.count({
        where: { purchaseOrder: { cycleId: cycle.id } },
      });
      if (lines === 0) {
        throw badRequest(
          'CYCLE_HAS_NO_ORDER',
          `Cycle ${cycle.code} has no purchase order with anything on it, so there is no order to prepare. Record what was ordered first.`,
          { cycle: cycle.code },
        );
      }
    }
    if (cycle.status === 'PREPARING' && targetStatus === 'PURCHASING') {
      const departed = await db.shipmentDeparture.count({
        where: { leg: { cycleId: cycle.id } },
      });
      if (departed > 0) {
        throw badRequest(
          'CYCLE_HAS_DEPARTED',
          `Goods of cycle ${cycle.code} have already left, so it cannot go back to purchasing.`,
          { cycle: cycle.code },
        );
      }
    }
  }

  /**
   * Every check `transition` makes, and what it will do, with nothing written.
   *
   * The assistant previews a status change from this and `transition` acts on
   * it, so the preview's list of orders to confirm and lock (§15) is the list
   * the same code arrives at when it commits.
   *
   * `expectedFrom` is the status the caller last saw. A preview confirmed a few
   * minutes later is a promise about a cycle that may have moved in between —
   * another partner advanced it, or cancelled it — and the confirmation was
   * given for the cycle as it was, not as it is.
   */
  async planTransition(
    id: string,
    targetStatus: string,
    opts: {
      expectedFrom?: string;
      /**
       * The transaction to read in, when the caller holds one (and the
       * cycle's lock). On a one-connection pool a read on `this.prisma` from
       * inside a transaction waits for the connection that transaction holds.
       */
      db?: Db;
    } = {},
  ) {
    assertUuid(id, 'cycleId');
    const db = opts.db ?? this.prisma;
    const cycle = await db.importCycle.findUnique({ where: { id } });
    if (!cycle) throw notFound('cycle');

    if (opts.expectedFrom && cycle.status !== opts.expectedFrom) {
      throw badRequest(
        'CYCLE_STATUS_CHANGED',
        `Cycle ${cycle.code} is ${cycle.status} now, not ${opts.expectedFrom}. Nothing was changed.`,
        {
          cycle: cycle.code,
          status: cycle.status,
          expected: opts.expectedFrom,
        },
      );
    }

    const allowed = VALID_TRANSITIONS[cycle.status];
    if (!allowed || !allowed.includes(targetStatus)) {
      throw badRequest(
        'BAD_STATUS_TRANSITION',
        `Cannot transition from ${cycle.status} to ${targetStatus}. Allowed: ${(allowed || []).join(', ')}`,
        {
          from: cycle.status,
          to: targetStatus,
          allowed: (allowed || []).join(', '),
        },
      );
    }

    // Validate UAE-direct cannot add China leg
    if (targetStatus === 'IN_TRANSIT' && cycle.originType === 'UAE_DIRECT') {
      throw badRequest(
        'UAE_DIRECT_NO_CHINA_LEG',
        'UAE_DIRECT cycles cannot have a China-to-UAE leg',
      );
    }

    await this.assertShippingReached(db, id, cycle.originType, targetStatus);
    await this.assertPreparingRules(db, cycle, targetStatus);

    // Every unit ordered received or marked lost before the cycle settles
    // (§8, amendment 5) — the same helper settlement `approve` calls.
    if (targetStatus === 'SETTLEMENT') {
      await assertShipmentAccounted(db, id);
      // Nor while a friend who paid a supplier is still owed (§18): the same
      // helper settlement `approve` calls.
      await assertLendersRepaid(db, id, cycle.code);
      // Nor while a handover's freight is still to pay (§2, GUESS
      // 2026-11-20): the profit is an estimate until it is.
      await assertHandoverFreightPaid(db, id, cycle.code);
      // Nor while any of its units are out at shops as samples (§4,
      // samples at shops, 2026-10-18) — the helper settlement calls too.
      await assertCycleHasNoSamplesOut(db, id, cycle.code);
    }

    // A cycle whose order a friend paid for did order something (§15, §18):
    // his payment is removed first, which needs nothing repaid on it.
    // Nor one holding leftovers moved in from another cycle (§8, L5): its
    // partners fund them, and cancelling "never ordered anything" (§15).
    // Undo the move first.
    if (targetStatus === 'CANCELLED') {
      const movedIn = await db.stockTransfer.count({
        where: { toCycleId: id, status: 'ACTIVE' },
      });
      if (movedIn > 0) {
        throw badRequest(
          'CYCLE_HAS_TRANSFERS_IN',
          `Cycle ${cycle.code} holds leftover stock moved in from another cycle; undo that move before cancelling it.`,
          { cycle: cycle.code },
        );
      }
    }

    if (targetStatus === 'CANCELLED') {
      const financed = await db.lenderFinancing.count({
        where: { cycleId: id, ...STANDING_FINANCING },
      });
      if (financed > 0) {
        throw badRequest(
          'CYCLE_HAS_LENDER_FINANCING',
          `Cycle ${cycle.code} has an order a friend paid for; remove his payment before cancelling it.`,
          { cycle: cycle.code },
        );
      }
      const paid = await db.costPayment.count({
        where: { cycleId: id, ...STANDING_COST_PAYMENT },
      });
      if (paid > 0) {
        throw badRequest(
          'CYCLE_HAS_COST_PAYMENTS',
          `Cycle ${cycle.code} has payments to a supplier or a shipping company; undo them before cancelling it.`,
          { cycle: cycle.code },
        );
      }
    }

    /**
     * Leaving PURCHASING is the moment the orders were actually placed.
     *
     * Purchase orders are created DRAFT and nothing moved them out of it, so
     * every order made through this app stayed a draft through shipping,
     * arrival, verification and selling. Only the demo seeder ever wrote
     * CONFIRMED, which is why it looked correct in a seeded database and was
     * wrong in every real one.
     *
     * That is not a cosmetic label. `addItem` refuses on a non-DRAFT order —
     * "can only add items to a DRAFT purchase order" — and with nothing ever
     * leaving DRAFT that guard had never once fired. Lines could be added to
     * an order after its stock was received and its landed cost computed,
     * which is the exact shape of the money bugs this repo's rules were
     * written after.
     *
     * PURCHASING -> PREPARING (the only way forward since 2026-10-27) means the
     * order was placed and the supplier is preparing it, so the order exists
     * in the world and can no longer gain lines. A cycle sent back from
     * PREPARING keeps its confirmed orders; leaving again confirms only the
     * drafts added since.
     * CANCELLED does not confirm anything: an abandoned cycle never ordered.
     */
    const leavingPurchasing =
      cycle.status === 'PURCHASING' && targetStatus !== 'CANCELLED';

    const drafts = leavingPurchasing
      ? await db.purchaseOrder.findMany({
          where: { cycleId: id, status: 'DRAFT' },
          include: {
            _count: { select: { items: true } },
            supplier: { select: { name: true } },
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    // An order with no lines is not an order. Confirming one would lock an
    // empty record that can never be corrected, because the only way to add
    // a line is while it is a draft.
    const empty = drafts.filter((po) => po._count.items === 0);
    if (empty.length > 0) {
      throw badRequest(
        'PO_HAS_NO_ITEMS',
        `Purchase order ${empty[0].reference} has no items. Add what was ordered, or remove the order, before the cycle leaves purchasing.`,
        { reference: empty[0].reference },
      );
    }

    return {
      cycle,
      from: cycle.status,
      to: targetStatus,
      leavingPurchasing,
      /** Drafts this change confirms, after which they gain no more lines. */
      ordersToConfirm: drafts.map((po) => ({
        id: po.id,
        reference: po.reference,
        supplier: po.supplier?.name ?? null,
        lines: po._count.items,
      })),
      /** Nothing leaves CANCELLED or CLOSED. */
      final: (VALID_TRANSITIONS[targetStatus] ?? []).length === 0,
    };
  }

  async transition(
    id: string,
    targetStatus: string,
    actorId: string,
    opts: { expectedFrom?: string } = {},
  ) {
    // Before the lock: a non-uuid would otherwise fail inside the SQL cast.
    assertUuid(id, 'cycleId');

    // One transaction, so a cycle cannot advance while its orders stay drafts.
    // It holds the cycle's lock while it checks and writes, so a delivery
    // deleted or a loss taken back at the same moment cannot slip past the
    // shipment gates — the settlement gate above all (§8). Nothing else is
    // called from inside it — the audit log and the notifications below are
    // separate connections and deadlock against this one if they are pulled in.
    const { plan, updated } = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, id);
      return this.transitionIn(tx, id, targetStatus, opts);
    });

    await this.announceTransition(plan, actorId);
    return { data: updated };
  }

  /**
   * One status change inside a caller's transaction, which already holds the
   * cycle's lock: every check `planTransition` makes, then its writes. The
   * caller runs `announceTransition` once the transaction has committed.
   *
   * `transition` is one caller. Receiving stock is the other: the first
   * receipt walks a cycle from Arrived Egypt through Verification to Selling
   * one step at a time through this, so each step's own checks and side
   * effects run (§3, amendment 6).
   */
  async transitionIn(
    tx: Db,
    id: string,
    targetStatus: string,
    opts: { expectedFrom?: string } = {},
  ) {
    const plan = await this.planTransition(id, targetStatus, {
      ...opts,
      db: tx,
    });
    return this.applyTransition(tx, plan);
  }

  /** The writes of one planned status change, in the caller's transaction. */
  private async applyTransition(
    tx: Db,
    plan: Awaited<ReturnType<CyclesService['planTransition']>>,
  ) {
    const id = plan.cycle.id;
    const targetStatus = plan.to;
    if (plan.leavingPurchasing) {
      await tx.purchaseOrder.updateMany({
        where: { cycleId: id, status: 'DRAFT' },
        data: { status: 'CONFIRMED' },
      });
    }

    // A running cost once shared to it is the partners' now (§8, 2026-12-22):
    // gone before the cycle can reach Settlement and read as settled with it.
    await dropOpenCycleParts(tx);

    const updated = await tx.importCycle.update({
      where: { id },
      data: {
        status: targetStatus as any,
        closedOn: targetStatus === 'CLOSED' ? new Date() : undefined,
      },
    });
    return { plan, updated };
  }

  /**
   * L3 — the cycle follows its shipment (§1, owner 2026-10-11).
   *
   * Called by every write that records a departure or a delivery, inside its
   * transaction and under the cycle's lock, after the record is written. Moves
   * the cycle forward, one step at a time, to the furthest status the shipment
   * now proves (`statusProvenByShipment`) — through `planTransition` and the
   * same writes `transition` makes, so leaving PURCHASING confirms the drafts
   * exactly once and every step's own check runs.
   *
   * It never moves a cycle back, and never one that is verifying, selling,
   * settling, closed or cancelled (`stepsToward` gives no steps for those). A
   * step whose own check refuses stops the walk there; the record that set it
   * off still saves — the refusal is returned for the caller to show, not
   * thrown. Only coded refusals stop it: the checks read and throw before any
   * write, so the transaction is still good. Anything else is a real failure
   * and is thrown.
   *
   * The caller runs `announceTransition` for each `walked` plan after commit.
   */
  async followShipment(tx: Db, cycleId: string) {
    const cycle = await tx.importCycle.findUnique({ where: { id: cycleId } });
    if (!cycle) throw notFound('cycle');
    const legs = await tx.shippingLeg.findMany({
      where: { cycleId },
      orderBy: { sequence: 'asc' },
      select: {
        sequence: true,
        departedOn: true,
        status: true,
        _count: { select: { deliveries: true } },
      },
    });
    const target = statusProvenByShipment(
      cycle.originType,
      legs.map((l) => ({
        sequence: l.sequence,
        departedOn: l.departedOn,
        status: l.status,
        deliveries: l._count.deliveries,
      })),
    );

    const walked: Awaited<ReturnType<CyclesService['planTransition']>>[] = [];
    let stopped: {
      status: string;
      code: string;
      message: string;
      params?: Record<string, unknown>;
    } | null = null;
    for (const step of stepsToward(cycle.originType, cycle.status, target)) {
      let plan: Awaited<ReturnType<CyclesService['planTransition']>>;
      try {
        plan = await this.planTransition(cycleId, step, { db: tx });
      } catch (err) {
        if (!(err instanceof HttpException)) throw err;
        const body = err.getResponse() as {
          code?: string;
          message?: string;
          params?: Record<string, unknown>;
        };
        stopped = {
          status: step,
          code: body.code ?? 'UNKNOWN',
          message: body.message ?? err.message,
          params: body.params,
        };
        break;
      }
      await this.applyTransition(tx, plan);
      walked.push(plan);
    }

    const to = walked.length ? walked[walked.length - 1].to : cycle.status;
    return {
      walked,
      /** What the response tells the caller (§1): where the cycle now stands. */
      cycleStatus: {
        cycleId,
        from: cycle.status,
        to,
        moved: walked.length > 0,
        steps: walked.map((p) => p.to),
        /** The step that refused, when one did; the record still saved. */
        stoppedAt: stopped,
        ordersConfirmed: walked.flatMap((p) =>
          p.ordersToConfirm.map((o) => o.reference),
        ),
      },
    };
  }

  /**
   * The shipment's last departure was undone (§1, Preparing, GUESS
   * 2026-10-27): nothing has left any more and the order is still confirmed,
   * so the cycle goes back to Preparing. Not a move Change status offers —
   * only undoing that departure makes it (`undoReturnsToPreparing` decides).
   * In the caller's transaction, under the cycle's lock; the caller announces
   * `plan` after commit.
   */
  async returnToPreparingIn(tx: Db, cycleId: string) {
    const cycle = await tx.importCycle.findUnique({ where: { id: cycleId } });
    if (!cycle) throw notFound('cycle');
    await tx.importCycle.update({
      where: { id: cycleId },
      data: { status: 'PREPARING' },
    });
    return {
      plan: { cycle, to: 'PREPARING' },
      cycleStatus: {
        cycleId,
        from: cycle.status,
        to: 'PREPARING',
        moved: true,
        steps: ['PREPARING'],
        stoppedAt: null,
        ordersConfirmed: [] as string[],
      },
    };
  }

  /** The audit row and the participants' notification for a committed change. */
  async announceTransition(
    plan: { cycle: { id: string; code: string; status: string }; to: string },
    actorId: string,
  ) {
    const { cycle, to: targetStatus } = plan;
    const id = cycle.id;
    await this.audit.log({
      actorUserId: actorId,
      action: 'TRANSITION',
      entityType: 'ImportCycle',
      entityId: id,
      beforeJson: { status: cycle.status },
      afterJson: { status: targetStatus },
    });

    // Notify participants of status change
    const participants = await this.prisma.cycleParticipant.findMany({
      where: { cycleId: id },
    });
    const userIds = participants
      .map((p) => [p.partnerUserId, p.investorUserId])
      .flat()
      .filter(Boolean) as string[];

    if (userIds.length > 0) {
      try {
        await this.notifications.createForMultipleUsers(userIds, {
          eventType: 'CYCLE_STATUS_CHANGED',
          code: 'CYCLE_STATUS_CHANGED',
          // `toStatus` is itself a code; the reader's app translates it too.
          params: { cycleCode: cycle.code, toStatus: targetStatus },
          payload: {
            cycleId: cycle.id,
            cycleCode: cycle.code,
            fromStatus: cycle.status,
            toStatus: targetStatus,
          },
        });
      } catch (err) {
        this.logger.warn(
          `CYCLE_STATUS_CHANGED notification failed for ${cycle.code}: ${(err as Error).message}`,
        );
      }
    }
  }

  // ─── Participants ─────────────────────────────────────────────

  async addParticipant(
    cycleId: string,
    data: {
      participantType: ParticipantType;
      partnerUserId?: string;
      investorUserId?: string;
      contributionAmount: number;
      customProfitPct?: number;
      investorFeePct?: number;
    },
    actorId: string,
  ) {
    const cycle = await this.prisma.importCycle.findUnique({
      where: { id: cycleId },
    });
    if (!cycle) throw notFound('cycle');

    // Validate: cannot add participants in closed cycles
    if (cycle.status === 'CLOSED') {
      throw badRequest(
        'CYCLE_CLOSED_NO_PARTICIPANTS',
        'Cannot add participants to a closed cycle',
      );
    }

    const type = assertParticipantType(data.participantType);
    const userId =
      type === 'TEMP_INVESTOR' ? data.investorUserId : data.partnerUserId;
    if (!userId) {
      throw type === 'TEMP_INVESTOR'
        ? badRequest(
            'INVESTOR_ID_REQUIRED',
            'investorUserId is required for a temporary investor',
          )
        : badRequest(
            'PARTNER_ID_REQUIRED',
            'partnerUserId is required for a core partner',
          );
    }

    await assertCanParticipate(this.prisma, userId, type);

    // Adding the same person twice would dilute everyone else's profit share.
    const already = await this.prisma.cycleParticipant.findFirst({
      where:
        type === 'TEMP_INVESTOR'
          ? { cycleId, investorUserId: userId }
          : { cycleId, partnerUserId: userId },
    });
    if (already) {
      throw badRequest(
        'ALREADY_A_PARTICIPANT',
        'This person is already a participant in this cycle',
      );
    }

    const participant = await this.prisma.$transaction(async (tx) => {
      // Funding is locked once the settlement is approved (§8, owner
      // 2026-10-18): a new participant changes everyone's share.
      await lockCycle(tx, cycleId);
      await assertFundingOpen(tx, cycleId);
      const created = await tx.cycleParticipant.create({
        data: {
          cycleId,
          participantType: type,
          partnerUserId: type === 'TEMP_INVESTOR' ? undefined : userId,
          investorUserId: type === 'TEMP_INVESTOR' ? userId : undefined,
          contributionAmount: data.contributionAmount,
          customProfitPct: data.customProfitPct,
          investorFeePct: data.investorFeePct,
        },
      });
      await recordContributionChange(tx, {
        cycleId,
        cycleCode: cycle.code,
        participantId: created.id,
        before: 0,
        after: data.contributionAmount,
        isInvestor: type === 'TEMP_INVESTOR',
        actorId,
      });
      const resplit = await this.reshareDefaultSplit(tx, cycleId, created, {
        pctGiven:
          data.customProfitPct !== undefined && data.customProfitPct !== null,
      });
      return { created, resplit };
    });
    const { resplit } = participant;

    await this.audit.log({
      actorUserId: actorId,
      action: 'ADD_PARTICIPANT',
      entityType: 'CycleParticipant',
      entityId: participant.created.id,
      afterJson: participant.created,
    });
    if (resplit) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'UPDATE_PROFIT_SPLIT',
        entityType: 'ImportCycle',
        entityId: cycleId,
        beforeJson: resplit.before,
        afterJson: resplit.after,
      });
    }

    // Notify the added participant
    const notifyUserId = data.partnerUserId || data.investorUserId;
    if (notifyUserId) {
      try {
        await this.notifications.create({
          userId: notifyUserId,
          eventType: 'ADDED_TO_CYCLE',
          code: 'ADDED_TO_CYCLE',
          params: { cycleCode: cycle.code },
          payload: {
            cycleId: cycle.id,
            cycleCode: cycle.code,
            contribution: data.contributionAmount,
          },
        });
      } catch (err) {
        this.logger.warn(
          `ADDED_TO_CYCLE notification failed for ${cycle.code}: ${(err as Error).message}`,
        );
      }
    }

    return { data: participant.created };
  }

  /**
   * A core partner joining a cycle whose split is still the default equal one
   * joins the split too (§8, 2026-12-16, GUESS): the shares are worked out
   * again as `equalSplit` of everyone now on it, so three at 33.3333 become
   * four at 25. Left alone, the newcomer would have no percentage and the
   * cycle could not settle (PARTIAL_CUSTOM_SPLIT).
   *
   * Nothing changes when:
   * - the split is not the default any more (someone agreed 50 / 30 / 20):
   *   theirs to redo in Change split, and settling says so until they do;
   * - the newcomer came with a percentage of his own;
   * - he is a temporary investor: an investor's share is a deal, never a
   *   default, so the split reads partial and Change split asks for it;
   * - the cycle never had a split (cycles from before 2026-12-16).
   */
  private async reshareDefaultSplit(
    tx: Prisma.TransactionClient,
    cycleId: string,
    created: { id: string; participantType: ParticipantType },
    opts: { pctGiven: boolean },
  ) {
    if (created.participantType !== 'CORE_PARTNER' || opts.pctGiven)
      return null;
    const rows = await tx.cycleParticipant.findMany({
      where: { cycleId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const before = rows.filter((r) => r.id !== created.id);
    const asShares = (list: typeof rows) =>
      list.map((r) => ({
        type: r.participantType,
        customProfitPct: r.customProfitPct,
        exited: exitedShareOf(r),
      }));
    if (!isDefaultEqualSplit(asShares(before))) return null;
    const next = equalSplit(rows.length);
    for (const [i, r] of rows.entries()) {
      const same =
        r.customProfitPct !== null && r.customProfitPct.equals(next[i]);
      if (!same) {
        await tx.cycleParticipant.update({
          where: { id: r.id },
          data: { customProfitPct: next[i] },
        });
      }
    }
    return {
      before: rows.map((r) => ({
        participantId: r.id,
        customProfitPct: r.customProfitPct?.toString() ?? null,
      })),
      after: rows.map((r, i) => ({
        participantId: r.id,
        customProfitPct: next[i].toString(),
      })),
    };
  }

  async updateParticipant(
    id: string,
    data: {
      contributionAmount?: number;
      customProfitPct?: number;
      investorFeePct?: number;
    },
    actorId: string,
  ) {
    const existing = await this.prisma.cycleParticipant.findUnique({
      where: { id },
    });
    if (!existing) throw notFound('participant');
    // Paid out and taken off the cycle (§8, 2026-11-27): his figures are
    // frozen at what he was paid.
    if (existing.exitedOn) throw exitedRefusal(existing.exitedOn);

    const updated = await this.prisma.$transaction(async (tx) => {
      // Not once the settlement is approved, paid or the cycle closed (§8,
      // owner 2026-10-18): the paid split would no longer match the cycle.
      // Split equally takes this path too. Under the cycle's lock, so an
      // approval cannot slip in between the check and the write.
      await lockCycle(tx, existing.cycleId);
      await assertFundingOpen(tx, existing.cycleId);
      const next = await tx.cycleParticipant.update({
        where: { id },
        data: {
          contributionAmount: data.contributionAmount,
          customProfitPct: data.customProfitPct,
          investorFeePct: data.investorFeePct,
        },
        include: { cycle: { select: { code: true } } },
      });
      // This is the path "Split equally" takes, and where a contribution
      // usually gets its real value: a cycle is created with zeros because the
      // capital is not known until the goods and shipping are costed.
      await recordContributionChange(tx, {
        cycleId: next.cycleId,
        cycleCode: next.cycle.code,
        participantId: next.id,
        before: existing.contributionAmount,
        after: next.contributionAmount,
        isInvestor: next.participantType === 'TEMP_INVESTOR',
        actorId,
      });
      return next;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'UPDATE_PARTICIPANT',
      entityType: 'CycleParticipant',
      entityId: id,
      beforeJson: existing,
      afterJson: updated,
    });

    return { data: updated };
  }

  /**
   * The cycle's whole agreed profit split, saved in one go (§8 "Change split
   * saved and checked on the server", 2026-10-27). The Funding card's Change
   * split wrote each participant's % through its own PUT and only the dialog
   * checked they added up, so the API took a partial split or one off 100 and
   * nothing said so until settlement (CLAUDE.md §3).
   *
   * `split` names each participant of the cycle with a percentage, or null to
   * have none. A participant not named has none. All or nothing: every
   * participant a percentage adding to exactly 100, or none at all (profit
   * then follows the contributions) — `customSplitProblem`, the rule settling
   * applies. One transaction under the cycle's lock: a refusal or a failure
   * anywhere leaves every participant as it was. Only rows whose percentage
   * changes are written, so saving the same split twice changes nothing and
   * does not make a calculated settlement stale.
   */
  async saveSplit(cycleId: string, body: unknown, actorId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const entries = splitEntries(body);

    const result = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const cycle = await tx.importCycle.findUnique({
        where: { id: cycleId },
        select: { id: true },
      });
      if (!cycle) throw notFound('cycle');
      await assertFundingOpen(tx, cycleId);

      const rows = await tx.cycleParticipant.findMany({
        where: { cycleId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const onCycle = new Set(rows.map((r) => r.id));
      for (const id of entries.keys()) {
        if (!onCycle.has(id)) {
          throw badRequest(
            'SPLIT_PARTICIPANT_NOT_ON_CYCLE',
            `Participant ${id} is not on this cycle.`,
          );
        }
      }
      const next = rows.map((r) => entries.get(r.id) ?? null);
      assertCustomSplit(next);
      // An exited investor's share is fixed (§8, 2026-11-27): his percentage
      // stays as it was; the others may agree theirs afresh.
      rows.forEach((r, i) => {
        if (!r.exitedOn) return;
        const before = r.customProfitPct;
        const after = next[i];
        const same =
          before === null || after === null
            ? before === after
            : before.equals(after);
        if (!same) throw exitedRefusal(r.exitedOn);
      });

      const changed = rows.filter((r, i) => {
        const before = r.customProfitPct;
        const after = next[i];
        return before === null || after === null
          ? before !== after
          : !before.equals(after);
      });
      for (const r of changed) {
        await tx.cycleParticipant.update({
          where: { id: r.id },
          data: { customProfitPct: next[rows.indexOf(r)] },
        });
      }
      return {
        changed,
        before: rows.map((r) => ({
          participantId: r.id,
          customProfitPct: r.customProfitPct?.toString() ?? null,
        })),
        after: rows.map((r, i) => ({
          participantId: r.id,
          customProfitPct: next[i]?.toString() ?? null,
        })),
      };
    });

    if (result.changed.length > 0) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'UPDATE_PROFIT_SPLIT',
        entityType: 'ImportCycle',
        entityId: cycleId,
        beforeJson: result.before,
        afterJson: result.after,
      });
    }
    return { data: { participants: result.after } };
  }

  async getParticipants(cycleId: string, viewer: ScopeViewer = 'internal') {
    if (!isUuid(cycleId)) throw notFound('cycle');
    assertInScope(await cyclesVisibleTo(viewer, this.prisma), cycleId);
    const ownRows = participantFilter(viewer);
    // Named fields: `include: { partner: true }` sent each participant's
    // password hash with the list.
    const person = {
      select: {
        id: true,
        email: true,
        role: true,
        partner: { select: { displayName: true } },
      },
    } as const;
    const participants = await this.prisma.cycleParticipant.findMany({
      where: ownRows ? { cycleId, AND: [ownRows] } : { cycleId },
      include: { partner: person, investor: person },
    });
    return { data: participants };
  }
}
