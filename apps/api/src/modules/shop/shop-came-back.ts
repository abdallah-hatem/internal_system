// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type and the select is a constant; neither is data access
import { Prisma } from '@prisma/client';
import type {
  OfficeShopOrder,
  PublicShopOrder,
  ShopOrderStatus,
  ShopPaymentMethod,
  ShopReturnCondition,
} from '../../shared-contract/shop';
import { saleIsOver } from './shop-cash';
import { feeGivenBack, feeWithUs, type FeeRow } from './shop-fee';

/**
 * What came back of a shop order (BUSINESS_LOGIC §24, 2026-12-27).
 *
 * Read from the sale's own returns and from nowhere else, so a return recorded
 * by hand on the Sales page says the same on both order pages, in the email
 * and in the WhatsApp text as one recorded with the order's Return button.
 */
const PRODUCT = { select: { name: true, nameAr: true } } as const;
export const SALE_RETURNS_SELECT = {
  items: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      quantity: true,
      product: PRODUCT,
      returnItems: { select: { qty: true } },
    },
  },
  returns: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      reference: true,
      createdAt: true,
      refundMethod: true,
      refundEgp: true,
      items: {
        select: {
          qty: true,
          restocked: true,
          lost: true,
          saleItem: { select: { id: true, product: PRODUCT } },
        },
      },
    },
  },
} satisfies Prisma.SaleOrderSelect;

type SaleReturns = Prisma.SaleOrderGetPayload<{
  select: typeof SALE_RETURNS_SELECT;
}>;
type Return = SaleReturns['returns'][number];
type SaleStatus = Prisma.SaleOrderGetPayload<{
  select: { status: true };
}>['status'];

export interface CameBackOrder {
  status: ShopOrderStatus;
  paymentMethod: ShopPaymentMethod;
  events: readonly {
    status: ShopOrderStatus;
    saleReturnId: string | null;
  }[];
  saleOrder: (SaleReturns & { status: SaleStatus }) | null;
  feeRows: readonly FeeRow[];
}

const ZERO = new Prisma.Decimal(0);

export const conditionOf = (unit: {
  restocked: boolean;
  lost: boolean;
}): ShopReturnCondition =>
  unit.restocked ? 'GOOD' : unit.lost ? 'LOST' : 'DAMAGED';

/** Money that left with a return. A credit note only lowered what the sale owed. */
const sentBack = (r: Pick<Return, 'refundMethod' | 'refundEgp'>) =>
  r.refundMethod === 'CASH' ? r.refundEgp : ZERO;

/** Units per product and, for the office, per condition. A line sold from two batches comes back as one. */
function linesOf(returns: readonly Return[], byCondition: boolean) {
  const lines = new Map<
    string,
    {
      name: string;
      nameAr: string | null;
      qty: Prisma.Decimal;
      condition: ShopReturnCondition;
    }
  >();
  for (const i of returns.flatMap((r) => r.items)) {
    const condition = conditionOf(i);
    const key = byCondition ? `${i.saleItem.id} ${condition}` : i.saleItem.id;
    const line = lines.get(key);
    lines.set(key, {
      ...i.saleItem.product,
      condition,
      qty: i.qty.add(line?.qty ?? 0),
    });
  }
  return [...lines.values()].map((l) => ({ ...l, qty: l.qty.toNumber() }));
}

/** The statuses in which goods can have come back. A cancelled order's sale was undone before anything left. */
const LEFT: readonly ShopOrderStatus[] = [
  'PAID',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'RETURNED',
];

/** The part of it a buyer is told: what, and how much money went back. */
function told(
  returns: readonly Return[],
  fee: Prisma.Decimal,
): NonNullable<PublicShopOrder['cameBack']> | null {
  if (returns.length === 0 && fee.eq(0)) return null;
  return {
    lines: linesOf(returns, false).map(({ name, nameAr, qty }) => ({
      name,
      nameAr,
      qty,
    })),
    sentBackEgp: returns
      .reduce((sum, r) => sum.add(sentBack(r)), fee)
      .toFixed(2),
    feeSentBack: fee.gt(0),
  };
}

export function cameBack(
  o: CameBackOrder,
): NonNullable<PublicShopOrder['cameBack']> | null {
  if (!LEFT.includes(o.status) || !o.saleOrder) return null;
  return told(o.saleOrder.returns, feeGivenBack(o.feeRows));
}

/** What the last step of the order recorded, for the message that announces it; the whole of it when it recorded none. */
export function justCameBack(
  o: CameBackOrder,
  feeToo: boolean,
): NonNullable<PublicShopOrder['cameBack']> | null {
  const id = o.events.at(-1)?.saleReturnId;
  const one = id && o.saleOrder?.returns.find((r) => r.id === id);
  if (!one) return cameBack(o);
  return told([one], feeToo ? feeGivenBack(o.feeRows) : ZERO);
}

/** Part of it came back: a step of its own in the history, on an order that stays delivered. */
export const isPartReturn = (e: {
  status: ShopOrderStatus;
  saleReturnId: string | null;
}) => e.status === 'DELIVERED' && e.saleReturnId !== null;

/**
 * How a RETURNED order ended. Only a cash order that never arrived was refused
 * at the door; one paid by InstaPay is asked for nothing there, so the courier
 * bringing it back reads as a return (GUESS 2026-12-27).
 */
export function returnedAs(
  o: Pick<CameBackOrder, 'status' | 'paymentMethod' | 'events' | 'saleOrder'>,
): PublicShopOrder['returnedAs'] {
  if (o.status !== 'RETURNED') return null;
  if (o.events.some((e) => e.status === 'DELIVERED')) return 'RETURNED';
  const units = o.saleOrder?.returns.flatMap((r) => r.items) ?? [];
  if (units.length > 0 && units.every((i) => conditionOf(i) === 'LOST')) {
    return 'LOST';
  }
  return o.paymentMethod === 'COD' ? 'REFUSED' : 'RETURNED';
}

/** Every return of the sale, for the office: each with its reference, conditions and money. */
export const returnsOf = (o: CameBackOrder): OfficeShopOrder['returns'] =>
  (o.saleOrder?.returns ?? []).map((r) => ({
    id: r.id,
    reference: r.reference,
    at: r.createdAt.toISOString(),
    lines: linesOf([r], true),
    sentBackEgp: sentBack(r).toFixed(2),
  }));

/** What of a sale is still out: sold less returned, whoever recorded it. */
export const stillOutOf = <
  I extends {
    quantity: Prisma.Decimal;
    returnItems: readonly { qty: Prisma.Decimal }[];
  },
>(
  items: readonly I[],
) =>
  items
    .map((item) => ({
      item,
      out: item.returnItems.reduce(
        (left, r) => left.sub(r.qty),
        new Prisma.Decimal(item.quantity),
      ),
    }))
    .filter((l) => l.out.gt(0));

/** What the Return and Refused at the door pop-ups ask about; null when neither can be pressed. */
export function returnable(
  o: CameBackOrder,
): NonNullable<OfficeShopOrder['returnable']> | null {
  if ((o.status !== 'SHIPPED' && o.status !== 'DELIVERED') || !o.saleOrder) {
    return null;
  }
  return {
    whole: o.status === 'SHIPPED',
    lines: saleIsOver(o.saleOrder.status)
      ? []
      : stillOutOf(o.saleOrder.items).map(({ item, out }) => ({
          saleItemId: item.id,
          ...item.product,
          out: out.toNumber(),
        })),
    feeEgp: feeWithUs(o.feeRows)?.amount.toFixed(2) ?? null,
  };
}
