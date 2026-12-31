import type { Prisma } from '@prisma/client';

import { badRequest } from '../../common/api-error';
import {
  SHOP_MAX_WAITING,
  SHOP_NO_CASH_MONTHS,
  SHOP_NO_CASH_REFUSALS,
  type OfficeShopOrder,
  type ShopOrderStatus,
  type ShopPaymentMethod,
} from '../../shared-contract/shop';
import { readMoneyNote } from './shop-cancel-money';
import { conditionOf, returnedAs } from './shop-came-back';

type Db = Prisma.TransactionClient;
type Past = NonNullable<OfficeShopOrder['phonePast']>;

/**
 * What a phone did before (BUSINESS_LOGIC §24, 2026-12-27): shown to the
 * office, and asked by checkout. One reading of "refused at the door" for both.
 */

/** As much of an ended order as says whose doing its end was. */
export const ENDED_SELECT = {
  id: true,
  buyerPhone: true,
  status: true,
  paymentMethod: true,
  deliveryFee: true,
  events: { select: { status: true, note: true, at: true } },
  saleOrder: {
    select: {
      returns: {
        select: { items: { select: { restocked: true, lost: true } } },
      },
    },
  },
} satisfies Prisma.ShopOrderSelect;
type Ended = Prisma.ShopOrderGetPayload<{ select: typeof ENDED_SELECT }>;

/**
 * When a buyer turned a parcel away and it was not our doing; null for any
 * other end. Never held against them: faulty or our mistake, any of it lost by
 * the courier, and (GUESS) a refusal from before the office was asked why.
 */
export function refusedOn(
  o: Pick<
    Ended,
    'status' | 'paymentMethod' | 'deliveryFee' | 'events' | 'saleOrder'
  >,
): Date | null {
  if (returnedAs(o) !== 'REFUSED') return null;
  const units = o.saleOrder?.returns.flatMap((r) => r.items) ?? [];
  if (units.some((i) => conditionOf(i) === 'LOST')) return null;
  const end = o.events.find((e) => e.status === 'RETURNED');
  if (!end) return null;
  const { money } = readMoneyNote(end);
  // With no fee to ask about, only "not owed" is ever said.
  const theirs = o.deliveryFee.gt(0)
    ? money === 'FEE_PAID' || money === 'FEE_NOT_PAID'
    : money !== 'FEE_NOT_OWED';
  return theirs ? end.at : null;
}

/** Whether these refusals keep a phone from choosing cash. */
function noCash(ended: readonly Ended[], now: Date): boolean {
  const since = new Date(now);
  since.setMonth(since.getMonth() - SHOP_NO_CASH_MONTHS);
  const recent = ended.filter((o) => {
    const at = refusedOn(o);
    return at && at >= since;
  });
  return recent.length >= SHOP_NO_CASH_REFUSALS;
}

const endedOf = (db: Db, phones: string[]) =>
  db.shopOrder.findMany({
    where: { buyerPhone: { in: phones }, status: 'RETURNED' },
    select: ENDED_SELECT,
  });

const KIND: Partial<Record<ShopOrderStatus, keyof Past>> = {
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

/** For each of these orders, what else its phone ordered: the order itself is left out. */
export async function phonePasts(
  db: Db,
  orders: readonly { id: string; buyerPhone: string }[],
  now = new Date(),
): Promise<Map<string, Past>> {
  if (orders.length === 0) return new Map();
  const [others, ended] = await Promise.all([
    db.$queryRaw<{ id: string; status: ShopOrderStatus; n: number }[]>`
      SELECT o.id, other.status::text AS status, COUNT(*)::int AS n
        FROM shop_orders o
        JOIN shop_orders other
          ON other.buyer_phone = o.buyer_phone AND other.id <> o.id
       WHERE o.id = ANY(${orders.map((o) => o.id)}::uuid[])
         AND other.status <> 'RETURNED'
       GROUP BY 1, 2`,
    endedOf(db, [...new Set(orders.map((o) => o.buyerPhone))]),
  ]);
  return new Map(
    orders.map((o) => {
      const phone = ended.filter((e) => e.buyerPhone === o.buyerPhone);
      const past: Past = {
        delivered: 0,
        refused: 0,
        excused: 0,
        returned: 0,
        cancelled: 0,
        expired: 0,
        open: 0,
        noCash: noCash(phone, now),
      };
      const add = (kind: Exclude<keyof Past, 'noCash'>, n: number) => {
        past[kind] += n;
      };
      for (const r of others) {
        if (r.id !== o.id) continue;
        add((KIND[r.status] as 'delivered' | undefined) ?? 'open', r.n);
      }
      for (const e of phone) {
        if (e.id === o.id) continue;
        if (refusedOn(e)) add('refused', 1);
        else add(returnedAs(e) === 'RETURNED' ? 'returned' : 'excused', 1);
      }
      return [o.id, past];
    }),
  );
}

/**
 * Whether this phone may place one more order, and pay it this way. First thing
 * in checkout's transaction: orders of one phone go one at a time from here, so
 * two at once cannot both be the last one allowed.
 */
export async function guardPhone(
  tx: Db,
  phone: string,
  method: ShopPaymentMethod,
  now = new Date(),
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shop-phone:${phone}`}))`;
  const waiting = await tx.shopOrder.count({
    where: {
      buyerPhone: phone,
      status: { in: ['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION'] },
    },
  });
  if (waiting >= SHOP_MAX_WAITING) {
    throw badRequest(
      'SHOP_TOO_MANY_WAITING',
      `This phone already has ${waiting} orders waiting to be paid or confirmed.`,
      { max: SHOP_MAX_WAITING },
    );
  }
  if (method === 'COD' && noCash(await endedOf(tx, [phone]), now)) {
    // Never why: whoever typed the phone may not be the one it belongs to.
    throw badRequest(
      'COD_NOT_FOR_THIS_ORDER',
      'Cash on delivery is not available for this order. Please pay by InstaPay.',
    );
  }
}
