// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { HttpException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { ShopCatalogueService } from '../shop/shop-catalogue.service';
import { WebsiteService } from './website.service';

/**
 * Which categories the shop offers (BUSINESS_LOGIC §24, owner 2026-12-22: "I
 * need to control what category shows in store, and also automatically show the
 * category of a published product"), against a real Postgres.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest category-shop.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('categories on the shop (Postgres)', () => {
  const tag = randomUUID().slice(0, 8);
  const log = jest.fn().mockResolvedValue(undefined);
  let prisma: PrismaClient;
  let shop: ShopCatalogueService;
  let website: WebsiteService;
  let categoryId: string;
  let productId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    shop = new ShopCatalogueService(db);
    website = new WebsiteService(
      db,
      { log } as unknown as AuditService,
      {} as NotificationsService,
    );
    const category = await prisma.category.create({
      data: { name: `Gloves ${tag}` },
    });
    categoryId = category.id;
    const product = await prisma.product.create({
      data: { sku: `GLV-${tag}`, name: `Glove ${tag}`, categoryId },
    });
    productId = product.id;
  });
  afterAll(async () => {
    await prisma.productPrice.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.category.delete({ where: { id: categoryId } });
    await prisma.$disconnect();
  });

  const onShop = async () =>
    (await shop.categories()).some((c) => c.id === categoryId);
  const inCms = async () => {
    const [product] = await website
      .listProductsForCms({ search: tag })
      .then((r) => r.data);
    return product.inShop;
  };
  const code = async (p: Promise<unknown>) => {
    const e = (await p.catch((x: unknown) => x)) as HttpException;
    return [e.getStatus(), (e.getResponse() as { code: string }).code];
  };

  it('comes with its first published, priced product, and not a moment before', async () => {
    expect(await onShop()).toBe(false);
    await prisma.product.update({
      where: { id: productId },
      data: { publishedOnWebsite: true },
    });
    // Published with no retail price: the shop cannot sell it, and the office says so.
    expect(await onShop()).toBe(false);
    expect(await inCms()).toBe(false);
    await prisma.productPrice.create({
      data: {
        productId,
        channel: 'B2C',
        currency: 'EGP',
        amount: 500,
        effectiveFrom: new Date(),
      },
    });
    expect(await onShop()).toBe(true);
    expect(await inCms()).toBe(true);
  });

  it('switched off it is gone, its product stays on sale without naming it; on again it is back', async () => {
    await website.updateCategoryShop(categoryId, { shownInShop: false }, 'u');
    expect(await onShop()).toBe(false);
    const { data } = await shop.list({ search: tag }, '');
    expect(data).toHaveLength(1);
    expect(data[0].category).toBeNull();
    // Publishing again must not bring back what a partner turned off.
    await prisma.product.update({
      where: { id: productId },
      data: { publishedOnWebsite: true },
    });
    expect(await onShop()).toBe(false);
    await website.updateCategoryShop(categoryId, { shownInShop: true }, 'u');
    expect(await onShop()).toBe(true);
  });

  it('the same answer twice is not logged twice', async () => {
    log.mockClear();
    await website.updateCategoryShop(categoryId, { shownInShop: true }, 'u');
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses what is not a yes or no, and a category that does not exist', async () => {
    for (const shownInShop of ['false', 0, null, undefined]) {
      expect(
        await code(
          website.updateCategoryShop(categoryId, { shownInShop }, 'u'),
        ),
      ).toEqual([400, 'VALIDATION_FAILED']);
    }
    for (const id of ['nope', randomUUID()]) {
      expect(
        await code(website.updateCategoryShop(id, { shownInShop: true }, 'u')),
      ).toEqual([404, 'NOT_FOUND']);
    }
  });
});
