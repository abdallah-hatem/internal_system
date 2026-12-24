// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type and the select is a constant; neither is data access
import { Prisma } from '@prisma/client';
import { badRequest } from '../../common/api-error';
import type { OfficeShopOrder } from '../../shared-contract/shop';

/**
 * The cash a cash-on-delivery order brings in (BUSINESS_LOGIC §24, 2026-12-24).
 *
 * The buyer may keep only part of the order: the office records the rest as a
 * return on the sale, and the sale owes less. "Delivered" compared what it
 * owed with the goods' price and refused both that and money recorded by hand,
 * for ever. They are told apart here by the payments, not by the amount owed.
 *
 * One definition: what the office is shown is what "Delivered" records.
 */

/** What is read of the sale to say it. A reversed payment is money that never came. */
export const SALE_CASH_SELECT = {
  status: true,
  outstanding: true,
  paymentAllocations: {
    where: { payment: { status: { not: 'REVERSED' } } },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.SaleOrderSelect;

export type SaleCash = Prisma.SaleOrderGetPayload<{
  select: typeof SALE_CASH_SELECT;
}>;

/** Every unit came back, or the sale was cancelled on the Sales page: nothing of it is out any more. */
export const saleIsOver = (status: SaleCash['status']) =>
  status === 'RETURNED' || status === 'CANCELLED';

type CashRefusal = NonNullable<OfficeShopOrder['cashRefusal']>;

export function cashDue(
  order: { deliveryFee: Prisma.Decimal },
  sale: SaleCash,
): { goods: Prisma.Decimal; total: Prisma.Decimal } | { refusal: CashRefusal } {
  if (saleIsOver(sale.status)) return { refusal: 'SHOP_SALE_RETURNED' };
  if (sale.paymentAllocations.length > 0) {
    return { refusal: 'SHOP_SALE_ALREADY_PAID' };
  }
  const goods = new Prisma.Decimal(sale.outstanding);
  return { goods, total: goods.add(order.deliveryFee) };
}

export function cashRefused(refusal: CashRefusal, order: string) {
  return refusal === 'SHOP_SALE_RETURNED'
    ? badRequest(
        'SHOP_SALE_RETURNED',
        `Everything on the sale for ${order} already came back, so there is no cash to take. Press "Refused at the door" to close the order.`,
        { order },
      )
    : badRequest(
        'SHOP_SALE_ALREADY_PAID',
        `The sale for ${order} already has money recorded on it, so the cash cannot be taken again. Reverse that payment first, then press Delivered.`,
        { order },
      );
}
