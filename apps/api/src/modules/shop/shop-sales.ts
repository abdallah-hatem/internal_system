// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Prisma.sql builds a piece of a query; the client is the caller's
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';

/** An order that is a sale now: `o` is the shop order, `s` its sale. */
export const IS_A_SALE = Prisma.sql`(
  o.status IN ('PAID', 'CONFIRMED', 'SHIPPED', 'DELIVERED')
  AND s.status NOT IN ('CANCELLED', 'RETURNED'))`;

/**
 * The store's sales in a stretch of time: the one definition (BUSINESS_LOGIC §24), for the Online orders card and the
 * store's statistics. An order counts once it became a sale then (payment received, or cash on delivery confirmed) and
 * has not been cancelled or returned since. A corrected phone or address is written beside the same status and is no new
 * sale. The goods only: the delivery fee is other income beside the sale.
 */
export async function storeSales(
  db: Pick<PrismaService, '$queryRaw'>,
  from: Date,
  until: Date,
): Promise<{ egp: string; count: number }> {
  const [row] = await db.$queryRaw<{ egp: string; n: number }[]>`
    SELECT COALESCE(SUM(o.subtotal), 0)::numeric(18, 2)::text AS egp,
           COUNT(*)::int AS n
      FROM shop_orders o
      JOIN sale_orders s ON s.id = o.sale_order_id
     WHERE ${IS_A_SALE}
       AND EXISTS (
         SELECT 1 FROM shop_order_events e
          WHERE e.shop_order_id = o.id
            AND e.status IN ('PAID', 'CONFIRMED')
            AND e.changed_from IS NULL
            AND e.at >= ${from} AND e.at < ${until}
       )`;
  return { egp: row.egp, count: row.n };
}
