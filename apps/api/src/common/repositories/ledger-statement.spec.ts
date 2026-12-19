import { Prisma } from '@prisma/client';
import { CASH_ROWS_WHERE } from '../cash-position';
import { ledgerStatement, statementTotals } from './ledger-statement';

it('plots cash in calendar order and groups a manual day with Cairo postings down to the piastre', () => {
  const createdAt = new Date('2026-12-10T23:01Z');
  const debit = {
    createdAt,
    occurredOn: null,
    amount: new Prisma.Decimal('10.02'),
    direction: 'OUTFLOW',
  } as const;
  expect(
    statementTotals([
      debit,
      {
        ...debit,
        occurredOn: new Date('2026-12-10'),
        amount: new Prisma.Decimal('1.12'),
      },
      {
        ...debit,
        occurredOn: new Date('2026-12-11'),
        direction: 'INFLOW',
        amount: new Prisma.Decimal('12.14'),
      },
    ]),
  ).toEqual({
    cashIn: '12.14',
    cashOut: '11.14',
    net: '1.00',
    points: [
      { date: '2026-12-10', value: '-1.12' },
      { date: '2026-12-11', value: '1.00' },
    ],
  });
});

it('keeps search, category and cash exclusions together while counts include both directions', async () => {
  const findMany = jest
    .fn()
    .mockResolvedValueOnce([{ id: 'undo', reversalOfId: 'orig' }])
    .mockResolvedValueOnce([]);
  const groupBy = jest
    .fn()
    .mockResolvedValue([{ direction: 'OUTFLOW', _count: 2 }]);
  const filters = { id: { in: ['orig', 'other'] }, category: 'rent' };
  const where = { ...filters, direction: 'OUTFLOW' as const };
  const summary = await ledgerStatement(
    { financialTransaction: { findMany, groupBy } } as never,
    where,
  );
  expect(groupBy).toHaveBeenCalledWith(
    expect.objectContaining({ where: filters }),
  );
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        AND: [where, CASH_ROWS_WHERE, { id: { notIn: ['undo', 'orig'] } }],
      },
    }),
  );
  expect(summary).toMatchObject({
    inCount: 0,
    outCount: 2,
    points: [],
    net: '0.00',
  });
});
