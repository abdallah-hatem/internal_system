/**
 * Products on the public shop (BUSINESS_LOGIC §24), with stock to sell, for
 * running apps/site against a real API on a local database.
 *
 *   cd apps/api && npm run db:seed:shop
 *
 * No seed level publishes a product with a B2C price, so a fresh database's
 * shop is empty and nothing can be bought. This layers six on top of any
 * `db:reset` level (reference is the one the agent databases are made from):
 *
 *   - three categories with Arabic names, six products with Arabic names and
 *     descriptions, each published with a B2C price and an address (slug) the
 *     same as the site's mock (apps/site/mock/data.ts);
 *   - their stock through the real path (CLAUDE.md §4): cycle CYC-SHOP-01
 *     (UAE direct) is funded, a purchase order placed, its one leg departs and
 *     arrives, and the delivery is counted into stock as verified batches;
 *   - one product, the hard waist bag, is published and priced but never
 *     bought: the shop shows it Out of stock and cannot sell it. The Q58 comes
 *     in at three against a minimum of five, so it reads Only a few left.
 *
 * Through the app's own services inside a Nest application context, as
 * `history.ts` does: every guard runs, and each row is the one a partner's
 * clicks would write. Dated earlier this month — nothing dated forward.
 *
 * Idempotent: everything is found by name (cycle by code, purchase order by
 * its supplier invoice number) before it is made. A second run writes
 * nothing. Local databases only.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { CyclesService } from '../../src/modules/cycles/cycles.service';
import { PurchasesService } from '../../src/modules/purchases/purchases.service';
import { ShippingService } from '../../src/modules/shipping/shipping.service';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { ProductsService } from '../../src/modules/products/products.service';
import { SuppliersService } from '../../src/modules/suppliers/suppliers.service';
import { ProvidersService } from '../../src/modules/providers/providers.service';
import { WebsiteService } from '../../src/modules/website/website.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PushService } from '../../src/modules/notifications/push.service';

// Run npm run db:seed:shop -- --extras for a second, independent shipment.
const extras = process.argv.includes('--extras');
const CYCLE_CODE = extras ? 'CYC-SHOP-02' : 'CYC-SHOP-01';
const PO_REF = extras ? 'SHOP-DMA-2612-B' : 'SHOP-DMA-2612';
const STARTED_ON = '2026-12-01';
const ORDERED_ON = '2026-12-02';
const DEPARTED_ON = '2026-12-05';
const ARRIVED_ON = '2026-12-10';
const RECEIVED_ON = '2026-12-11';

const CATEGORIES = [
  { key: 'headsets', name: 'Headsets', nameAr: 'السماعات' },
  { key: 'bags', name: 'Bags', nameAr: 'الحقائب' },
  { key: 'screws-tools', name: 'Screws & tools', nameAr: 'المسامير والأدوات' },
  { key: 'mounts', name: 'Mounts', nameAr: 'الحوامل' },
  { key: 'gear', name: 'Riding gear', nameAr: 'معدات القيادة' },
  { key: 'lights', name: 'Lights', nameAr: 'الإضاءة' },
] as const;

interface ShopProductSpec {
  slug: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  category: (typeof CATEGORIES)[number]['key'];
  b2b: number;
  b2c: number;
  minStock: number;
  /** Units bought in, at this AED price each. 0: published but never stocked. */
  qty: number;
  aed: number;
  featured?: boolean;
  badgeEn?: string;
  badgeAr?: string;
}

const ORIGINAL_PRODUCTS: ShopProductSpec[] = [
  {
    slug: 'q58-max-headset',
    name: 'Q58 Max Headset',
    nameAr: 'سماعة Q58 Max',
    description:
      'Helmet intercom for up to 6 riders, waterproof, with music and calls from your phone.',
    descriptionAr:
      'إنتركم للخوذة يربط حتى 6 راكبين، مقاوم للماء، ويشغّل الموسيقى والمكالمات من هاتفك.',
    category: 'headsets',
    b2b: 2600,
    b2c: 3400,
    minStock: 5,
    qty: 3,
    aed: 120,
    featured: true,
    badgeEn: 'Most popular',
    badgeAr: 'الأكثر طلبًا',
  },
  {
    slug: 'y30-headset',
    name: 'Y30 Headset',
    nameAr: 'سماعة Y30',
    description:
      'Helmet intercom, Bluetooth 5.3, 1,000 m range.\nFits any helmet with the clip or the adhesive mount; big buttons you can press with gloves on.',
    descriptionAr:
      'إنتركم للخوذة، بلوتوث 5.3، ومدى يصل إلى 1,000 متر.\nيُركَّب على أي خوذة بالمشبك أو اللاصق، وأزراره كبيرة يسهل ضغطها بالقفاز.',
    category: 'headsets',
    b2b: 1150,
    b2c: 1500,
    minStock: 5,
    qty: 60,
    aed: 55,
    featured: true,
  },
  {
    slug: 'tactical-knight-leg-bag',
    name: 'Tactical Knight motorcycle bag (leg bag)',
    nameAr: 'حقيبة فخذ Tactical Knight',
    description: 'Thigh bag in waterproof Oxford fabric.',
    descriptionAr: 'حقيبة فخذ من قماش أكسفورد المقاوم للماء.',
    category: 'bags',
    b2b: 950,
    b2c: 1250,
    minStock: 5,
    qty: 25,
    aed: 40,
    featured: true,
  },
  {
    slug: 'su8-headset',
    name: 'SU8 headset',
    nameAr: 'سماعة SU8',
    description: 'Stereo sound, noise-cancelling mic.',
    descriptionAr: 'صوت ستيريو، وميكروفون بعزل الضوضاء.',
    category: 'headsets',
    b2b: 1800,
    b2c: 2350,
    minStock: 5,
    qty: 20,
    aed: 85,
  },
  {
    slug: 'universal-screws-177',
    name: 'Universal motorcycle screws 177 pcs',
    nameAr: 'طقم مسامير للدراجات النارية 177 قطعة',
    description: 'Every common size in one organiser box.',
    descriptionAr: 'مقاسات شاملة في علبة منظمة.',
    category: 'screws-tools',
    b2b: 480,
    b2c: 650,
    minStock: 5,
    qty: 30,
    aed: 18,
  },
  {
    slug: 'hard-waist-bag',
    name: 'Hard motorcycle bag (waist bag)',
    nameAr: 'حقيبة خصر صلبة',
    description: 'Hard shell for phone and wallet.',
    descriptionAr: 'غطاء صلب يحمي الهاتف والمحفظة.',
    category: 'bags',
    b2b: 700,
    b2c: 950,
    minStock: 5,
    qty: 0,
    aed: 0,
  },
];

const EXTRA_PRODUCTS: ShopProductSpec[] = [
  {
    slug: 'bar-phone-mount',
    name: 'Handlebar phone mount',
    nameAr: 'حامل هاتف للمقود',
    description:
      'Adjustable clamp with rubber pads for phones up to 85 mm wide.',
    descriptionAr:
      'مشبك قابل للتعديل بوسادات مطاطية للهواتف بعرض يصل إلى ٨٥ مم.',
    category: 'mounts',
    b2b: 650,
    b2c: 890,
    qty: 16,
    aed: 26,
    minStock: 3,
  },
  {
    slug: 'mirror-mount',
    name: 'Mirror stem mount',
    nameAr: 'حامل لذراع المرآة',
    description: 'Compact phone holder that fits under the mirror bolt.',
    descriptionAr: 'حامل هاتف صغير يثبت أسفل مسمار المرآة.',
    category: 'mounts',
    b2b: 490,
    b2c: 690,
    qty: 10,
    aed: 20,
    minStock: 3,
  },
  {
    slug: 'camera-clamp',
    name: 'Action camera clamp',
    nameAr: 'مشبك كاميرا رياضية',
    description: 'Swivelling camera base for round handlebars.',
    descriptionAr: 'قاعدة كاميرا دوارة للمقود الدائري.',
    category: 'mounts',
    b2b: 390,
    b2c: 550,
    qty: 8,
    aed: 16,
    minStock: 3,
  },
  {
    slug: 'summer-gloves',
    name: 'Mesh gloves · L',
    nameAr: 'قفازات شبكية مقاس كبير',
    description: 'Light mesh gloves with an adjustable wrist strap.',
    descriptionAr: 'قفازات شبكية خفيفة مع حزام معصم قابل للتعديل.',
    category: 'gear',
    b2b: 720,
    b2c: 990,
    qty: 12,
    aed: 33,
    minStock: 3,
  },
  {
    slug: 'neck-tube',
    name: 'Cotton neck tube',
    nameAr: 'واقي رقبة قطني',
    description: 'Stretch cotton neck tube in charcoal grey.',
    descriptionAr: 'واقي رقبة من القطن المرن باللون الرمادي الداكن.',
    category: 'gear',
    b2b: 190,
    b2c: 290,
    qty: 20,
    aed: 7,
    minStock: 3,
  },
  {
    slug: 'rain-cover',
    name: 'Backpack rain cover',
    nameAr: 'غطاء مطر لحقيبة الظهر',
    description: 'Packs into its own pouch and fits 20–30 L bags.',
    descriptionAr: 'غطاء يطوى في جيبه ويناسب الحقائب من ٢٠ إلى ٣٠ لترًا.',
    category: 'bags',
    b2b: 300,
    b2c: 450,
    qty: 10,
    aed: 12,
    minStock: 3,
  },
  {
    slug: 'tail-light',
    name: 'LED tail light',
    nameAr: 'مصباح خلفي ليد',
    description: 'Compact red rear light with a 12 V connector.',
    descriptionAr: 'مصباح خلفي أحمر صغير بموصل ١٢ فولت.',
    category: 'lights',
    b2b: 590,
    b2c: 820,
    qty: 10,
    aed: 25,
    minStock: 3,
  },
  {
    slug: 'amber-signals',
    name: 'Amber indicators · pair',
    nameAr: 'زوج إشارات برتقالية',
    description: 'Two 12 V indicators with threaded stems.',
    descriptionAr: 'إشارتان بجهد ١٢ فولت وقواعد ملولبة.',
    category: 'lights',
    b2b: 790,
    b2c: 1100,
    qty: 8,
    aed: 34,
    minStock: 3,
  },
  {
    slug: 'hex-key-set',
    name: 'Folding hex key set',
    nameAr: 'طقم مفاتيح ألن قابل للطي',
    description: 'Eight metric sizes in one folding handle.',
    descriptionAr: 'ثمانية مقاسات مترية في مقبض واحد قابل للطي.',
    category: 'screws-tools',
    b2b: 310,
    b2c: 460,
    qty: 14,
    aed: 13,
    minStock: 3,
  },
  {
    slug: 'tank-pouch',
    name: 'Mini tank pouch',
    nameAr: 'حقيبة خزان صغيرة',
    description: 'Two-litre zip pouch with a clear map pocket.',
    descriptionAr: 'حقيبة بسحّاب سعة لترين مع جيب شفاف للخريطة.',
    category: 'bags',
    b2b: 1050,
    b2c: 1450,
    qty: 6,
    aed: 50,
    minStock: 3,
  },
];

const PRODUCTS = extras ? EXTRA_PRODUCTS : ORIGINAL_PRODUCTS;

const SUPPLIER = {
  name: 'Deira Moto Accessories',
  country: 'AE',
  notes: 'Intercoms, bags and tools. Pays in AED.',
};
const PROVIDER = {
  name: 'Dubai-Cairo Cargo Line',
  contactPerson: 'Walid Samir',
  phone: '+971 4 555 0147',
};
const AED_RATE = 13.85;

async function main() {
  const url = process.env.DATABASE_URL ?? '';
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(
      `Refusing to write sample shop products to ${host || 'an unknown database'}: this is for a local database only.`,
    );
  }
  console.log(`Shop seed → ${url.replace(/\/\/[^@]*@/, '//')}`);
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    await run(app);
  } finally {
    await app.close();
  }
}

async function run(app: INestApplicationContext) {
  const db = app.get(PrismaService);
  const cycles = app.get(CyclesService);
  const purchases = app.get(PurchasesService);
  const shipping = app.get(ShippingService);
  const inventory = app.get(InventoryService);
  const products = app.get(ProductsService);
  const suppliers = app.get(SuppliersService);
  const providers = app.get(ProvidersService);
  const website = app.get(WebsiteService);

  // Sample data reaches nobody: no bell rows, no phone pushes.
  const notifications = app.get(NotificationsService);
  notifications.create = () => Promise.resolve(undefined as never);
  notifications.createForMultipleUsers = () =>
    Promise.resolve(undefined as never);
  app.get(PushService).sendToUsers = () => Promise.resolve(undefined as never);

  const partner = await db.user.findFirst({
    where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!partner)
    throw new Error('No active core partner. Run a db:reset level first.');
  const actor = partner.id;
  let wrote = 0;
  const did = (what: string) => {
    wrote++;
    console.log(`  + ${what}`);
  };

  // ── Catalogue ────────────────────────────────────────────────────────
  const categoryId = new Map<string, string>();
  for (const c of CATEGORIES) {
    if (!PRODUCTS.some((product) => product.category === c.key)) continue;
    const found = await db.category.findUnique({ where: { name: c.name } });
    if (found) {
      categoryId.set(c.key, found.id);
      continue;
    }
    const made = await products.createCategory(
      { name: c.name, nameAr: c.nameAr },
      actor,
    );
    categoryId.set(c.key, made.data.id);
    did(`category ${c.name}`);
  }

  const productId = new Map<string, string>();
  for (const [i, p] of PRODUCTS.entries()) {
    let found = await db.product.findFirst({
      where: { name: p.name },
      select: { id: true, publishedOnWebsite: true },
    });
    if (!found) {
      const made = await products.create(
        {
          name: p.name,
          nameAr: p.nameAr,
          categoryId: categoryId.get(p.category),
          description: p.description,
          descriptionAr: p.descriptionAr,
          minStock: p.minStock,
        },
        actor,
      );
      found = { id: made.data.id, publishedOnWebsite: false };
      await products.setPrice(
        found.id,
        { channel: 'B2B', currency: 'EGP', amount: p.b2b },
        actor,
      );
      await products.setPrice(
        found.id,
        { channel: 'B2C', currency: 'EGP', amount: p.b2c },
        actor,
      );
      did(`product ${p.name}, B2C ${p.b2c}`);
    }
    productId.set(p.slug, found.id);
    if (!found.publishedOnWebsite) {
      await website.updateProductWebsite(
        found.id,
        {
          publishedOnWebsite: true,
          websiteFeatured: Boolean(p.featured),
          websiteSortOrder: extras ? ORIGINAL_PRODUCTS.length + i : i,
          websiteBadgeEn: p.badgeEn,
          websiteBadgeAr: p.badgeAr,
          slug: p.slug,
        },
        actor,
      );
      did(`published ${p.name} at /p/${p.slug}`);
    }
  }

  // ── Stock, the way it really arrives ─────────────────────────────────
  let supplier = await db.supplier.findFirst({
    where: { name: SUPPLIER.name },
  });
  if (!supplier) {
    supplier = (await suppliers.create(SUPPLIER, actor)).data;
    did(`supplier ${SUPPLIER.name}`);
  }
  let provider = await db.provider.findFirst({
    where: { name: PROVIDER.name },
  });
  if (!provider) {
    provider = (await providers.create(PROVIDER, actor)).data;
    did(`shipping company ${PROVIDER.name}`);
  }

  let cycle = await db.importCycle.findUnique({ where: { code: CYCLE_CODE } });
  if (!cycle) {
    cycle = (
      await cycles.create(
        {
          code: CYCLE_CODE,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          startedOn: STARTED_ON,
        },
        actor,
      )
    ).data;
    did(`cycle ${CYCLE_CODE}`);
  }
  const cycleId = cycle.id;
  if (cycle.status === 'PLANNING') {
    await cycles.transition(cycleId, 'FUNDING', actor);
    const participants = await db.cycleParticipant.findMany({
      where: { cycleId, participantType: 'CORE_PARTNER' },
    });
    for (const p of participants) {
      if (Number(p.contributionAmount) > 0) continue;
      await cycles.updateParticipant(
        p.id,
        { contributionAmount: 20000 },
        actor,
      );
    }
    did(`${CYCLE_CODE}: funded`);
  }
  const now = await db.importCycle.findUniqueOrThrow({
    where: { id: cycleId },
  });
  if (now.status === 'FUNDING')
    await cycles.transition(cycleId, 'PURCHASING', actor);

  const stocked = PRODUCTS.filter((p) => p.qty > 0);
  let po = await db.purchaseOrder.findFirst({
    where: { cycleId, supplierInvoiceRef: PO_REF },
  });
  if (!po) {
    po = (
      await purchases.create(
        cycleId,
        {
          supplierId: supplier.id,
          currency: 'AED',
          fxRateToEgp: AED_RATE,
          orderedOn: ORDERED_ON,
          supplierInvoiceRef: PO_REF,
          items: stocked.map((p) => ({
            productId: productId.get(p.slug)!,
            orderedQty: p.qty,
            unitPrice: p.aed,
          })),
        },
        actor,
      )
    ).data;
    did(`${CYCLE_CODE}: purchase order ${PO_REF}`);
  }

  // One leg, Dubai → Cairo. Departed and arrived dates make the departure
  // and the full delivery, as the office's leg form does.
  let leg = await db.shippingLeg.findFirst({
    where: { cycleId, sequence: 1 },
  });
  if (!leg) {
    await shipping.createLeg(
      cycleId,
      {
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        providerId: provider.id,
        provider: provider.name,
        costBasis: 'FLAT',
        amount: 900,
        currency: 'AED',
        fxRateToEgp: AED_RATE,
        departedOn: DEPARTED_ON,
        arrivedOn: ARRIVED_ON,
      },
      actor,
    );
    leg = await db.shippingLeg.findFirstOrThrow({
      where: { cycleId, sequence: 1 },
    });
    did(`${CYCLE_CODE}: leg Dubai → Cairo, arrived ${ARRIVED_ON}`);
  }

  // Counted into stock: verified batches, from the leg's delivery.
  const delivery = await db.shipmentDelivery.findFirst({
    where: { legId: leg.id },
    orderBy: { arrivedOn: 'asc' },
    include: {
      lines: {
        include: { inventoryBatches: { select: { receivedQty: true } } },
      },
    },
  });
  if (!delivery)
    throw new Error(`${CYCLE_CODE}: the leg has no delivery to receive`);
  const waiting = delivery.lines.filter(
    (l) =>
      l.inventoryBatches.reduce((s, b) => s + Number(b.receivedQty), 0) <
      Number(l.qty),
  );
  if (waiting.length > 0) {
    await inventory.verifyStock(
      cycleId,
      {
        deliveryId: delivery.id,
        receivedOn: RECEIVED_ON,
        items: waiting.map((l) => ({
          deliveryLineId: l.id,
          receivedQty: Number(l.qty),
        })),
      },
      actor,
    );
    did(`${CYCLE_CODE}: ${waiting.length} lines counted into stock`);
  }

  console.log(
    wrote === 0
      ? 'Shop seed: everything was already there — nothing written.'
      : `Shop seed: ${wrote} steps written. ${PRODUCTS.length} products on the shop.`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
