import { randomUUID } from 'crypto';
import { businessToday, nextDay } from '../../common/dates';
import type { ShopSettings } from '../../shared-contract/shop';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';
import { codeOf, dbSuite, newPhone, shopWorld } from './shop-world.for-spec';

/**
 * The day the store counts down to (BUSINESS_LOGIC §24, owner 2026-12-31:
 * "the timer does not allow ordering but it self either i will"). It is a sign
 * on the door: only the switch opens the shop.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-opens-on.db
 */
dbSuite('the opening day (Postgres)', () => {
  const w = shopWorld();
  let start: ShopSettings;
  const today = businessToday();
  const tomorrow = nextDay(today);

  beforeAll(async () => {
    await w.open();
    await seedShopSettings(w.prisma);
    start = await w.settings.read();
  });
  beforeEach(() => store(null, true));
  afterAll(async () => {
    await store(null, true);
    await w.settings.update(start, w.ids.partner);
    await w.close();
  });

  /** The row as it would be found, whatever a save would refuse. */
  const store = (day: string | null, open: boolean) =>
    w.prisma.siteSettings.update({
      where: { id: 'default' },
      data: {
        shopOpensOn: day && new Date(`${day}T00:00:00Z`),
        shopOrdersOpen: open,
        maintenanceMode: false,
      },
    });
  const save = async (over: Partial<ShopSettings>) =>
    w.settings.update({ ...(await w.settings.read()), ...over }, w.ids.partner);
  const order = async () => {
    const product = await w.product(5);
    await w.prisma.product.update({
      where: { id: product },
      data: {
        publishedOnWebsite: true,
        prices: {
          create: {
            channel: 'B2C',
            currency: 'EGP',
            amount: 500,
            effectiveFrom: new Date(Date.now() - 86_400_000),
          },
        },
      },
    });
    return codeOf(
      w.orders.place(
        {
          idempotencyKey: randomUUID(),
          locale: 'en',
          buyer: { name: 'Rider', phone: newPhone() },
          address: {
            governorate: 'CAI',
            city: 'Nasr City',
            line: '12 Long St',
          },
          paymentMethod: 'COD',
          lines: [{ productId: product, qty: 1 }],
        },
        '',
      ),
    );
  };

  it('is told to the store as the start of that day in Cairo, only while the shop is closed', async () => {
    await save({ ordersOpen: false, opensOn: tomorrow });
    const told = await w.settings.publicConfig();
    expect(told.ordersOpen).toBe(false);
    expect(businessToday(new Date(told.opensAt!))).toBe(tomorrow);
    expect(businessToday(new Date(Date.parse(told.opensAt!) - 1000))).toBe(
      today,
    );
    await store('2027-01-01', false);
    expect((await w.settings.publicConfig()).opensAt).toBe(
      '2026-12-31T22:00:00.000Z',
    );
  });

  it('opens nothing: before it, on it and long after it, orders are refused until the switch', async () => {
    for (const day of [tomorrow, today, '2020-01-01']) {
      await store(day, false);
      expect((await w.settings.publicConfig()).ordersOpen).toBe(false);
      expect(await order()).toBe('SHOP_CLOSED');
    }
    await save({ ordersOpen: true });
    expect(await order()).toBeUndefined();
  });

  it('opening before the day ends the countdown, and closing again does not bring it back', async () => {
    await save({ ordersOpen: false, opensOn: tomorrow });
    expect((await save({ ordersOpen: true, opensOn: tomorrow })).opensOn).toBe(
      null,
    );
    expect((await w.settings.publicConfig()).opensAt).toBeNull();
    expect((await save({ ordersOpen: false })).opensOn).toBeNull();
    expect((await w.settings.publicConfig()).opensAt).toBeNull();
  });

  it('a page of the office from before this leaves the day alone, and still ends it by opening', async () => {
    await save({ ordersOpen: false, opensOn: tomorrow });
    const { opensOn: _, ...old } = await w.settings.read();
    await w.settings.update(
      { ...old, instapayPhone: '01000000001' },
      w.ids.partner,
    );
    expect((await w.settings.read()).opensOn).toBe(tomorrow);
    await w.settings.update({ ...old, ordersOpen: true }, w.ids.partner);
    expect((await w.settings.read()).opensOn).toBeNull();
  });

  it('refuses a day gone by and a day that does not exist, and changes nothing', async () => {
    await save({ ordersOpen: false, opensOn: tomorrow });
    expect(await codeOf(save({ opensOn: '2020-01-01' }))).toBe(
      'SHOP_OPENS_PAST',
    );
    expect(await codeOf(save({ opensOn: '2099-02-30' }))).toBe('BAD_DATE');
    for (const bad of ['tomorrow', '1/1/2027', '', 5]) {
      expect(await codeOf(save({ opensOn: bad as string }))).toBeDefined();
    }
    expect((await w.settings.read()).opensOn).toBe(tomorrow);
    expect((await save({ opensOn: today })).opensOn).toBe(today);
    expect((await save({ opensOn: null })).opensOn).toBeNull();
  });

  it('a stored day that has passed does not stop the other settings from being saved', async () => {
    await store('2020-01-01', false);
    expect((await save({ instapayPhone: '01000000002' })).opensOn).toBe(
      '2020-01-01',
    );
    expect(await codeOf(save({ opensOn: '2020-01-02' }))).toBe(
      'SHOP_OPENS_PAST',
    );
  });

  it('says nothing of the opening during maintenance', async () => {
    await store(tomorrow, false);
    await w.prisma.siteSettings.update({
      where: { id: 'default' },
      data: { maintenanceMode: true },
    });
    expect((await w.settings.publicConfig()).opensAt).toBeNull();
  });
});
