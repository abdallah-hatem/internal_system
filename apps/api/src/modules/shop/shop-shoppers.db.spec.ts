import { createHash, randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  keepShopper,
  ShopShoppersService,
  SHOPPER_KEPT_MONTHS,
} from './shop-shoppers.service';

/** Who signs in to the shop (BUSINESS_LOGIC §24, 2026-12-31). `INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-shoppers.db` */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for suites that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const id = () => createHash('sha256').update(randomUUID()).digest('hex');

(url ? describe : describe.skip)('who signs in to the shop', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: url ?? 'postgresql://nobody@localhost/none' } },
  });
  const shoppers = new ShopShoppersService(prisma as unknown as PrismaService);
  const read = (who: string) =>
    prisma.shopShopper.findUnique({ where: { id: who } });
  afterAll(() => prisma.$disconnect());

  it('is noted without ordering, and once however often they come', async () => {
    const who = id();
    const me = { id: who, email: 'a@b.test', name: 'Karim Adel' };
    await shoppers.seen({ ...me, signIn: 'GOOGLE' });
    const first = (await read(who))!;
    await Promise.all(
      [1, 2, 3, 4].map(() => shoppers.seen({ ...me, signIn: 'GOOGLE' })),
    );
    const now = (await read(who))!;
    expect(now).toMatchObject({ signIn: 'GOOGLE', ...me });
    expect(now.firstSeenAt).toEqual(first.firstSeenAt);
    expect(now.lastSeenAt.getTime()).toBeGreaterThan(
      first.lastSeenAt.getTime(),
    );
  });

  it('several first visits at once are one person', async () => {
    const who = id();
    await Promise.all(
      [1, 2, 3, 4, 5].map(() => shoppers.seen({ id: who, signIn: 'APPLE' })),
    );
    expect(await prisma.shopShopper.count({ where: { id: who } })).toBe(1);
  });

  it('a blank never wipes what is known; a new address replaces the old', async () => {
    const who = id();
    await shoppers.seen({
      id: who,
      signIn: 'APPLE',
      email: 'old@b.test',
      name: 'Salma',
    });
    await shoppers.seen({ id: who, signIn: 'APPLE' });
    expect(await read(who)).toMatchObject({
      email: 'old@b.test',
      name: 'Salma',
    });
    await shoppers.seen({ id: who, signIn: 'APPLE', email: 'new@b.test' });
    expect(await read(who)).toMatchObject({
      email: 'new@b.test',
      name: 'Salma',
    });
  });

  it("a ticket from the store's version before says nothing, so nothing is noted", async () => {
    const who = id();
    await shoppers.seen({ id: who, email: 'a@b.test' });
    expect(await read(who)).toBeNull();
  });

  it('a note that fails does not stop the page', async () => {
    const broken = new ShopShoppersService({
      shopShopper: { upsert: () => Promise.reject(new Error('down')) },
    } as unknown as PrismaService);
    jest
      .spyOn((broken as unknown as { log: { error: () => void } }).log, 'error')
      .mockImplementation(() => undefined);
    await expect(
      broken.seen({ id: id(), signIn: 'GOOGLE' }),
    ).resolves.toBeUndefined();
  });

  it('forgets who never ordered after its time, and keeps whoever ordered', async () => {
    const [gone, buyer, recent] = [id(), id(), id()];
    const old = new Date();
    old.setUTCMonth(old.getUTCMonth() - SHOPPER_KEPT_MONTHS);
    old.setUTCDate(old.getUTCDate() - 1);
    for (const who of [gone, buyer, recent])
      await keepShopper(prisma, { id: who, signIn: 'GOOGLE' });
    await prisma.shopShopper.updateMany({
      where: { id: { in: [gone, buyer] } },
      data: { lastSeenAt: old },
    });
    await prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1e6 + Math.random() * 8.9e6)}`,
        idempotencyKey: randomUUID(),
        locale: 'en',
        status: 'CANCELLED',
        paymentMethod: 'COD',
        buyerName: 'Karim Adel',
        buyerPhone: '01000000014',
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: 'Street 1',
        subtotal: 1,
        deliveryFee: 0,
        total: 1,
        owner: { create: { shopper: buyer } },
      },
    });
    expect(await shoppers.forgetOld()).toBeGreaterThanOrEqual(1);
    expect(await read(gone)).toBeNull();
    expect(await read(buyer)).not.toBeNull();
    expect(await read(recent)).not.toBeNull();
  });
});
