import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { BillDto, PayBillDto } from './dto';
import { ComingPaymentsController } from './coming-payments.controller';
import { RecurringBillsController } from './recurring-bills.controller';

/** Paying a bill writes the ledger and the list shows the partners' money: theirs alone (§9, §12). */
const wrong = async (type: new () => object, body: object) =>
  (await validate(plainToInstance(type, body))).map((e) => e.property);

describe('repeating bills: who and what', () => {
  it('only a core partner reads or changes them, whichever door', () => {
    for (const type of [RecurringBillsController, ComingPaymentsController]) {
      expect(Reflect.getMetadata('roles', type)).toEqual(['CORE_PARTNER']);
      for (const name of Object.getOwnPropertyNames(type.prototype)) {
        if (name === 'constructor') continue;
        const handler = Object.getOwnPropertyDescriptor(type.prototype, name)!
          .value as object;
        expect(Reflect.getMetadata('roles', handler)).toBeUndefined();
      }
    }
  });

  it('what a bill may hold', async () => {
    const bill = {
      name: 'Server rent',
      category: 'server',
      amount: 645,
      currency: 'EGP',
      every: 'MONTH',
      nextDueOn: '2027-01-21',
      remindDaysBefore: 3,
    };
    expect(await wrong(BillDto, bill)).toEqual([]);
    expect(await wrong(BillDto, { ...bill, every: 'WEEK' })).toEqual(['every']);
    expect(await wrong(BillDto, { ...bill, remindDaysBefore: 400 })).toEqual([
      'remindDaysBefore',
    ]);
    expect(await wrong(BillDto, { ...bill, amount: '645' })).toEqual([
      'amount',
    ]);
    expect(await wrong(BillDto, { ...bill, name: 'x'.repeat(81) })).toEqual([
      'name',
    ]);
    expect(await wrong(PayBillDto, { amount: 645, currency: 'EGP' })).toEqual([
      'dueOn',
    ]);
  });
});
