import { Prisma } from '@prisma/client';
import { BUSINESS_TIMEZONE } from '../dates';
import { CASH_ROWS_WHERE } from '../cash-position';
import { standingEntriesWhere, undoneEntryIds } from '../undone-entries';

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type Movement = Pick<
  Prisma.FinancialTransactionGetPayload<object>,
  'occurredOn' | 'createdAt' | 'direction' | 'amount'
>;

export function statementTotals(rows: Movement[]) {
  const daily = new Map<string, Prisma.Decimal>();
  let cashIn = new Prisma.Decimal(0);
  let cashOut = new Prisma.Decimal(0);
  for (const row of rows) {
    const date =
      row.occurredOn?.toISOString().slice(0, 10) ?? day.format(row.createdAt);
    const incoming = row.direction === 'INFLOW';
    if (incoming) cashIn = cashIn.add(row.amount);
    else cashOut = cashOut.add(row.amount);
    daily.set(
      date,
      (daily.get(date) ?? new Prisma.Decimal(0)).add(
        incoming ? row.amount : row.amount.neg(),
      ),
    );
  }
  let net = new Prisma.Decimal(0);
  const points = [...daily.keys()].sort().map((date) => {
    net = net.add(daily.get(date)!);
    return { date, value: net.toFixed(2) };
  });
  return {
    cashIn: cashIn.toFixed(2),
    cashOut: cashOut.toFixed(2),
    net: net.toFixed(2),
    points,
  };
}

export async function ledgerStatement(
  db: Pick<Prisma.TransactionClient, 'financialTransaction'>,
  where: Prisma.FinancialTransactionWhereInput,
) {
  // Counts describe the entire journal. The curve follows business cash only.
  const { direction: _direction, ...both } = where;
  const [counts, undone] = await Promise.all([
    db.financialTransaction.groupBy({
      by: ['direction'],
      where: both,
      _count: true,
    }),
    undoneEntryIds(db),
  ]);
  // AND keeps a search's id list and category/type filters intact.
  const rows = await db.financialTransaction.findMany({
    where: { AND: [where, CASH_ROWS_WHERE, standingEntriesWhere(undone)] },
    select: {
      occurredOn: true,
      createdAt: true,
      amount: true,
      direction: true,
    },
  });
  const count = (key: string) =>
    counts.find((c) => c.direction === key)?._count ?? 0;
  return {
    ...statementTotals(rows),
    inCount: count('INFLOW'),
    outCount: count('OUTFLOW'),
  };
}
