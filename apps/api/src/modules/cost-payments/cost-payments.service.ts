import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { badRequest, notFound } from '../../common/api-error';
import {
  STANDING_COST_PAYMENT,
  costPositions,
  undoCostCash,
  writeCostCash,
} from '../../common/cost-payments';
import type { ComingRow } from '../../common/coming-payments';
import { assertDay, assertNotFuture } from '../../common/dates';
import { parseRateToEgp } from '../../common/fx-rate';
import { STANDING_FINANCING } from '../../common/lender-debt';
import { formatMoney } from '../../common/money';
import { lockCycle } from '../../common/shipment-load';
import { isUuid } from '../../common/uuid';
import type { CreateCostPaymentDto } from './dto/cost-payment.dto';

type Db = Pick<Prisma.TransactionClient, 'importCycle'>;
type Target = { kind: 'ORDER' | 'LEG'; id: string };

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const m2 = (v: Prisma.Decimal.Value) => D(v).toFixed(2);

const COST_SELECT = {
  id: true,
  code: true,
  status: true,
  purchaseOrders: {
    orderBy: [{ orderedOn: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      reference: true,
      status: true,
      currency: true,
      fxRateToEgp: true,
      items: { select: { lineTotal: true } },
    },
  },
  shippingLegs: {
    orderBy: { sequence: 'asc' },
    select: {
      id: true,
      sequence: true,
      origin: true,
      destination: true,
      usesHandovers: true,
      currency: true,
      fxRateToEgp: true,
      amount: true,
    },
  },
  lenderFinancings: {
    where: STANDING_FINANCING,
    select: {
      purchaseOrderId: true,
      currency: true,
      amount: true,
      amountEgp: true,
    },
  },
  costPayments: {
    where: STANDING_COST_PAYMENT,
    orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.ImportCycleSelect;

function costsOf(
  cycle: Prisma.ImportCycleGetPayload<{ select: typeof COST_SELECT }>,
) {
  const paidOf = (key: 'purchaseOrderId' | 'legId', id: string) =>
    cycle.costPayments
      .filter((p) => p[key] === id)
      .reduce((s, p) => s.add(p.amount), D(0));
  // A cancelled order was never bought.
  const orders = cycle.purchaseOrders
    .filter((o) => o.status !== 'CANCELLED')
    .map((o) => ({
      id: o.id,
      name: o.reference,
      currency: o.currency,
      rate: o.fxRateToEgp,
      total: o.items.reduce((s, i) => s.add(i.lineTotal), D(0)),
      paid: paidOf('purchaseOrderId', o.id),
    }));
  const legs = cycle.shippingLegs
    .filter((l) => !l.usesHandovers)
    .map((l) => ({
      id: l.id,
      name: `${l.origin} → ${l.destination}`,
      currency: l.currency,
      rate: l.fxRateToEgp,
      total: l.amount ?? D(0),
      paid: paidOf('legId', l.id),
    }));
  const positions = costPositions(orders, legs, cycle.lenderFinancings);
  const costs = [
    ...orders.map((o) => ({ kind: 'ORDER' as const, ...o })),
    ...legs.map((l) => ({ kind: 'LEG' as const, ...l })),
  ].map((c) => ({
    ...c,
    ...positions.get(c.id)!,
    payments: cycle.costPayments.filter(
      (p) => (c.kind === 'ORDER' ? p.purchaseOrderId : p.legId) === c.id,
    ),
  }));
  return costs;
}

/**
 * What the business paid its suppliers and shipping companies, by the day it
 * paid (BUSINESS_LOGIC §9, owner 2026-12-28). It moves cash and nothing else,
 * so a settled or closed cycle still takes one: its payments may be entered
 * long after, and no profit reads them.
 */
@Injectable()
export class CostPaymentsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Every order and leg of the cycle: its cost, who paid what of it, and what is left. */
  private async read(db: Db, cycleId: string) {
    const cycle = await db.importCycle.findUnique({
      where: { id: cycleId },
      select: COST_SELECT,
    });
    if (!cycle) throw notFound('cycle');
    return { cycle, costs: costsOf(cycle) };
  }

  /** GET /cycles/:id/cost-payments */
  async forCycle(cycleId: string) {
    if (!isUuid(cycleId)) throw notFound('cycle');
    const { costs } = await this.read(this.prisma, cycleId);
    return {
      data: {
        costs: costs.map((c) => ({
          kind: c.kind,
          id: c.id,
          name: c.name,
          currency: c.currency,
          total: m2(c.total),
          paid: m2(c.paid),
          /** What a friend paid of it (§18): the business repays him instead. */
          friends: m2(c.friends),
          toPay: m2(c.toPay),
          payments: c.payments.map((p) => ({
            id: p.id,
            paidOn: p.paidOn.toISOString().slice(0, 10),
            amount: m2(p.amount),
            currency: p.currency,
            rateToEgp: p.rateToEgp.toString(),
            amountEgp: m2(p.amountEgp),
            note: p.note,
          })),
        })),
      },
    };
  }

  /** What is still to pay of every order and leg, over every cycle (§12 "Coming payments"). */
  async unpaid(): Promise<ComingRow[]> {
    const cycles = await this.prisma.importCycle.findMany({
      where: { status: { not: 'CANCELLED' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: COST_SELECT,
    });
    return cycles.flatMap((cycle) =>
      costsOf(cycle)
        .filter((c) => c.toPay.gt(0))
        .map((c) => ({
          kind:
            c.kind === 'ORDER' ? ('SUPPLIER' as const) : ('SHIPPING' as const),
          id: c.id,
          name: c.name,
          cycle: { id: cycle.id, code: cycle.code },
          amount: m2(c.toPay),
          currency: c.currency,
        })),
    );
  }

  private async cycleOf(target: Target) {
    const what = target.kind === 'ORDER' ? 'purchaseOrder' : 'shippingLeg';
    if (!isUuid(target.id)) throw notFound(what);
    const where = { where: { id: target.id }, select: { cycleId: true } };
    const row =
      target.kind === 'ORDER'
        ? await this.prisma.purchaseOrder.findUnique(where)
        : await this.prisma.shippingLeg.findUnique(where);
    if (!row) throw notFound(what);
    return row.cycleId;
  }

  /**
   * The business paid some or all of an order or a leg. Refused: more than is
   * still to pay (after what a friend paid), a day in the future, zero or
   * less, a cancelled order or cycle, and a leg in handovers, whose freight is
   * paid on each handover.
   */
  async record(target: Target, dto: CreateCostPaymentDto, actorId: string) {
    const cycleId = await this.cycleOf(target);
    assertDay(dto.paidOn);
    assertNotFuture(dto.paidOn, 'COST_PAID');
    const amount = D(dto.amount ?? NaN);
    if (!amount.isFinite() || amount.lte(0)) {
      throw badRequest(
        'AMOUNT_NOT_POSITIVE',
        'A payment must be more than zero.',
      );
    }
    if (amount.decimalPlaces() > 2) {
      throw badRequest(
        'VALIDATION_FAILED',
        'amount has at most two decimals.',
        { fields: 'amount' },
      );
    }
    const typedRate = parseRateToEgp(dto.rateToEgp);

    const created = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, cycleId);
      const { cycle, costs } = await this.read(tx, cycleId);
      if (cycle.status === 'CANCELLED') {
        throw badRequest(
          'COST_PAYMENT_CANCELLED',
          `${cycle.code} is cancelled; nothing is paid on it.`,
          { what: cycle.code },
        );
      }
      const cost = costs.find((c) => c.id === target.id);
      if (!cost) {
        // The two that `read` leaves out.
        const leg = cycle.shippingLegs.find((l) => l.id === target.id);
        if (leg) {
          const name = `${leg.origin} → ${leg.destination}`;
          throw badRequest(
            'LEG_PAID_BY_HANDOVER',
            `${name} goes in handovers; record the payment on the handover.`,
            { leg: name },
          );
        }
        const order = cycle.purchaseOrders.find((o) => o.id === target.id);
        throw badRequest(
          'COST_PAYMENT_CANCELLED',
          `${order?.reference} is cancelled; nothing is paid on it.`,
          { what: order?.reference ?? '' },
        );
      }
      if (amount.gt(cost.toPay)) {
        throw badRequest(
          'COST_PAYMENT_EXCEEDS_UNPAID',
          `Only ${formatMoney(cost.toPay)} ${cost.currency} of ${cost.name} is still to pay, so ${formatMoney(amount)} cannot be paid on it.`,
          {
            toPay: formatMoney(cost.toPay),
            currency: cost.currency,
            what: cost.name,
            asked: formatMoney(amount),
          },
        );
      }
      if (cost.currency === 'EGP' && typedRate && !typedRate.eq(1)) {
        throw badRequest(
          'BASE_CURRENCY_RATE_FIXED',
          'EGP is the base currency — its rate is 1 by definition and cannot be changed.',
          { currency: 'EGP' },
        );
      }
      // The rate got that day; left out, the one the cost was recorded at.
      const rate = cost.currency === 'EGP' ? D(1) : (typedRate ?? D(cost.rate));
      const amountEgp = amount
        .mul(rate)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const id = randomUUID();
      const paidOn = new Date(`${dto.paidOn}T00:00:00Z`);
      const ledger = await writeCostCash(tx, {
        paidFor: cost.kind === 'ORDER' ? 'SUPPLIER' : 'SHIPPING',
        cycleId,
        relatedType: 'COST_PAYMENT',
        relatedId: id,
        amount,
        currency: cost.currency,
        rate,
        amountEgp,
        paidOn,
        what: cost.name,
        actorId,
      });
      const payment = await tx.costPayment.create({
        data: {
          id,
          cycleId,
          purchaseOrderId: cost.kind === 'ORDER' ? cost.id : null,
          legId: cost.kind === 'LEG' ? cost.id : null,
          paidOn,
          amount,
          currency: cost.currency,
          rateToEgp: rate,
          amountEgp,
          note: dto.note?.trim() || null,
          createdBy: actorId,
          ledgerTransactionId: ledger.id,
        },
      });
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'CREATE',
          entityType: 'CostPayment',
          entityId: id,
          afterJson: payment,
        },
        tx,
      );
      return payment;
    });
    return { data: created };
  }

  /** A payment recorded by mistake: undone once, its cash row balanced on its own day. */
  async undo(id: string, actorId: string) {
    if (!isUuid(id)) throw notFound('costPayment');
    const found = await this.prisma.costPayment.findUnique({
      where: { id },
      select: { cycleId: true },
    });
    if (!found) throw notFound('costPayment');
    const undone = await this.prisma.$transaction(async (tx) => {
      await lockCycle(tx, found.cycleId);
      const payment = await tx.costPayment.findUniqueOrThrow({ where: { id } });
      if (payment.undoneAt) {
        throw badRequest(
          'COST_PAYMENT_ALREADY_UNDONE',
          'This payment was already undone.',
        );
      }
      const mirror = await undoCostCash(
        tx,
        'COST_PAYMENT',
        id,
        `payment of ${payment.paidOn.toISOString().slice(0, 10)}`,
        actorId,
      );
      const row = await tx.costPayment.update({
        where: { id },
        data: {
          undoneAt: new Date(),
          undoneBy: actorId,
          undoTransactionId: mirror?.id ?? null,
        },
      });
      await this.audit.log(
        {
          actorUserId: actorId,
          action: 'DELETE',
          entityType: 'CostPayment',
          entityId: id,
          beforeJson: payment,
        },
        tx,
      );
      return row;
    });
    return { data: undone };
  }
}
