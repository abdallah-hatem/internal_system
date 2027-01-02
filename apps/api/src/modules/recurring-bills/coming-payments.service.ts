import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CostPaymentsService } from '../cost-payments/cost-payments.service';
import { RecurringBillsService } from './recurring-bills.service';
import {
  sortComing,
  sumComing,
  type ComingRow,
} from '../../common/coming-payments';
import { customersMoney } from '../../common/customer-credit';
import { expectedLegs } from '../../common/cycle-routes';
import { businessToday } from '../../common/dates';
import { evaluateSchedule } from '../../common/instalment-schedule';
import { legHandovers } from '../../common/leg-handovers';
import {
  STANDING_FINANCING,
  STANDING_REPAYMENT,
} from '../../common/lender-debt';
import { owedOn } from '../../common/lender-math';
import { ratesToday } from '../../common/lenders-owed';
import { CLOSED_CYCLE_STATUSES } from '../../common/manual-ledger-categories';
import { accountBalances } from '../../common/partner-account';
import { loadShipments } from '../../common/shipment-load';
import { addDays } from '../../common/samples';

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** A bill further off than this is not coming yet: a month's, always; a year's, in its last month. */
export const BILL_AHEAD_DAYS = 31;

/**
 * What is still to pay (BUSINESS_LOGIC §12 "Coming payments", owner
 * 2027-01-01). Nothing here is entered: suppliers, shipping, handover freight
 * and friends are what their own records still owe, and bills are the next of
 * each that repeats. One line is a guess and says so: the trip to Egypt of
 * goods that have none yet, at the freight a piece of the last handover.
 */
@Injectable()
export class ComingPaymentsService {
  constructor(
    private prisma: PrismaService,
    private costs: CostPaymentsService,
    private bills: RecurringBillsService,
  ) {}

  async read(today = businessToday()) {
    const [costs, freight, lenders, bills, balances, downPayments] =
      await Promise.all([
        this.costs.unpaid(),
        this.freight(),
        this.lenders(today),
        this.bills.list(),
        accountBalances(this.prisma),
        customersMoney(this.prisma),
      ]);
    const ahead = addDays(today, BILL_AHEAD_DAYS);
    const rows: ComingRow[] = [
      ...costs,
      ...freight,
      ...lenders,
      ...bills.data
        .filter((b) => b.nextDueOn <= ahead)
        .map((b) => ({
          kind: 'BILL' as const,
          id: b.id,
          name: b.name,
          amount: b.amount,
          currency: b.currency,
          dueOn: b.nextDueOn,
          late: b.late,
          due: b.due,
          every: b.every,
          category: b.category,
        })),
    ];
    const rates = await ratesToday(
      this.prisma,
      rows.map((r) => r.currency),
    );
    const accounts = [...balances.values()].reduce((s, b) => s.add(b), D(0));
    return {
      data: {
        rows: sortComing(rows).map((r) => {
          const rate = rates.get(r.currency);
          return {
            ...r,
            amountEgp: rate
              ? D(r.amount).mul(rate).toDecimalPlaces(2, 4).toFixed(2)
              : null,
          };
        }),
        ...sumComing(rows, rates, accounts, downPayments),
      },
    };
  }

  /** Each handover's freight still to pay, and the trip to Egypt nobody has priced yet. */
  private async freight(): Promise<ComingRow[]> {
    const open = await loadShipments(this.prisma, {
      status: { notIn: [...CLOSED_CYCLE_STATUSES] as never[] },
      kind: 'MAIN',
    });
    const out: ComingRow[] = [];
    const last = await this.lastFreightAPiece();
    for (const { cycle, position } of open) {
      const at = { id: cycle.id, code: cycle.code };
      let priced = 0;
      for (const leg of cycle.shippingLegs) {
        const s = legHandovers(cycle, position, leg.id);
        if (!s) continue;
        priced += s.covered;
        for (const h of s.handovers) {
          if (!D(h.freightToPay).gt(0)) continue;
          out.push({
            kind: 'HANDOVER',
            id: h.id,
            number: h.number,
            cycle: at,
            amount: h.freightToPay,
            currency: h.freightCurrency,
          });
        }
      }
      // The leg into Egypt costed as one, not by handovers: its own cost is entered and owed above.
      const route = expectedLegs(cycle.originType).length;
      const into = cycle.shippingLegs.find((l) => l.sequence >= route);
      if (!last || (into && !into.usesHandovers)) continue;
      const bought = cycle.purchaseOrders
        .filter((o) => o.status !== 'CANCELLED')
        .flatMap((o) => o.items)
        .reduce((s, i) => s + Number(i.orderedQty), 0);
      const lost = cycle.shippingLegs
        .filter((l) => l !== into)
        .flatMap((l) => l.losses)
        .reduce((s, l) => s + Number(l.qty), 0);
      const pieces = Math.round((bought - lost - priced) * 1000) / 1000;
      if (pieces <= 0) continue;
      out.push({
        kind: 'ONWARD_FREIGHT',
        id: cycle.id,
        cycle: at,
        pieces,
        amount: last.aPiece.mul(pieces).toFixed(2),
        currency: last.currency,
        estimate: true,
      });
    }
    return out;
  }

  /** The newest handover with a count: what a piece cost to bring to Egypt last time. Null before the first. */
  private async lastFreightAPiece() {
    const h = await this.prisma.shipmentDeparture.findFirst({
      where: {
        handover: true,
        pieces: { gt: 0 },
        freightAmount: { gt: 0 },
      },
      orderBy: [{ departedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: { freightAmount: true, freightCurrency: true, pieces: true },
    });
    if (!h?.freightAmount || !h.pieces) return null;
    return {
      aPiece: D(h.freightAmount).div(h.pieces),
      currency: h.freightCurrency ?? 'EGP',
    };
  }

  /** What each friend's payment is still owed, by its plan's next unpaid day when it has one (§18). */
  private async lenders(today: string): Promise<ComingRow[]> {
    const rows = await this.prisma.lenderFinancing.findMany({
      where: STANDING_FINANCING,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        amount: true,
        currency: true,
        lender: { select: { id: true, name: true } },
        cycle: { select: { id: true, code: true } },
        repayments: {
          where: STANDING_REPAYMENT,
          select: { paidOn: true, cleared: true },
        },
        plans: {
          where: { status: 'ACTIVE' },
          include: { instalments: { orderBy: { sequence: 'asc' } } },
        },
      },
    });
    return rows.flatMap((f): ComingRow[] => {
      const owed = owedOn(f.amount, f.repayments);
      if (owed.lte(0)) return [];
      const next = f.plans
        .flatMap((p) => {
          const agreed = dayOf(p.agreedOn);
          const paid = f.repayments
            .filter((r) => dayOf(r.paidOn) >= agreed)
            .reduce((s, r) => s.add(r.cleared), D(0));
          return evaluateSchedule(p.instalments, paid, today).lines;
        })
        .filter((l) => D(l.outstanding).gt(0))
        .map((l) => dayOf(l.instalment.dueOn))
        .sort()[0];
      return [
        {
          kind: 'LENDER',
          id: f.id,
          name: f.lender.name,
          lenderId: f.lender.id,
          cycle: f.cycle,
          amount: owed.toFixed(2),
          currency: f.currency,
          ...(next ? { dueOn: next, late: next < today } : {}),
        },
      ];
    });
  }
}
