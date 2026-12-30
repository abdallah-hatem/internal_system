// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; cash in EGP must not become a float
import { Prisma } from '@prisma/client';
import { standingEntriesWhere, undoneEntryIds } from './undone-entries';

/**
 * The ledger type of cash handed back to a customer for a return
 * (`returns.service.ts`, refund method CASH). A credit-note return writes no
 * such row: no cash left the business, the shop's balance went down instead.
 */
export const CASH_REFUND_TYPE = 'REFUND_PAID';

/**
 * The ledger type of a customer's own balance handed back to him (§7c): it came
 * in with a payment, so it leaves Collected the way a refund does.
 */
export const GIVEN_BACK_TYPE = 'BALANCE_GIVEN_BACK';

/**
 * Cash from sales (owner 2026-11-06): the money actually collected from
 * customers, less the cash refunded to them — all time. The dashboard's first
 * Right now tile; it replaced Cash on hand there, which mixes the partners'
 * funding, lender money and supplier payments with sales.
 *
 *   payments not reversed (`payments.status = 'RECORDED'`)
 *   − cash refunds and balances given back (`REFUND_PAID`,
 *     `BALANCE_GIVEN_BACK` ledger rows), leaving out an entry undone
 *     together with its undo (`common/undone-entries.ts`, as cash on hand does).
 *
 * Payments are read from the payments themselves, not their ledger rows:
 * reversing a payment marks it REVERSED and writes no undo row, so the ledger
 * alone would still count it. A credit-note return is not subtracted — the
 * money the shop paid stays collected; only its debt went down.
 *
 * Money a customer left with us before he bought anything is in it (§7c): it is
 * cash that came in, and the dashboard says beside it how much of it is still
 * the customers' (`customersMoney`, common/customer-credit.ts).
 *
 * One definition (CLAUDE.md §11), read by `/analytics/dashboard`: all time for
 * Cash from sales and Collected, and cut to a month for This month's Collected
 * (owner 2026-12-23). A payment counts on the day it was received and a refund
 * on the day it was handed back, so a month can read below zero.
 */
export async function cashFromSalesEgp(
  db: {
    payment: Pick<Prisma.TransactionClient['payment'], 'aggregate'>;
    financialTransaction: Pick<
      Prisma.TransactionClient['financialTransaction'],
      'aggregate' | 'findMany'
    >;
  },
  /** The period's days, for each side's own date. Left out: all time. */
  within: {
    payments?: Prisma.PaymentWhereInput;
    refunds?: Prisma.FinancialTransactionWhereInput;
  } = {},
): Promise<Prisma.Decimal> {
  const paid = await db.payment.aggregate({
    where: { ...within.payments, status: 'RECORDED' },
    _sum: { amount: true },
  });
  const undone = await undoneEntryIds(db);
  const refunded = await db.financialTransaction.aggregate({
    where: {
      ...within.refunds,
      type: { in: [CASH_REFUND_TYPE, GIVEN_BACK_TYPE] },
      direction: 'OUTFLOW',
      ...standingEntriesWhere(undone),
    },
    _sum: { amount: true },
  });
  return new Prisma.Decimal(paid._sum?.amount ?? 0).sub(
    new Prisma.Decimal(refunded._sum?.amount ?? 0),
  );
}
