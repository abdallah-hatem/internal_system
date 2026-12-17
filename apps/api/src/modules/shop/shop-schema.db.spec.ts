import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';

/**
 * The public shop's rules the database itself keeps (BUSINESS_LOGIC §24,
 * migration 20261217200000_public_shop): every product and category gets a
 * URL slug however it was made, and a shop order or line that adds up wrong
 * cannot be written by any path — not the service, not a script.
 *
 * Runs only when INTEGRATION_DATABASE_URL points at a THROWAWAY database with
 * the migrations applied — never the dev database (CLAUDE.md rule 6).
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('the public shop in the schema', () => {
  let prisma: PrismaClient;
  const tag = randomUUID().slice(0, 8);

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const product = (name: string, sku = `SHOPDB-${randomUUID().slice(0, 8)}`) =>
    prisma.product.create({ data: { name, sku } });

  it('gives a new product a slug from its English name, and a clash the next number', async () => {
    const a = await product(`Rear Rack ${tag}`);
    const b = await product(`Rear  Rack ${tag}!`);
    expect(a.slug).toBe(`rear-rack-${tag}`);
    expect(b.slug).toBe(`rear-rack-${tag}-2`);
  });

  it('keeps the slug when the product is renamed, so a shared link never breaks', async () => {
    const p = await product(`Tank Bag ${tag}`);
    const renamed = await prisma.product.update({
      where: { id: p.id },
      data: { name: `Magnetic Tank Bag ${tag}` },
    });
    expect(renamed.slug).toBe(p.slug);
  });

  it('falls back to the sku when the name has no latin letters', async () => {
    const p = await product('خوذة', `HLM-${tag}`);
    expect(p.slug).toBe(`hlm-${tag}`.toLowerCase());
  });

  it('refuses a slug that is not lowercase words joined by single hyphens', async () => {
    const p = await product(`Gloves ${tag}`);
    for (const slug of ['Bad Slug', 'a--b', '-a', 'a-']) {
      await expect(
        prisma.product.update({ where: { id: p.id }, data: { slug } }),
      ).rejects.toThrow();
    }
  });

  it('gives a category a slug too', async () => {
    const c = await prisma.category.create({
      data: { name: `Luggage ${tag}` },
    });
    expect(c.slug).toBe(`luggage-${tag}`);
  });

  describe('an order that adds up wrong cannot be written', () => {
    const order = (over: Record<string, unknown> = {}) =>
      prisma.shopOrder.create({
        data: {
          number: `SF-T${randomUUID().slice(0, 6)}`,
          idempotencyKey: randomUUID(),
          locale: 'ar',
          status: 'AWAITING_CONFIRMATION',
          paymentMethod: 'COD',
          buyerName: 'Rider',
          buyerPhone: '01012345678',
          governorate: 'CAI',
          city: 'Nasr City',
          addressLine: '12 Abbas El Akkad',
          subtotal: 100,
          deliveryFee: 75,
          total: 175,
          ...over,
        },
      });

    it('writes one that does', async () => {
      await expect(order()).resolves.toBeDefined();
    });
    it('refuses total ≠ goods + fee, zero goods, a negative fee, an unknown language', async () => {
      await expect(order({ total: 100 })).rejects.toThrow();
      await expect(order({ subtotal: 0, total: 75 })).rejects.toThrow();
      await expect(order({ deliveryFee: -1, total: 99 })).rejects.toThrow();
      await expect(order({ locale: 'fr' })).rejects.toThrow();
    });
    it('refuses a line whose total is not price × qty, or with no quantity', async () => {
      const o = await order();
      const p = await product(`Line ${tag}`);
      const line = (qty: number, unitPrice: number, lineTotal: number) =>
        prisma.shopOrderLine.create({
          data: {
            shopOrderId: o.id,
            productId: p.id,
            qty,
            unitPrice,
            lineTotal,
          },
        });
      await expect(line(2, 50, 100)).resolves.toBeDefined();
      await expect(line(2, 50, 50)).rejects.toThrow();
      await expect(line(0, 50, 0)).rejects.toThrow();
      await expect(line(1, 0, 0)).rejects.toThrow();
    });
    it('the same idempotency key twice is one order', async () => {
      const key = randomUUID();
      await order({ idempotencyKey: key });
      await expect(order({ idempotencyKey: key })).rejects.toThrow();
    });
  });
});
