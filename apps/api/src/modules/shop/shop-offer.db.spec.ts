import { randomUUID } from 'crypto';
import type { PrismaService } from '../../prisma/prisma.service';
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
 * An offer: the price before, crossed out beside the price now (§24, owner
 * 2026-12-27). The store never shows a saving that is not there, and the old
 * price is never what anybody pays.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-offer.db
 */
dbSuite('offers (Postgres)', () => {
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
      data: { publishedOnWebsite: false, websiteOldPrice: null },
    });
    await w.close();
  });

  /** On the store at `price`; null leaves it to the default, landed + 20%. */
  async function onSale(price: number | null = 1000, stock = 20) {
    const id = await w.product(stock);
    made.push(id);
    await w.prisma.product.update({
      where: { id },
      data: {
        publishedOnWebsite: true,
        ...(price !== null && {
          prices: {
            create: {
              channel: 'B2C',
              currency: 'EGP',
              amount: price,
              effectiveFrom: new Date(Date.now() - DAY),
            },
          },
        }),
      },
    });
    return w.prisma.product.findUniqueOrThrow({ where: { id } });
  }
  const offer = (id: string, oldPriceEgp: unknown, priceEgp: unknown) =>
    cms.setOffer(id, { oldPriceEgp, priceEgp }, w.ids.partner);
  const seen = async (slug: string | null) => {
    const { priceEgp, oldPriceEgp } = await catalogue.bySlug(slug!, 'http://x');
    return [oldPriceEgp, priceEgp];
  };
  const onCard = async (sku: string) =>
    (await cms.listProductsForCms({ search: sku })).data[0];
  const openPrices = (productId: string) =>
    w.prisma.productPrice.findMany({
      where: { productId, channel: 'B2C', effectiveTo: null },
    });

  it('shows both prices, on the page and in the list, and the buyer pays the new one', async () => {
    const p = await onSale();
    expect(await seen(p.slug)).toEqual([null, '1000.00']);
    await offer(p.id, '1200', '967.50');
    expect(await seen(p.slug)).toEqual(['1200.00', '967.50']);
    const list = await catalogue.list({ search: p.sku }, 'http://x');
    expect(list.data[0]).toMatchObject({
      oldPriceEgp: '1200.00',
      priceEgp: '967.50',
    });
    expect(await onCard(p.sku)).toMatchObject({
      oldPriceEgp: '1200.00',
      storePriceEgp: '967.50',
      onOffer: true,
    });
    await w.orders.place(
      {
        idempotencyKey: randomUUID(),
        locale: 'en',
        buyer: { name: 'Rider', phone: newPhone() },
        address: { governorate: 'CAI', city: 'Nasr City', line: '12 Long St' },
        paymentMethod: 'COD',
        lines: [{ productId: p.id, qty: 2 }],
      },
      '',
    );
    const line = await w.prisma.shopOrderLine.findFirstOrThrow({
      where: { productId: p.id },
    });
    expect(line.unitPrice.toFixed(2)).toBe('967.50');
  });

  it('ends when the old price is cleared; the price stays, and the old prices stay in its history', async () => {
    const p = await onSale();
    await offer(p.id, '1000', '800');
    await offer(p.id, null, '800');
    expect(await seen(p.slug)).toEqual([null, '800.00']);
    const all = await w.prisma.productPrice.findMany({
      where: { productId: p.id, channel: 'B2C' },
      orderBy: { effectiveFrom: 'asc' },
    });
    // Saving the same price again writes no second row of it.
    expect(
      all.map((r) => [r.amount.toFixed(0), r.effectiveTo === null]),
    ).toEqual([
      ['1000', false],
      ['800', true],
    ]);
  });

  it('a price raised later to the old one, or past it, takes the offer off by itself', async () => {
    for (const raised of [1200, 1500]) {
      const p = await onSale();
      await offer(p.id, '1200', '900');
      await w.prisma.productPrice.updateMany({
        where: { productId: p.id, effectiveTo: null },
        data: { amount: raised },
      });
      expect(await seen(p.slug)).toEqual([null, `${raised}.00`]);
      expect(await onCard(p.sku)).toMatchObject({
        oldPriceEgp: '1200.00',
        onOffer: false,
      });
    }
  });

  it('a sold-out product shows no offer', async () => {
    const p = await onSale(1000, 0);
    await offer(p.id, '1200', '900');
    expect(await seen(p.slug)).toEqual([null, '900.00']);
  });

  it('a default price is written down under an offer, so it no longer moves with the cost', async () => {
    const p = await onSale(null);
    const { storePriceEgp } = await onCard(p.sku);
    expect(storePriceEgp).not.toBeNull();
    expect(await openPrices(p.id)).toHaveLength(0);
    // Ending an offer there never was, at the same price, leaves it a default.
    await offer(p.id, null, storePriceEgp);
    expect(await openPrices(p.id)).toHaveLength(0);
    await offer(p.id, '99999', storePriceEgp);
    expect((await openPrices(p.id)).map((r) => r.amount.toFixed(2))).toEqual([
      storePriceEgp,
    ]);
  });

  it.each([
    ['1000', '1000', 'OFFER_NOT_LOWER'],
    ['999.99', '1000', 'OFFER_NOT_LOWER'],
    ['1200', '0', 'OFFER_PRICE_INVALID'],
    ['1200', '-5', 'OFFER_PRICE_INVALID'],
    ['0', '900', 'OFFER_PRICE_INVALID'],
    ['1200', '900.555', 'OFFER_PRICE_INVALID'],
    ['1e9', '900', 'OFFER_PRICE_INVALID'],
    ['999999999', '900', 'OFFER_PRICE_INVALID'],
    ['', '900', 'OFFER_PRICE_INVALID'],
    [undefined, '900', 'OFFER_PRICE_INVALID'],
    ['1200', undefined, 'OFFER_PRICE_INVALID'],
    [1200, 900, 'OFFER_PRICE_INVALID'],
  ])('old %p, new %p is refused %s and nothing changes', async (o, n, code) => {
    const p = await onSale();
    await offer(p.id, '1100', '1000');
    expect(await codeOf(offer(p.id, o, n))).toBe(code);
    expect(await seen(p.slug)).toEqual(['1100.00', '1000.00']);
    expect(await openPrices(p.id)).toHaveLength(1);
  });

  it('a product that does not exist is not found', async () => {
    for (const id of [randomUUID(), 'nope']) {
      expect(await codeOf(offer(id, '1200', '900'))).toBe('NOT_FOUND');
    }
  });

  it('two partners saving at once leave one price, and an offer that belongs to it', async () => {
    const p = await onSale();
    await Promise.all([offer(p.id, '1200', '900'), offer(p.id, '700', '600')]);
    expect(await openPrices(p.id)).toHaveLength(1);
    expect([
      ['1200.00', '900.00'],
      ['700.00', '600.00'],
    ]).toContainEqual(await seen(p.slug));
  });

  it('a star pressed on a page opened before leaves the offer alone', async () => {
    const p = await onSale();
    await offer(p.id, '1200', '900');
    await cms.updateProductWebsite(
      p.id,
      { publishedOnWebsite: true, websiteFeatured: true },
      w.ids.partner,
    );
    expect(await seen(p.slug)).toEqual(['1200.00', '900.00']);
  });
});
