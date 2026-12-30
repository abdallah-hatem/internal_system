// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';

/**
 * A customer's balance with us (BUSINESS_LOGIC §7c, owner 2026-12-30): money he
 * paid that is on no order yet. The one definition (CLAUDE.md §11).
 *
 *     balance = his payments that stand (RECORDED, EGP)
 *             − what of them is on orders
 *             − what of them was given back to him
 *
 * It is not a sale and not profit, and it is not ours: the cash is in the
 * drawer and he can ask for it. Nothing stores it, so it cannot drift from the
 * payments it is made of.
 */

export const BALANCE_CURRENCY = 'EGP';

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);

/** What a payment needs loaded for `leftOf`. */
export const LEFT_SELECT = {
  allocations: { select: { amount: true } },
  giveBackParts: {
    where: { giveBack: { status: 'RECORDED' } },
    select: { amount: true },
  },
} satisfies Prisma.PaymentSelect;

/** What of one payment is still his: not on an order, not given back. */
export function leftOf(p: {
  status: string;
  amount: Prisma.Decimal.Value;
  allocations: readonly { amount: Prisma.Decimal.Value }[];
  giveBackParts?: readonly { amount: Prisma.Decimal.Value }[];
}): Prisma.Decimal {
  if (p.status !== 'RECORDED') return D(0);
  return [...p.allocations, ...(p.giveBackParts ?? [])].reduce(
    (s, a) => s.sub(D(a.amount)),
    D(p.amount),
  );
}

/** Each of these customers' balance; one with none gets "0.00". */
export async function creditOfEach(
  db: { payment: Pick<Prisma.TransactionClient['payment'], 'findMany'> },
  customerIds: string[],
): Promise<Map<string, string>> {
  const sums = new Map(customerIds.map((id) => [id, D(0)]));
  if (customerIds.length > 0) {
    const payments = await db.payment.findMany({
      where: {
        customerId: { in: customerIds },
        status: 'RECORDED',
        currency: BALANCE_CURRENCY,
      },
      select: { customerId: true, status: true, amount: true, ...LEFT_SELECT },
    });
    for (const p of payments) {
      sums.set(p.customerId, (sums.get(p.customerId) ?? D(0)).add(leftOf(p)));
    }
  }
  return new Map([...sums].map(([id, v]) => [id, v.toFixed(2)]));
}

/** One customer's balance, to the piastre ("100000.00"). */
export async function creditOf(
  db: Parameters<typeof creditOfEach>[0],
  customerId: string,
): Promise<string> {
  return (await creditOfEach(db, [customerId])).get(customerId) ?? '0.00';
}

/**
 * Every customer's balance together: cash we hold that is not ours to share
 * yet. The dashboard says it beside Cash from sales.
 */
export async function customersMoney(db: {
  payment: Pick<Prisma.TransactionClient['payment'], 'aggregate'>;
  paymentAllocation: Pick<
    Prisma.TransactionClient['paymentAllocation'],
    'aggregate'
  >;
  balanceGiveBackPart: Pick<
    Prisma.TransactionClient['balanceGiveBackPart'],
    'aggregate'
  >;
}): Promise<Prisma.Decimal> {
  const payment = { status: 'RECORDED', currency: BALANCE_CURRENCY };
  const paid = await db.payment.aggregate({
    where: payment,
    _sum: { amount: true },
  });
  const used = await db.paymentAllocation.aggregate({
    where: { payment },
    _sum: { amount: true },
  });
  const back = await db.balanceGiveBackPart.aggregate({
    where: { payment, giveBack: { status: 'RECORDED' } },
    _sum: { amount: true },
  });
  return D(paid._sum.amount).sub(D(used._sum.amount)).sub(D(back._sum.amount));
}
