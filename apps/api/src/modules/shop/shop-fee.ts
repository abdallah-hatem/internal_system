// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type; the rows are read through the caller's client
import { Prisma } from '@prisma/client';
import { businessToday } from '../../common/dates';
import { DELIVERY_FEE_CATEGORY } from '../../common/ledger-categories';

/**
 * The delivery fee of a shop order in the books (BUSINESS_LOGIC §24).
 *
 * The delivery fee the buyer pays is its own line of income, neither a sale nor
 * other income (owner 2026-12-27) — the courier's bill is an expense
 * (`courier`) when it is paid. The goods are the sale and the sale's payment; the fee is one ledger
 * row beside it, so the money recorded is exactly the order's total. Given
 * back, that row is undone by one that points at it, once.
 *
 * One definition: whether the fee is with us is asked here, by the page that
 * offers to give it back and by the press that does.
 */
const FEE_TYPE = 'DELIVERY_FEE';
const FEE_CATEGORY = DELIVERY_FEE_CATEGORY;

type Db = Pick<Prisma.TransactionClient, 'financialTransaction'>;
interface FeeOrder {
  id: string;
  number: string;
  deliveryFee: Prisma.Decimal;
}

/** Every row of the order's fee: taken, and given back. */
export function feeRows(db: Db, orderId: string) {
  return db.financialTransaction.findMany({
    where: {
      relatedType: 'SHOP_ORDER',
      relatedId: orderId,
      category: FEE_CATEGORY,
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, direction: true, amount: true, reversalOfId: true },
  });
}
export type FeeRow = Awaited<ReturnType<typeof feeRows>>[number];

/** The fee that is with us: taken and not given back. Null when it never was, or is not any more. */
export const feeWithUs = (rows: readonly FeeRow[]) =>
  rows.find(
    (r) =>
      r.direction === 'INFLOW' && !rows.some((u) => u.reversalOfId === r.id),
  ) ?? null;

/** What of the fee was given back. */
export const feeGivenBack = (rows: readonly FeeRow[]) =>
  rows
    .filter((r) => r.direction === 'OUTFLOW')
    .reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0));

export async function recordFee(
  tx: Db,
  o: FeeOrder,
  actorId: string,
  how = '',
) {
  if (!new Prisma.Decimal(o.deliveryFee).gt(0)) return;
  await tx.financialTransaction.create({
    data: {
      type: FEE_TYPE,
      category: FEE_CATEGORY,
      direction: 'INFLOW',
      amount: o.deliveryFee,
      currency: 'EGP',
      relatedType: 'SHOP_ORDER',
      relatedId: o.id,
      occurredOn: new Date(businessToday()),
      reason: `Delivery fee for shop order ${o.number}${how}`,
      createdBy: actorId,
    },
  });
}

/**
 * The fee handed back with a refund: its income row undone, pointing at it.
 * The order's row is locked by the caller, so it cannot be undone twice.
 */
export async function undoFee(
  tx: Db,
  o: FeeOrder,
  actorId: string,
  why: 'cancelled' | 'returned',
) {
  const fee = feeWithUs(await feeRows(tx, o.id));
  if (!fee) return;
  await tx.financialTransaction.create({
    data: {
      type: FEE_TYPE,
      category: FEE_CATEGORY,
      direction: 'OUTFLOW',
      amount: fee.amount,
      currency: 'EGP',
      relatedType: 'SHOP_ORDER',
      relatedId: o.id,
      reversalOfId: fee.id,
      occurredOn: new Date(businessToday()),
      reason: `Delivery fee refunded for ${why} shop order ${o.number}`,
      createdBy: actorId,
    },
  });
}
