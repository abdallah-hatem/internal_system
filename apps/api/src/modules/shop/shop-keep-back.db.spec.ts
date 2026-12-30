import { randomUUID } from 'crypto';
import type { PrismaService } from '../../prisma/prisma.service';
import { availableQty } from '../../common/available-stock';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { seedShopSettings } from '../../../prisma/seeds/shop-settings';
import { WebsiteService } from '../website/website.service';
import { ShopCatalogueService } from './shop-catalogue.service';
import {
  codeOf,
  DAY,
  dbSuite,
  newPhone,
  shopWorld,
} from './shop-world.for-spec';

/**
 * Units a partner keeps for merchants are never sold online (§24, owner
 * 2026-12-27: "when there are 60 pcs left it shows out of stock in website").
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-keep-back.db
 */
dbSuite('units kept for merchants (Postgres)', () => {
  const w = shopWorld();
  const db = w.prisma as unknown as PrismaService;
  const catalogue = new ShopCatalogueService(db);
  const cms = new WebsiteService(
    db,
    { log: () => Promise.resolve() } as unknown as AuditService,
    {} as NotificationsService,
  );
  const made: string[] = [];

  beforeAll(async () => {
    await w.open();
    // An empty database delivers nowhere: the settings every seed level leaves.
    await seedShopSettings(w.prisma);
  });
  afterAll(async () => {
    await w.prisma.product.updateMany({
      where: { id: { in: made } },
      data: { publishedOnWebsite: false },
    });
    await w.close();
  });

  async function onSale(stock: number, keepBack: number) {
    const id = await w.product(stock);
    made.push(id);
    await w.prisma.product.update({
      where: { id },
      data: {
        publishedOnWebsite: true,
        websiteKeepBack: keepBack,
        prices: {
          create: {
            channel: 'B2C',
            currency: 'EGP',
            amount: 100,
            effectiveFrom: new Date(Date.now() - DAY),
          },
        },
      },
    });
    return w.prisma.product.findUniqueOrThrow({ where: { id } });
  }
  const buy = (productId: string, qty: number) =>
    w.orders.place(
      {
        idempotencyKey: randomUUID(),
        locale: 'en',
        buyer: { name: 'Rider', phone: newPhone() },
        address: { governorate: 'CAI', city: 'Nasr City', line: '12 Long St' },
        paymentMethod: 'COD',
        lines: [{ productId, qty }],
      },
      '',
    );
  const band = async (slug: string | null) =>
    (await catalogue.bySlug(slug!, 'http://x')).stockBand;
  const save = (id: string, over: Record<string, unknown>) =>
    cms.updateProductWebsite(
      id,
      { publishedOnWebsite: true, ...over },
      w.ids.partner,
    );
  const onCard = async (sku: string) =>
    (await cms.listProductsForCms({ search: sku })).data[0];

  it('sells down to the number and no further; the office still has every one of them', async () => {
    const p = await onSale(63, 60);
    expect(await band(p.slug)).toBe('LOW_STOCK');
    expect(await codeOf(buy(p.id, 4))).toBe('NOT_ENOUGH_STOCK');
    await buy(p.id, 3);
    expect(await band(p.slug)).toBe('OUT_OF_STOCK');
    expect(await codeOf(buy(p.id, 1))).toBe('NOT_ENOUGH_STOCK');
    expect((await availableQty(w.prisma, p.id)).toNumber()).toBe(60);
    expect(await onCard(p.sku)).toMatchObject({
      websiteKeepBack: 60,
      onShelf: 60,
      storeCanSell: 0,
      stockBand: 'OUT_OF_STOCK',
    });
  });

  it('Website CMS filters by the tag each card shows, units kept for merchants not counted (owner 2026-12-29)', async () => {
    const plenty = await onSale(100, 0);
    const few = await onSale(63, 60);
    const allKept = await onSale(60, 60);
    const none = await onSale(0, 0);
    const mine = [plenty, few, allKept, none].map((p) => p.id);
    const listed = async (stock?: string) =>
      (await cms.listProductsForCms({ stock })).data
        .map((r) => r.id)
        .filter((id) => mine.includes(id))
        .sort();
    expect(await listed('IN_STOCK')).toEqual([plenty.id]);
    expect(await listed('LOW_STOCK')).toEqual([few.id]);
    expect(await listed('OUT_OF_STOCK')).toEqual([allKept.id, none.id].sort());
    // In stock and Low stock at once (owner 2026-12-30); the order does not
    // matter, and an unknown word beside a known one adds nothing.
    const sellable = [plenty.id, few.id].sort();
    expect(await listed('IN_STOCK,LOW_STOCK')).toEqual(sellable);
    expect(await listed('LOW_STOCK,SOLD,IN_STOCK')).toEqual(sellable);
    for (const unknown of [undefined, '', ',', 'out_of_stock', 'SOLD'])
      expect(await listed(unknown)).toEqual([...mine].sort());
    // Together with the search, not instead of it.
    const both = await cms.listProductsForCms({
      search: plenty.sku,
      stock: 'OUT_OF_STOCK',
    });
    expect(both.data).toEqual([]);
    await save(plenty.id, { websiteKeepBack: 100 });
    expect(await listed('IN_STOCK')).toEqual([]);
  });

  it('two buyers racing for the last one above the number: one gets it', async () => {
    const p = await onSale(61, 60);
    const both = await Promise.allSettled([buy(p.id, 1), buy(p.id, 1)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await availableQty(w.prisma, p.id)).toNumber()).toBe(60);
  });

  it('more kept than there is, or none in stock: sold out, never a number below zero', async () => {
    for (const [stock, keep] of [
      [10, 60],
      [60, 60],
      [0, 5],
    ]) {
      const p = await onSale(stock, keep);
      expect(await band(p.slug)).toBe('OUT_OF_STOCK');
      expect((await onCard(p.sku)).storeCanSell).toBe(0);
    }
  });

  it('is changed any time: the store follows at once, and what is not sent stays', async () => {
    const p = await onSale(100, 0);
    expect(await band(p.slug)).toBe('IN_STOCK');
    await save(p.id, { websiteKeepBack: 100 });
    expect(await band(p.slug)).toBe('OUT_OF_STOCK');
    // A page opened before the field existed, or a star pressed, sends no number.
    await save(p.id, { websiteFeatured: true });
    expect((await onCard(p.sku)).websiteKeepBack).toBe(100);
    await save(p.id, { websiteKeepBack: 0 });
    expect(await band(p.slug)).toBe('IN_STOCK');
  });

  it.each([-1, 2.5, 100_001, '60', null, NaN])(
    'refuses %p and keeps the old number',
    async (bad) => {
      const p = await onSale(10, 3);
      expect(await codeOf(save(p.id, { websiteKeepBack: bad }))).toBe(
        'KEEP_BACK_INVALID',
      );
      expect((await onCard(p.sku)).websiteKeepBack).toBe(3);
    },
  );

  it('the buyer is never told of it', async () => {
    const p = await onSale(100, 60);
    const seen = JSON.stringify(await catalogue.bySlug(p.slug!, 'http://x'));
    expect(seen).not.toMatch(/keep|kept|shelf|canSell/i);
  });
});
