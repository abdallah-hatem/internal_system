// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- types and a constant include; the client is the caller's
import { Prisma } from '@prisma/client';

import { notFound } from '../../common/api-error';
import { paidLate } from './shop-order-status';

/** What an action reads of the order, under its lock. */
const ROW_INCLUDE = {
  lines: true,
  events: { select: { status: true }, orderBy: { at: 'asc' as const } },
  _count: { select: { proofs: true } },
} satisfies Prisma.ShopOrderInclude;

export type Row = Prisma.ShopOrderGetPayload<{
  include: typeof ROW_INCLUDE;
}> & {
  /** Its picture came after the time to pay ran out (`shop-order-status.ts`). */
  paidLate: boolean;
};

/**
 * The order, locked until the transaction ends. Everything that changes an
 * order starts here, so two of them queue and the second reads what the first left.
 */
export async function lockShopOrder(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<Row> {
  await tx.$queryRaw`SELECT id FROM shop_orders WHERE id = ${id}::uuid FOR UPDATE`;
  const o = await tx.shopOrder.findUnique({
    where: { id },
    include: ROW_INCLUDE,
  });
  if (!o) throw notFound('shopOrder');
  return { ...o, paidLate: paidLate(o.events) };
}
