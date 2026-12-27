import { Inject, Injectable, Optional } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import {
  returnNews,
  tellOtherPartners,
  type PartnerNotifier,
} from '../../common/partner-news';
import { PrismaService } from '../../prisma/prisma.service';
import {
  lockReferenceSeries,
  nextReferenceNumber,
  pad,
} from '../../common/references';
import { AuditService } from '../audit/audit.service';
import {
  PaginationDto,
  pageSize,
  cursorPage,
} from '../../common/dto/pagination.dto';
import { Prisma, RefundMethod } from '@prisma/client';
import { CreateReturnDto } from './dto/return.dto';
import { heldUnitPrice } from '../../common/held-price';

import { badRequest, notFound } from '../../common/api-error';
import { lockBatches } from '../../common/batch-stock';
import { isUuid } from '../../common/uuid';
import { businessToday } from '../../common/dates';
const D = (v: unknown) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);
const money = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/**
 * A credit note bigger than what the order still owes: the surplus would be
 * money nobody holds (§5, owner 2026-11-06). The partner refunds in cash.
 */
function creditOverOwed(
  orderNo: string,
  refund: Prisma.Decimal,
  outstanding: Prisma.Decimal,
) {
  return badRequest(
    'RETURN_CREDIT_OVER_OWED',
    `${orderNo} still owes ${outstanding.toFixed(2)}, so a credit note cannot take ` +
      `${refund.toFixed(2)} off it. Refund it in cash.`,
    {
      order: orderNo,
      refund: refund.toFixed(2),
      outstanding: outstanding.toFixed(2),
    },
  );
}

/** A sale must have happened before any of it can come back. */
const RETURNABLE_ORDER_STATUSES = ['CONFIRMED', 'PARTIALLY_PAID', 'PAID'];

const RETURN_INCLUDE = {
  saleOrder: {
    select: {
      id: true,
      orderNo: true,
      currency: true,
      customer: { select: { displayName: true } },
    },
  },
  items: {
    include: {
      saleItem: {
        select: { id: true, product: { select: { name: true, sku: true } } },
      },
      inventoryBatch: {
        select: { id: true, cycleId: true, landedUnitCostEgp: true },
      },
    },
  },
} satisfies Prisma.SaleReturnInclude;

@Injectable()
export class ReturnsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    /** A return is told to the other partners (owner 2026-10-25). */
    @Optional()
    @Inject(NotificationsService)
    private notifications?: PartnerNotifier,
  ) {}

  async findAll(pagination: PaginationDto & { saleOrderId?: string }) {
    const { cursor, saleOrderId } = pagination;
    const limit = pageSize(pagination.limit);

    const items = await this.prisma.saleReturn.findMany({
      where: saleOrderId ? { saleOrderId } : {},
      ...cursorPage(cursor, limit),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: RETURN_INCLUDE,
    });

    const hasMore = items.length > limit;
    const data = hasMore ? items.slice(0, limit) : items;
    return {
      data,
      meta: {
        nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
        limit,
      },
    };
  }

  async findOne(id: string) {
    const found = await this.prisma.saleReturn.findUnique({
      where: { id },
      include: RETURN_INCLUDE,
    });
    if (!found) throw notFound('return');
    return { data: found };
  }

  /** What the return takes back and hands back, checked, and nothing written. Read under the sale's lock. */
  private async plan(db: Prisma.TransactionClient, dto: CreateReturnDto) {
    const order = await db.saleOrder.findUnique({
      where: { id: dto.saleOrderId },
      include: {
        customer: { select: { isWalkIn: true } },
        items: {
          include: {
            allocations: { include: { inventoryBatch: true } },
            returnItems: true,
            priceAdjustments: {
              select: { newUnitPrice: true, createdAt: true },
            },
            product: { select: { name: true } },
          },
        },
      },
    });
    if (!order) throw notFound('saleOrder');

    if (!RETURNABLE_ORDER_STATUSES.includes(order.status)) {
      throw badRequest(
        'ONLY_CONFIRMED_RETURNABLE',
        `Only a confirmed sale can be returned. ${order.orderNo} is ${order.status}.`,
        { order: order.orderNo, status: order.status },
      );
    }

    // Work out, per line, which batches the returned units come out of. Units
    // are taken back from the most recently allocated batch first: the last
    // units to leave are the ones the customer is handing back.
    type Restock = {
      saleItemId: string;
      batchId: string;
      qty: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      restock: boolean;
      lost: boolean;
    };
    const restocks: Restock[] = [];
    /** Units of a sale line this return already takes: one line may come back part good and part damaged. */
    const takenHere = (saleItemId: string, batchId?: string) =>
      restocks
        .filter(
          (r) =>
            r.saleItemId === saleItemId && (!batchId || r.batchId === batchId),
        )
        .reduce((s, r) => s.add(r.qty), D(0));
    let refundTotal = D(0);
    let cogsTotal = D(0);

    for (const line of dto.items) {
      const saleItem = order.items.find((i) => i.id === line.saleItemId);
      if (!saleItem) {
        throw badRequest(
          'SALE_ITEM_NOT_IN_ORDER',
          `Sale item ${line.saleItemId} is not part of order ${order.orderNo}`,
          { order: order.orderNo },
        );
      }

      const sold = D(saleItem.quantity);
      const alreadyReturned = saleItem.returnItems.reduce(
        (s, r) => s.add(D(r.qty)),
        takenHere(saleItem.id),
      );
      const wanted = D(line.qty);
      const returnable = sold.sub(alreadyReturned);

      if (wanted.gt(returnable)) {
        throw badRequest(
          'RETURN_EXCEEDS_RETURNABLE',
          `Cannot return ${wanted.toFixed(3)} of ${saleItem.product.name}: ` +
            `${sold.toFixed(3)} sold, ${alreadyReturned.toFixed(3)} already returned, ` +
            `${returnable.toFixed(3)} still returnable.`,
          {
            wanted: wanted.toFixed(3),
            product: saleItem.product.name,
            sold: sold.toFixed(3),
            returned: alreadyReturned.toFixed(3),
            returnable: returnable.toFixed(3),
          },
        );
      }

      // What the shop holds the units at: the line's price, so a line discount
      // is refunded in the same proportion it was given — or, once the price
      // was lowered, the lower price (§4, 2026-10-22; common/held-price.ts).
      const unitPrice = heldUnitPrice(saleItem);

      let outstanding = wanted;
      const allocations = [...saleItem.allocations].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : -1,
      );

      for (const alloc of allocations) {
        if (outstanding.lte(0)) break;

        const takenBack = saleItem.returnItems
          .filter((r) => r.inventoryBatchId === alloc.inventoryBatchId)
          .reduce(
            (s, r) => s.add(D(r.qty)),
            takenHere(saleItem.id, alloc.inventoryBatchId),
          );
        const availableFromBatch = D(alloc.qty).sub(takenBack);
        if (availableFromBatch.lte(0)) continue;

        const qty = Prisma.Decimal.min(outstanding, availableFromBatch);
        const unitCost = D(alloc.unitCostEgp);
        const lost = line.lost ?? false;
        const restock = !lost && (line.restock ?? true);

        restocks.push({
          saleItemId: saleItem.id,
          batchId: alloc.inventoryBatchId,
          qty,
          unitPrice,
          unitCost,
          restock,
          lost,
        });

        refundTotal = refundTotal.add(unitPrice.mul(qty));
        // Damaged or lost goods are refunded but not restocked, so their cost stays
        // spent — it becomes a write-off rather than returning to inventory.
        if (restock) cogsTotal = cogsTotal.add(unitCost.mul(qty));

        outstanding = outstanding.sub(qty);
      }

      if (outstanding.gt(0)) {
        throw badRequest(
          'RETURN_UNTRACEABLE',
          `Could not trace ${outstanding.toFixed(3)} of ${saleItem.product.name} ` +
            'back to the batches it was sold from.',
          { qty: outstanding.toFixed(3), product: saleItem.product.name },
        );
      }
    }

    const refundEgp = money(refundTotal);
    const cogsReversedEgp = money(cogsTotal);
    // A walk-in buyer is refunded in money (BUSINESS_LOGIC §4, 2026-10-11).
    // There is no account to hold a credit note: the walk-in record is shared
    // by every walk-in sale and owes nothing, so a credit on it would be money
    // nobody can ever use. Asking for one is refused, not quietly changed.
    if (
      order.customer.isWalkIn &&
      dto.refundMethod === RefundMethod.CREDIT_NOTE
    ) {
      throw badRequest(
        'WALK_IN_REFUND_IN_MONEY',
        `${order.orderNo} was a walk-in sale, so it is refunded in money, not as credit.`,
        { order: order.orderNo },
      );
    }
    // A credit note can only lower what is still owed (§5, owner 2026-11-06).
    // ORD-2026-00016 was paid in full, returned whole on the default credit
    // note, and the 2,000 vanished: the balance was already 0, so nothing was
    // lowered, no credit is kept anywhere, and no cash left the books while the
    // partner had handed it back. So a credit larger than the outstanding is
    // refused, and when no method is named the default is the one that fits.
    const creditFits = refundEgp.lte(D(order.outstanding));
    const refundMethod =
      dto.refundMethod ??
      (order.customer.isWalkIn || !creditFits
        ? RefundMethod.CASH
        : RefundMethod.CREDIT_NOTE);
    if (refundMethod === RefundMethod.CREDIT_NOTE && !creditFits) {
      throw creditOverOwed(order.orderNo, refundEgp, D(order.outstanding));
    }
    return { order, restocks, refundEgp, cogsReversedEgp, refundMethod };
  }

  /**
   * Take goods back from a customer.
   *
   * Nothing about the original sale is edited — the BRD requires history to
   * survive (9, 10), so a return is its own record and the sale keeps saying
   * what it always said. What changes is derived: the customer owes less, the
   * stock is back, and the cost of goods sold is put back so cycle profit
   * corrects itself.
   *
   * Units go back to the batch they came from, at the cost they left at. That
   * matters because the same product sits in several batches at different
   * landed costs (BRD 6): restocking into "the product" would quietly re-price
   * inventory and misstate the profit of whichever cycle owns the batch.
   */
  async create(dto: CreateReturnDto, actorId?: string) {
    const made = await this.prisma.$transaction((tx) =>
      this.createWithin(tx, dto, actorId),
    );
    await this.announce(made, actorId);
    return { data: made.created };
  }

  /** The goods' refund for this return, as `create` would write it. Nothing is written. */
  async quote(dto: CreateReturnDto) {
    return (await this.plan(this.prisma, dto)).refundEgp;
  }

  /**
   * What a return takes first, in the one order every return takes it: the
   * RET- series (two at once read the same highest number and took it twice,
   * build-log/history/2026-10.md), then the sale. A caller that reads what is
   * still out of a sale takes these before it reads.
   */
  async lock(tx: Prisma.TransactionClient, saleOrderId: string) {
    await lockReferenceSeries(tx, 'RET');
    if (isUuid(saleOrderId)) {
      await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${saleOrderId}::uuid FOR UPDATE`;
    }
  }

  /**
   * The return, inside a transaction the caller owns, so an order and its
   * return are written together or not at all (§24, 2026-12-27). `announce`
   * follows the commit.
   */
  async createWithin(
    tx: Prisma.TransactionClient,
    dto: CreateReturnDto,
    actorId?: string,
  ) {
    // Only then is what can come back worked out: read before the lock, two
    // returns of one unit at once were both let through, and a payment landing
    // in between was written over (2026-12-24).
    await this.lock(tx, dto.saleOrderId);
    const plan = await this.plan(tx, dto);
    const { order, restocks, refundEgp, cogsReversedEgp, refundMethod } = plan;
    // The batches the goods go back to, locked once in id order before any
    // is written (§3, 2026-11-29), so a return and a sale meeting on them
    // queue rather than deadlock.
    await lockBatches(
      tx,
      restocks.filter((r) => r.restock).map((r) => r.batchId),
    );
    const year = new Date().getFullYear();
    const last = await tx.saleReturn.findFirst({
      where: { reference: { startsWith: `RET-${year}` } },
      orderBy: { reference: 'desc' },
      select: { reference: true },
    });
    const saleReturn = await tx.saleReturn.create({
      data: {
        saleOrderId: order.id,
        reference: `RET-${year}-${pad(nextReferenceNumber(last?.reference, 5), 5)}`,
        // The day it is where the business is, not the UTC day (§7a).
        returnedOn: new Date(dto.returnedOn || businessToday()),
        reason: dto.reason,
        refundMethod,
        refundEgp,
        cogsReversedEgp,
        createdBy: actorId,
      },
    });

    for (const r of restocks) {
      await tx.saleReturnItem.create({
        data: {
          saleReturnId: saleReturn.id,
          saleItemId: r.saleItemId,
          inventoryBatchId: r.batchId,
          qty: r.qty,
          unitPrice: money(r.unitPrice),
          refundEgp: money(r.unitPrice.mul(r.qty)),
          unitCostEgp: r.unitCost,
          cogsReversedEgp: r.restock ? money(r.unitCost.mul(r.qty)) : D(0),
          restocked: r.restock,
          lost: r.lost,
        },
      });

      if (r.restock) {
        await tx.inventoryBatch.update({
          where: { id: r.batchId },
          data: {
            remainingQty: { increment: r.qty },
            saleableQty: { increment: r.qty },
          },
        });
      }

      await tx.inventoryMovement.create({
        data: {
          batchId: r.batchId,
          movementType: r.restock ? 'RETURN' : 'WRITE_OFF',
          qtyDelta: r.restock ? r.qty : D(0),
          // The movement carries no free-text reason column; the link to
          // the return, and the reason on it, is the reference pair.
          referenceType: 'SALE_RETURN',
          referenceId: saleReturn.id,
          createdBy: actorId,
        },
      });
    }

    // The customer owes less. A credit note reduces the outstanding balance;
    // cash actually leaves and is recorded as an outflow instead.
    const outstanding = D(order.outstanding);
    const newOutstanding =
      refundMethod === RefundMethod.CREDIT_NOTE
        ? outstanding.sub(refundEgp)
        : outstanding;

    const fullyReturned = await this.isFullyReturned(tx, order.id);

    await tx.saleOrder.update({
      where: { id: order.id },
      data: {
        outstanding: money(newOutstanding),
        status: fullyReturned
          ? 'RETURNED'
          : newOutstanding.lte(0) && order.status !== 'CONFIRMED'
            ? 'PAID'
            : order.status,
      },
    });

    // Revenue that is no longer earned, and the cost that comes back with it.
    await tx.financialTransaction.create({
      data: {
        type: 'SALE_RETURN',
        category: 'revenue',
        direction: 'OUTFLOW',
        amount: refundEgp,
        currency: order.currency,
        relatedType: 'SALE_RETURN',
        relatedId: saleReturn.id,
        reason: `Return ${saleReturn.reference} against ${order.orderNo}: ${dto.reason}`,
        createdBy: actorId,
      },
    });

    if (refundMethod === RefundMethod.CASH) {
      await tx.financialTransaction.create({
        data: {
          type: 'REFUND_PAID',
          category: 'refund',
          direction: 'OUTFLOW',
          amount: refundEgp,
          currency: order.currency,
          relatedType: 'SALE_RETURN',
          relatedId: saleReturn.id,
          reason: `Cash refunded for ${saleReturn.reference}`,
          createdBy: actorId,
        },
      });
    }

    return {
      ...plan,
      created: await tx.saleReturn.findUnique({
        where: { id: saleReturn.id },
        include: RETURN_INCLUDE,
      }),
    };
  }

  /** The audit row, and the news to the other partners. After the commit. */
  async announce(
    {
      created,
      order,
      refundEgp,
      cogsReversedEgp,
      refundMethod,
    }: Awaited<ReturnType<ReturnsService['createWithin']>>,
    actorId?: string,
  ) {
    const { reason } = created!;
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'SaleReturn',
      entityId: created!.id,
      afterJson: {
        reference: created!.reference,
        saleOrder: order.orderNo,
        refundEgp: refundEgp.toFixed(2),
        cogsReversedEgp: cogsReversedEgp.toFixed(2),
        refundMethod,
        reason,
      },
    });
    await tellOtherPartners(
      this.prisma,
      this.notifications,
      actorId,
      returnNews({
        id: created!.id,
        reference: created!.reference,
        refundEgp,
        refundMethod,
        reason,
        orderId: order.id,
        orderNo: order.orderNo,
        shop: created!.saleOrder.customer.displayName,
        items: created!.items.map((i) => ({
          product: i.saleItem.product.name,
          qty: i.qty,
        })),
      }),
    );
  }

  /**
   * True once every sold unit on the order has come back.
   *
   * Read inside the return's transaction, after its own lines were written,
   * so `returnItems` already holds this return. It used to add this return's
   * lines a second time: one of two units back read as two of two, the order
   * went RETURNED, and a RETURNED order owes nothing — so what the shop still
   * owed on the other unit dropped out of its balance (found 2026-10-11 by the
   * statement's invariant, 34 TC-INV-26 / TC-INV-29).
   */
  private async isFullyReturned(
    tx: Prisma.TransactionClient,
    saleOrderId: string,
  ) {
    const items = await tx.saleItem.findMany({
      where: { saleOrderId },
      include: { returnItems: true },
    });

    return items.every((item) => {
      const returned = item.returnItems.reduce((s, r) => s.add(D(r.qty)), D(0));
      return returned.gte(D(item.quantity));
    });
  }
}
