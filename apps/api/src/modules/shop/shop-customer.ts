import type { Prisma } from '@prisma/client';

import type { OfficeShopDetailsResult } from '../../shared-contract/shop';

type Tx = Prisma.TransactionClient;
/** The B2C customers a rider can be. The walk-in record is nobody's phone. */
const RIDERS = { type: 'B2C', isWalkIn: false } as const;

/** One at a time per phone, so two orders approved at once make one customer. */
const lockPhone = (tx: Tx, phone: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shop-customer:${phone}`}))`;

/**
 * The rider as a customer: found by phone among B2C customers, else made —
 * verified, since they paid, spoke to the office, or confirmed from a message on that number.
 */
export async function customerFor(
  tx: Tx,
  o: { buyerPhone: string; buyerName: string; buyerEmail: string | null },
) {
  await lockPhone(tx, o.buyerPhone);
  const found = await tx.customer.findFirst({
    where: { ...RIDERS, phone: o.buyerPhone },
    orderBy: { createdAt: 'asc' },
  });
  if (found) {
    if (found.verificationStatus !== 'VERIFIED') {
      return tx.customer.update({
        where: { id: found.id },
        data: { verificationStatus: 'VERIFIED' },
      });
    }
    return found;
  }
  return tx.customer.create({
    data: {
      type: 'B2C',
      displayName: o.buyerName,
      phone: o.buyerPhone,
      email: o.buyerEmail,
      verificationStatus: 'VERIFIED',
    },
  });
}

/**
 * An order that is a sale had its buyer's name or phone corrected: its customer
 * too, when they are nothing but this order. Otherwise they are left alone and
 * the partner is told, because the old number may be right for the rest of what
 * they bought. Sales never move and customers are never merged (§24, 2026-12-27).
 */
export async function correctCustomer(
  tx: Tx,
  o: {
    id: string;
    customerId: string | null;
    saleOrderId: string | null;
    buyerPhone: string;
  },
  to: { name?: string; phone?: string },
): Promise<OfficeShopDetailsResult['customer']> {
  if (!o.customerId || !o.saleOrderId) return null;
  // Both numbers, always in the same order: an order of theirs becoming a sale now is waited for and counted.
  for (const phone of [
    ...new Set([o.buyerPhone, to.phone ?? o.buyerPhone]),
  ].sort()) {
    await lockPhone(tx, phone);
  }
  await tx.$queryRaw`SELECT id FROM customers WHERE id = ${o.customerId}::uuid FOR UPDATE`;
  const c = await tx.customer.findUniqueOrThrow({
    where: { id: o.customerId },
    select: {
      id: true,
      displayName: true,
      phone: true,
      shopOwnerUserId: true,
      _count: {
        select: {
          saleOrders: { where: { id: { not: o.saleOrderId } } },
          shopOrders: { where: { id: { not: o.id } } },
          // Money of theirs that is not for this sale: kept as credit, or paid before.
          payments: {
            where: { allocations: { none: { saleOrderId: o.saleOrderId } } },
          },
          productRequests: true,
          orderRequests: true,
          paymentPlans: true,
          branches: true,
        },
      },
    },
  });
  const change = {
    ...(to.name !== undefined &&
      to.name !== c.displayName && { displayName: to.name }),
    ...(to.phone !== undefined && to.phone !== c.phone && { phone: to.phone }),
  };
  if (Object.keys(change).length === 0) return null;
  const said = (outcome: 'CORRECTED' | 'HAS_MORE' | 'NUMBER_TAKEN') => ({
    outcome,
    id: c.id,
    name:
      change.displayName && outcome === 'CORRECTED'
        ? change.displayName
        : c.displayName,
    phone: change.phone && outcome === 'CORRECTED' ? change.phone : c.phone,
  });
  if (c.shopOwnerUserId || Object.values(c._count).some((n) => n > 0)) {
    return said('HAS_MORE');
  }
  if (
    change.phone &&
    (await tx.customer.count({
      where: { ...RIDERS, phone: change.phone, id: { not: c.id } },
    })) > 0
  ) {
    return said('NUMBER_TAKEN');
  }
  await tx.customer.update({
    where: { id: c.id },
    data: { ...change, version: { increment: 1 } },
  });
  return said('CORRECTED');
}
