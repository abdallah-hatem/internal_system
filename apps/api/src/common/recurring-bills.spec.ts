// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import { sortComing, sumComing, type ComingRow } from './coming-payments';
import { billReminderDue, nextDueDay } from './recurring-bills';
import { addDays } from './samples';

describe('the next day of a bill that repeats (§9)', () => {
  it.each([
    ['2027-01-21', 'MONTH', 21, '2027-02-21'],
    ['2026-12-21', 'MONTH', 21, '2027-01-21'],
    ['2026-12-20', 'YEAR', 20, '2027-12-20'],
    // A 31st is the month's last day where there is none, and the 31st again after.
    ['2027-01-31', 'MONTH', 31, '2027-02-28'],
    ['2027-02-28', 'MONTH', 31, '2027-03-31'],
    ['2027-03-31', 'MONTH', 31, '2027-04-30'],
    ['2028-01-31', 'MONTH', 31, '2028-02-29'],
    // 29 February once a year.
    ['2028-02-29', 'YEAR', 29, '2029-02-28'],
    ['2031-02-28', 'YEAR', 29, '2032-02-29'],
  ] as const)('%s every %s → %s', (due, every, day, next) => {
    expect(nextDueDay(due, every, day)).toBe(next);
  });

  it('a year of months comes back to the same day, never drifting', () => {
    let day = '2027-01-31';
    const seen: string[] = [];
    for (let i = 0; i < 12; i++)
      seen.push((day = nextDueDay(day, 'MONTH', 31)));
    expect(seen.at(-1)).toBe('2028-01-31');
    expect(new Set(seen.map((d) => d.slice(0, 7))).size).toBe(12);
  });
});

describe('when the partners are told (§9)', () => {
  const clock = { nextDueOn: '2027-01-21', remindDaysBefore: 3 };
  /** Every morning from the 1st of January, unpaid: the days a reminder goes. */
  const sent = (mornings: number, skip: string[] = [], before = 3) => {
    const out: string[] = [];
    let remindedOn: string | null = '2026-12-21';
    for (let i = 0; i < mornings; i++) {
      const today = addDays('2027-01-01', i);
      if (skip.includes(today)) continue;
      if (
        billReminderDue(
          { ...clock, remindDaysBefore: before, remindedOn },
          today,
        )
      ) {
        out.push((remindedOn = today));
      }
    }
    return out;
  };

  it('three days before, on the day, then every week until paid', () => {
    expect(sent(45)).toEqual([
      '2027-01-18',
      '2027-01-21',
      '2027-01-28',
      '2027-02-04',
      '2027-02-11',
    ]);
  });

  it('a morning that did not run is made up the next', () => {
    expect(sent(22, ['2027-01-18', '2027-01-21'])).toEqual([
      '2027-01-19',
      '2027-01-22',
    ]);
  });

  it('on the day itself only, when that is what was asked', () => {
    expect(sent(25, [], 0)).toEqual(['2027-01-21']);
  });

  it('never twice in one day', () => {
    expect(
      billReminderDue({ ...clock, remindedOn: '2027-01-21' }, '2027-01-21'),
    ).toBe(false);
    expect(billReminderDue({ ...clock, remindedOn: null }, '2027-01-17')).toBe(
      false,
    );
  });
});

describe('what is still to pay, added up (§12)', () => {
  const D = (v: number | string) => new Prisma.Decimal(v);
  const row = (over: Partial<ComingRow>): ComingRow => ({
    kind: 'HANDOVER',
    id: 'a',
    amount: '2000.00',
    currency: 'AED',
    ...over,
  });
  const rates = new Map([
    ['EGP', D(1)],
    ['AED', D('14.5303')],
  ]);

  it('owed and expected are two sums, and what is left counts both', () => {
    const rows = [
      row({}),
      row({ id: 'b', kind: 'ONWARD_FREIGHT', estimate: true }),
      row({ id: 'c', kind: 'BILL', amount: '645.00', currency: 'EGP' }),
    ];
    expect(sumComing(rows, rates, D('95512.07'), D(0))).toEqual({
      owedEgp: '29705.60',
      expectedEgp: '29060.60',
      accountsEgp: '95512.07',
      afterEgp: '36745.87',
      downPaymentsEgp: '0.00',
      afterWithDownPaymentsEgp: '36745.87',
      missingRate: false,
    });
  });

  it('short is below zero; nothing to pay leaves the accounts as they are', () => {
    expect(sumComing([row({})], rates, D(1000), D(0)).afterEgp).toBe(
      '-28060.60',
    );
    expect(sumComing([], rates, D(1000), D(0))).toMatchObject({
      owedEgp: '0.00',
      afterEgp: '1000.00',
      missingRate: false,
    });
  });

  it('a currency with no rate is said, never counted as nothing', () => {
    const s = sumComing([row({ currency: 'CNY' }), row({})], rates, D(0), D(0));
    expect(s).toMatchObject({ owedEgp: '29060.60', missingRate: true });
  });

  it("the customers' down payments stand beside the partners' money, never in it", () => {
    expect(
      sumComing([row({})], rates, D('10000.50'), D('100000')),
    ).toMatchObject({
      accountsEgp: '10000.50',
      afterEgp: '-19060.10',
      downPaymentsEgp: '100000.00',
      afterWithDownPaymentsEgp: '80939.90',
    });
  });

  it('late first, then by day, then what has no day, guesses last', () => {
    const rows = [
      row({ id: '5', kind: 'ONWARD_FREIGHT', estimate: true }),
      row({ id: '4' }),
      row({ id: '3', dueOn: '2027-02-01' }),
      row({ id: '2', dueOn: '2027-01-21' }),
      row({ id: '1', dueOn: '2026-12-21', late: true }),
    ];
    expect(sortComing(rows).map((r) => r.id)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
  });

  it('what has no day goes by its cycle, oldest first, then by name: never by chance', () => {
    const cycle = (code: string) => ({ id: code, code });
    const rows = [
      row({ id: '1', name: 'B', cycle: cycle('CYC-2026-0003') }),
      row({ id: '2', name: 'Z', cycle: cycle('CYC-2026-0001') }),
      row({ id: '3', name: 'A', cycle: null }),
      row({ id: '4', name: 'A', cycle: cycle('CYC-2026-0003') }),
      row({ id: '5', number: 2, cycle: cycle('CYC-2026-0002') }),
      row({ id: '6', number: 1, cycle: cycle('CYC-2026-0002') }),
    ];
    const wanted = ['3', '2', '6', '5', '4', '1'];
    expect(sortComing(rows).map((r) => r.id)).toEqual(wanted);
    expect(sortComing(rows.reverse()).map((r) => r.id)).toEqual(wanted);
  });
});
