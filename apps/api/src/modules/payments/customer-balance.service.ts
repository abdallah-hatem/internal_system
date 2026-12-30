import { Inject, Injectable, Optional } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import { badRequest, notFound } from '../../common/api-error';
import { GIVEN_BACK_TYPE } from '../../common/cash-from-sales';
import { owedBy } from '../../common/customer-balance';
import {
  BALANCE_CURRENCY,
  creditOf,
  LEFT_SELECT,
  leftOf,
} from '../../common/customer-credit';
import {
  assertNotFuture,
  businessDay,
  businessToday,
} from '../../common/dates';
import {
  giveBackNews,
  tellOtherPartners,
  type PartnerNotifier,
} from '../../common/partner-news';
import { samplesValueAt } from '../../common/samples-out';
import { isUuid } from '../../common/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { GiveBackDto } from './dto/payment.dto';
import { isUniqueClash, PaymentsService } from './payments.service';

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const sum = (rows: readonly { amount: Prisma.Decimal.Value }[]) =>
  rows.reduce((s, r) => s.add(r.amount), D(0));

/**
 * The money a customer has with us (BUSINESS_LOGIC §7c, owner 2026-12-30):
 * seeing it, paying what he owes from it, and giving it back.
 *
 * Money coming in is a payment (`PaymentsService.create` with `keepExtra`);
 * there is no second way to receive it.
 */
@Injectable()
export class CustomerBalanceService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private payments: PaymentsService,
    @Optional()
    @Inject(NotificationsService)
    private notifications?: PartnerNotifier,
  ) {}

  private async customer(id: string) {
    const customer = isUuid(id)
      ? await this.prisma.customer.findUnique({
          where: { id },
          select: { id: true, displayName: true },
        })
      : null;
    if (!customer) throw notFound('customer');
    return customer;
  }

  /** What is with us, where it came from, and what he holds with no price yet. */
  async view(customerId: string) {
    const customer = await this.customer(customerId);
    const payments = await this.prisma.payment.findMany({
      where: {
        customerId: customer.id,
        status: 'RECORDED',
        currency: BALANCE_CURRENCY,
      },
      orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      include: {
        allocations: {
          orderBy: { createdAt: 'asc' },
          include: { saleOrder: { select: { orderNo: true } } },
        },
        giveBackParts: LEFT_SELECT.giveBackParts,
      },
    });
    const givenBack = await this.prisma.balanceGiveBack.findMany({
      where: { customerId: customer.id },
      orderBy: [{ givenOn: 'desc' }, { createdAt: 'desc' }],
    });
    const samples = await samplesValueAt(this.prisma, customer.id);
    const downPayments = payments
      .map((p) => {
        const orders = p.allocations.filter((a) => a.appliedOn);
        return {
          paymentId: p.id,
          receivedOn: dayOf(p.receivedOn),
          amount: D(p.amount).toFixed(2),
          method: p.method,
          note: p.note,
          used: sum(p.allocations).toFixed(2),
          givenBack: sum(p.giveBackParts).toFixed(2),
          left: leftOf(p).toFixed(2),
          kept: orders.length > 0 || p.giveBackParts.length > 0,
          orders: p.allocations.map((a) => ({
            id: a.saleOrderId,
            orderNo: a.saleOrder.orderNo,
            amount: D(a.amount).toFixed(2),
          })),
        };
      })
      // Only money that waited with us; a payment put straight on what he owed
      // was never his balance.
      .filter((p) => p.kept || Number(p.left) > 0)
      .map(({ kept: _kept, ...p }) => p);
    return {
      data: {
        balance: await creditOf(this.prisma, customer.id),
        owes: await owedBy(this.prisma, customer.id),
        samples: {
          units: Number(samples.units),
          costEgp: samples.value.toFixed(2),
        },
        downPayments,
        givenBack: givenBack.map((g) => ({
          id: g.id,
          givenOn: dayOf(g.givenOn),
          amount: D(g.amount).toFixed(2),
          method: g.method,
          note: g.note,
          status: g.status,
        })),
      },
    };
  }

  /** Pay what he owes from his balance: this order, or all of it oldest first. */
  async use(customerId: string, orderId: string | undefined, actorId: string) {
    const customer = await this.customer(customerId);
    if (orderId) {
      const order = await this.prisma.saleOrder.findFirst({
        where: { id: orderId, customerId: customer.id },
        select: { orderNo: true, outstanding: true },
      });
      // Another customer's order is not one of his to pay.
      if (!order) throw notFound('saleOrder');
      if (!D(order.outstanding).gt(0)) {
        throw badRequest(
          'ORDER_OWES_NOTHING',
          `Order ${order.orderNo} owes nothing, so nothing can be paid on it.`,
          { order: order.orderNo },
        );
      }
    } else if (Number(await owedBy(this.prisma, customer.id)) <= 0) {
      throw badRequest(
        'CUSTOMER_OWES_NOTHING',
        `${customer.displayName} does not owe anything, so there is nothing to pay.`,
        { customer: customer.displayName },
      );
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      const done = await this.payments.useBalanceWithin(tx, {
        customerId: customer.id,
        orderId,
        day: businessToday(),
      });
      if (!done.used.gt(0)) throw this.empty(customer);
      return done;
    });
    await this.payments.logAllocated(outcome.allocated, actorId);
    const orders = new Map<
      string,
      { id: string; orderNo: string; amount: Prisma.Decimal }
    >();
    for (const a of outcome.allocated) {
      const before = orders.get(a.orderId)?.amount ?? D(0);
      orders.set(a.orderId, {
        id: a.orderId,
        orderNo: a.orderNo,
        amount: before.add(a.amount),
      });
    }
    return {
      data: {
        used: outcome.used.toFixed(2),
        orders: [...orders.values()].map((o) => ({
          ...o,
          amount: o.amount.toFixed(2),
        })),
      },
    };
  }

  private empty(customer: { displayName: string }) {
    return badRequest(
      'BALANCE_EMPTY',
      `${customer.displayName} has no money with us.`,
      { customer: customer.displayName },
    );
  }

  /**
   * Hand money back to him: never more than his balance, never dated before
   * the money came in. It leaves the cash and Collected; no sale and no profit
   * is touched, because none was ever made from it.
   */
  async giveBack(
    customerId: string,
    dto: GiveBackDto,
    actorId: string,
    idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim() || undefined;
    const before = key ? await this.givenBefore(key) : null;
    if (before) return before;
    const customer = await this.customer(customerId);
    const amount = D(dto.amount);
    if (!amount.gt(0)) {
      throw badRequest('AMOUNT_NOT_POSITIVE', 'It must be more than zero.');
    }
    assertNotFuture(dto.givenOn, 'MONEY_GIVEN_BACK');
    const day = dto.givenOn ? businessDay(dto.givenOn) : businessToday();

    const write = async (tx: Prisma.TransactionClient) => {
      // Held, so two at once, or an order paid from it meanwhile, queue here.
      await tx.$queryRaw`SELECT id FROM payments WHERE customer_id = ${customer.id}::uuid AND status = 'RECORDED' ORDER BY id FOR UPDATE`;
      // The same request twice at once waited here for the first to finish:
      // it is answered with that one, not told there is nothing left.
      const same = key
        ? await tx.balanceGiveBack.findUnique({
            where: { idempotencyKey: key },
          })
        : null;
      if (same) return { made: same, again: true };
      const payments = await tx.payment.findMany({
        where: {
          customerId: customer.id,
          status: 'RECORDED',
          currency: BALANCE_CURRENCY,
        },
        orderBy: [{ receivedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        include: LEFT_SELECT,
      });
      const purse = payments
        .map((p) => ({
          id: p.id,
          receivedOn: dayOf(p.receivedOn),
          left: leftOf(p),
        }))
        .filter((p) => p.left.gt(0));
      const balance = purse.reduce((s, p) => s.add(p.left), D(0));
      if (!balance.gt(0)) throw this.empty(customer);
      if (amount.gt(balance)) {
        throw badRequest(
          'BALANCE_NOT_ENOUGH',
          `${customer.displayName} has ${balance.toFixed(2)} with us, so ${amount.toFixed(2)} cannot be given back.`,
          {
            customer: customer.displayName,
            balance: balance.toFixed(2),
            asked: amount.toFixed(2),
          },
        );
      }
      const had = purse.filter((p) => p.receivedOn <= day);
      const onDay = had.reduce((s, p) => s.add(p.left), D(0));
      if (amount.gt(onDay)) {
        throw badRequest(
          'GIVE_BACK_BEFORE_RECEIVED',
          `${customer.displayName} had ${onDay.toFixed(2)} with us on ${day}, so ${amount.toFixed(2)} cannot have been given back that day.`,
          {
            customer: customer.displayName,
            day,
            balance: onDay.toFixed(2),
          },
        );
      }
      const parts: { paymentId: string; amount: Prisma.Decimal }[] = [];
      let rest = amount;
      for (const p of had) {
        if (!rest.gt(0)) break;
        const part = Prisma.Decimal.min(rest, p.left);
        parts.push({ paymentId: p.id, amount: part });
        rest = rest.sub(part);
      }
      const made = await tx.balanceGiveBack.create({
        data: {
          customerId: customer.id,
          amount,
          currency: BALANCE_CURRENCY,
          givenOn: new Date(`${day}T00:00:00Z`),
          method: dto.method?.trim() || null,
          note: dto.note?.trim() || null,
          idempotencyKey: key,
          createdBy: actorId,
          parts: { create: parts },
        },
      });
      await tx.financialTransaction.create({
        data: {
          type: GIVEN_BACK_TYPE,
          category: 'refund',
          direction: 'OUTFLOW',
          amount,
          currency: BALANCE_CURRENCY,
          relatedType: 'BALANCE_GIVE_BACK',
          relatedId: made.id,
          occurredOn: made.givenOn,
          reason: `Balance given back to ${customer.displayName}`,
          createdBy: actorId,
        },
      });
      return { made, again: false };
    };
    let done: Awaited<ReturnType<typeof write>>;
    try {
      done = await this.prisma.$transaction(write);
    } catch (e) {
      const winner =
        key && isUniqueClash(e) ? await this.givenBefore(key) : null;
      if (winner) return winner;
      throw e;
    }
    const { made, again } = done;
    if (again) return { data: made };
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'BalanceGiveBack',
      entityId: made.id,
      afterJson: made,
    });
    await this.tell(made, customer.displayName, actorId);
    return { data: made };
  }

  private async givenBefore(idempotencyKey: string) {
    const made = await this.prisma.balanceGiveBack.findUnique({
      where: { idempotencyKey },
    });
    return made ? { data: made } : null;
  }

  /** It was entered by mistake: the money is his balance again. */
  async undoGiveBack(
    customerId: string,
    id: string,
    reason: string,
    actorId: string,
  ) {
    const customer = await this.customer(customerId);
    const why = reason?.trim();
    if (!why) {
      throw badRequest('REVERSAL_REASON_REQUIRED', 'Say why it is undone.');
    }
    const made = isUuid(id)
      ? await this.prisma.balanceGiveBack.findFirst({
          where: { id, customerId: customer.id },
        })
      : null;
    if (!made) throw notFound('giveBack');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.balanceGiveBack.updateMany({
        where: { id, status: 'RECORDED' },
        data: { status: 'REVERSED', undoneAt: new Date(), undoReason: why },
      });
      if (claimed.count === 0) {
        throw badRequest(
          'GIVE_BACK_ALREADY_UNDONE',
          'This has already been undone.',
        );
      }
      const original = await tx.financialTransaction.findFirstOrThrow({
        where: {
          relatedType: 'BALANCE_GIVE_BACK',
          relatedId: id,
          reversalOfId: null,
        },
      });
      await tx.financialTransaction.create({
        data: {
          type: original.type,
          category: original.category,
          direction: 'INFLOW',
          amount: original.amount,
          currency: original.currency,
          relatedType: original.relatedType,
          relatedId: id,
          reversalOfId: original.id,
          occurredOn: new Date(`${businessToday()}T00:00:00Z`),
          reason: why,
          createdBy: actorId,
        },
      });
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'REVERSE',
      entityType: 'BalanceGiveBack',
      entityId: id,
      afterJson: { reason: why },
    });
    await this.tell(made, customer.displayName, actorId, why);
    return { data: { success: true } };
  }

  private tell(
    g: {
      id: string;
      amount: Prisma.Decimal;
      method: string | null;
      customerId: string;
    },
    shop: string,
    actorId: string,
    undoneBecause?: string,
  ) {
    return tellOtherPartners(this.prisma, this.notifications, actorId, () =>
      Promise.resolve(giveBackNews({ ...g, shop, undoneBecause })),
    );
  }
}
