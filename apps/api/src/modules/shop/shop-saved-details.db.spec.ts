import { createHash, randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';
import { ShopSavedDetailsService } from './shop-saved-details.service';
import { ShopOrdersService } from './shop-orders.service';
import {
  ShopShoppersService,
  SHOPPER_KEPT_MONTHS,
} from './shop-shoppers.service';

/** The delivery details kept in an account (BUSINESS_LOGIC §24, 2026-12-31). `INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-saved-details.db` */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for suites that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const id = () => createHash('sha256').update(randomUUID()).digest('hex');

(url ? describe : describe.skip)('delivery details kept in an account', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: url ?? 'postgresql://nobody@localhost/none' } },
  });
  const db = prisma as unknown as PrismaService;
  /** The real settings, but Cairo and Giza are delivered to, Aswan is switched off and the rest is not listed. */
  const settings = {
    row: async () => ({
      ...(await prisma.siteSettings.findFirstOrThrow()),
      shopDeliveryFees: [
        { governorate: 'CAI', feeEgp: '100.00', enabled: true },
        { governorate: 'GIZ', feeEgp: '100.00', enabled: true },
        { governorate: 'ASN', feeEgp: '150.00', enabled: false },
      ],
    }),
  };
  const details = new ShopSavedDetailsService(db, settings as never);
  const shoppers = new ShopShoppersService(db);
  const none = {} as never;
  const orders = new ShopOrdersService(db, settings as never, none, none);
  beforeAll(() => seedShopSettings(prisma));
  afterAll(() => prisma.$disconnect());

  const who = () => ({
    id: id(),
    signIn: 'GOOGLE' as const,
    email: 'a@b.test',
    name: 'Karim',
  });
  const good = {
    buyer: { name: 'Karim Adel', phone: '01012345678' },
    address: {
      governorate: 'CAI',
      city: 'Nasr City',
      line: '12 Abbas El Akkad',
      notes: 'Call first',
      pin: { lat: 30.05, lng: 31.33 },
    },
  };
  const read = async (shopper: string) => {
    const { delivery, kept } = await orders.history(shopper);
    return { delivery, kept };
  };

  it('someone who never ordered gets them back at checkout', async () => {
    const me = who();
    expect(await read(me.id)).toEqual({ delivery: null, kept: false });
    await details.save(me, good);
    expect(await read(me.id)).toEqual({
      kept: true,
      delivery: {
        name: 'Karim Adel',
        phone: '01012345678',
        email: '',
        governorate: 'CAI',
        city: 'Nasr City',
        line: '12 Abbas El Akkad',
        notes: 'Call first',
        pin: { lat: 30.05, lng: 31.33 },
      },
    });
    // The person is noted too, whatever the page before managed to say.
    expect(
      await prisma.shopShopper.findUnique({ where: { id: me.id } }),
    ).toMatchObject({ signIn: 'GOOGLE', email: 'a@b.test' });
  });

  it('are nobody else’s', async () => {
    const [me, other] = [who(), who()];
    await details.save(me, good);
    expect(await read(other.id)).toEqual({ delivery: null, kept: false });
    await details.remove(other);
    expect((await read(me.id)).kept).toBe(true);
  });

  it('saved again they are replaced whole: a cleared note and a removed pin are gone', async () => {
    const me = who();
    await details.save(me, good);
    await details.save(me, {
      buyer: { name: 'Salma', phone: '+20 111 234 5678' },
      address: { governorate: 'GIZ', city: 'Dokki', line: '5 Tahrir Street' },
    });
    expect((await read(me.id)).delivery).toEqual({
      name: 'Salma',
      phone: '01112345678',
      email: '',
      governorate: 'GIZ',
      city: 'Dokki',
      line: '5 Tahrir Street',
      notes: '',
      pin: null,
    });
    expect(
      await prisma.shopSavedDetails.count({ where: { shopperId: me.id } }),
    ).toBe(1);
  });

  it('several saves at once leave one set', async () => {
    const me = who();
    await Promise.all([1, 2, 3, 4, 5].map(() => details.save(me, good)));
    expect(
      await prisma.shopSavedDetails.count({ where: { shopperId: me.id } }),
    ).toBe(1);
  });

  it('removed, they are gone, and twice is the same as once', async () => {
    const me = who();
    await details.save(me, good);
    await details.remove(me);
    await details.remove(me);
    expect(await read(me.id)).toEqual({ delivery: null, kept: false });
  });

  it('win over where the last order went; removed, that comes back', async () => {
    const me = who();
    await details.save(me, good);
    await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(Math.random() * 1e9)}`,
        idempotencyKey: randomUUID(),
        locale: 'en',
        buyerName: 'Office',
        buyerPhone: '01212345678',
        buyerEmail: 'last@b.test',
        governorate: 'GIZ',
        city: 'Haram',
        addressLine: '1 Pyramids Road',
        paymentMethod: 'COD',
        status: 'AWAITING_CONFIRMATION',
        subtotal: 100,
        deliveryFee: 100,
        total: 200,
        owner: { create: { shopper: me.id } },
      },
    });
    const now = await read(me.id);
    expect(now.kept).toBe(true);
    expect(now.delivery).toMatchObject({
      name: 'Karim Adel',
      phone: '01012345678',
      city: 'Nasr City',
      notes: 'Call first',
      // The one thing the account does not keep.
      email: 'last@b.test',
    });
    await details.remove(me);
    expect(await read(me.id)).toMatchObject({
      kept: false,
      delivery: {
        name: 'Office',
        phone: '01212345678',
        city: 'Haram',
        notes: '',
        pin: null,
      },
    });
  });

  it('go with the person when they are forgotten', async () => {
    const me = who();
    await details.save(me, good);
    const old = new Date();
    old.setUTCMonth(old.getUTCMonth() - SHOPPER_KEPT_MONTHS - 1);
    await prisma.shopShopper.update({
      where: { id: me.id },
      data: { lastSeenAt: old },
    });
    await shoppers.forgetOld();
    expect(
      await prisma.shopSavedDetails.count({ where: { shopperId: me.id } }),
    ).toBe(0);
  });

  const wrong: [string, object, object, string][] = [
    ['no name', { name: ' ' }, {}, 'VALIDATION_FAILED'],
    ['a name too long', { name: 'x'.repeat(81) }, {}, 'VALIDATION_FAILED'],
    ['no phone', { phone: '' }, {}, 'PHONE_INVALID'],
    ['a landline', { phone: '0225551234' }, {}, 'PHONE_INVALID'],
    ['a short address', {}, { line: '12' }, 'VALIDATION_FAILED'],
    ['an address too long', {}, { line: 'x'.repeat(241) }, 'VALIDATION_FAILED'],
    ['a note too long', {}, { notes: 'x'.repeat(301) }, 'VALIDATION_FAILED'],
    ['no city', {}, { city: '' }, 'VALIDATION_FAILED'],
    [
      'a pin that is nowhere',
      {},
      { pin: { lat: 91, lng: 31 } },
      'VALIDATION_FAILED',
    ],
    [
      'a place that is not one',
      {},
      { governorate: 'XXX' },
      'VALIDATION_FAILED',
    ],
    [
      'a governorate switched off',
      {},
      { governorate: 'ASN' },
      'GOVERNORATE_NOT_DELIVERED',
    ],
    [
      'one never listed',
      {},
      { governorate: 'LXR' },
      'GOVERNORATE_NOT_DELIVERED',
    ],
  ];
  it.each(wrong)(
    'refuses %s, and leaves what was saved before',
    async (_, buyer, address, code) => {
      const me = who();
      await details.save(me, good);
      const before = await read(me.id);
      await expect(
        details.save(me, {
          buyer: { ...good.buyer, ...buyer },
          address: { ...good.address, ...address },
        }),
      ).rejects.toMatchObject({ response: { code } });
      expect(await read(me.id)).toEqual(before);
    },
  );

  it.each([undefined, null, 'text', [], {}, { buyer: good.buyer }])(
    'refuses %p, and notes nobody',
    async (body) => {
      const me = who();
      await expect(details.save(me, body)).rejects.toMatchObject({
        response: { code: 'VALIDATION_FAILED' },
      });
      expect(await prisma.shopShopper.count({ where: { id: me.id } })).toBe(0);
    },
  );

  it('a ticket that does not say Google or Apple keeps nothing, and says so', async () => {
    const me = { id: id() };
    await expect(details.save(me, good)).rejects.toMatchObject({
      response: { code: 'SHOP_SESSION_EXPIRED' },
    });
    expect((await read(me.id)).kept).toBe(false);
  });
});
