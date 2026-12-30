import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CustomerBalanceController } from './customer-balance.controller';
import {
  CreatePaymentDto,
  GiveBackDto,
  UseBalanceDto,
} from './dto/payment.dto';

/** Who may touch a customer's balance, and what the body may hold (§7c). */
const rolesOf = (method: keyof CustomerBalanceController) => {
  const handler = Object.getOwnPropertyDescriptor(
    CustomerBalanceController.prototype,
    method,
  )!.value as object;
  return (Reflect.getMetadata('roles', handler) ??
    Reflect.getMetadata('roles', CustomerBalanceController)) as string[];
};

const wrong = async (type: new () => object, body: object) =>
  (await validate(plainToInstance(type, body))).map((e) => e.property);

describe("a customer's balance: who and what", () => {
  it('seeing and using it is for those who record payments; giving back is a partner’s', () => {
    expect(rolesOf('view')).toEqual(['CORE_PARTNER', 'ADMIN_SUPPORT']);
    expect(rolesOf('use')).toEqual(['CORE_PARTNER', 'ADMIN_SUPPORT']);
    expect(rolesOf('giveBack')).toEqual(['CORE_PARTNER']);
    expect(rolesOf('undo')).toEqual(['CORE_PARTNER']);
  });

  it('an amount is a real, positive figure of at most two decimals', async () => {
    for (const amount of [0, -1, 1.001, 'abc', null, 1e15]) {
      expect(await wrong(GiveBackDto, { amount })).toEqual(['amount']);
    }
    expect(await wrong(GiveBackDto, { amount: '10.50' })).toEqual([]);
    expect(
      await wrong(GiveBackDto, {
        amount: 1,
        givenOn: 'soon',
        note: 'x'.repeat(501),
      }),
    ).toEqual(['givenOn', 'note']);
  });

  it('keepExtra is a yes or no, the note is short, the order is an id', async () => {
    const pay = {
      customerId: '3f0e8a52-6d6a-4c38-9f0e-0f8a5f0a1b2c',
      amount: 5,
      currency: 'EGP',
      method: 'CASH',
    };
    expect(await wrong(CreatePaymentDto, { ...pay, keepExtra: true })).toEqual(
      [],
    );
    expect(await wrong(CreatePaymentDto, { ...pay, keepExtra: 'yes' })).toEqual(
      ['keepExtra'],
    );
    expect(
      await wrong(CreatePaymentDto, { ...pay, note: 'x'.repeat(501) }),
    ).toEqual(['note']);
    expect(await wrong(UseBalanceDto, { orderId: 'mine' })).toEqual([
      'orderId',
    ]);
  });
});
