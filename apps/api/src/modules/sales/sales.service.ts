import {
  filtersOf,
  listRows,
  type ListQuery,
  pageOfIds,
  searchOf,
  shown,
  sortOf,
} from '../../common/list-query';
import { searchIds } from '../../common/repositories/list-search';
import {
  cancelNews,
  saleNews,
  tellOtherPartners,
} from '../../common/partner-news';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { nextReferenceNumber, pad } from '../../common/references';
import { AuditService } from '../audit/audit.service';
import { OrderStatus, Prisma } from '@prisma/client';
import { isUniqueViolation } from '../../prisma/unique-violation';

import { badRequest, conflict, notFound } from '../../common/api-error';
import { assertVerified } from '../../common/verified-customer';
import { availableQty } from '../../common/available-stock';
import {
  freeOnBatch,
  liveHeldByBatch,
  lockBatches,
  lockBatchesOf,
  takeFromBatch,
} from '../../common/batch-stock';
import {
  businessDay,
  businessToday,
  chosenDay,
  endOfBusinessDay,
  instantOfDay,
  instantRange,
} from '../../common/dates';
import { remainderDateRefusal } from '../../common/cycle-remainder';
import { assertUuid, isUuid } from '../../common/uuid';
import {
  orderValueNow,
  VALUE_NOW_ITEM_INCLUDE,
  withValueNow,
} from '../../common/order-value-now';
import { OWED_STATUSES } from '../../common/customer-balance';
import {
  buildStatement,
  loadStatementSource,
} from '../../common/customer-statement';
import {
  PAYMENT_METHODS,
  type PaymentMethod,
  WALK_IN_FILTER,
  walkInCustomer,
} from '../../common/walk-in';
import { PaymentsService, type Allocated } from '../payments/payments.service';
import {
  NotificationsService,
  notifyLowStock,
  type LowStockNotifier,
} from '../notifications/notifications.service';
import { crossedIntoLowStock, findLowStock } from '../../common/low-stock';
import { NO_BRANCH, resolveSaleBranch } from '../../common/customer-branches';
import {
  centsToDecimalString,
  saleOrderTotals,
} from '../../common/sale-totals';
import {
  centsText,
  type CostLayer,
  priceAgainstCost,
  unitFigure,
} from '../../common/below-cost';
import {
  addDays,
  daysAtShop,
  isSamplesStatus,
  nextSamplesReminderDay,
  planSampleLines,
  planSamplesConversion,
  planSamplesReturn,
  type SaleLineSource,
  type SampleDraw,
  SAMPLES_BOUGHT_STATUS,
  samplesRemindersDue,
  SAMPLES_OPEN_STATUS,
  SAMPLES_REMIND_AGAIN_DAYS,
} from '../../common/samples';
import { samplesAtShop } from '../../common/samples-out';

/** The client or a transaction — whichever the caller holds. */
type Db = Prisma.TransactionClient;

/**
 * How many times a sale is tried when another took its order number first.
 * Each loss means one more sale committed in between, so this is how many
 * sales may land at the same instant before the last of them is refused.
 */
const ORDER_NUMBER_ATTEMPTS = 10;

export interface CreateSaleOrderInput {
  /** Who is buying. Left out of a walk-in sale, which has no customer of its own. */
  customerId?: string;
  channel: string;
  currency: string;
  items: {
    productId: string;
    quantity: number;
    unitPrice: number;
    discount?: number;
    /**
     * Bought from samples this shop holds (BUSINESS_LOGIC §4, "Samples into
     * the current order", owner 2026-10-27): the open samples order the
     * units are at. On confirm they move into this line at the cost they left
     * at; more than the sample is drawn from the shelf, fewer leaves the rest
     * a sample. Must be this shop's, still open, and hold the product.
     */
    fromSamplesOrderId?: string | null;
  }[];
  /** Create and confirm in one transaction (BUSINESS_LOGIC §4, 2026-10-10). */
  confirm?: boolean;
  /**
   * A buyer who is not a shop (BUSINESS_LOGIC §4, 2026-10-11): created,
   * confirmed and paid in full in one step, on the shared walk-in record.
   */
  walkIn?: boolean;
  /**
   * Confirm & paid in one step (BUSINESS_LOGIC §4, owner 2026-10-27): create,
   * confirm and record a payment of the full total on this order, in one
   * transaction, or none of it. Implies `confirm`. A walk-in sale is paid
   * this way already, so on one it changes nothing.
   */
  paid?: boolean;
  /**
   * How the money came in: with `walkIn` or `paid`, cash when unsaid. Refused
   * on any other sale, where it would be silently ignored.
   */
  payment?: { method?: string };
  /**
   * The Cairo day the sale was made, YYYY-MM-DD (BUSINESS_LOGIC §4,
   * 2026-10-16). Today when left out; never a day that has not arrived. A
   * sale dated in the past draws only stock received on or before that day.
   */
  orderedOn?: string;
  /**
   * Leave the lines at the shop as samples, with no charge yet (BUSINESS_LOGIC
   * §4, "Samples at shops", owner 2026-10-18). The units leave the shelf; no
   * sale, nothing owed, until the shop decides. Prices are optional — a price
   * given is only noted, for the decision to start from.
   */
  samples?: boolean;
  /**
   * The customer's branch it is sold to (BUSINESS_LOGIC §7, owner 2026-10-25).
   * Left out, the customer's default branch; with no default, the owner.
   * Must be this customer's own, open branch.
   */
  branchId?: string | null;
  /**
   * Pay it from the money he already has with us (§7c, owner 2026-12-30), as
   * far as that goes; he owes the rest. Only for a sale confirmed now.
   */
  payFromBalance?: boolean;
}

/**
 * "They're buying" (§4, samples at shops; owner 2026-10-18 round 2): the New
 * Order popup's lines, as a new sale sends them. The customer is the shop the
 * samples were left with (sent or not); the channel and currency default to
 * the samples order's; the day defaults to today.
 */
export interface SamplesConversionInput {
  customerId?: string | null;
  channel?: string;
  currency?: string;
  orderedOn?: string;
  items: CreateSaleOrderInput['items'];
  /**
   * The products whose units the shop is not buying but keeps on trial (§4,
   * owner 2026-10-27: "Keep as sample", the popup's default for a removed or
   * lowered line). Their units not on the sale stay at the shop on this
   * samples order; every other unit not on the sale goes back to the shelf,
   * as before. Left out, nothing stays.
   */
  keepAsSample?: string[];
  /** Pay the sale from the money he already has with us (§7c). */
  payFromBalance?: boolean;
}

/**
 * "Returned" (§4, samples at shops). Left out, or without `lines`, every unit
 * comes back. `lines` (owner 2026-10-28): the units that came back, per
 * product; the rest stay samples. `customerId` and `version` are what the
 * screen showed: another shop's order, or one changed since, is refused.
 */
export interface SamplesReturnInput {
  lines?: { productId: string; quantity: number | string }[];
  customerId?: string | null;
  version?: number;
}

/** What the price check is asked: the lines as they stand on a form. */
export interface PriceCheckInput {
  /** The sale's currency. Only EGP is compared — the cost is in pounds. */
  currency?: string;
  /** The sale's day: a past day is costed from the stock there was then. */
  orderedOn?: string;
  /**
   * Costing a shop's request for approval: its own holds count as free, since
   * approving releases them before the sale draws (§3, 2026-11-29).
   */
  orderRequestId?: string;
  items: {
    productId: string;
    quantity: number | string;
    unitPrice: number | string;
    discount?: number | string | null;
  }[];
}

/** One line of the answer. Figures are EGP decimal strings, null when not costed. */
export interface PriceCheckLine {
  /** 1-based, in the order sent. */
  line: number;
  productId: string;
  costed: boolean;
  reason?: 'NO_STOCK' | 'INCOMPLETE' | 'CURRENCY';
  belowCost: boolean;
  /** The warning's code, for the client to say in the reader's language. */
  code: 'BELOW_COST' | null;
  /** What each unit costs: the line's FIFO cost over its quantity. */
  unitCostEgp: string | null;
  /** What each unit is sold at after the line discount. */
  unitPriceEgp: string | null;
  costEgp: string | null;
  netEgp: string | null;
  lossEgp: string | null;
}

/** A form can hold a few dozen lines; this is a ceiling on the work, not a rule. */
const PRICE_CHECK_MAX_LINES = 200;

/**
 * The batches a sale of this product draws from, in the order it draws them:
 * verified, something left to sell, oldest received first, batch id breaking a
 * tie (BUSINESS_LOGIC §3). Confirming allocates from exactly this list and the
 * price check costs from it, so the warning can never name a cost the sale
 * would not record.
 */
export function fifoBatches(
  db: Pick<Prisma.TransactionClient, 'inventoryBatch'>,
  productId: string,
  /** Only batches received before this instant (a sale dated in the past). */
  receivedBefore?: Date,
) {
  return db.inventoryBatch.findMany({
    where: {
      productId,
      verificationStatus: 'VERIFIED',
      saleableQty: { gt: 0 },
      ...(receivedBefore ? { createdAt: { lt: receivedBefore } } : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

/**
 * The stock a sale on `day` may draw (BUSINESS_LOGIC §4, 2026-10-16): only
 * batches received on or before that day — a batch's `createdAt` is the
 * instant it was received (§3).
 *
 * Only a sale dated **before the day it was entered** (`enteredOn`, today for
 * a new one) is cut off. A sale entered for its own day draws the whole shelf,
 * exactly as before the day could be chosen — and so does a draft saved on
 * Monday for Monday and confirmed on Wednesday: it was never back-dated, and
 * confirming is when the goods leave (§3).
 */
export function receivedCutoff(
  day: string,
  enteredOn: string = businessToday(),
): Date | undefined {
  return day < enteredOn ? endOfBusinessDay(day) : undefined;
}

/** The stock a sale on `day` had was short: names the day and what there was. */
function notEnoughOnDay(
  product: string,
  day: string,
  available: Prisma.Decimal,
  wanted: Prisma.Decimal,
) {
  return badRequest(
    'NOT_ENOUGH_STOCK_ON_DATE',
    `Only ${available.toFixed(3)} of ${product} had been received by ${day}, ` +
      `so ${wanted.toFixed(3)} cannot have been sold that day.`,
    {
      product,
      day,
      available: available.toFixed(3),
      wanted: wanted.toFixed(3),
    },
  );
}

/** Not enough on the shelf for a sale: on its own day when back-dated, else now. */
function notEnoughStock(
  product: string,
  available: Prisma.Decimal,
  wanted: Prisma.Decimal,
  day: string,
  cutoff: Date | undefined,
) {
  if (cutoff) return notEnoughOnDay(product, day, available, wanted);
  return badRequest(
    'NOT_ENOUGH_STOCK',
    `Only ${available.toFixed(3)} of ${product} ` +
      `is in stock, so ${wanted.toFixed(3)} cannot be sold.`,
    {
      available: available.toFixed(3),
      product,
      wanted: wanted.toFixed(3),
    },
  );
}

/**
 * An order's lines as rows, and its subtotal. The figures come from
 * `saleOrderTotals`, the one formula the order form also shows while it is
 * being typed (`common/sale-totals.ts`). A new order and a sale completed
 * from samples (§4) both build their lines here.
 */
function saleLines(items: CreateSaleOrderInput['items']) {
  const totals = saleOrderTotals(items);
  const itemsData = items.map((item, i) => {
    const line = totals.lines[i];

    // A discount cannot exceed what the line is worth. Without this the line
    // went negative and took the order with it: a 100 line discounted by
    // 9,999 produced an order totalling -9,899 — a sale that owes money to
    // the customer, and one that would have been counted as revenue.
    if (line.discountCents > line.grossCents) {
      const discount = centsToDecimalString(line.discountCents);
      const gross = centsToDecimalString(line.grossCents);
      throw badRequest(
        'DISCOUNT_EXCEEDS_LINE',
        `Discount ${discount} is more than the line is worth (${gross}).`,
        { discount, gross },
      );
    }

    return {
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: centsToDecimalString(line.discountCents),
      lineTotal: centsToDecimalString(line.lineTotalCents),
      fromSamplesOrderId: item.fromSamplesOrderId ?? null,
    };
  });
  return { itemsData, subtotal: centsToDecimalString(totals.subtotalCents) };
}

const refuseShape = (field: string, message: string) =>
  badRequest('VALIDATION_FAILED', message, { fields: field });

/** Whether to pay from his balance: only ever a clear yes or no (§7c). */
function balanceAsked(body: { payFromBalance?: unknown } | undefined) {
  const asked = body?.payFromBalance;
  if (asked !== undefined && typeof asked !== 'boolean') {
    throw refuseShape(
      'payFromBalance',
      'payFromBalance must be true or false.',
    );
  }
  return asked === true;
}

/**
 * A confirmed order as it stands once his balance paid what it could: the row
 * was read before, so what it owes and its status are worked out from it.
 */
function afterBalance<
  T extends { outstanding: Prisma.Decimal.Value; status: string },
>(order: T, { used }: { used: Prisma.Decimal }) {
  const fromBalance = used.toFixed(2);
  if (!used.gt(0)) return { ...order, fromBalance };
  const outstanding = new Prisma.Decimal(order.outstanding).sub(used);
  return {
    ...order,
    outstanding,
    status: outstanding.gt(0) ? 'PARTIALLY_PAID' : 'PAID',
    fromBalance,
  };
}

/** What the money already with him paid of an order (§7c). */
const NOTHING_USED = {
  used: new Prisma.Decimal(0),
  allocated: [] as Allocated[],
};

/** A "Returned" body, its shape checked; amounts are checked against the order. */
function returnShape(body: SamplesReturnInput | undefined) {
  const version: unknown = body?.version;
  if (
    version !== undefined &&
    version !== null &&
    !(typeof version === 'number' && Number.isInteger(version))
  ) {
    throw refuseShape('version', 'version must be a whole number.');
  }
  const customerId: unknown = body?.customerId;
  if (
    customerId !== undefined &&
    customerId !== null &&
    typeof customerId !== 'string'
  ) {
    throw refuseShape('customerId', 'customerId must be a customer id.');
  }
  const raw: unknown = body?.lines;
  const asked = {
    version: typeof version === 'number' ? version : undefined,
    customerId: customerId || undefined,
  };
  if (raw === undefined || raw === null) return { ...asked, lines: undefined };
  if (!Array.isArray(raw)) {
    throw refuseShape('lines', 'lines must be the products that came back.');
  }
  if (raw.length === 0) {
    throw badRequest(
      'SAMPLES_RETURN_NOTHING',
      'Nothing is coming back. Give at least one product and how many of it came back.',
    );
  }
  const lines = (raw as unknown[]).map((line) => {
    const l = line as { productId?: unknown; quantity?: unknown } | null;
    if (typeof l?.productId !== 'string' || !isUuid(l.productId)) {
      throw refuseShape('lines.productId', 'Each line needs a product id.');
    }
    const q = l.quantity;
    const quantity =
      (typeof q === 'number' && Number.isFinite(q)) ||
      (typeof q === 'string' && /^-?\d+(\.\d+)?$/.test(q.trim()))
        ? new Prisma.Decimal(q.toString().trim())
        : null;
    if (!quantity) {
      throw refuseShape('lines.quantity', 'Each line needs a quantity.');
    }
    return { productId: l.productId, quantity };
  });
  return { ...asked, lines };
}

/**
 * A samples order as a screen reads it (§4, samples at shops): how many units
 * are out, the day they were left, how long ago, and the day the reminder is
 * due. Null for an order that never was samples. Worked out here, once, so the
 * list, the order and the assistant cannot disagree about the reminder day.
 */
export function samplesSummary(
  order: {
    status: string;
    samplesLeftAt?: Date | null;
    samplesDecidedAt?: Date | null;
    samplesRemindedAt?: Date | null;
    items?: { quantity: Prisma.Decimal.Value }[];
  },
  now = new Date(),
  /** The sales its units went into, when the caller read them (§4, owner 2026-10-27). */
  soldInto: { id: string; orderNo: string }[] = [],
) {
  if (!order.samplesLeftAt) return null;
  const open = order.status === SAMPLES_OPEN_STATUS;
  return {
    open,
    unitsOut: open
      ? (order.items ?? [])
          .reduce((s, i) => s.add(i.quantity), new Prisma.Decimal(0))
          .toString()
      : '0',
    leftOn: businessDay(order.samplesLeftAt),
    daysAtShop: daysAtShop(order.samplesLeftAt, now),
    reminderOn: nextSamplesReminderDay(
      order.samplesLeftAt,
      order.samplesRemindedAt,
    ),
    remindedAt: order.samplesRemindedAt ?? null,
    decidedAt: order.samplesDecidedAt ?? null,
    soldInto,
  };
}

/** The statuses the Sales list can be narrowed to — every one an order has. */
const ORDER_STATUSES = Object.values(OrderStatus);

/** The Sales list's orders; the first is the default. Each ends on `id`. */
const SALE_SORTS = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
  // Worked out per order (`byFigure`); this order breaks ties.
  largest: [{ createdAt: 'desc' }, { id: 'desc' }],
  owed: [{ createdAt: 'desc' }, { id: 'desc' }],
} satisfies Record<string, Prisma.SaleOrderOrderByWithRelationInput[]>;

/** The order is not samples at a shop, or no longer is. */
function notOpenSamples(order: {
  orderNo: string;
  status: string;
  samplesLeftAt: Date | null;
}) {
  // Began as samples and has since been decided: bought, returned or
  // written off. Saying "already decided" is the second visit's answer.
  if (isSamplesStatus(order.status) || order.samplesLeftAt) {
    return badRequest(
      'SAMPLES_ALREADY_DECIDED',
      `${order.orderNo} is no longer samples at the shop (${order.status}); what the shop decided is already recorded.`,
      { order: order.orderNo, status: order.status },
    );
  }
  return badRequest(
    'NOT_SAMPLES',
    `${order.orderNo} is not samples left at a shop.`,
    { order: order.orderNo },
  );
}

/** A sale from samples is to the shop they were left with (§4). */
function samplesOtherShop(orderNo: string, shop: string) {
  return badRequest(
    'SAMPLES_OTHER_SHOP',
    `The samples on ${orderNo} were left with ${shop}; the sale from them is to ${shop}.`,
    { order: orderNo, shop },
  );
}

/** A sale from samples cannot be dated before they were left (§4). */
function samplesSaleBeforeLeft(orderNo: string, leftOn: string, day: string) {
  return badRequest(
    'SAMPLES_SALE_BEFORE_LEFT',
    `The samples on ${orderNo} were left on ${leftOn}, so the sale cannot be dated ${day}.`,
    { order: orderNo, left: leftOn, day },
  );
}

/**
 * An open samples order's draws, oldest batch first within each product
 * across every line of it — the order FIFO drew them in, and the order the
 * units are taken in when the shop buys (§4).
 */
function sampleDrawsOf(order: {
  items: {
    productId: string;
    allocations: {
      inventoryBatchId: string;
      qty: Prisma.Decimal.Value;
      unitCostEgp: Prisma.Decimal.Value;
      inventoryBatch: { createdAt: Date };
    }[];
  }[];
}): SampleDraw[] {
  return order.items
    .flatMap((i) =>
      i.allocations.map((a) => ({
        productId: i.productId,
        batchId: a.inventoryBatchId,
        qty: a.qty,
        unitCostEgp: a.unitCostEgp,
        receivedAt: a.inventoryBatch.createdAt.getTime(),
      })),
    )
    .filter((d) => new Prisma.Decimal(d.qty).gt(0))
    .sort(
      (a, b) =>
        a.receivedAt - b.receivedAt || a.batchId.localeCompare(b.batchId),
    )
    .map(({ receivedAt: _receivedAt, ...d }) => d);
}

/**
 * How the money came in, from a body's `payment` — cash when unsaid, as the
 * Record payment dialog defaults to. One reading for the walk-in sale and
 * Confirm & paid (§4), so they cannot accept different methods.
 */
function paymentMethodOf(payment: unknown): PaymentMethod {
  if (
    payment !== undefined &&
    (payment === null || typeof payment !== 'object')
  ) {
    throw refuseShape('payment', 'payment must be { method }.');
  }
  const method =
    (payment as { method?: unknown } | undefined)?.method ?? 'CASH';
  if (!(PAYMENT_METHODS as readonly string[]).includes(method as string)) {
    throw refuseShape(
      'payment.method',
      `payment.method must be one of ${PAYMENT_METHODS.join(', ')}.`,
    );
  }
  return method as PaymentMethod;
}

/** What an audit row is written from. */
type AuditEntry = Parameters<AuditService['log']>[0];

@Injectable()
export class SalesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private payments: PaymentsService,
    /**
     * A sale that takes a product into low stock says so (BUSINESS_LOGIC §3,
     * 2026-10-11), through `notifyLowStock`, after the commit.
     */
    @Inject(NotificationsService) private notifications: LowStockNotifier,
  ) {}

  /**
   * The Sales list (server-side lists, owner 2026-10-25): filtered, searched,
   * counted and paged here, never in the browser (`common/list-query.ts`).
   *
   *   customerId  one shop's orders; `walk-in` for the walk-in buyer's
   *   status      one of the order statuses
   *   branchId    with a customerId: one of its branches' orders, or `none`
   *               for those on the owner (§7)
   *   from / to   calendar days, YYYY-MM-DD, both included, on the day ordered
   *   search      the order number or the buyer's name, Arabic-forgiving
   */
  async findAll(
    query: ListQuery & {
      customerId?: string;
      branchId?: string;
      status?: string;
      channel?: string;
      from?: string;
      to?: string;
    },
  ) {
    const { customerId, channel, from, to } = query;
    const statuses = filtersOf(query.status, 'status', ORDER_STATUSES);
    const search = searchOf(query);
    const { key: sort, orderBy } = sortOf(query, SALE_SORTS);
    const ordered = instantRange(from, to);
    const buyer =
      customerId !== undefined && customerId !== ''
        ? await this.buyerFilter(customerId)
        : undefined;
    const branch = await this.branchFilter(buyer, customerId, query.branchId);
    const where: Prisma.SaleOrderWhereInput = {
      ...(buyer !== undefined ? { customerId: buyer } : {}),
      ...(branch !== undefined ? { branchId: branch } : {}),
      ...(statuses ? { status: { in: statuses } } : {}),
      ...(channel ? { channel } : {}),
      ...(ordered ? { orderedAt: ordered } : {}),
      ...(search
        ? {
            id: {
              in: await searchIds(
                this.prisma,
                `sale_orders t JOIN customers c ON c.id = t.customer_id`,
                // orderNo has no @map: its column is "orderNo".
                [`t."orderNo"`, `c.display_name`],
                search,
              ),
            },
          }
        : {}),
    };

    const find = (args: {
      where: Prisma.SaleOrderWhereInput;
      skip?: number;
      take?: number;
      cursor?: { id: string };
    }) =>
      this.prisma.saleOrder.findMany({
        orderBy,
        include: {
          customer: true,
          // The branch it was sold to (§7, 2026-10-25), named on each row.
          branch: { select: { id: true, name: true } },
          // What each order is worth now (§4, 2026-10-22) comes with the page:
          // Prisma loads the returns and the cuts once for every row on it.
          items: { include: { product: true, ...VALUE_NOW_ITEM_INCLUDE } },
        },
        ...args,
      });
    const { rows, meta } =
      sort === 'largest' || sort === 'owed'
        ? await this.byFigure(sort, where, orderBy, query, find)
        : await listRows(query, {
            rows: (window) => find({ where, ...window }),
            count: () => this.prisma.saleOrder.count({ where }),
          });

    const now = new Date();
    const data = rows.map((o) => ({
      ...withValueNow(o),
      samples: samplesSummary(o, now),
    }));
    return { data, meta };
  }

  /**
   * A page of orders by a figure worked out per order (owner 2026-12-24): the
   * largest by what it is worth now — what its card shows, after returns and
   * price cuts, not what it first came to — or whoever owes the most. A draft
   * and a cancelled order owe nothing (§4), whatever their row still says.
   */
  private async byFigure<R extends { id: string }>(
    sort: 'largest' | 'owed',
    where: Prisma.SaleOrderWhereInput,
    orderBy: Prisma.SaleOrderOrderByWithRelationInput[],
    query: ListQuery,
    find: (args: { where: Prisma.SaleOrderWhereInput }) => Promise<R[]>,
  ) {
    const figures =
      sort === 'owed'
        ? (
            await this.prisma.saleOrder.findMany({
              where,
              orderBy,
              select: { id: true, status: true, outstanding: true },
            })
          ).map((o) => ({
            id: o.id,
            figure: (OWED_STATUSES as readonly string[]).includes(o.status)
              ? Number(o.outstanding)
              : 0,
          }))
        : (
            await this.prisma.saleOrder.findMany({
              where,
              orderBy,
              select: {
                id: true,
                total: true,
                items: {
                  select: {
                    quantity: true,
                    lineTotal: true,
                    ...VALUE_NOW_ITEM_INCLUDE,
                  },
                },
              },
            })
          ).map((o) => ({ id: o.id, figure: Number(orderValueNow(o)) }));
    const { pageIds, meta } = pageOfIds(
      figures.sort((a, b) => b.figure - a.figure).map((o) => o.id),
      query,
    );
    const byId = new Map(
      (await find({ where: { id: { in: pageIds } } })).map((r) => [r.id, r]),
    );
    return { rows: pageIds.map((id) => byId.get(id)!), meta };
  }

  /**
   * The customer a Sales list is narrowed to: a customer's id, or `walk-in`
   * for the one walk-in record (§4). An id that cannot be one, or a customer
   * that does not exist, is refused rather than answered with an empty list
   * that looks like "no orders".
   */
  private async buyerFilter(customerId: string): Promise<string> {
    if (customerId === WALK_IN_FILTER) {
      const walkIn = await this.prisma.customer.findFirst({
        where: { isWalkIn: true },
        select: { id: true },
      });
      // No walk-in sale has been made yet: a filter that matches nothing.
      return walkIn?.id ?? '00000000-0000-0000-0000-000000000000';
    }
    assertUuid(customerId, 'customerId');
    const found = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!found) throw notFound('customer');
    return customerId;
  }

  /**
   * The branch a Sales list is narrowed to (§7, owner 2026-10-25): one branch
   * of the customer the list is already narrowed to, or `none` for that
   * customer's orders on the owner. Only beside a shop's `customerId` — a
   * branch alone, or with the walk-in buyer, is refused — and another
   * customer's branch is refused as the sale itself refuses it, rather than
   * answered with an empty list that reads as "no orders". An archived
   * branch still lists: its orders are still its.
   */
  private async branchFilter(
    buyer: string | undefined,
    customerId: string | undefined,
    branchId: unknown,
  ): Promise<string | null | undefined> {
    if (branchId === undefined || branchId === null || branchId === '') {
      return undefined;
    }
    if (buyer === undefined || customerId === WALK_IN_FILTER) {
      throw badRequest(
        'LIST_FILTER_INVALID',
        `branchId narrows one customer's orders; name the customer too (got "${shown(branchId)}").`,
        { field: 'branchId', value: shown(branchId) },
      );
    }
    if (branchId === NO_BRANCH) return null;
    if (!isUuid(branchId)) throw notFound('customerBranch');
    const found = await this.prisma.customerBranch.findUnique({
      where: { id: branchId },
      select: { customerId: true, name: true },
    });
    if (!found) throw notFound('customerBranch');
    if (found.customerId !== buyer) {
      throw badRequest(
        'BRANCH_NOT_THIS_CUSTOMER',
        `The branch ${found.name} belongs to another customer.`,
        { branch: found.name },
      );
    }
    return branchId;
  }

  async findById(id: string) {
    const order = await this.prisma.saleOrder.findUnique({
      where: { id },
      include: {
        customer: true,
        branch: { select: { id: true, name: true, archivedAt: true } },
        items: {
          include: {
            product: true,
            // The batch named as a person knows it: its cycle and the day it
            // was checked in, as the product page does — not its id.
            allocations: {
              include: {
                inventoryBatch: {
                  include: { cycle: { select: { code: true } } },
                },
              },
            },
            // The line's "from sample ORD-…" tag (§4, owner 2026-10-27).
            fromSamplesOrder: { select: { id: true, orderNo: true } },
            ...VALUE_NOW_ITEM_INCLUDE,
          },
        },
        paymentAllocations: { include: { payment: true } },
        paymentPlan: { select: { id: true, reference: true, status: true } },
      },
    });
    if (!order) throw notFound('saleOrder');
    // The sales that bought units of a samples order (§4, owner 2026-10-27):
    // a draft has taken nothing yet, a cancelled sale never happened.
    const soldInto = order.samplesLeftAt
      ? await this.prisma.saleOrder.findMany({
          where: {
            items: { some: { fromSamplesOrderId: order.id } },
            status: { notIn: ['DRAFT', 'CANCELLED'] },
          },
          select: { id: true, orderNo: true },
          orderBy: { orderNo: 'asc' },
        })
      : [];
    // Whether the sale has its instalment plan (§7, 2026-10-16), so the
    // popup's Contract button opens the contract instead of a new plan. A
    // cancelled plan has let go of the sale.
    // What a cancel would leave with the shop (§4, owner 2026-12-30), so the
    // cancel window can say it before anything happens.
    const isSale =
      order.status === 'CONFIRMED' ||
      order.status === 'PARTIALLY_PAID' ||
      order.status === 'PAID';
    const heldUnitsBefore = isSale
      ? (await this.heldBeforeSale(this.prisma, order)).reduce(
          (s, h) => s.add(h.qty),
          new Prisma.Decimal(0),
        )
      : new Prisma.Decimal(0);
    const { paymentPlan, ...rest } = order;
    const contractPlan =
      paymentPlan && paymentPlan.status !== 'CANCELLED' ? paymentPlan : null;
    return {
      data: {
        ...withValueNow(rest),
        contractPlan,
        heldBeforeSale: heldUnitsBefore.toString(),
        samples: samplesSummary(order, new Date(), soldInto),
      },
    };
  }

  /**
   * What a shop holds as samples (§4, owner 2026-10-25): New Order's hint
   * when the shop is picked, and the assistant's record_sale preview. Its
   * open samples orders, oldest first, each product with its units. A hint
   * only — nothing here refuses a sale.
   */
  async samplesAtShop(customerId: string | undefined) {
    if (!customerId) {
      throw badRequest('CUSTOMER_REQUIRED', 'customerId is required');
    }
    if (!isUuid(customerId)) throw notFound('customer');
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) throw notFound('customer');
    const orders = await samplesAtShop(this.prisma, customerId);
    return {
      data: orders.map(({ leftAt, ...o }) => ({
        ...o,
        leftOn: leftAt ? businessDay(leftAt) : null,
      })),
    };
  }

  /**
   * A confirmed sale as an invoice / delivery note (BUSINESS_LOGIC §4,
   * 2026-10-11): the shop, the order, its lines and totals, what has been
   * paid on it and what it still owes, and — for a shop with an account — the
   * balance before this sale and after it, from the shop's own statement so
   * the two documents cannot disagree.
   *
   * A draft is not a sale yet and a cancelled order never happened (§4):
   * neither has an invoice.
   */
  async invoice(id: string) {
    if (!isUuid(id)) throw notFound('saleOrder');
    const order = await this.prisma.saleOrder.findUnique({
      where: { id },
      include: {
        customer: {
          select: { id: true, displayName: true, phone: true, isWalkIn: true },
        },
        // The delivery line under the owner's header (§7, 2026-10-25).
        branch: { select: { name: true, address: true, phone: true } },
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            product: { select: { name: true, nameAr: true, sku: true } },
          },
        },
        paymentAllocations: {
          select: { amount: true, payment: { select: { status: true } } },
        },
        priceAdjustments: { select: { amountEgp: true } },
      },
    });
    if (!order) throw notFound('saleOrder');
    if (order.status === 'DRAFT') {
      throw badRequest(
        'INVOICE_DRAFT',
        `Order ${order.orderNo} is a draft, so it has no invoice yet.`,
        { order: order.orderNo },
      );
    }
    if (order.status === 'CANCELLED') {
      throw badRequest(
        'INVOICE_CANCELLED',
        `Order ${order.orderNo} was cancelled, so it has no invoice.`,
        { order: order.orderNo },
      );
    }
    // Samples are not a sale: nothing was charged, so there is nothing to
    // invoice until the shop buys (§4, samples at shops).
    if (isSamplesStatus(order.status)) {
      throw badRequest(
        'INVOICE_SAMPLES',
        `Order ${order.orderNo} is samples left at a shop, not a sale, so it has no invoice.`,
        { order: order.orderNo },
      );
    }

    // Money still standing on the order; a reversed payment no longer pays it.
    const paid = order.paymentAllocations
      .filter((a) => a.payment.status !== 'REVERSED')
      .reduce((s, a) => s.add(a.amount), new Prisma.Decimal(0));
    const priceLowered = order.priceAdjustments.reduce(
      (s, a) => s.add(a.amountEgp),
      new Prisma.Decimal(0),
    );
    // What it owes counts only while the order is owed at all (§7a): a
    // returned order owes nothing, whatever its stored figure.
    const owes = (OWED_STATUSES as readonly string[]).includes(order.status)
      ? new Prisma.Decimal(order.outstanding)
      : new Prisma.Decimal(0);

    let account: {
      balanceBefore: string;
      balanceAfter: string;
      balanceNow: string;
    } | null = null;
    if (!order.customer.isWalkIn) {
      const statement = buildStatement(
        {
          id: order.customer.id,
          displayName: order.customer.displayName,
          phone: order.customer.phone,
        },
        await loadStatementSource(this.prisma, order.customerId),
      );
      const row = statement.rows.find(
        (r) => r.kind === 'SALE' && r.orderId === order.id,
      );
      if (row) {
        account = {
          balanceBefore: new Prisma.Decimal(row.balance)
            .sub(row.effect)
            .toFixed(2),
          balanceAfter: row.balance,
          balanceNow: statement.closingBalance,
        };
      }
    }

    const subtotal = order.items.reduce(
      (s, it) => s.add(new Prisma.Decimal(it.unitPrice).mul(it.quantity)),
      new Prisma.Decimal(0),
    );
    const discount = order.items.reduce(
      (s, it) => s.add(it.discount),
      new Prisma.Decimal(0),
    );

    return {
      data: {
        id: order.id,
        orderNo: order.orderNo,
        status: order.status,
        channel: order.channel,
        currency: order.currency,
        date: businessDay(order.orderedAt),
        customer: {
          id: order.customer.id,
          displayName: order.customer.displayName,
          phone: order.customer.phone,
          isWalkIn: order.customer.isWalkIn,
        },
        // Billed to the owner, delivered to the branch (owner, 2026-10-25).
        branch: order.branch,
        lines: order.items.map((it) => ({
          id: it.id,
          productId: it.productId,
          product: it.product.name,
          // The Arabic, when there is one; the page picks (§3, 2026-10-14).
          productAr: it.product.nameAr,
          sku: it.product.sku,
          quantity: new Prisma.Decimal(it.quantity).toString(),
          unitPrice: new Prisma.Decimal(it.unitPrice).toFixed(2),
          discount: new Prisma.Decimal(it.discount).toFixed(2),
          lineTotal: new Prisma.Decimal(it.lineTotal).toFixed(2),
        })),
        subtotal: subtotal.toFixed(2),
        discount: discount.toFixed(2),
        total: new Prisma.Decimal(order.total).toFixed(2),
        paid: paid.toFixed(2),
        // Prices lowered after the sale (§4, 2026-10-22), its own line.
        priceLowered: priceLowered.toFixed(2),
        // What returns took off what this order owes — a credit note lowers
        // it (§5) — so total, paid, lowered, credited and owed add up on
        // paper. A returned order owes nothing and says so instead.
        credited:
          order.status === 'RETURNED'
            ? '0.00'
            : Prisma.Decimal.max(
                new Prisma.Decimal(order.total)
                  .sub(paid)
                  .sub(priceLowered)
                  .sub(owes),
                0,
              ).toFixed(2),
        returned: order.status === 'RETURNED',
        owes: owes.toFixed(2),
        account,
      },
    };
  }

  /**
   * Create an order — a draft, or with `confirm: true` a confirmed one.
   *
   * DECIDED 2026-10-10 (BUSINESS_LOGIC §4): created and confirmed in one step,
   * both or neither. The draft and the confirmation run in one transaction
   * through the same `confirmWithin` that `POST /:id/confirm` uses, so a
   * refusal from either (not enough stock, a discount larger than its line)
   * leaves nothing behind — no draft for someone to find later and wonder
   * about.
   *
   * `idempotencyKey` is the form's one key per opened dialog. A request
   * carrying a key this person already created an order with gets that order
   * back instead of a second one: a double-click on "Create & confirm", or a
   * retry after the network dropped, must not sell the goods twice.
   *
   * The key is stored on the order, unique per creator, the way a payment
   * stores its key (`PaymentsService.create`). It lived in a map in this
   * process, which does not hold with more than one instance: the retry lands on another
   * instance that never saw the first. Two requests that both read "not there
   * yet" are settled by the index — the loser's insert fails, its transaction
   * rolls back, and it answers with the winner's order.
   *
   * A refusal stores nothing, so fixing the lines and retrying from the same
   * dialog actually runs.
   */
  async create(
    data: CreateSaleOrderInput,
    actorId: string,
    idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim() || undefined;
    if (key) {
      const existing = await this.findByKey(actorId, key);
      if (existing) return existing;
    }
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.createOnce(data, actorId, key);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        if (key) {
          const existing = await this.findByKey(actorId, key);
          if (existing) return existing;
        }
        // Not this request's own retry, so it lost the race for the order
        // number: two sales read the same highest ORD- number before either
        // wrote, and `order_no`'s unique index refused the second. Its
        // transaction has rolled back, nothing of it is left, and running it
        // again reads the winner's number and takes the next one. Every check
        // runs again too — the winner may have sold the last of the stock.
        if (attempt >= ORDER_NUMBER_ATTEMPTS) throw e;
      }
    }
  }

  /** The order this person already created with this key, if any. */
  private async findByKey(actorId: string, idempotencyKey: string) {
    const order = await this.prisma.saleOrder.findUnique({
      where: {
        createdBy_idempotencyKey: { createdBy: actorId, idempotencyKey },
      },
      include: {
        items: true,
        customer: true,
        paymentAllocations: {
          where: { appliedOn: { not: null } },
          select: { amount: true },
        },
      },
    });
    if (!order) return null;
    const { paymentAllocations, ...rest } = order;
    const fromBalance = (paymentAllocations ?? []).reduce(
      (s, a) => s.add(a.amount),
      new Prisma.Decimal(0),
    );
    return { data: { ...rest, fromBalance: fromBalance.toFixed(2) } };
  }

  private async createOnce(
    data: CreateSaleOrderInput,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<{ data: unknown }> {
    if (data?.samples !== undefined && typeof data.samples !== 'boolean') {
      throw refuseShape('samples', 'samples must be true or false.');
    }
    if (data?.paid !== undefined && typeof data.paid !== 'boolean') {
      throw refuseShape('paid', 'paid must be true or false.');
    }
    const fromBalance = balanceAsked(data);
    if (
      fromBalance &&
      (data.samples === true ||
        data.walkIn === true ||
        (data.confirm !== true && data.paid !== true))
    ) {
      throw refuseShape(
        'payFromBalance',
        'Only a customer’s confirmed sale can be paid from their balance: not a draft, samples or a walk-in.',
      );
    }
    if (data?.samples === true) {
      if (data.paid === true) {
        throw refuseShape(
          'paid',
          'Samples are not charged, so they cannot be paid for.',
        );
      }
      // Samples go to a shop that can decide later; a walk-in buyer has no
      // account to come back to, and a samples order is never a draft.
      if (data.walkIn === true) {
        throw badRequest(
          'SAMPLES_NEED_SHOP',
          'Samples are left with a shop, so they need a customer — not a walk-in.',
        );
      }
      if (data.payment !== undefined) {
        throw refuseShape(
          'payment',
          'Samples are not charged, so no payment is taken.',
        );
      }
      if (data.confirm === false) {
        throw refuseShape(
          'confirm',
          'Samples leave the shelf when saved; they are never a draft.',
        );
      }
      return this.leaveSamples(data, actorId, idempotencyKey);
    }
    const walkIn = this.walkInRequest(data);
    if (walkIn) {
      return this.createWalkIn(data, walkIn.method, actorId, idempotencyKey);
    }

    if (data?.paid === true) {
      if (data.confirm === false) {
        throw refuseShape(
          'paid',
          'A draft owes nothing, so it cannot be paid; confirm it to pay it.',
        );
      }
      return this.createPaid(
        data,
        paymentMethodOf(data.payment),
        actorId,
        idempotencyKey,
        fromBalance,
      );
    }

    if (data?.confirm !== true) {
      const draft = await this.prepareDraft(
        this.prisma,
        data,
        actorId,
        idempotencyKey,
      );
      const order = await this.prisma.saleOrder.create({
        data: draft,
        include: { items: true, customer: true },
      });

      await this.audit.log({
        actorUserId: actorId,
        action: 'CREATE',
        entityType: 'SaleOrder',
        entityId: order.id,
        afterJson: order,
      });

      return { data: order };
    }

    const outcome = await this.prisma.$transaction(async (tx) => {
      const draft = await this.prepareDraft(tx, data, actorId, idempotencyKey);
      const order = await tx.saleOrder.create({
        data: draft,
        include: { items: true, customer: true },
      });
      const confirmed = await this.confirmWithin(
        tx,
        order.id,
        actorId,
        order.version,
      );
      const balance = fromBalance
        ? await this.payFromBalanceWithin(tx, order.id)
        : NOTHING_USED;
      return { order, confirmed, balance };
    });

    // After the commit, for the reason given in `confirmOrder`.
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'SaleOrder',
      entityId: outcome.order.id,
      afterJson: outcome.order,
    });
    await this.logConfirmed(outcome.confirmed);
    await this.logBalance(outcome.balance, actorId);
    await notifyLowStock(
      this.prisma,
      this.notifications,
      outcome.confirmed.lowStock,
    );
    await this.announceSale(outcome.order.id, actorId);

    return {
      data: {
        ...afterBalance(outcome.confirmed.data, outcome.balance),
        customer: outcome.order.customer,
      },
    };
  }

  /**
   * Whether this is a walk-in sale, and how it was paid — or a refusal for a
   * body that asks for two contradictory things.
   *
   * Checked before anything is read or written. A walk-in sale names no
   * customer, cannot be a draft (it is paid on the spot, §4), and is always
   * B2C; a payment method on an ordinary sale would be silently ignored, so it
   * is refused rather than dropped.
   */
  private walkInRequest(
    data: CreateSaleOrderInput,
  ): { method: PaymentMethod } | null {
    if (data?.walkIn !== undefined && typeof data.walkIn !== 'boolean') {
      throw refuseShape('walkIn', 'walkIn must be true or false.');
    }
    if (data?.walkIn !== true) {
      if (data?.payment !== undefined && data?.paid !== true) {
        throw refuseShape(
          'payment',
          'A payment is taken with the sale only on a walk-in sale or with paid: true.',
        );
      }
      return null;
    }
    if (data.customerId !== undefined && data.customerId !== null) {
      throw refuseShape(
        'customerId',
        'A walk-in sale has no customer; send walkIn or customerId, not both.',
      );
    }
    if (data.confirm === false) {
      throw badRequest(
        'WALK_IN_NOT_DRAFT',
        'A walk-in sale is paid on the spot, so it cannot be saved as a draft.',
      );
    }
    if (data.channel !== undefined && data.channel !== 'B2C') {
      throw refuseShape('channel', 'A walk-in sale is always at B2C prices.');
    }
    return { method: paymentMethodOf(data.payment) };
  }

  /**
   * A walk-in sale (BUSINESS_LOGIC §4, DECIDED 2026-10-11): created, confirmed
   * and paid in full, in ONE transaction, or none of it.
   *
   * Nothing here is a second copy. The order is checked and built by
   * `prepareDraft`, confirmed by `confirmWithin`, and the money is received
   * by `PaymentsService.recordWithin`, which allocates through
   * `allocateWithin` — the same paths a sale and a payment take on their own.
   * A refusal from any of them (not enough stock, a discount larger than its
   * line) rolls back the order, the stock, the payment and, on the first
   * walk-in sale ever, the walk-in record itself.
   *
   * Dated the sale's day in Cairo (§7a), not in UTC: a sale at 00:30 is that
   * day's, and a walk-in sale entered later for an earlier day (§4,
   * 2026-10-16) was paid that earlier day.
   * An order worth nothing (every line free) owes nothing and takes no
   * payment — a zero payment would say money moved when none did.
   */
  private async createWalkIn(
    data: CreateSaleOrderInput,
    method: PaymentMethod,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<{ data: unknown }> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const walkIn = await walkInCustomer(tx);
      const draft = await this.prepareDraft(
        tx,
        {
          ...data,
          customerId: walkIn.id,
          channel: 'B2C',
          currency: data.currency ?? 'EGP',
        },
        actorId,
        idempotencyKey,
        { walkIn: true },
      );
      const order = await tx.saleOrder.create({
        data: draft,
        include: { items: true, customer: true },
      });
      const confirmed = await this.confirmWithin(
        tx,
        order.id,
        actorId,
        order.version,
      );
      const paid = await this.payInFullWithin(tx, order.id, method, actorId);
      const settled = await tx.saleOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, customer: true },
      });
      return { order, confirmed, paid, settled };
    });

    // After the commit, for the reason given in `confirmOrder`.
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'SaleOrder',
      entityId: outcome.order.id,
      afterJson: { ...outcome.order, walkIn: true },
    });
    await this.logConfirmed(outcome.confirmed);
    if (outcome.paid) await this.payments.logRecorded(outcome.paid, actorId);
    await notifyLowStock(
      this.prisma,
      this.notifications,
      outcome.confirmed.lowStock,
    );
    // The sale is the news; its payment is part of it, not a second one.
    await this.announceSale(outcome.order.id, actorId);

    return {
      data: {
        ...outcome.settled,
        allocations: outcome.confirmed.data.allocations,
        totalCogs: outcome.confirmed.data.totalCogs,
        payment: outcome.paid?.payment ?? null,
      },
    };
  }

  /**
   * A sale made from a public shop order (BUSINESS_LOGIC §24, 2026-12-17),
   * inside the caller's transaction: create, confirm and — for an InstaPay
   * order whose money the office found — pay in full. The same `prepareDraft`,
   * `confirmWithin` and `payInFullWithin` every other sale goes through, so the
   * sale is like any other and counts in the dashboard the same way. The shop
   * order's own holds must be consumed by the caller first, in the same
   * transaction, or the units would be counted as held and as sold.
   *
   * Nothing is written after the commit here: call `announceCreated` with what
   * this returns once the caller's transaction has committed.
   */
  async createConfirmedWithin(
    tx: Db,
    data: CreateSaleOrderInput,
    actorId: string,
    paidWith?: PaymentMethod | 'INSTAPAY',
  ) {
    const draft = await this.prepareDraft(tx, data, actorId);
    const order = await tx.saleOrder.create({
      data: draft,
      include: { items: true, customer: true },
    });
    const confirmed = await this.confirmWithin(
      tx,
      order.id,
      actorId,
      order.version,
    );
    const paid = paidWith
      ? await this.payInFullWithin(tx, order.id, paidWith, actorId)
      : null;
    const settled = await tx.saleOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true, customer: true },
    });
    return { order, confirmed, paid, settled };
  }

  /**
   * After `createConfirmedWithin` committed: the audit rows, the low-stock alert and the news — each once. `news` false
   * when the caller tells the partners itself: a sale the buyer confirmed is not one a partner made.
   */
  async announceCreated(
    outcome: Awaited<ReturnType<SalesService['createConfirmedWithin']>>,
    actorId: string,
    news = true,
  ) {
    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'SaleOrder',
      entityId: outcome.order.id,
      afterJson: outcome.order,
    });
    return this.afterConfirmedAndPaid(outcome, actorId, news);
  }

  /**
   * Pay a just-confirmed order from the money its customer has with us (§7c),
   * on the sale's own day, in the sale's own transaction. Nothing with us
   * pays nothing: the switch says "from his balance", not "in full".
   */
  private async payFromBalanceWithin(tx: Db, orderId: string) {
    const order = await tx.saleOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: { customerId: true, orderedAt: true },
    });
    return this.payments.useBalanceWithin(tx, {
      customerId: order.customerId,
      orderId,
      day: businessDay(order.orderedAt),
    });
  }

  /**
   * Receive the whole of what a just-confirmed order owes, on that order,
   * inside the caller's transaction — the one definition of "paid in full
   * with the sale", for the walk-in sale and Confirm & paid (§4) alike.
   *
   * The money goes through `PaymentsService.recordWithin`, which allocates
   * through `allocateWithin`: the same payment, ledger INFLOW and allocation
   * Record payment writes, with every cap and ownership check it applies.
   *
   * Dated the sale's own day in Cairo (§7a): a sale entered later for an
   * earlier day was paid that earlier day, and a payment is never dated before
   * its order nor after today. An order worth nothing owes nothing and takes no
   * payment — a zero payment would say money moved when none did.
   */
  private async payInFullWithin(
    tx: Db,
    orderId: string,
    method: PaymentMethod | 'INSTAPAY',
    actorId: string,
  ) {
    const order = await tx.saleOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        id: true,
        orderNo: true,
        customerId: true,
        currency: true,
        orderedAt: true,
        outstanding: true,
      },
    });
    if (!new Prisma.Decimal(order.outstanding).gt(0)) return null;
    return this.payments.recordWithin(
      tx,
      {
        customerId: order.customerId,
        amount: Number(order.outstanding),
        currency: order.currency,
        receivedOn: new Date(businessDay(order.orderedAt)),
        method,
        reference: order.orderNo,
        orderId: order.id,
      },
      actorId,
    );
  }

  /**
   * Create, confirm and pay in full (BUSINESS_LOGIC §4, "Confirm & paid in
   * one step", owner 2026-10-27) — New Order's third button. One transaction:
   * a refusal from any step (stock, dates, a discount larger than its line)
   * leaves no order, no stock moved and no payment.
   */
  private async createPaid(
    data: CreateSaleOrderInput,
    method: PaymentMethod,
    actorId: string,
    idempotencyKey?: string,
    fromBalance = false,
  ): Promise<{ data: unknown }> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const draft = await this.prepareDraft(tx, data, actorId, idempotencyKey);
      const order = await tx.saleOrder.create({
        data: draft,
        include: { items: true, customer: true },
      });
      const confirmed = await this.confirmWithin(
        tx,
        order.id,
        actorId,
        order.version,
      );
      // His money first; the method is how he paid the rest.
      const balance = fromBalance
        ? await this.payFromBalanceWithin(tx, order.id)
        : NOTHING_USED;
      const paid = await this.payInFullWithin(tx, order.id, method, actorId);
      const settled = await tx.saleOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, customer: true },
      });
      return { order, confirmed, balance, paid, settled };
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'CREATE',
      entityType: 'SaleOrder',
      entityId: outcome.order.id,
      afterJson: outcome.order,
    });
    return this.afterConfirmedAndPaid(outcome, actorId);
  }

  /**
   * Confirm & paid on a draft (BUSINESS_LOGIC §4, owner 2026-10-27): confirm
   * it — the same `confirmWithin` the Confirm button runs, so it is refused
   * for everything Confirm is — and record a payment of its full total on it,
   * in ONE transaction, or none of it.
   *
   * The order row is locked first, so a double click or two partners at once
   * queue here: the second reads the order the first left (no longer a draft)
   * and is refused, and the order is confirmed and paid exactly once.
   */
  async confirmAndPay(
    id: string,
    actorId: string,
    version: number,
    payment?: unknown,
    payFromBalance?: unknown,
  ) {
    const fromBalance = balanceAsked({ payFromBalance });
    const method = paymentMethodOf(payment);
    if (!isUuid(id)) throw notFound('saleOrder');
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const order = await tx.saleOrder.findUnique({
        where: { id },
        select: {
          orderNo: true,
          status: true,
          customer: {
            select: {
              displayName: true,
              verificationStatus: true,
              isWalkIn: true,
            },
          },
        },
      });
      if (!order) throw notFound('saleOrder');
      // Samples are not a sale until the shop decides (§4).
      if (isSamplesStatus(order.status)) {
        throw badRequest(
          'SAMPLES_NOT_PAYABLE',
          `Order ${order.orderNo} is samples left at a shop, not a sale, so nothing can be paid on it. Record what the shop decided first.`,
          { order: order.orderNo },
        );
      }
      // Unreachable from the office — a walk-in sale is never a draft — and
      // refused all the same: the walk-in record is sold to only as a walk-in.
      if (order.customer.isWalkIn) {
        throw badRequest(
          'WALK_IN_RESERVED',
          'The walk-in record is kept by the system; sell to it with walkIn: true.',
        );
      }
      // Record payment refuses money from an unverified customer; so does this.
      assertVerified(order.customer);
      const confirmed = await this.confirmWithin(tx, id, actorId, version);
      const balance = fromBalance
        ? await this.payFromBalanceWithin(tx, id)
        : NOTHING_USED;
      const paid = await this.payInFullWithin(tx, id, method, actorId);
      const settled = await tx.saleOrder.findUniqueOrThrow({
        where: { id },
        include: { items: true, customer: true },
      });
      return { confirmed, balance, paid, settled };
    });
    return this.afterConfirmedAndPaid(outcome, actorId);
  }

  /**
   * Everything after the commit of a confirm-and-pay, for the reason given in
   * `confirmOrder`: the audit rows, the low-stock alert, and the sale and the
   * payment told to the other partners — each once.
   */
  private async afterConfirmedAndPaid<T extends { id: string }>(
    outcome: {
      confirmed: Awaited<ReturnType<SalesService['confirmWithin']>>;
      paid: Awaited<ReturnType<PaymentsService['recordWithin']>> | null;
      balance?: typeof NOTHING_USED;
      settled: T;
    },
    actorId: string,
    news = true,
  ) {
    const balance = outcome.balance ?? NOTHING_USED;
    await this.logConfirmed(outcome.confirmed);
    await this.logBalance(balance, actorId);
    if (outcome.paid) await this.payments.logRecorded(outcome.paid, actorId);
    await notifyLowStock(
      this.prisma,
      this.notifications,
      outcome.confirmed.lowStock,
    );
    if (news) await this.announceSale(outcome.settled.id, actorId);
    if (outcome.paid) {
      await this.payments.announcePayment(outcome.paid.payment.id, actorId);
    }
    return {
      data: {
        ...outcome.settled,
        allocations: outcome.confirmed.data.allocations,
        totalCogs: outcome.confirmed.data.totalCogs,
        payment: outcome.paid?.payment ?? null,
        fromBalance: balance.used.toFixed(2),
      },
    };
  }

  /**
   * Every check a new order must pass, and the row it becomes.
   *
   * Takes the client or a transaction: on the create-and-confirm path it runs
   * inside the transaction, where reaching for `this.prisma` would wait on the
   * one connection the transaction already holds.
   */
  private async prepareDraft(
    db: Db,
    data: CreateSaleOrderInput,
    actorId: string,
    idempotencyKey?: string,
    {
      walkIn = false,
      samples = false,
    }: { walkIn?: boolean; samples?: boolean } = {},
  ) {
    // The day it was sold (§4, 2026-10-16): checked before anything is read.
    // Samples are left on a day the same way, and draw the stock of that day.
    const day = chosenDay(data?.orderedOn, 'SALE_MADE');
    const cutoff = receivedCutoff(day);
    // A samples line's price is optional (DECIDED, owner 2026-10-18): it is
    // set when the shop decides. One that is given is kept as a note; one left
    // out is 0, and nothing is charged either way. No discount: there is no
    // charge to discount.
    if (samples && Array.isArray(data?.items)) {
      data = {
        ...data,
        items: data.items.map((item) => ({
          ...item,
          unitPrice:
            item?.unitPrice === undefined || item?.unitPrice === null
              ? 0
              : item.unitPrice,
          discount: 0,
        })),
      };
    }

    // Validate customer exists
    if (!data?.customerId) {
      throw badRequest('CUSTOMER_REQUIRED', 'customerId is required');
    }
    const customer = await db.customer.findUnique({
      where: { id: data.customerId },
    });
    if (!customer) {
      throw notFound('customer');
    }
    assertVerified(customer);
    if (samples && customer.isWalkIn) {
      throw badRequest(
        'SAMPLES_NEED_SHOP',
        'Samples are left with a shop, so they need a customer — not a walk-in.',
      );
    }
    // The walk-in record is sold to only as a walk-in sale, which is paid on
    // the spot. Named by id on an ordinary sale it would become a draft, or
    // a confirmed order owing money, on a record that must never owe (§4).
    if (customer.isWalkIn && !walkIn) {
      throw badRequest(
        'WALK_IN_RESERVED',
        'The walk-in record is kept by the system; sell to it with walkIn: true.',
      );
    }
    // Which branch (§7, 2026-10-25): the one named, or the default. One rule
    // for every way an order is made — draft, sale, samples, the assistant —
    // because they all come through here. Asked only once the customer may be
    // sold to at all; a walk-in has no branches, so none is looked up for one
    // (a branch named for it is still checked, and is never the walk-in's).
    const branchId =
      customer.isWalkIn && !data.branchId
        ? null
        : await resolveSaleBranch(db, customer.id, data.branchId);

    // Validate items array
    if (!data.items || data.items.length === 0) {
      throw badRequest(
        'ORDER_NEEDS_ITEM',
        'Order must contain at least one item',
      );
    }

    // What can be sold right now, from the one definition of it.
    //
    // This was a local aggregate over saleable quantity, which was correct
    // while `InventoryReservation` sat unused. The storefront now lets a shop
    // hold stock while the owner decides, and a local copy here would have gone
    // on selling the held units — the storefront and the office disagreeing
    // about the same shelf, which shows up as a wrong figure on one screen and
    // a right one on the other. `availableQty` subtracts live holds and is read
    // by the catalogue, the request flow and this, all three.
    //
    // A sale dated in the past counts only the stock received by the end of
    // that day: goods that arrived afterwards cannot have been sold then.
    const availableFor = (productId: string) =>
      availableQty(db, productId, undefined, cutoff);

    // Summed per product, not checked line by line: two lines of 40 against 60
    // in stock is 80, and checking each alone would wave it through.
    const wantedPerProduct = new Map<string, Prisma.Decimal>();
    for (const item of data.items) {
      if (!item.productId || !item.quantity) continue;
      const soFar =
        wantedPerProduct.get(item.productId) ?? new Prisma.Decimal(0);
      wantedPerProduct.set(item.productId, soFar.add(item.quantity));
    }

    await this.checkLines(db, data.items);

    // Lines bought from samples the shop holds (§4, owner 2026-10-27): each
    // checked against its samples order now — a draft is checked too — and
    // only what they need beyond the samples is asked of the shelf.
    const fromSamples = await this.sampleSources(db, data.items, {
      customerId: customer.id,
      day,
      samples,
      lock: false,
    });

    // You cannot sell what is not there — and you should be told now, not at
    // the end. Only confirming checked this, so an order for 600 against 60 in
    // stock was built, priced and saved before anything objected.
    for (const [productId, wanted] of fromSamples?.plan.shelf ??
      wantedPerProduct) {
      const available = await availableFor(productId);
      if (wanted.gt(available)) {
        const product = await db.product.findUnique({
          where: { id: productId },
          select: { name: true },
        });
        throw notEnoughStock(
          product?.name ?? 'that product',
          available,
          wanted,
          day,
          cutoff,
        );
      }
    }

    const orderNo = await this.nextOrderNo(db);

    const { itemsData, subtotal: charged } = saleLines(data.items);
    // Samples owe nothing and are worth nothing as a sale until the shop
    // decides: the order and its lines total zero, whatever price was noted.
    const subtotal = samples ? '0.00' : charged;
    if (samples) {
      for (const line of itemsData) line.lineTotal = '0.00';
    }

    return {
      orderNo,
      customerId: customer.id,
      branchId,
      channel: data.channel,
      currency: data.currency,
      status: 'DRAFT' as const,
      orderedAt: instantOfDay(day),
      subtotal,
      discount: 0,
      total: subtotal,
      outstanding: subtotal,
      createdBy: actorId,
      idempotencyKey: idempotencyKey ?? null,
      items: { create: itemsData },
    };
  }

  /**
   * Each line of an order, checked: a product that exists, a quantity above
   * zero, a price of 0 or more, and no negative discount. The one place every
   * path that builds lines passes through — draft, create & confirm, the
   * storefront's approval, and a sale completed from samples (§4).
   */
  private async checkLines(db: Db, items: CreateSaleOrderInput['items']) {
    for (const item of items) {
      if (!item.productId) {
        throw badRequest(
          'ITEM_NEEDS_PRODUCT',
          'Each item must have a productId',
        );
      }
      const product = isUuid(item.productId)
        ? await db.product.findUnique({ where: { id: item.productId } })
        : null;
      if (!product) {
        throw notFound('product');
      }
      if (!item.quantity || item.quantity <= 0) {
        throw badRequest(
          'QTY_NOT_POSITIVE',
          `Invalid quantity for product ${item.productId}: must be greater than 0`,
        );
      }
      if (item.unitPrice == null || item.unitPrice < 0) {
        throw badRequest(
          'PRICE_NEGATIVE',
          `Invalid unitPrice for product ${item.productId}: must be 0 or greater`,
        );
      }
      // A negative discount is a price rise the line does not show: the
      // customer is charged more than quantity × price, under a column named
      // "discount". (Orders have no edit path; a confirmed order is changed
      // by a return.)
      if (item.discount != null && Number(item.discount) < 0) {
        throw badRequest(
          'DISCOUNT_NEGATIVE',
          `A discount cannot be negative (${item.discount}).`,
          { discount: String(item.discount) },
        );
      }
    }
  }

  /**
   * Would these lines sell below cost? (BUSINESS_LOGIC §4, DECIDED 2026-10-11.)
   *
   * A warning, never a refusal: nothing here stops a sale, and nothing is
   * written. Each line is costed at the units confirming would draw now —
   * `fifoBatches`, the list `confirmWithin` allocates from — through
   * `priceAgainstCost`, the one definition. Every surface asks this: the sale
   * form, a draft's confirm, a storefront request's approval, a product's
   * price, and the assistant's `record_sale` preview.
   *
   * Costs are the partners' figures. The endpoint carries the sales roles,
   * which already read landed costs on the inventory page and a sale's
   * allocations; an investor or a shop cannot reach it.
   */
  async priceCheck(input: PriceCheckInput, db: Db = this.prisma) {
    const items: unknown = input?.items;
    if (!Array.isArray(items)) {
      throw refuseShape('items', 'items must be a list of sale lines.');
    }
    if (items.length > PRICE_CHECK_MAX_LINES) {
      throw refuseShape(
        'items',
        `At most ${PRICE_CHECK_MAX_LINES} lines can be checked at once.`,
      );
    }
    const lines = (items as PriceCheckInput['items']).map((item) => ({
      // A product id that cannot be one is a line still being filled in, not
      // a query for Postgres to fail on.
      productId: isUuid(item?.productId) ? item.productId : '',
      quantity: item?.quantity,
      unitPrice: item?.unitPrice,
      discount: item?.discount,
    }));

    const currency = input.currency ?? 'EGP';
    const compared = currency === 'EGP';
    // Costed from the stock there was on the sale's day, as confirming draws.
    const cutoff = receivedCutoff(chosenDay(input.orderedOn, 'SALE_MADE'));
    const forRequest = isUuid(input.orderRequestId)
      ? input.orderRequestId
      : undefined;

    const layers = new Map<string, CostLayer[]>();
    if (compared) {
      for (const productId of new Set(lines.map((l) => l.productId))) {
        if (!productId) continue;
        const batches = await fifoBatches(db, productId, cutoff);
        // The units confirming would draw: free on each batch, around live
        // holds (§3, 2026-11-29) — except, when a request's approval is being
        // costed, that request's own holds, which approving releases first.
        const held = await liveHeldByBatch(
          db,
          batches.map((b) => b.id),
          forRequest,
        );
        layers.set(
          productId,
          batches.map((b) => ({
            qty: freeOnBatch({
              verificationStatus: b.verificationStatus,
              saleableQty: b.saleableQty,
              heldQty: held.get(b.id) ?? 0,
            }),
            unitCostEgp: b.landedUnitCostEgp,
          })),
        );
      }
    }

    const result = priceAgainstCost(
      lines.map((l) => ({
        ...l,
        quantity: l.quantity ?? 0,
        unitPrice: l.unitPrice ?? 0,
      })),
      layers,
    );

    const checked: PriceCheckLine[] = result.lines.map((r, i) => {
      if (!compared) {
        return {
          line: i + 1,
          productId: r.productId,
          costed: false,
          reason: 'CURRENCY',
          belowCost: false,
          code: null,
          unitCostEgp: null,
          unitPriceEgp: null,
          costEgp: null,
          netEgp: null,
          lossEgp: null,
        };
      }
      if (!r.costed) {
        return {
          line: i + 1,
          productId: r.productId,
          costed: false,
          reason: r.reason,
          belowCost: false,
          code: null,
          unitCostEgp: null,
          unitPriceEgp: null,
          costEgp: null,
          netEgp: null,
          lossEgp: null,
        };
      }
      const quantity = lines[i].quantity ?? 0;
      return {
        line: i + 1,
        productId: r.productId,
        costed: true,
        belowCost: r.belowCost,
        code: r.belowCost ? 'BELOW_COST' : null,
        unitCostEgp: unitFigure(r.costCents, quantity),
        unitPriceEgp: unitFigure(r.netCents, quantity),
        costEgp: centsText(r.costCents),
        netEgp: centsText(r.netCents),
        lossEgp: centsText(r.lossCents),
      };
    });

    return {
      data: {
        currency,
        compared,
        lines: checked,
        belowCostLines: checked.filter((l) => l.belowCost).length,
        totalLossEgp: centsText(compared ? result.totalLossCents : 0),
      },
    };
  }

  async confirmOrder(
    id: string,
    actorId: string,
    version: number,
    payFromBalance?: unknown,
  ) {
    const fromBalance = balanceAsked({ payFromBalance });
    const outcome = await this.prisma.$transaction(async (tx) => {
      const confirmed = await this.confirmWithin(tx, id, actorId, version);
      const balance = fromBalance
        ? await this.payFromBalanceWithin(tx, id)
        : NOTHING_USED;
      return { ...confirmed, balance };
    });

    // The audit row is written after the commit. `this.audit` uses the outer
    // client, and `connection_limit: 1` means a transaction holds the only
    // connection there is — an audit write from inside waits for one that
    // cannot arrive until the transaction ends, and the transaction cannot
    // end until it returns. P2028 at exactly the ceiling, every time.
    await this.logConfirmed(outcome);
    await this.logBalance(outcome.balance, actorId);
    // Likewise after the commit: an alert for stock that never left would
    // send somebody to reorder what is still on the shelf.
    await notifyLowStock(this.prisma, this.notifications, outcome.lowStock);
    await this.announceSale(id, actorId);
    return { data: afterBalance(outcome.data, outcome.balance) };
  }

  /** The audit rows for what his balance paid of a sale, after the commit. */
  private async logBalance(
    { allocated }: { allocated: Allocated[] },
    actorId: string,
  ) {
    if (allocated.length === 0) return;
    await this.payments.logAllocated(allocated, actorId);
  }

  /** A confirm's audit rows, after the commit: the sale's, and each samples order's it took from. */
  private async logConfirmed(confirmed: {
    audit: AuditEntry;
    samplesAudits: AuditEntry[];
  }) {
    await this.audit.log(confirmed.audit);
    for (const row of confirmed.samplesAudits) await this.audit.log(row);
  }

  /**
   * A confirmed sale, told to the other partners (owner 2026-10-25), after
   * the commit. Read back so every path says the same thing.
   */
  private async announceSale(orderId: string, actorId: string) {
    await tellOtherPartners(
      this.prisma,
      this.notifications,
      actorId,
      async () => {
        const order = await this.prisma.saleOrder.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            orderNo: true,
            total: true,
            customerId: true,
            customer: { select: { displayName: true } },
          },
        });
        return order && saleNews(order);
      },
    );
  }

  /**
   * Confirming, inside a transaction the caller owns: FIFO allocation, the
   * stock leaving, the status. The one definition of it — `confirmOrder` and
   * the create-and-confirm path both call this, so a rule added here applies
   * to both and cannot be skipped by choosing the other button.
   */
  private async confirmWithin(
    tx: Db,
    id: string,
    actorId: string,
    version: number,
  ) {
    const order = await tx.saleOrder.findUnique({
      where: { id },
      include: { items: { include: { product: true } } },
    });
    if (!order) throw notFound('order');
    if (order.status !== 'DRAFT')
      throw badRequest(
        'ONLY_DRAFT_CONFIRMABLE',
        'Only draft orders can be confirmed',
      );
    if (order.version !== version)
      throw conflict(
        'ORDER_VERSION_CONFLICT',
        'Version conflict — order was modified',
      );

    // The batches of every product on the order, locked once and first (§3,
    // 2026-11-29), before samples go back or the shelf is drawn: one pass in
    // id order, so two writers on the same batches queue rather than deadlock.
    await lockBatchesOf(
      tx,
      order.items.map((i) => i.productId),
    );

    // Lines bought from samples the shop holds (§4, owner 2026-10-27): the
    // samples orders are held, checked again as they stand now — another sale
    // may have taken their units since this one was opened or saved as a
    // draft — and their units move into this sale, at the cost they left at.
    const fromSamples = await this.sampleSources(tx, order.items, {
      customerId: order.customerId,
      day: businessDay(order.orderedAt),
      lock: true,
    });
    const kept = fromSamples
      ? await this.moveSamplesInto(tx, order, fromSamples, actorId)
      : null;

    // A sale dated before the day it was entered draws only what had been
    // received by the end of its own day (§4, 2026-10-16); any other sale
    // draws the whole shelf, as before. Only what the samples did not cover.
    const drawn = await this.drawFifo(
      tx,
      {
        ...order,
        items: fromSamples
          ? order.items
              .map((item, i) => ({
                ...item,
                quantity: fromSamples.plan.lines[i].fromShelf,
              }))
              .filter((item) => item.quantity.gt(0))
          : order.items,
      },
      actorId,
      { movementType: 'SALE', referenceType: 'SALE_ORDER' },
    );
    const allocations = [...(kept?.allocations ?? []), ...drawn.allocations];
    const totalCogs = drawn.totalCogs.add(kept?.cogs ?? 0);
    const lowStock = drawn.lowStock;

    // Update order status
    const updatedOrder = await tx.saleOrder.update({
      where: { id, version },
      data: { status: 'CONFIRMED', version: { increment: 1 } },
      include: { items: true },
    });

    // No ledger entry is raised here, deliberately.
    //
    // Confirming a sale is not the arrival of money — the shop takes the
    // goods and pays later, often over weeks. Booking revenue here as well
    // as on each payment counted the same sale twice: 31,200 of orders
    // produced 72,710 of ledger revenue.
    //
    // DECIDED 2026-08-22: the ledger records money as it is received. The
    // sale itself is not lost — the order records it, and what has been sold
    // but not yet collected is reported as receivables, which is the gap
    // between the two.

    return {
      audit: {
        actorUserId: actorId,
        action: 'CONFIRM',
        entityType: 'SaleOrder',
        entityId: id,
        beforeJson: { status: 'DRAFT' },
        afterJson: { status: 'CONFIRMED', cogs: Number(totalCogs) },
      },
      /** What each samples order gave this sale, for its own history. */
      samplesAudits: kept?.audits ?? [],
      lowStock,
      data: {
        ...updatedOrder,
        allocations,
        totalCogs: Number(totalCogs),
      },
    };
  }

  /**
   * Take an order's lines off the shelf, FIFO, writing one allocation per
   * batch drawn at that batch's landed cost — the one definition of drawing
   * stock for an order. Confirming a sale calls it, and so does leaving
   * samples at a shop (§4, samples at shops): the units leave the shelf the
   * same way and their cost is known the same way, so when the shop buys,
   * the sale's COGS is the cost of the very units that went out.
   */
  private async drawFifo(
    tx: Db,
    order: {
      id: string;
      orderedAt: Date;
      createdAt: Date;
      items: {
        id: string;
        productId: string;
        quantity: Prisma.Decimal.Value;
        product: { name: string };
      }[];
    },
    actorId: string,
    how: {
      movementType: 'SALE' | 'SAMPLE_OUT';
      referenceType: string;
    },
  ) {
    const id = order.id;
    // A sale dated before the day it was entered draws only what had been
    // received by the end of its own day (§4, 2026-10-16); any other sale
    // draws the whole shelf, as before.
    const saleDay = businessDay(order.orderedAt);
    const cutoff = receivedCutoff(saleDay, businessDay(order.createdAt));
    /** The cycles the sale draws from, read once each (a remainder's day). */
    const cyclesSeen = new Map<
      string,
      { kind: string; code: string; startedOn: Date | null }
    >();

    const allocations: unknown[] = [];
    let totalCogs = new Prisma.Decimal(0);
    /** How much of each product this sale took, for the low-stock check. */
    const sold = new Map<string, number>();

    // Every batch of these products, locked before the shelf is read (§3,
    // 2026-11-29): a second sale, a damage, a move or a shop's hold meeting
    // these batches now waits for this one to commit, then reads what it
    // left. Without it two confirms both read 5 and both took 5.
    await lockBatchesOf(
      tx,
      order.items.map((i) => i.productId),
    );

    for (const item of order.items) {
      sold.set(
        item.productId,
        (sold.get(item.productId) ?? 0) + Number(item.quantity),
      );
      // Quantities and costs stay in Decimal: this COGS is written to the
      // allocation and is what cycle profit is later calculated from, so a
      // float rounding drift here would quietly misstate every settlement.
      let remainingQty = new Prisma.Decimal(item.quantity);

      // FIFO: oldest verified receipt first, batch id breaking any tie —
      // the same query the price check reads (`fifoBatches`).
      const batches = await fifoBatches(tx, item.productId, cutoff);
      // Units held for a shop's request are promised, not free (§3): a sale
      // draws around them, as a move and a damage do.
      const held = await liveHeldByBatch(
        tx,
        batches.map((b) => b.id),
      );

      for (const batch of batches) {
        if (remainingQty.lte(0)) break;
        const available = freeOnBatch({
          verificationStatus: batch.verificationStatus,
          saleableQty: batch.saleableQty,
          heldQty: held.get(batch.id) ?? 0,
        });
        const allocQty = Prisma.Decimal.min(remainingQty, available);

        if (allocQty.lte(0)) continue;

        // Confirming is the point the goods leave: these are counter sales
        // to shops and marketplace sales, with no separate dispatch step.
        //
        // remainingQty is what is physically in the room and must fall too.
        // Previously only saleable moved to reserved, so remainingQty never
        // dropped and nothing ever released the reservation — inventory
        // value and unsold-stock-at-close were overstated by everything ever
        // sold, and a returned unit could push a batch above the quantity
        // that arrived.
        // Guarded, under the lock taken above: only while the batch still has
        // the units (`takeFromBatch`, the one decrement).
        await takeFromBatch(tx, batch.id, allocQty, () =>
          badRequest(
            'INSUFFICIENT_STOCK',
            `Insufficient stock for ${item.product.name}. Missing: ${allocQty.toFixed(3)}`,
            { product: item.product.name, missing: allocQty.toFixed(3) },
          ),
        );

        // Create movement
        await tx.inventoryMovement.create({
          data: {
            batchId: batch.id,
            movementType: how.movementType,
            qtyDelta: allocQty.neg(),
            referenceType: how.referenceType,
            referenceId: id,
            createdBy: actorId,
          },
        });

        // The cost is the batch's as read after the lock: a leg's cost
        // corrected at the same moment re-costs the batch (§2, 2026-10-17),
        // and either it committed before the lock was granted or it waits for
        // this sale — so the allocation is written at the cost that stands.
        const unitCost = new Prisma.Decimal(batch.landedUnitCostEgp);
        const cogs = allocQty.mul(unitCost).toDecimalPlaces(2);
        totalCogs = totalCogs.add(cogs);

        // Create allocation
        const allocation = await tx.saleItemAllocation.create({
          data: {
            saleItemId: item.id,
            inventoryBatchId: batch.id,
            qty: allocQty,
            unitCostEgp: unitCost,
            cogsEgp: cogs,
          },
        });

        allocations.push(allocation);
        remainingQty = remainingQty.sub(allocQty);

        // A remainder's goods were not its to sell before it was kept open
        // (§8, decision 2026-12-01): a sale dated earlier is refused.
        // (A test's stand-in database may carry no cycles: nothing to check.)
        const cyclesTable = tx.importCycle as
          Partial<Prisma.TransactionClient['importCycle']> | undefined;
        const owner =
          cyclesSeen.get(batch.cycleId) ??
          (batch.cycleId && typeof cyclesTable?.findUnique === 'function'
            ? await tx.importCycle.findUnique({
                where: { id: batch.cycleId },
                select: { kind: true, code: true, startedOn: true },
              })
            : null);
        if (owner) {
          cyclesSeen.set(batch.cycleId, owner);
          const before = remainderDateRefusal(owner, saleDay);
          if (before) throw before;
        }
      }

      if (remainingQty.gt(0) && cutoff) {
        const wanted = new Prisma.Decimal(item.quantity);
        throw notEnoughOnDay(
          item.product.name,
          saleDay,
          wanted.sub(remainingQty),
          wanted,
        );
      }
      if (remainingQty.gt(0)) {
        throw badRequest(
          'INSUFFICIENT_STOCK',
          `Insufficient stock for ${item.product.name}. Missing: ${remainingQty.toFixed(3)}`,
          { product: item.product.name, missing: remainingQty.toFixed(3) },
        );
      }
    }

    // Low stock after this sale, by the one rule (common/low-stock.ts), read
    // through `tx` so it sees the stock this sale just took. Only products
    // the sale took *into* low stock: one already low stays quiet until it
    // has been back above its minimum (BUSINESS_LOGIC §3, 2026-10-11). The
    // alert itself is sent by the caller, after the commit.
    const lowStock = crossedIntoLowStock(
      await findLowStock(tx, [...sold.keys()]),
      sold,
    );

    return { allocations, totalCogs, lowStock };
  }

  // ─── Samples at shops (BUSINESS_LOGIC §4, owner 2026-10-18) ──────────

  /**
   * Leave samples at a shop: an order numbered like any (ORD-), in status
   * SAMPLES, whose units leave the shelf FIFO from real batches with their
   * landed cost recorded (`drawFifo`, the path confirming a sale takes). It
   * totals zero and owes nothing; it is not a sale. Built and drawn in one
   * transaction, or neither — a refusal (not enough stock) leaves nothing.
   */
  private async leaveSamples(
    data: CreateSaleOrderInput,
    actorId: string,
    idempotencyKey?: string,
  ): Promise<{ data: unknown }> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const draft = await this.prepareDraft(tx, data, actorId, idempotencyKey, {
        samples: true,
      });
      const order = await tx.saleOrder.create({
        data: {
          ...draft,
          status: SAMPLES_OPEN_STATUS,
          samplesLeftAt: draft.orderedAt,
        },
        include: { items: { include: { product: true } }, customer: true },
      });
      const drawn = await this.drawFifo(tx, order, actorId, {
        movementType: 'SAMPLE_OUT',
        referenceType: 'SAMPLES_ORDER',
      });
      return { order, drawn };
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'LEAVE_SAMPLES',
      entityType: 'SaleOrder',
      entityId: outcome.order.id,
      afterJson: {
        status: SAMPLES_OPEN_STATUS,
        costAtShopEgp: Number(outcome.drawn.totalCogs),
        lines: outcome.order.items.map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity),
        })),
      },
    });
    // Off the shelf is off the shelf: a product the samples took below its
    // minimum is low stock, as after a sale (§3).
    await notifyLowStock(
      this.prisma,
      this.notifications,
      outcome.drawn.lowStock,
    );
    const { items, ...order } = outcome.order;
    return {
      data: {
        ...order,
        items: items.map(({ product: _product, ...i }) => i),
        allocations: outcome.drawn.allocations,
        samples: samplesSummary(outcome.order),
      },
    };
  }

  /**
   * Claim an open samples order inside the transaction, so a decision is
   * recorded once: two clicks, two partners, or a decision after a return
   * all meet the status check of an update that only one of them wins.
   */
  private async claimOpenSamples(tx: Db, id: string, version?: number) {
    if (!isUuid(id)) throw notFound('saleOrder');
    // The claim comes first: its row lock makes a second decision wait for
    // this one, and the read after it sees what the first one left — a sale
    // that took some of the units leaves the order open (§4, owner
    // 2026-10-27), so the status alone would not stop a stale read.
    // With the version the caller saw, an order changed since — a part
    // returned or bought meanwhile, or the same click twice — is refused
    // rather than decided again on what is no longer there.
    const claimed = await tx.saleOrder.updateMany({
      where: {
        id,
        status: SAMPLES_OPEN_STATUS,
        ...(version !== undefined ? { version } : {}),
      },
      data: { version: { increment: 1 } },
    });
    const order = await this.readOpenSamples(tx, id);
    // The read refused an order no longer open; still open and not claimed,
    // it is the version that moved on.
    if (claimed.count === 0) {
      throw conflict(
        'ORDER_VERSION_CONFLICT',
        `${order.orderNo} changed since it was opened.`,
      );
    }
    return order;
  }

  /** An open samples order with its lines and draws, oldest batch first; refused once it is not open. */
  private async readOpenSamples(db: Db, id: string) {
    if (!isUuid(id)) throw notFound('saleOrder');
    const order = await db.saleOrder.findUnique({
      where: { id },
      include: {
        customer: { select: { displayName: true } },
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            product: { select: { name: true } },
            allocations: {
              include: { inventoryBatch: { select: { createdAt: true } } },
            },
          },
        },
      },
    });
    if (!order) throw notFound('saleOrder');
    if (order.status !== SAMPLES_OPEN_STATUS) throw notOpenSamples(order);
    // A line's draws, oldest batch first — the order FIFO drew them in.
    for (const item of order.items) {
      item.allocations.sort(
        (a, b) =>
          a.inventoryBatch.createdAt.getTime() -
            b.inventoryBatch.createdAt.getTime() ||
          a.inventoryBatchId.localeCompare(b.inventoryBatchId),
      );
    }
    return order;
  }

  // ─── Samples into the current order (§4, owner 2026-10-27) ───────────

  /**
   * The samples orders a sale's lines are bought from, each checked, and the
   * plan of which units come from them (`planSampleLines`). Null when no line
   * names one. The one check, asked when a draft or a sale is saved and again
   * when it is confirmed — then holding each samples order (`lock`), so two
   * sales cannot take the same units: the second waits, and reads what the
   * first left.
   *
   * Refused, coded: a samples line on samples (`VALIDATION_FAILED`); an id
   * that is not an order (404); an order that never was samples
   * (`NOT_SAMPLES`) or is no longer at the shop — returned, written off,
   * bought (`SAMPLES_ALREADY_DECIDED`); another shop's (`SAMPLES_OTHER_SHOP`);
   * a product it holds none of, or none any more (`SAMPLES_PRODUCT_NOT_OUT`);
   * a sale dated before they were left (`SAMPLES_SALE_BEFORE_LEFT`).
   */
  private async sampleSources(
    db: Db,
    items: readonly SaleLineSource[],
    ctx: { customerId: string; day: string; samples?: boolean; lock: boolean },
  ) {
    const named = items
      .map((i) => i?.fromSamplesOrderId)
      .filter((id) => id !== undefined && id !== null);
    if (named.length === 0) return null;
    if (ctx.samples) {
      throw refuseShape(
        'items.fromSamplesOrderId',
        'Samples are left from the shelf, not from other samples.',
      );
    }
    if (named.some((id) => typeof id !== 'string' || !isUuid(id))) {
      throw refuseShape(
        'items.fromSamplesOrderId',
        'fromSamplesOrderId must be the id of a samples order.',
      );
    }
    const sources = new Map<
      string,
      Awaited<ReturnType<SalesService['readOpenSamples']>>
    >();
    // Always in the same order, so two sales holding the same two samples
    // orders never wait on each other.
    for (const id of [...new Set(named)].sort()) {
      const order = ctx.lock
        ? await this.claimOpenSamples(db, id)
        : await this.readOpenSamples(db, id);
      if (order.customerId !== ctx.customerId) {
        throw samplesOtherShop(order.orderNo, order.customer.displayName);
      }
      const leftOn = businessDay(order.samplesLeftAt ?? order.orderedAt);
      if (ctx.day < leftOn) {
        throw samplesSaleBeforeLeft(order.orderNo, leftOn, ctx.day);
      }
      for (const productId of new Set(
        items
          .filter((i) => i.fromSamplesOrderId === id)
          .map((i) => i.productId),
      )) {
        const out = order.items
          .filter((i) => i.productId === productId)
          .flatMap((i) => i.allocations)
          .reduce((s, a) => s.add(a.qty), new Prisma.Decimal(0));
        if (out.gt(0)) continue;
        const product = await db.product.findUnique({
          where: { id: productId },
          select: { name: true },
        });
        const name = product?.name ?? 'that product';
        throw badRequest(
          'SAMPLES_PRODUCT_NOT_OUT',
          `${order.orderNo} holds no ${name} as a sample any more, so this line cannot be bought from it.`,
          { order: order.orderNo, product: name },
        );
      }
      sources.set(id, order);
    }
    const plan = planSampleLines(
      items,
      new Map([...sources].map(([id, o]) => [id, sampleDrawsOf(o)])),
    );
    return { sources, plan };
  }

  /**
   * Move the samples' units into a sale being confirmed: per line, the units
   * the plan takes from its samples order get an allocation on the sale's
   * line at the batch and cost they left at — no stock moves, they are
   * already off the shelf (`SAMPLE_OUT`) — and leave the samples order. A
   * samples order with nothing left closes as bought (`SAMPLES_BOUGHT`);
   * one with units left stays open, its day left and reminder kept.
   */
  private async moveSamplesInto(
    tx: Db,
    sale: {
      id: string;
      orderNo: string;
      items: {
        id: string;
        productId: string;
        fromSamplesOrderId: string | null;
      }[];
    },
    from: NonNullable<Awaited<ReturnType<SalesService['sampleSources']>>>,
    actorId: string,
  ) {
    const allocations: unknown[] = [];
    let cogs = new Prisma.Decimal(0);
    const moved = new Map<string, Map<string, Prisma.Decimal>>();
    for (const [i, item] of sale.items.entries()) {
      for (const k of from.plan.lines[i].fromSamples) {
        const source = from.sources.get(item.fromSamplesOrderId!)!;
        await this.takeFromSamples(
          tx,
          source,
          item.productId,
          k.batchId,
          k.qty,
        );
        allocations.push(
          await tx.saleItemAllocation.create({
            data: {
              saleItemId: item.id,
              inventoryBatchId: k.batchId,
              qty: k.qty,
              unitCostEgp: k.unitCostEgp,
              cogsEgp: k.cogsEgp,
            },
          }),
        );
        cogs = cogs.add(k.cogsEgp);
        const perProduct =
          moved.get(source.id) ?? new Map<string, Prisma.Decimal>();
        perProduct.set(
          item.productId,
          (perProduct.get(item.productId) ?? new Prisma.Decimal(0)).add(k.qty),
        );
        moved.set(source.id, perProduct);
      }
    }
    const audits: AuditEntry[] = [];
    for (const source of from.sources.values()) {
      const status = await this.settleSamplesLeft(tx, source);
      audits.push({
        actorUserId: actorId,
        action: 'SAMPLES_INTO_SALE',
        entityType: 'SaleOrder',
        entityId: source.id,
        beforeJson: { status: SAMPLES_OPEN_STATUS },
        afterJson: {
          status,
          sale: { id: sale.id, orderNo: sale.orderNo },
          lines: [...(moved.get(source.id) ?? new Map())].map(
            ([productId, qty]: [string, Prisma.Decimal]) => ({
              productId,
              quantity: Number(qty),
            }),
          ),
        },
      });
    }
    return { allocations, cogs, audits };
  }

  /**
   * Take `qty` units of one batch off a samples order's draws of a product,
   * oldest line first: the draw is cut, or removed once empty. The order read
   * in memory is cut with it, so a later line of the same sale sees what is
   * left; `settleSamplesLeft` writes the lines.
   */
  private async takeFromSamples(
    tx: Db,
    source: Awaited<ReturnType<SalesService['readOpenSamples']>>,
    productId: string,
    batchId: string,
    qty: Prisma.Decimal,
  ) {
    let left = qty;
    for (const item of source.items) {
      if (item.productId !== productId) continue;
      for (const a of item.allocations) {
        if (!left.gt(0)) break;
        const have = new Prisma.Decimal(a.qty);
        if (a.inventoryBatchId !== batchId || !have.gt(0)) continue;
        const take = Prisma.Decimal.min(have, left);
        const rest = have.sub(take);
        if (rest.gt(0)) {
          await tx.saleItemAllocation.update({
            where: { id: a.id },
            data: {
              qty: rest,
              cogsEgp: rest.mul(a.unitCostEgp).toDecimalPlaces(2),
            },
          });
        } else {
          await tx.saleItemAllocation.delete({ where: { id: a.id } });
        }
        a.qty = rest;
        item.quantity = new Prisma.Decimal(item.quantity).sub(take);
        left = left.sub(take);
      }
    }
    if (left.gt(0)) {
      // The plan takes at most what the draws hold; reaching here means the
      // order changed under a held row, which the claim does not allow.
      throw new Error('Samples draws hold fewer units than are being taken.');
    }
  }

  /**
   * Write a samples order's lines as they stand after units were taken off
   * it: each line holds what its draws still hold, an empty line goes, and an
   * order with no line left closes as bought. Returns the status it ends in.
   */
  private async settleSamplesLeft(
    tx: Db,
    source: Awaited<ReturnType<SalesService['readOpenSamples']>>,
  ) {
    let left = 0;
    for (const item of source.items) {
      const qty = item.allocations.reduce(
        (s, a) => s.add(a.qty),
        new Prisma.Decimal(0),
      );
      if (qty.gt(0)) {
        left += 1;
        await tx.saleItem.update({
          where: { id: item.id },
          data: { quantity: qty },
        });
      } else {
        await tx.saleItem.delete({ where: { id: item.id } });
      }
    }
    source.items = source.items.filter((i) =>
      i.allocations.some((a) => new Prisma.Decimal(a.qty).gt(0)),
    );
    if (left > 0) return SAMPLES_OPEN_STATUS;
    await tx.saleOrder.update({
      where: { id: source.id },
      data: { status: SAMPLES_BOUGHT_STATUS, samplesDecidedAt: new Date() },
    });
    return SAMPLES_BOUGHT_STATUS;
  }

  /** The next ORD-YYYY-XXXXX. */
  private async nextOrderNo(db: Db) {
    const year = new Date().getFullYear();
    const last = await db.saleOrder.findFirst({
      where: { orderNo: { startsWith: `ORD-${year}` } },
      orderBy: { orderNo: 'desc' },
      select: { orderNo: true },
    });
    return `ORD-${year}-${pad(nextReferenceNumber(last?.orderNo, 5), 5)}`;
  }

  /**
   * The units of a sale that were already at the shop as samples when it
   * bought them, draw by draw (§4, owner 2026-12-30): what a cancel leaves
   * with the shop instead of putting on our shelf. A line names the samples
   * order it was bought from; an order that was itself samples ("They're
   * buying") was bought from itself.
   *
   * What the sale took from the shelf left a SALE movement; what was at the
   * shop left none. So per batch, the units sold less the units moved are the
   * ones the shop already had.
   */
  private async heldBeforeSale(
    db: Db,
    order: {
      id: string;
      samplesLeftAt: Date | null;
      items: {
        productId: string;
        fromSamplesOrderId: string | null;
        allocations: {
          id: string;
          inventoryBatchId: string;
          qty: Prisma.Decimal;
          unitCostEgp: Prisma.Decimal;
        }[];
      }[];
    },
  ) {
    const sourceOf = (item: { fromSamplesOrderId: string | null }) =>
      item.fromSamplesOrderId ?? (order.samplesLeftAt ? order.id : null);
    if (!order.items.some(sourceOf)) return [];
    const held = new Map<string, Prisma.Decimal>();
    const add = (batchId: string, qty: Prisma.Decimal.Value) =>
      held.set(batchId, (held.get(batchId) ?? new Prisma.Decimal(0)).add(qty));
    for (const item of order.items) {
      for (const a of item.allocations) add(a.inventoryBatchId, a.qty);
    }
    const drawn = await db.inventoryMovement.findMany({
      where: { referenceId: order.id, movementType: 'SALE' },
      select: { batchId: true, qtyDelta: true },
    });
    for (const m of drawn) add(m.batchId, m.qtyDelta);

    const out: {
      drawId: string;
      sourceId: string;
      productId: string;
      batchId: string;
      qty: Prisma.Decimal;
      unitCostEgp: Prisma.Decimal;
    }[] = [];
    for (const item of order.items) {
      const sourceId = sourceOf(item);
      if (!sourceId) continue;
      for (const a of item.allocations) {
        const left = held.get(a.inventoryBatchId) ?? new Prisma.Decimal(0);
        const qty = Prisma.Decimal.min(a.qty, left);
        if (!qty.gt(0)) continue;
        held.set(a.inventoryBatchId, left.sub(qty));
        out.push({
          drawId: a.id,
          sourceId,
          productId: item.productId,
          batchId: a.inventoryBatchId,
          qty,
          unitCostEgp: a.unitCostEgp,
        });
      }
    }
    return out;
  }

  /**
   * The units a cancelled sale leaves at the shop, as samples again (§4,
   * owner 2026-12-30): one open samples order per samples order they were
   * bought from, dated the day they were left there and at the cost they left
   * at. No stock moves — they are not on our shelf, and never came back to
   * it. No price: the one agreed went with the sale. The cancelled order keeps
   * its lines as the record of what it was, and counts in nothing.
   */
  private async leaveWithShop(
    tx: Db,
    order: {
      id: string;
      orderNo: string;
      customerId: string;
      channel: string;
      currency: string;
    },
    held: Awaited<ReturnType<SalesService['heldBeforeSale']>>,
    actorId: string,
  ) {
    const made: {
      id: string;
      orderNo: string;
      lines: { productId: string; quantity: number }[];
      costEgp: number;
    }[] = [];
    for (const sourceId of new Set(held.map((h) => h.sourceId))) {
      const source = await tx.saleOrder.findUniqueOrThrow({
        where: { id: sourceId },
        select: {
          samplesLeftAt: true,
          samplesRemindedAt: true,
          orderedAt: true,
          branchId: true,
        },
      });
      const leftAt = source.samplesLeftAt ?? source.orderedAt;
      const mine = held.filter((h) => h.sourceId === sourceId);
      const products = [...new Set(mine.map((h) => h.productId))].map(
        (productId) => {
          const draws = mine.filter((h) => h.productId === productId);
          return {
            productId,
            draws,
            quantity: draws.reduce(
              (s, d) => s.add(d.qty),
              new Prisma.Decimal(0),
            ),
          };
        },
      );
      const created = await tx.saleOrder.create({
        data: {
          orderNo: await this.nextOrderNo(tx),
          customerId: order.customerId,
          // Where they are: the branch they were left at.
          branchId: source.branchId,
          channel: order.channel,
          currency: order.currency,
          status: SAMPLES_OPEN_STATUS,
          orderedAt: leftAt,
          samplesLeftAt: leftAt,
          samplesRemindedAt: source.samplesRemindedAt,
          subtotal: 0,
          discount: 0,
          total: 0,
          outstanding: 0,
          createdBy: actorId,
          items: {
            create: products.map((p) => ({
              productId: p.productId,
              quantity: p.quantity,
              unitPrice: 0,
              discount: 0,
              lineTotal: 0,
              allocations: {
                create: p.draws.map((d) => ({
                  inventoryBatchId: d.batchId,
                  qty: d.qty,
                  unitCostEgp: d.unitCostEgp,
                  cogsEgp: d.qty.mul(d.unitCostEgp).toDecimalPlaces(2),
                })),
              },
            })),
          },
        },
        select: { id: true, orderNo: true },
      });
      made.push({
        ...created,
        lines: products.map((p) => ({
          productId: p.productId,
          quantity: Number(p.quantity),
        })),
        costEgp: Number(
          mine
            .reduce(
              (s, d) => s.add(d.qty.mul(d.unitCostEgp).toDecimalPlaces(2)),
              new Prisma.Decimal(0),
            )
            .toFixed(2),
        ),
      });
    }
    return made;
  }

  /** Put units back on the shelf of the batch they left, and say so. */
  private async sampleBack(
    tx: Db,
    orderId: string,
    batchId: string,
    qty: Prisma.Decimal,
    actorId: string,
  ) {
    await tx.inventoryBatch.update({
      where: { id: batchId },
      data: {
        saleableQty: { increment: qty },
        remainingQty: { increment: qty },
      },
    });
    await tx.inventoryMovement.create({
      data: {
        batchId,
        movementType: 'SAMPLE_BACK',
        qtyDelta: qty,
        referenceType: 'SAMPLES_ORDER',
        referenceId: orderId,
        createdBy: actorId,
      },
    });
  }

  /**
   * "They're buying" (§4, samples at shops; owner 2026-10-18, round 2): the
   * normal New Order popup, pre-filled from the samples and saved with
   * whatever lines the partner left in it — a lowered quantity, a removed
   * line, a raised quantity, a product that never went out, any price and
   * discount a sale may have.
   *
   * Converted **in place**: the same order, the same ORD number, becomes a
   * CONFIRMED sale dated the day chosen (today unless an earlier day is
   * entered; never before the samples were left, never in the future), with
   * exactly those lines. Per product (`planSamplesConversion`):
   * - the units kept are taken from the ones that went out, oldest batch
   *   first, at the cost they left at — no second movement, they already left;
   * - the units not kept go back to the batch each came from (SAMPLE_BACK);
   * - anything beyond what went out is drawn FIFO from the shelf
   *   (`drawFifo`, as confirming a sale draws), after checking the shelf of
   *   that day has it — `SAMPLES_EXTRA_NOT_IN_STOCK` for a sample product,
   *   `NOT_ENOUGH_STOCK` for one that never went out.
   *
   * Nothing on the sale at all is refused with `SAMPLES_NOTHING_KEPT`, which
   * points at "Returned": saving a sale should never quietly record a return.
   * All in one transaction, or none of it.
   *
   * **Keep as sample** (owner 2026-10-27): units not on the sale of a product
   * in `keepAsSample` stay at the shop. Then the order cannot become the sale
   * — it still holds samples — so the sale is a new order, made exactly as
   * New Order makes one from samples (its lines of the samples' products
   * bought from this order, `moveSamplesInto`), and the units neither bought
   * nor kept go back to the shelf first. The samples order stays open with
   * what is kept (day left and reminder unchanged). GUESS: with nothing kept,
   * it converts in place as before. A retry with the same `Idempotency-Key`
   * answers with the sale already made.
   */
  async convertSamples(
    id: string,
    body: SamplesConversionInput,
    actorId: string,
    idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim() || undefined;
    if (key) {
      const existing = await this.findByKey(actorId, key);
      if (existing) return existing;
    }
    const keep: unknown = body?.keepAsSample;
    if (
      keep !== undefined &&
      (!Array.isArray(keep) || keep.some((p) => typeof p !== 'string'))
    ) {
      throw refuseShape('keepAsSample', 'keepAsSample must be product ids.');
    }
    // A new order number can lose a race, as on any new sale (`create`).
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.convertSamplesOnce(id, body, actorId, key);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        if (key) {
          const existing = await this.findByKey(actorId, key);
          if (existing) return existing;
        }
        if (attempt >= ORDER_NUMBER_ATTEMPTS) throw e;
      }
    }
  }

  private async convertSamplesOnce(
    id: string,
    body: SamplesConversionInput,
    actorId: string,
    idempotencyKey: string | undefined,
  ) {
    const fromBalance = balanceAsked(body);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const order = await this.claimOpenSamples(tx, id);
      const shop = order.customer.displayName;

      if (
        body?.customerId !== undefined &&
        body.customerId !== null &&
        body.customerId !== order.customerId
      ) {
        throw samplesOtherShop(order.orderNo, shop);
      }
      if (!Array.isArray(body?.items) || body.items.length === 0) {
        throw badRequest(
          'SAMPLES_NOTHING_KEPT',
          `Nothing is on the sale from ${order.orderNo}. If every sample came back, record "Returned".`,
          { order: order.orderNo },
        );
      }
      const channel = body.channel ?? order.channel;
      if (channel !== 'B2B' && channel !== 'B2C') {
        throw refuseShape('channel', 'channel must be B2B or B2C.');
      }
      const currency = body.currency ?? order.currency;

      // The day the shop bought: today unless an earlier day is entered,
      // never one that has not come, and never before the samples were left.
      const day = chosenDay(body.orderedOn, 'SALE_MADE');
      const leftOn = businessDay(order.samplesLeftAt ?? order.orderedAt);
      if (day < leftOn) throw samplesSaleBeforeLeft(order.orderNo, leftOn, day);
      // Samples kept open in a remainder are its to sell only from the day it
      // was kept open (§8, decision 2026-12-01, scenario S15e).
      const remainderDraws = await tx.saleItemAllocation.findMany({
        where: {
          saleItem: { saleOrderId: order.id },
          inventoryBatch: { cycle: { kind: 'REMAINDER' } },
        },
        select: {
          inventoryBatch: {
            select: {
              cycle: { select: { kind: true, code: true, startedOn: true } },
            },
          },
        },
      });
      for (const d of remainderDraws ?? []) {
        // (A test's stand-in may answer without the batch: nothing to check.)
        const owner = (d as Partial<typeof d>).inventoryBatch?.cycle;
        const before = owner ? remainderDateRefusal(owner, day) : null;
        if (before) throw before;
      }
      const cutoff = receivedCutoff(day);

      // The lines are this order's own: a tag naming a samples order is New
      // Order's, and here every sample product's line is bought from this one.
      const items = body.items.map((item) => ({
        productId: item?.productId,
        quantity: item?.quantity,
        unitPrice: item?.unitPrice,
        discount: item?.discount,
      }));
      await this.checkLines(tx, items);
      const { itemsData, subtotal } = saleLines(items);

      // Every batch these products sit on, locked once before anything moves
      // (§3, 2026-11-29): samples going back and extra drawn from the shelf
      // then happen under one lock, taken in id order.
      await lockBatchesOf(tx, [
        ...items.map((i) => String(i.productId)),
        ...order.items.map((i) => i.productId),
      ]);

      // Oldest batch first within each product, across every line of it.
      const plan = planSamplesConversion(sampleDrawsOf(order), items);

      // More than went out comes from the shelf of the sale's day — and the
      // shelf must have it, said before anything moves.
      for (const p of plan.products) {
        if (!p.extra.gt(0)) continue;
        const available = await availableQty(
          tx,
          p.productId,
          undefined,
          cutoff,
        );
        if (p.extra.lte(available)) continue;
        const product = await tx.product.findUnique({
          where: { id: p.productId },
          select: { name: true },
        });
        const name = product?.name ?? 'that product';
        if (p.out.gt(0)) {
          const wanted = p.out.add(p.extra);
          throw badRequest(
            'SAMPLES_EXTRA_NOT_IN_STOCK',
            `${p.out.toString()} of ${name} went out as samples; selling ` +
              `${wanted.toString()} needs ${p.extra.toString()} more from the ` +
              `shelf, and only ${available.toString()} is there.`,
            {
              product: name,
              out: p.out.toString(),
              wanted: wanted.toString(),
              extra: p.extra.toString(),
              available: available.toString(),
            },
          );
        }
        throw notEnoughStock(name, available, p.extra, day, cutoff);
      }

      // Kept as samples (owner 2026-10-27): the order stays samples, and the
      // sale is a new order made from it.
      const keep = new Set(body.keepAsSample ?? []);
      if (
        plan.products.some((p) => keep.has(p.productId) && p.out.gt(p.kept))
      ) {
        const part = await this.buyPartOfSamples(
          tx,
          order,
          plan,
          keep,
          { channel, currency, day, items },
          actorId,
          idempotencyKey,
        );
        return {
          kind: 'split' as const,
          ...part,
          balance: fromBalance
            ? await this.payFromBalanceWithin(tx, part.created.id)
            : NOTHING_USED,
        };
      }

      // The samples' lines give way to the sale's: their draws are replaced
      // by the plan's, and whatever is not kept goes back to its batch.
      const itemIds = order.items.map((i) => i.id);
      await tx.saleItemAllocation.deleteMany({
        where: { saleItemId: { in: itemIds } },
      });
      await tx.saleItem.deleteMany({ where: { id: { in: itemIds } } });
      for (const p of plan.products) {
        for (const b of p.back) {
          await this.sampleBack(tx, order.id, b.batchId, b.qty, actorId);
        }
      }

      let keptCogs = new Prisma.Decimal(0);
      const fromShelf: {
        id: string;
        productId: string;
        quantity: Prisma.Decimal;
        product: { name: string };
      }[] = [];
      for (const [i, row] of itemsData.entries()) {
        const item = await tx.saleItem.create({
          data: { ...row, saleOrderId: order.id },
          include: { product: { select: { name: true } } },
        });
        for (const k of plan.lines[i].fromSamples) {
          keptCogs = keptCogs.add(k.cogsEgp);
          await tx.saleItemAllocation.create({
            data: {
              saleItemId: item.id,
              inventoryBatchId: k.batchId,
              qty: k.qty,
              unitCostEgp: k.unitCostEgp,
              cogsEgp: k.cogsEgp,
            },
          });
        }
        if (plan.lines[i].fromShelf.gt(0)) {
          fromShelf.push({
            id: item.id,
            productId: item.productId,
            quantity: plan.lines[i].fromShelf,
            product: item.product,
          });
        }
      }

      const orderedAt = instantOfDay(day);
      const now = new Date();
      const drawn =
        fromShelf.length > 0
          ? await this.drawFifo(
              tx,
              { id: order.id, orderedAt, createdAt: now, items: fromShelf },
              actorId,
              { movementType: 'SALE', referenceType: 'SALE_ORDER' },
            )
          : null;

      const updated = await tx.saleOrder.update({
        where: { id: order.id },
        data: {
          status: 'CONFIRMED',
          channel,
          currency,
          // Dated the day the shop bought: revenue, COGS and the debt start
          // then, not the day the samples were left.
          orderedAt,
          samplesDecidedAt: now,
          subtotal,
          discount: 0,
          total: subtotal,
          outstanding: subtotal,
        },
        include: { items: true, customer: true },
      });
      const totalCogs = keptCogs.add(drawn?.totalCogs ?? 0);
      return {
        kind: 'inPlace' as const,
        balance: fromBalance
          ? await this.payFromBalanceWithin(tx, order.id)
          : NOTHING_USED,
        data: updated,
        lowStock: drawn?.lowStock ?? [],
        audit: {
          actorUserId: actorId,
          action: 'SAMPLES_BOUGHT',
          entityType: 'SaleOrder',
          entityId: order.id,
          beforeJson: {
            status: SAMPLES_OPEN_STATUS,
            lines: order.items.map((i) => ({
              productId: i.productId,
              quantity: Number(i.quantity),
            })),
          },
          afterJson: {
            status: 'CONFIRMED',
            total: Number(subtotal),
            cogs: Number(totalCogs),
            products: plan.products.map((p) => ({
              productId: p.productId,
              out: Number(p.out),
              kept: Number(p.kept),
              back: Number(p.out.sub(p.kept)),
              fromShelf: Number(p.extra),
            })),
          },
        },
      };
    });

    if (outcome.kind === 'split') {
      const { created, confirmed, returned, samplesOrder } = outcome;
      await this.audit.log({
        actorUserId: actorId,
        action: 'CREATE',
        entityType: 'SaleOrder',
        entityId: created.id,
        afterJson: created,
      });
      await this.logConfirmed(confirmed);
      if (returned) await this.audit.log(returned);
      await this.logBalance(outcome.balance, actorId);
      await notifyLowStock(this.prisma, this.notifications, confirmed.lowStock);
      await this.announceSale(created.id, actorId);
      return {
        data: {
          ...afterBalance(confirmed.data, outcome.balance),
          customer: created.customer,
          samples: null,
          samplesOrder,
        },
      };
    }

    await this.audit.log(outcome.audit);
    await this.logBalance(outcome.balance, actorId);
    await notifyLowStock(this.prisma, this.notifications, outcome.lowStock);
    // Samples bought are a sale from now on (§4).
    await this.announceSale(outcome.data.id, actorId);
    return {
      data: {
        ...afterBalance(outcome.data, outcome.balance),
        samples: samplesSummary(outcome.data),
      },
    };
  }

  /**
   * "They're buying" with some units kept as samples (owner 2026-10-27): the
   * units neither bought nor kept go back to the shelf (newest first, as
   * a lowered line's always did), then the sale is made as New Order makes a
   * sale from samples — `prepareDraft` and `confirmWithin`, every line of a
   * product that went out on this order bought from it — so the kept units
   * stay on this order, open.
   */
  private async buyPartOfSamples(
    tx: Db,
    order: Awaited<ReturnType<SalesService['readOpenSamples']>>,
    plan: ReturnType<typeof planSamplesConversion>,
    keep: ReadonlySet<string>,
    sale: {
      channel: string;
      currency: string;
      day: string;
      items: CreateSaleOrderInput['items'];
    },
    actorId: string,
    idempotencyKey: string | undefined,
  ) {
    const returned: { productId: string; returned: number }[] = [];
    for (const p of plan.products) {
      if (keep.has(p.productId) || p.back.length === 0) continue;
      let units = new Prisma.Decimal(0);
      for (const b of p.back) {
        await this.takeFromSamples(tx, order, p.productId, b.batchId, b.qty);
        await this.sampleBack(tx, order.id, b.batchId, b.qty, actorId);
        units = units.add(b.qty);
      }
      returned.push({ productId: p.productId, returned: Number(units) });
    }
    if (returned.length > 0) await this.settleSamplesLeft(tx, order);

    const wentOut = new Set(
      plan.products.filter((p) => p.out.gt(0)).map((p) => p.productId),
    );
    const draft = await this.prepareDraft(
      tx,
      {
        customerId: order.customerId,
        channel: sale.channel,
        currency: sale.currency,
        orderedOn: sale.day,
        confirm: true,
        items: sale.items.map((item) =>
          wentOut.has(item.productId)
            ? { ...item, fromSamplesOrderId: order.id }
            : item,
        ),
      },
      actorId,
      idempotencyKey,
    );
    const created = await tx.saleOrder.create({
      data: draft,
      include: { items: true, customer: true },
    });
    const confirmed = await this.confirmWithin(
      tx,
      created.id,
      actorId,
      created.version,
    );
    return {
      created,
      confirmed,
      samplesOrder: { id: order.id, orderNo: order.orderNo },
      returned:
        returned.length > 0
          ? ({
              actorUserId: actorId,
              action: 'SAMPLES_PART_RETURNED',
              entityType: 'SaleOrder',
              entityId: order.id,
              beforeJson: { status: SAMPLES_OPEN_STATUS },
              afterJson: { status: SAMPLES_OPEN_STATUS, lines: returned },
            } satisfies AuditEntry)
          : null,
    };
  }

  /**
   * "Returned" (§4, samples at shops). Without `lines`, every sample comes
   * back, as it always did (Cancel on samples, an older client).
   *
   * With `lines` (owner 2026-10-28, "Return some samples, not all"), only
   * those units come back — each to the batch it left, at the cost it left
   * at (`planSamplesReturn`: the oldest-received stay, as when the shop buys
   * part) — and the rest stay samples on the same order, its day left and
   * reminder unchanged. Every unit back → SAMPLES_RETURNED, as before.
   *
   * Refused, coded: lines that are not a list, or a line with no product id
   * (`VALIDATION_FAILED`); no line (`SAMPLES_RETURN_NOTHING`); 0 or less
   * (`QTY_NOT_POSITIVE`); a product the order holds none of
   * (`SAMPLES_RETURN_PRODUCT_NOT_OUT`); more than is out, two lines of one
   * product added together (`SAMPLES_RETURN_MORE_THAN_OUT`); another shop
   * named (`SAMPLES_OTHER_SHOP`); the order changed since `version` was read
   * (`ORDER_VERSION_CONFLICT`); decided already (`SAMPLES_ALREADY_DECIDED`).
   */
  async returnSamples(id: string, actorId: string, body?: SamplesReturnInput) {
    const asked = returnShape(body);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const order = await this.claimOpenSamples(tx, id, asked.version);
      if (asked.customerId && asked.customerId !== order.customerId) {
        throw samplesOtherShop(order.orderNo, order.customer.displayName);
      }
      if (!asked.lines) {
        return this.returnAllWithin(tx, order, actorId, new Date());
      }
      const plan = planSamplesReturn(
        sampleDrawsOf(order),
        await this.checkReturned(tx, order, asked.lines),
      );
      if (plan.all) {
        return this.returnAllWithin(tx, order, actorId, new Date());
      }
      return this.returnPartWithin(tx, order, plan, actorId);
    });
    await this.audit.log(outcome.audit);
    return { data: { ...outcome.data, samples: samplesSummary(outcome.data) } };
  }

  /**
   * The units a partial return names, per product, each checked against
   * what the order holds now — the read taken under the claim, so a second
   * return sees what the first one left.
   */
  private async checkReturned(
    db: Db,
    order: Awaited<ReturnType<SalesService['readOpenSamples']>>,
    lines: { productId: string; quantity: Prisma.Decimal }[],
  ) {
    const out = new Map<string, Prisma.Decimal>();
    for (const d of sampleDrawsOf(order)) {
      out.set(
        d.productId,
        (out.get(d.productId) ?? new Prisma.Decimal(0)).add(d.qty),
      );
    }
    const nameOf = async (productId: string) =>
      order.items.find((i) => i.productId === productId)?.product.name ??
      (
        await db.product.findUnique({
          where: { id: productId },
          select: { name: true },
        })
      )?.name ??
      'that product';
    const back = new Map<string, Prisma.Decimal>();
    for (const line of lines) {
      if (!line.quantity.gt(0)) {
        throw badRequest(
          'QTY_NOT_POSITIVE',
          `Invalid quantity for product ${line.productId}: must be greater than 0`,
        );
      }
      if (!out.has(line.productId)) {
        const product = await nameOf(line.productId);
        throw badRequest(
          'SAMPLES_RETURN_PRODUCT_NOT_OUT',
          `${order.orderNo} holds no ${product} as a sample, so none can come back.`,
          { order: order.orderNo, product },
        );
      }
      back.set(
        line.productId,
        (back.get(line.productId) ?? new Prisma.Decimal(0)).add(line.quantity),
      );
    }
    for (const [productId, qty] of back) {
      const units = out.get(productId)!;
      if (qty.gt(units)) {
        throw badRequest(
          'SAMPLES_RETURN_MORE_THAN_OUT',
          `Only ${units.toString()} of ${await nameOf(productId)} went out on ${order.orderNo}; ${qty.toString()} cannot come back.`,
          {
            order: order.orderNo,
            product: await nameOf(productId),
            out: units.toString(),
            returned: qty.toString(),
          },
        );
      }
    }
    return back;
  }

  /**
   * Some units back on the shelf, the rest still at the shop: each unit
   * comes off the order's draws (`takeFromSamples`), goes back to the batch
   * it left (`sampleBack`, a SAMPLE_BACK movement), and the lines are written
   * as they stand (`settleSamplesLeft`) — the records the data fix of
   * 2026-10-28 (ORD-2026-00006, one Y30) made by hand. The order stays open
   * with its day left and reminder.
   */
  private async returnPartWithin(
    tx: Db,
    order: Awaited<ReturnType<SalesService['readOpenSamples']>>,
    plan: ReturnType<typeof planSamplesReturn>,
    actorId: string,
  ) {
    // The batches the units go back to, locked once in id order first (§3,
    // 2026-11-29), so this and a sale on the same batches queue.
    await lockBatches(
      tx,
      plan.products.flatMap((p) => p.back.map((b) => b.batchId)),
    );
    for (const p of plan.products) {
      for (const b of p.back) {
        await this.takeFromSamples(tx, order, p.productId, b.batchId, b.qty);
        await this.sampleBack(tx, order.id, b.batchId, b.qty, actorId);
      }
    }
    await this.settleSamplesLeft(tx, order);
    const data = await tx.saleOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true, customer: true },
    });
    return {
      data,
      audit: {
        actorUserId: actorId,
        action: 'SAMPLES_PART_RETURNED',
        entityType: 'SaleOrder',
        entityId: order.id,
        beforeJson: { status: SAMPLES_OPEN_STATUS },
        afterJson: {
          status: SAMPLES_OPEN_STATUS,
          lines: plan.products.map((p) => ({
            productId: p.productId,
            returned: Number(p.returned),
          })),
        },
      } satisfies AuditEntry,
    };
  }

  /**
   * Everything back on the shelf, each unit to the batch it left. The order
   * ends SAMPLES_RETURNED — not a cancelled sale and not a sale return. Its
   * lines and allocations stay as the record of what went out; that status
   * counts in nothing.
   */
  private async returnAllWithin(
    tx: Db,
    order: Awaited<ReturnType<SalesService['claimOpenSamples']>>,
    actorId: string,
    now: Date,
  ) {
    // Every batch the samples go back to, locked once in id order first (§3,
    // 2026-11-29), so this and a sale on the same batches queue.
    await lockBatches(
      tx,
      order.items.flatMap((i) => i.allocations.map((a) => a.inventoryBatchId)),
    );
    for (const item of order.items) {
      for (const a of item.allocations) {
        await this.sampleBack(
          tx,
          order.id,
          a.inventoryBatchId,
          new Prisma.Decimal(a.qty),
          actorId,
        );
      }
    }
    const data = await tx.saleOrder.update({
      where: { id: order.id },
      data: { status: 'SAMPLES_RETURNED', samplesDecidedAt: now },
      include: { items: true, customer: true },
    });
    return {
      data,
      audit: {
        actorUserId: actorId,
        action: 'SAMPLES_RETURNED',
        entityType: 'SaleOrder',
        entityId: order.id,
        beforeJson: { status: SAMPLES_OPEN_STATUS },
        afterJson: {
          status: 'SAMPLES_RETURNED',
          lines: order.items.map((i) => ({
            productId: i.productId,
            returned: Number(i.quantity),
          })),
        },
      },
    };
  }

  /**
   * "Write off": the shop kept them or they were lost. The units never come
   * back to the shelf; their landed cost — on the allocations, at the cost
   * they left at — becomes a cost of the cycle each batch came from, read
   * through `samplesWrittenOffEgp` by settlement, the dashboard and the P&L
   * alike. No money moves, so no ledger row is written (§9: a loss is not
   * money moving).
   */
  async writeOffSamples(
    id: string,
    body: { reason?: unknown } | undefined,
    actorId: string,
  ) {
    const reason =
      typeof body?.reason === 'string'
        ? body.reason.trim().slice(0, 500)
        : null;
    const outcome = await this.prisma.$transaction(async (tx) => {
      const order = await this.claimOpenSamples(tx, id);
      const cost = order.items
        .flatMap((i) => i.allocations)
        .reduce((s, a) => s.add(a.cogsEgp), new Prisma.Decimal(0));
      const data = await tx.saleOrder.update({
        where: { id: order.id },
        data: { status: 'SAMPLES_WRITTEN_OFF', samplesDecidedAt: new Date() },
        include: { items: true, customer: true },
      });
      return {
        data,
        audit: {
          actorUserId: actorId,
          action: 'SAMPLES_WRITTEN_OFF',
          entityType: 'SaleOrder',
          entityId: order.id,
          beforeJson: { status: SAMPLES_OPEN_STATUS },
          afterJson: {
            status: 'SAMPLES_WRITTEN_OFF',
            costEgp: Number(cost),
            ...(reason ? { reason } : {}),
          },
        },
      };
    });
    await this.audit.log(outcome.audit);
    return { data: { ...outcome.data, samples: samplesSummary(outcome.data) } };
  }

  /**
   * The samples reminder (DECIDED, owner 2026-10-18; 10 days since
   * 2026-12-30): once samples have been at a shop more than
   * `SAMPLES_LONG_DAYS` days, every active core partner is told "Samples at
   * <shop> for <n> days", linking to the order.
   * Then again every `SAMPLES_REMIND_AGAIN_DAYS` days until the shop decides
   * (owner 2026-12-30: "you should keep getting alerts if you did not act").
   * The order records when it was last sent (`samplesRemindedAt`), claimed by
   * an update that only one run can win, so the morning job and a `@Cron` on
   * a long-lived host never both send it.
   * A decided order is never reminded.
   *
   * Run by the daily job (`GET /jobs/overdue-payments`, the `@Cron` in
   * `OverdueScheduler`). The notification goes after the claim, outside any
   * transaction, through NotificationsService — which also pushes it.
   */
  async notifySamplesReminders(now = new Date()) {
    const open = await this.prisma.saleOrder.findMany({
      where: {
        status: SAMPLES_OPEN_STATUS,
        samplesLeftAt: { not: null },
      },
      select: {
        id: true,
        orderNo: true,
        status: true,
        samplesLeftAt: true,
        samplesRemindedAt: true,
        customerId: true,
        customer: { select: { displayName: true } },
        items: { select: { quantity: true } },
      },
    });
    const due = samplesRemindersDue(open, now);
    if (due.length === 0) return { samplesDue: 0, notifications: 0 };

    const partners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      select: { id: true },
    });
    const userIds = partners.map((u) => u.id);
    if (userIds.length === 0)
      return { samplesDue: due.length, notifications: 0 };

    // Due again only when the last one went a week ago or more.
    const remindedBefore = endOfBusinessDay(
      addDays(businessDay(now), -SAMPLES_REMIND_AGAIN_DAYS),
    );
    let notifications = 0;
    for (const order of due) {
      const claimed = await this.prisma.saleOrder.updateMany({
        where: {
          id: order.id,
          status: SAMPLES_OPEN_STATUS,
          OR: [
            { samplesRemindedAt: null },
            { samplesRemindedAt: { lt: remindedBefore } },
          ],
        },
        data: { samplesRemindedAt: now },
      });
      if (claimed.count === 0) continue;
      const units = order.items
        .reduce((s, i) => s.add(i.quantity), new Prisma.Decimal(0))
        .toString();
      await this.notifications.createForMultipleUsers(userIds, {
        eventType: 'SAMPLES_REMINDER',
        code: 'SAMPLES_AT_SHOP_REMINDER',
        params: {
          shop: order.customer.displayName,
          // How long they have been there, which is more than the limit when
          // the order was entered late.
          days: daysAtShop(order.samplesLeftAt!, now),
          order: order.orderNo,
          units,
        },
        payload: {
          orderId: order.id,
          customerId: order.customerId,
        },
      });
      notifications += userIds.length;
    }
    return { samplesDue: due.length, notifications };
  }

  async cancelOrder(id: string, actorId: string) {
    // Cancel on samples still at the shop is "Returned" (§4, samples at
    // shops): the units come back to the shelf, and the order ends as
    // returned samples — never as a cancelled sale it never was.
    const peek = isUuid(id)
      ? await this.prisma.saleOrder.findUnique({
          where: { id },
          select: { status: true },
        })
      : null;
    if (peek?.status === SAMPLES_OPEN_STATUS) {
      return this.returnSamples(id, actorId);
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      // The sale before its batches, as a return takes them, so the two queue.
      if (isUuid(id)) {
        await tx.$queryRaw`SELECT id FROM sale_orders WHERE id = ${id}::uuid FOR UPDATE`;
      }
      const order = await tx.saleOrder.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              allocations: true,
              returnItems: { select: { id: true }, take: 1 },
            },
          },
        },
      });
      if (!order) throw notFound('order');
      if (order.status === 'CANCELLED' || order.status === 'RETURNED') {
        throw badRequest(
          'ORDER_ALREADY_CLOSED',
          'Order is already cancelled/returned',
        );
      }
      // Samples the shop already decided on: returned or written off. Cancel
      // would put back stock that is already back, or never coming back.
      if (isSamplesStatus(order.status)) throw notOpenSamples(order);

      // Part of it already came back (2026-12-24): the units below go back
      // whole, so that part would be on the shelf twice. The rest is a return.
      if (order.items.some((i) => (i.returnItems ?? []).length > 0)) {
        throw badRequest(
          'ORDER_PARTLY_RETURNED',
          `Part of ${order.orderNo} was already returned, so it cannot be cancelled. Record a return for the rest instead.`,
          { order: order.orderNo },
        );
      }

      // DECIDED 2026-08-23: an order that has been paid against cannot be
      // cancelled.
      //
      // Cancelling put the stock back and marked the order dead, and did
      // nothing at all about the money. The allocation stayed pointing at the
      // cancelled order: it cleared nothing, could not be applied anywhere
      // else, and still read as collected — the order vanished from what the
      // shop owed while their payment stayed spent on it.
      //
      // Money coming back is a refund, and a refund is a return: goods, cost
      // and cash all move together there. Cancelling is for an order that
      // never happened.
      //
      // Paid from his balance is not that (§7c, owner 2026-12-30): no cash
      // came for this order, so nothing has to go back. The money is his
      // balance again, below.
      const paid = await tx.paymentAllocation.aggregate({
        where: { saleOrderId: id, appliedOn: null },
        _sum: { amount: true },
      });
      const paidAmount = Number(paid._sum.amount ?? 0);
      if (paidAmount > 0) {
        throw badRequest(
          'ORDER_PAID_CANNOT_CANCEL',
          `${paidAmount.toFixed(2)} has already been paid against ${order.orderNo}, ` +
            'so it cannot be cancelled. Record a return instead, which refunds the ' +
            'money and puts the stock back.',
          { paid: paidAmount.toFixed(2), order: order.orderNo },
        );
      }

      const fromBalance = await tx.paymentAllocation.findMany({
        where: { saleOrderId: id, appliedOn: { not: null } },
        select: { amount: true, payment: { select: { status: true } } },
      });
      // A reversed payment's money never came in, so it goes back to nobody.
      const toBalance = fromBalance
        .filter((a) => a.payment.status === 'RECORDED')
        .reduce((s, a) => s.add(a.amount), new Prisma.Decimal(0));
      if (fromBalance.length > 0) {
        await tx.paymentAllocation.deleteMany({
          where: { saleOrderId: id, appliedOn: { not: null } },
        });
      }

      // The batches going back, locked once in id order before any of them
      // is written (§3, 2026-11-29), so a cancel and a sale on the same
      // batches queue rather than deadlock.
      await lockBatches(
        tx,
        order.items.flatMap((i) =>
          i.allocations.map((a) => a.inventoryBatchId),
        ),
      );

      // Units the shop already held as samples are still there (§4, owner
      // 2026-12-30): they go back to being samples, not onto our shelf.
      const held = await this.heldBeforeSale(tx, order);
      const stays = new Map(held.map((h) => [h.drawId, h.qty]));

      // Release any reservations/allocations
      for (const item of order.items) {
        for (const alloc of item.allocations) {
          const back = new Prisma.Decimal(alloc.qty).sub(
            stays.get(alloc.id) ?? 0,
          );
          if (!back.gt(0)) continue;
          // Restore batch quantities
          await tx.inventoryBatch.update({
            where: { id: alloc.inventoryBatchId },
            data: {
              saleableQty: { increment: back },
              remainingQty: { increment: back },
            },
          });

          // Create release movement
          await tx.inventoryMovement.create({
            data: {
              batchId: alloc.inventoryBatchId,
              movementType: 'RELEASE',
              qtyDelta: back,
              referenceType: 'SALE_ORDER_CANCEL',
              referenceId: id,
              createdBy: actorId,
            },
          });
        }
      }

      // A cancelled order owes nothing (check-data 12.2). Only an order with
      // nothing paid against it reaches here, so the whole balance goes; the
      // total stays as the record of what the order was.
      const updated = await tx.saleOrder.update({
        where: { id },
        data: { status: 'CANCELLED', outstanding: 0 },
      });
      const withShop =
        held.length > 0
          ? await this.leaveWithShop(tx, order, held, actorId)
          : [];

      return {
        withShop,
        audit: {
          actorUserId: actorId,
          action: 'CANCEL',
          entityType: 'SaleOrder',
          entityId: id,
          beforeJson: { status: order.status },
          afterJson: {
            status: 'CANCELLED',
            ...(toBalance.gt(0) ? { backToBalance: toBalance.toFixed(2) } : {}),
            ...(withShop.length > 0
              ? {
                  stillWithShop: withShop.map(({ id: at, orderNo, lines }) => ({
                    id: at,
                    orderNo,
                    lines,
                  })),
                }
              : {}),
          },
        },
        data: {
          ...updated,
          backToBalance: toBalance.toFixed(2),
          stillWithShop: withShop.map((w) => ({
            id: w.id,
            orderNo: w.orderNo,
            units: w.lines.reduce((s, l) => s + l.quantity, 0),
          })),
        },
        // Paid from his balance, it is PAID or part paid, and was a sale too.
        wasConfirmed: order.status !== 'DRAFT',
      };
    });

    // The audit row is written after the commit. `this.audit` uses the outer
    // client, and `connection_limit: 1` means a transaction holds the only
    // connection there is — an audit write from inside waits for one that
    // cannot arrive until the transaction ends, and the transaction cannot
    // end until it returns. P2028 at exactly the ceiling, every time.
    await this.audit.log(outcome.audit);
    for (const w of outcome.withShop) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'LEAVE_SAMPLES',
        entityType: 'SaleOrder',
        entityId: w.id,
        afterJson: {
          status: SAMPLES_OPEN_STATUS,
          costAtShopEgp: w.costEgp,
          lines: w.lines,
          // Not left today: still there after the sale of them was cancelled.
          afterCancelled: {
            id: outcome.data.id,
            orderNo: outcome.data.orderNo,
          },
        },
      });
    }
    // A draft never was a sale; samples "Returned" have their own story (§4).
    if (outcome.wasConfirmed) {
      const order = outcome.data;
      await tellOtherPartners(
        this.prisma,
        this.notifications,
        actorId,
        async () => {
          const shop = await this.prisma.customer.findUnique({
            where: { id: order.customerId },
            select: { displayName: true },
          });
          return cancelNews({
            id: order.id,
            orderNo: order.orderNo,
            total: order.total,
            customerId: order.customerId,
            shop: shop?.displayName ?? '—',
          });
        },
      );
    }
    return { data: outcome.data };
  }
}
