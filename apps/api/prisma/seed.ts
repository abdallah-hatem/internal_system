import 'reflect-metadata';
import { PrismaClient, UserRole, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { AuditService } from '../src/modules/audit/audit.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import { nextReferenceNumber, pad } from '../src/common/references';
import { seedShopSettings } from './seeds/shop-settings';
import { WALK_IN_NAME, walkInCustomer } from '../src/common/walk-in';

const prisma = new PrismaClient();

/**
 * The app's own payment service, run against the seed's client.
 *
 * The demo orders used to be written straight as PAID and PARTIALLY_PAID with
 * no payment behind them: the order said 45,000 had come in, the Payments list
 * was empty and the dashboard's Collected read 0.00. Hand-writing the payment
 * rows instead would be a second definition of what receiving money produces
 * (CLAUDE.md rule 11) — the payment, its ledger INFLOW, its allocation, the
 * order's outstanding and status, and the audit rows. Calling the service
 * writes exactly what a partner pressing Record payment writes, and runs the
 * same guards: a verified customer, no more than is owed, not dated forward.
 */
const payments = new PaymentsService(
  prisma as unknown as PrismaService,
  new AuditService(prisma as unknown as PrismaService),
);

/** Receive money from a shop and put it on one order, as the customer page does. */
async function receivePayment(opts: {
  customerId: string;
  saleOrderId: string;
  amount: number;
  method: string;
  actorId: string;
}) {
  const { data: payment } = await payments.create(
    {
      customerId: opts.customerId,
      amount: opts.amount,
      currency: 'EGP',
      method: opts.method,
    },
    opts.actorId,
  );
  await payments.allocateToOrder(
    payment.id,
    opts.saleOrderId,
    opts.amount,
    opts.actorId,
  );
}

/**
 * The next order number, the way the sales service issues one: ORD-YYYY-NNNNN.
 *
 * The seed used to call its orders SO-DEMO-0001, so the list showed two styles
 * side by side and the demo orders looked like they came from somewhere else.
 * Using the app's format also means the first order a person creates after a
 * demo reset continues the sequence (00003) instead of starting a second one.
 */
/**
 * One departure on a leg carrying every line in full, dated `departedOn` —
 * what the L8 migration gives a leg that had a departure date (BUSINESS_LOGIC
 * §1, 2026-10-12). A leg's goods can only arrive once they have left.
 */
async function departInFull(
  legId: string,
  departedOn: string,
  lines: { id: string; orderedQty: Prisma.Decimal }[],
  actorId: string,
) {
  await prisma.shipmentDeparture.create({
    data: {
      legId,
      departedOn: new Date(`${departedOn}T00:00:00Z`),
      createdBy: actorId,
      note: 'Demo: the whole order in one departure',
      lines: {
        create: lines.map((l) => ({
          purchaseOrderItemId: l.id,
          qty: l.orderedQty,
        })),
      },
    },
  });
}

/**
 * One delivery on a leg bringing every line in full, dated `arrivedOn` — the
 * shape B1's backfill gives a dated leg (BUSINESS_LOGIC §1, 2026-10-10). Stock
 * exists only by being received from a last-leg delivery (§3), so the demo's
 * batches are linked to these lines and carry their date (§14). Returns the
 * delivery line per order line.
 */
async function deliverInFull(
  legId: string,
  arrivedOn: string,
  lines: { id: string; orderedQty: Prisma.Decimal }[],
  actorId: string,
) {
  const delivery = await prisma.shipmentDelivery.create({
    data: {
      legId,
      arrivedOn: new Date(`${arrivedOn}T00:00:00Z`),
      createdBy: actorId,
      note: 'Demo: the whole order in one delivery',
      lines: {
        create: lines.map((l) => ({
          purchaseOrderItemId: l.id,
          qty: l.orderedQty,
        })),
      },
    },
    include: { lines: true },
  });
  await prisma.shippingLeg.update({
    where: { id: legId },
    data: { status: 'ARRIVED', arrivedOn: new Date(`${arrivedOn}T00:00:00Z`) },
  });
  return new Map(delivery.lines.map((l) => [l.purchaseOrderItemId, l.id]));
}

async function nextOrderNo() {
  const year = new Date().getFullYear();
  const last = await prisma.saleOrder.findFirst({
    where: { orderNo: { startsWith: `ORD-${year}` } },
    orderBy: { orderNo: 'desc' },
    select: { orderNo: true },
  });
  return `ORD-${year}-${pad(nextReferenceNumber(last?.orderNo, 5), 5)}`;
}

/**
 * Post the capital a seeded participant put in.
 *
 * The seed writes participant rows straight through Prisma, so it bypasses the
 * service that normally raises the matching ledger entry. Without this the demo
 * database declares contributions the ledger has never heard of — 400,000 of
 * capital against nothing coming in — and it fails the same invariant the app
 * is supposed to hold.
 */
async function seedContributions(cycleId: string, cycleCode: string) {
  // In a fixed order, each a millisecond after the last (2026-11-28): the
  // participants come from one createMany, and unordered they came back in a
  // different order on some reseeds, so the Ledger listed these entries in a
  // different order and its visual baseline failed (CI run 46184532537).
  const participants = await prisma.cycleParticipant.findMany({
    where: { cycleId },
    orderBy: [{ contributionAmount: 'asc' }, { participantType: 'asc' }],
  });
  let last = 0;
  for (const p of participants) {
    if (Number(p.contributionAmount) <= 0) continue;
    const already = await prisma.financialTransaction.findFirst({
      where: { relatedType: 'CYCLE_PARTICIPANT', relatedId: p.id },
    });
    if (already) continue;
    last = Math.max(Date.now(), last + 1);
    await prisma.financialTransaction.create({
      data: {
        createdAt: new Date(last),
        type: 'CAPITAL_CONTRIBUTION',
        category: 'contribution',
        direction: 'INFLOW',
        amount: p.contributionAmount,
        currency: 'EGP',
        cycleId,
        relatedType: 'CYCLE_PARTICIPANT',
        relatedId: p.id,
        reason: `Capital put into ${cycleCode} by ${
          p.participantType === 'TEMP_INVESTOR' ? 'investor' : 'partner'
        }`,
        createdBy: p.partnerUserId ?? p.investorUserId,
      },
    });
  }
}

/**
 * A shop with a login, linked to a customer.
 *
 * Called from every level that has customers, not just one. It lived inside the
 * reference branch first, and `prisma db seed` with no level flag runs the demo
 * path — which is what the Playwright harness uses. So the store account was
 * absent from every test run and five fence tests failed against a shop that
 * did not exist, reporting INVALID_CREDENTIALS for what looked like a logic bug.
 */
/**
 * Selling prices, so a sale line prices itself instead of starting at zero.
 *
 * Called at both levels. The demo level created products and no prices at all,
 * which made the worked example unable to demonstrate a priced sale — and left
 * the storefront quoting nothing, since a product with no row on a channel is
 * shown as unpriced rather than as free.
 */
/**
 * A temporary investor account.
 *
 * There was none, at any seed level, which made the whole TEMP_INVESTOR concept
 * unexercisable: every test that wanted one grabbed `users[0]` and got whichever
 * account happened to be newest — a shop owner, once the storefront existed.
 * That is a fixture building a state the business does not recognise, and it
 * passed only while nothing checked who a participant could be.
 */
async function seedTempInvestor() {
  return prisma.user.upsert({
    where: { email: 'investor@motoparts.com' },
    update: {},
    create: {
      email: 'investor@motoparts.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: 'TEMP_INVESTOR',
      status: 'ACTIVE',
      partner: { create: { displayName: 'Temporary Investor' } },
    },
  });
}

async function priceProduct(productId: string, b2b: number, b2c: number) {
  for (const [channel, amount] of [
    ['B2B', b2b],
    ['B2C', b2c],
  ] as [string, number][]) {
    const existing = await prisma.productPrice.findFirst({
      where: { productId, channel, effectiveTo: null },
    });
    if (!existing) {
      await prisma.productPrice.create({
        data: {
          productId,
          channel,
          currency: 'EGP',
          amount,
          effectiveFrom: new Date(),
        },
      });
    }
  }
}

/**
 * The walk-in record (BUSINESS_LOGIC §4, 2026-10-11), at every level that has
 * customers.
 *
 * The reference level always carried a "Walk-in Customer" B2C row, typed in
 * like any shop. That row becomes THE walk-in record rather than sitting
 * beside a second one: it is renamed, verified and flagged. A database that
 * never had it gets one from `walkInCustomer`, the same function the first
 * walk-in sale would call. Idempotent — run twice, it finds the flagged row.
 */
async function seedWalkIn() {
  const flagged = await prisma.customer.findFirst({
    where: { isWalkIn: true },
  });
  if (!flagged) {
    const typedIn = await prisma.customer.findFirst({
      where: { displayName: 'Walk-in Customer', isWalkIn: false },
    });
    if (typedIn) {
      await prisma.customer.update({
        where: { id: typedIn.id },
        data: {
          displayName: WALK_IN_NAME,
          type: 'B2C',
          phone: null,
          verificationStatus: 'VERIFIED',
          isWalkIn: true,
        },
      });
    }
  }
  return walkInCustomer(prisma);
}

/**
 * The shop is verified, and given the store login unless another shop already
 * has it.
 *
 * One login belongs to one shop (`shop_owner_user_id` is unique). The
 * reference level gives it to El Nasr Motors and the demo level to El-Sayed,
 * so running the demo seed on top of the reference one tried to hand the same
 * login to a second shop and the whole seed failed on the unique index. The
 * login now stays where it was first given: a seed layered onto a database
 * adds to it and does not move what is already there. The demo's sales and
 * payments only need El-Sayed verified, which it is either way.
 */
async function giveStoreLogin(customerId: string) {
  const shopUser = await prisma.user.upsert({
    where: { email: 'shop.owner@example.com' },
    update: {},
    create: {
      email: 'shop.owner@example.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: 'SHOP_OWNER_PORTAL',
      status: 'ACTIVE',
    },
  });
  const holder = await prisma.customer.findUnique({
    where: { shopOwnerUserId: shopUser.id },
    select: { id: true, displayName: true },
  });
  const loginFree = !holder || holder.id === customerId;
  await prisma.customer.update({
    where: { id: customerId },
    data: {
      verificationStatus: 'VERIFIED',
      ...(loginFree ? { shopOwnerUserId: shopUser.id } : {}),
    },
  });
  if (!loginFree) {
    console.log(
      `ℹ️  The store login stays with ${holder.displayName}, which already had it`,
    );
  }
  return shopUser;
}

async function main() {
  console.log('🌱 Seeding database...');

  // The three partners, by their own names (owner 2026-10-19: "always add us
  // three as default accounts in local database"). Local and test only;
  // production's logins are made by scripts/prod-reset-partners.sh.
  const partnerA = await prisma.user.upsert({
    where: { email: 'abdallah@motoparts.com' },
    update: {},
    create: {
      email: 'abdallah@motoparts.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: UserRole.CORE_PARTNER,
      partner: { create: { displayName: 'Abdallah' } },
    },
  });

  const partnerB = await prisma.user.upsert({
    where: { email: 'shady@motoparts.com' },
    update: {},
    create: {
      email: 'shady@motoparts.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: UserRole.CORE_PARTNER,
      partner: { create: { displayName: 'Shady' } },
    },
  });

  const partnerC = await prisma.user.upsert({
    where: { email: 'fares@motoparts.com' },
    update: {},
    create: {
      email: 'fares@motoparts.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: UserRole.CORE_PARTNER,
      partner: { create: { displayName: 'Fares' } },
    },
  });

  console.log('✅ Created 3 core partners:');
  console.log(`   Abdallah: ${partnerA.email} (password: password123)`);
  console.log(`   Shady: ${partnerB.email} (password: password123)`);
  console.log(`   Fares: ${partnerC.email} (password: password123)`);

  // Current FX rates. Reference data the forms depend on, so it belongs in
  // every seed — the test reset truncates every table, and without this the
  // rates would silently vanish for the length of a run.
  //
  // CNY was deliberately left rate-less, on the grounds that inventing a rate
  // would put a wrong number into a landed cost. True of production, wrong for
  // a seed: China is the two-leg route and the more involved one, so the
  // harder path was also the one that made you type a rate by hand before you
  // could get anywhere.
  //
  // It carries a working rate now, marked `seed` rather than `manual` so it is
  // visibly not a rate anybody agreed. Confirm it against the real one before
  // costing a real cycle.
  for (const [code, rate, source] of [
    ['EGP', 1, 'base'],
    ['AED', 13.85, 'manual'],
    ['USD', 50.86, 'manual'],
    ['CNY', 7.06, 'seed'],
  ] as [string, number | null, string][]) {
    await prisma.currencyRate.upsert({
      where: { code },
      update: {},
      create: { code, rateToEgp: rate, source },
    });
    // The rows already exist: a migration inserts them, with CNY deliberately
    // rate-less. `update: {}` above then left that NULL in place and the seed's
    // rate never landed — the map endpoint omits rate-less currencies, so a
    // China cycle still had nothing to prefill and the change looked applied
    // while doing nothing at all.
    //
    // Only a currency with no rate is filled in, so a rate somebody actually
    // agreed is never overwritten by re-running a seed.
    if (rate !== null) {
      await prisma.currencyRate.updateMany({
        where: { code, rateToEgp: null },
        data: { rateToEgp: rate, source },
      });
    }
  }

  console.log(
    '✅ Created currency rates (AED 13.85, USD 50.86, CNY 7.06 — CNY is a seed value, confirm before real use)',
  );

  // The public shop's settings (§24): placeholder InstaPay, the guessed fee
  // per governorate and the static pages — every level, never overwriting.
  await seedShopSettings(prisma);
  console.log(
    '✅ Shop settings — PLACEHOLDER InstaPay, fees for 27 governorates (Cairo/Giza 75, others 100), pages',
  );

  // ─── Reference data ────────────────────────────────────────────────────
  //
  // Two of everything you need before a cycle can be started: categories,
  // suppliers, shipping providers, products and customers. No cycles, orders
  // or payments — those are what you are testing, and they should start empty.
  //
  // SEED_REFERENCE=1 stops here. Everything is upserted on a natural key, so
  // running it twice changes nothing and it can be layered onto an existing
  // database without duplicating rows.
  if (process.env.SEED_REFERENCE === '1') {
    const brakes = await prisma.category.upsert({
      where: { name: 'Brakes' },
      update: {},
      create: { name: 'Brakes' },
    });
    const helmets = await prisma.category.upsert({
      where: { name: 'Helmets' },
      update: {},
      create: { name: 'Helmets' },
    });

    // Suppliers have no unique key, so they are matched by name to stay
    // idempotent — findFirst then create rather than upsert.
    const supplierOf = async (name: string, country: string, notes: string) => {
      const found = await prisma.supplier.findFirst({ where: { name } });
      if (found) return found;
      return prisma.supplier.create({ data: { name, country, notes } });
    };
    const china = await supplierOf(
      'Hangzhou Parts Co.',
      'CN',
      'Brake parts and consumables. Pays in USD.',
    );
    const uae = await supplierOf(
      'Gulf Trading LLC',
      'AE',
      'Helmets and accessories. Pays in AED.',
    );

    const providerOf = async (
      name: string,
      contactPerson: string,
      phone: string,
    ) => {
      const found = await prisma.provider.findFirst({ where: { name } });
      if (found) return found;
      return prisma.provider.create({ data: { name, contactPerson, phone } });
    };
    await providerOf('Sea Freight Express', 'Karim Adel', '+20 100 111 2222');
    await providerOf('Gulf Air Cargo', 'Mona Saeed', '+971 50 333 4444');

    // A unit weight is set on both, so a weight-charged shipping leg has
    // something to spread its cost across.
    const brakePad = await prisma.product.upsert({
      where: { sku: 'PRD-000001' },
      update: {},
      create: {
        sku: 'PRD-000001',
        name: 'Brake Pad Set',
        categoryId: brakes.id,
        description: 'Front brake pads, universal fit.',
        minStock: 10,
        unitWeightKg: 0.4,
      },
    });
    const helmet = await prisma.product.upsert({
      where: { sku: 'PRD-000002' },
      update: {},
      create: {
        sku: 'PRD-000002',
        name: 'Full Face Helmet',
        categoryId: helmets.id,
        description: 'Full face helmet, medium.',
        minStock: 5,
        unitWeightKg: 1.6,
      },
    });

    await priceProduct(brakePad.id, 320, 450);
    await priceProduct(helmet.id, 1800, 2400);

    // One of each kind, since the channel a sale prices at follows the
    // customer's type.
    const customerOf = async (
      displayName: string,
      type: 'B2B' | 'B2C',
      phone: string,
    ) => {
      const found = await prisma.customer.findFirst({ where: { displayName } });
      if (found) return found;
      return prisma.customer.create({ data: { displayName, type, phone } });
    };
    const elNasr = await customerOf(
      'El Nasr Motors',
      'B2B',
      '+20 122 555 6677',
    );
    // B2C buyers are sold to as walk-ins, on the one shared record.
    await seedWalkIn();

    await giveStoreLogin(elNasr.id);
    await seedTempInvestor();

    console.log(
      '✅ Reference seed — 2 categories, 2 suppliers, 2 shipping providers,',
    );
    console.log(
      '   2 products (priced B2B/B2C), a shop and the walk-in record. No cycles or orders.',
    );
    console.log('   El Nasr Motors has a store login: shop.owner@example.com');
    console.log('   A temporary investor: investor@motoparts.com');
    console.log('🎉 Seeding complete!');
    return;
  }

  // A minimal seed brings up only what is needed to sign in and start
  // recording — no sample suppliers, products or cycles. That is what you
  // want when the data is about to be real: invented rows are hard to tell
  // apart from genuine ones once the two are mixed together.
  if (process.env.SEED_MINIMAL === '1') {
    console.log('✅ Minimal seed — partners and FX rates only, no demo data');
    console.log('🎉 Seeding complete!');
    return;
  }

  // Create some categories
  const categories = await Promise.all([
    prisma.category.upsert({
      where: { name: 'Brake Parts' },
      update: {},
      create: { name: 'Brake Parts' },
    }),
    prisma.category.upsert({
      where: { name: 'Engine Parts' },
      update: {},
      create: { name: 'Engine Parts' },
    }),
    prisma.category.upsert({
      where: { name: 'Filters' },
      update: {},
      create: { name: 'Filters' },
    }),
    prisma.category.upsert({
      where: { name: 'Chains & Sprockets' },
      update: {},
      create: { name: 'Chains & Sprockets' },
    }),
    prisma.category.upsert({
      where: { name: 'Electrical' },
      update: {},
      create: { name: 'Electrical' },
    }),
  ]);

  console.log(`✅ Created ${categories.length} categories`);

  // Create some suppliers
  const suppliers = await Promise.all([
    prisma.supplier.upsert({
      where: { id: '00000000-0000-4000-8000-000000000001' },
      update: {},
      create: {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Alibaba Supplier - Hangzhou Parts Co.',
        country: 'CN',
        contactJson: { phone: '+86-571-12345678', wechat: 'hzparts' },
      },
    }),
    prisma.supplier.upsert({
      where: { id: '00000000-0000-4000-8000-000000000002' },
      update: {},
      create: {
        id: '00000000-0000-4000-8000-000000000002',
        name: 'Gulf Trading - Dubai',
        country: 'AE',
        contactJson: { phone: '+971-4-1234567', whatsapp: '+971501234567' },
      },
    }),
  ]);

  console.log(`✅ Created ${suppliers.length} suppliers`);

  // Create some motorcycle models
  const models = await Promise.all([
    prisma.motorcycleModel.upsert({
      where: { id: '00000000-0000-4000-8000-000000000010' },
      update: {},
      create: {
        id: '00000000-0000-4000-8000-000000000010',
        make: 'Honda',
        model: 'CBR 600',
        yearFrom: 2005,
        yearTo: 2024,
      },
    }),
    prisma.motorcycleModel.upsert({
      where: { id: '00000000-0000-4000-8000-000000000011' },
      update: {},
      create: {
        id: '00000000-0000-4000-8000-000000000011',
        make: 'Yamaha',
        model: 'R1',
        yearFrom: 2004,
        yearTo: 2025,
      },
    }),
    prisma.motorcycleModel.upsert({
      where: { id: '00000000-0000-4000-8000-000000000012' },
      update: {},
      create: {
        id: '00000000-0000-4000-8000-000000000012',
        make: 'Kawasaki',
        model: 'Z800',
        yearFrom: 2013,
        yearTo: 2024,
      },
    }),
  ]);

  console.log(`✅ Created ${models.length} motorcycle models`);

  // ───────────────────────────────────────────────────────────────────────
  //  A worked example of the business, so a fresh database is usable and the
  //  test suite does not depend on data someone happened to click together.
  //
  //  Cycle 1 (China): two legs — China→UAE charged per piece, UAE→Egypt a flat
  //  combined payment — a purchase order, verified stock at landed cost, three
  //  partners and one temporary investor on a 15% fee, and a confirmed sale so
  //  the cycle has real revenue, COGS and profit to settle.
  //  Cycle 2 (UAE direct): the single-leg route.
  // ───────────────────────────────────────────────────────────────────────
  const D = (v: number | string) => new Prisma.Decimal(v);
  // Deterministic but RFC-valid: version nibble 4, variant nibble 8. Ids with
  // a 0 version nibble are not valid UUIDs and get rejected by validation
  // even though Postgres stores them.
  const id = (n: string) => `00000000-0000-4000-8000-0000000000${n}`;

  const provider = await prisma.provider.upsert({
    where: { id: id('30') },
    update: {},
    create: {
      id: id('30'),
      name: 'Gulf Freight',
      contactPerson: 'Sami',
      phone: '+971500000000',
    },
  });
  await prisma.provider.upsert({
    where: { id: id('31') },
    update: {},
    create: {
      id: id('31'),
      name: 'Nile Customs Clearance',
      contactPerson: 'Hoda',
    },
  });

  const brakePad = await prisma.product.upsert({
    where: { sku: 'PRD-000001' },
    update: {},
    create: {
      id: id('40'),
      sku: 'PRD-000001',
      name: 'Honda CBR Brake Pad',
      categoryId: categories[0].id,
      minStock: D(20),
      unitWeightKg: D(0.4),
    },
  });
  const helmet = await prisma.product.upsert({
    where: { sku: 'PRD-000002' },
    update: {},
    create: {
      id: id('41'),
      sku: 'PRD-000002',
      name: 'Full Face Helmet',
      categoryId: categories[1]?.id ?? categories[0].id,
      minStock: D(10),
      unitWeightKg: D(1.6),
    },
  });

  await priceProduct(brakePad.id, 320, 450);
  await priceProduct(helmet.id, 1800, 2400);

  const customer = await prisma.customer.upsert({
    where: { id: id('50') },
    update: {},
    create: {
      id: id('50'),
      displayName: 'El-Sayed Motorcycle Parts',
      type: 'B2B',
      phone: '+201000000001',
    },
  });

  // A B2B shop with a store login, so the portal can be exercised at this level
  // too. `prisma db seed` with no flag runs this path, and the test harness
  // uses exactly that.
  await giveStoreLogin(customer.id);
  await seedTempInvestor();
  await seedWalkIn();

  // ── Cycle 1 — China route ───────────────────────────────────────────────
  const existingCycle = await prisma.importCycle.findUnique({
    where: { code: 'CYC-DEMO-001' },
  });
  if (!existingCycle) {
    const cycle = await prisma.importCycle.create({
      data: {
        id: id('60'),
        code: 'CYC-DEMO-001',
        originType: 'CHINA',
        currency: 'USD',
        status: 'SELLING',
        startedOn: new Date('2026-07-01'),
      },
    });

    // Contributions 80k / 100k / 120k reproduce the BRD's 26.67 / 33.33 / 40
    // split, plus an investor on a 15% fee.
    await prisma.cycleParticipant.createMany({
      data: [
        {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: partnerA.id,
          contributionAmount: D(80000),
        },
        {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: partnerB.id,
          contributionAmount: D(100000),
        },
        {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: partnerC.id,
          contributionAmount: D(120000),
        },
      ],
    });
    await seedContributions(cycle.id, cycle.code);

    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: suppliers[0].id,
        reference: 'ALI-2026-0001',
        currency: 'USD',
        fxRateToEgp: D(48.5),
        orderedOn: new Date('2026-07-03'),
        status: 'CONFIRMED',
        items: {
          create: [
            {
              productId: brakePad.id,
              orderedQty: D(300),
              receivedQty: D(300),
              unitPrice: D(1.8),
              lineTotal: D(540),
            },
            {
              productId: helmet.id,
              orderedQty: D(100),
              receivedQty: D(100),
              unitPrice: D(12),
              lineTotal: D(1200),
            },
          ],
        },
      },
      include: { items: true },
    });

    // Two legs: per-piece for the merchant run, one combined payment for the
    // shipping company (BRD 7). Each departed, and each delivered the whole
    // order in one go (§1: arrival is a delivery, not a date on the leg).
    const chinaLeg = await prisma.shippingLeg.create({
      data: {
        cycleId: cycle.id,
        sequence: 1,
        origin: 'Guangzhou, CN',
        destination: 'Dubai, UAE',
        provider: provider.name,
        providerId: provider.id,
        status: 'IN_TRANSIT',
        departedOn: new Date('2026-07-05'),
        costBasis: 'PER_PIECE',
        ratePerUnit: D(6),
        chargeablePieces: D(400),
        currency: 'EGP',
        fxRateToEgp: D(1),
        amount: D(2400),
        amountEgp: D(2400),
      },
    });
    const egyptLeg = await prisma.shippingLeg.create({
      data: {
        cycleId: cycle.id,
        sequence: 2,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        provider: 'Nile Customs Clearance',
        providerId: id('31'),
        status: 'IN_TRANSIT',
        departedOn: new Date('2026-07-22'),
        costBasis: 'FLAT',
        currency: 'EGP',
        fxRateToEgp: D(1),
        amount: D(9600),
        amountEgp: D(9600),
      },
    });
    await departInFull(chinaLeg.id, '2026-07-05', po.items, partnerA.id);
    await deliverInFull(chinaLeg.id, '2026-07-20', po.items, partnerA.id);
    await departInFull(egyptLeg.id, '2026-07-22', po.items, partnerA.id);
    const cairoLines = await deliverInFull(
      egyptLeg.id,
      '2026-08-01',
      po.items,
      partnerA.id,
    );

    // Landed cost = goods + shipping spread by piece over 400 pieces (30 EGP
    // each): brake pad 87.30 + 30 = 117.30, helmet 582 + 30 = 612.
    const pad = po.items.find((i) => i.productId === brakePad.id)!;
    const hel = po.items.find((i) => i.productId === helmet.id)!;

    const padBatch = await prisma.inventoryBatch.create({
      data: {
        cycleId: cycle.id,
        productId: brakePad.id,
        sourcePoItemId: pad.id,
        sourceDeliveryLineId: cairoLines.get(pad.id),
        arrivedOn: new Date('2026-08-01'),
        receivedQty: D(300),
        remainingQty: D(260),
        reservedQty: D(0),
        saleableQty: D(260),
        landedUnitCostEgp: D('117.3000'),
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.inventoryBatch.create({
      data: {
        cycleId: cycle.id,
        productId: helmet.id,
        sourcePoItemId: hel.id,
        sourceDeliveryLineId: cairoLines.get(hel.id),
        arrivedOn: new Date('2026-08-01'),
        receivedQty: D(100),
        remainingQty: D(100),
        reservedQty: D(0),
        saleableQty: D(100),
        landedUnitCostEgp: D('612.0000'),
        verificationStatus: 'VERIFIED',
      },
    });

    await prisma.financialTransaction.create({
      data: {
        type: 'PURCHASE_COST',
        category: 'purchase',
        direction: 'OUTFLOW',
        amount: D(96390),
        currency: 'EGP',
        cycleId: cycle.id,
        reason: 'Landed cost of verified stock',
        createdBy: partnerA.id,
      },
    });

    // A confirmed sale: 40 brake pads at 180 EGP, drawn from the batch above.
    // Written as CONFIRMED and owing its whole total; the payment below is what
    // makes it PARTIALLY_PAID, the same way it happens in the app.
    const sale = await prisma.saleOrder.create({
      data: {
        orderNo: await nextOrderNo(),
        customerId: customer.id,
        channel: 'B2B',
        status: 'CONFIRMED',
        currency: 'EGP',
        subtotal: D(7200),
        discount: D(0),
        total: D(7200),
        outstanding: D(7200),
        createdBy: partnerA.id,
        items: {
          create: [
            {
              productId: brakePad.id,
              quantity: D(40),
              unitPrice: D(180),
              lineTotal: D(7200),
            },
          ],
        },
      },
      include: { items: true },
    });

    await prisma.saleItemAllocation.create({
      data: {
        saleItemId: sale.items[0].id,
        inventoryBatchId: padBatch.id,
        qty: D(40),
        unitCostEgp: D('117.3000'),
        cogsEgp: D('4692.00'),
      },
    });
    await prisma.inventoryMovement.create({
      data: {
        batchId: padBatch.id,
        movementType: 'SALE',
        qtyDelta: D(-40),
        referenceType: 'SALE_ORDER',
        referenceId: sale.id,
        createdBy: partnerA.id,
      },
    });
    // No SALE_REVENUE ledger row: confirming a sale raises none (§9, DECIDED
    // 2026-08-22 — the ledger records money as it is received). The seed used
    // to write one for each order, booking the same sale twice once paid.
    //
    // 5,000 of the 7,200 has come in, leaving 2,200 owed.
    await receivePayment({
      customerId: customer.id,
      saleOrderId: sale.id,
      amount: 5000,
      method: 'CASH',
      actorId: partnerA.id,
    });

    console.log(
      '✅ Created demo China cycle CYC-DEMO-001 with two costed legs, stock and a sale',
    );

    // ── Cycle 2 — UAE direct, still in planning ──────────────────────────
    const uae = await prisma.importCycle.create({
      data: {
        id: id('61'),
        code: 'CYC-DEMO-002',
        originType: 'UAE_DIRECT',
        currency: 'AED',
        status: 'PLANNING',
        startedOn: new Date('2026-08-10'),
      },
    });
    await prisma.cycleParticipant.createMany({
      data: [
        {
          cycleId: uae.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: partnerA.id,
          contributionAmount: D(50000),
        },
        {
          cycleId: uae.id,
          participantType: 'TEMP_INVESTOR',
          investorUserId: partnerC.id,
          contributionAmount: D(50000),
          investorFeePct: D(15),
        },
      ],
    });
    await seedContributions(uae.id, uae.code);
    const uaeLeg = await prisma.shippingLeg.create({
      data: {
        cycleId: uae.id,
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        provider: provider.name,
        providerId: provider.id,
        status: 'IN_TRANSIT',
        departedOn: new Date('2026-08-14'),
        costBasis: 'PER_WEIGHT',
        ratePerUnit: D(22),
        chargeableWeightKg: D(180),
        currency: 'EGP',
        fxRateToEgp: D(1),
        amount: D(3960),
        amountEgp: D(3960),
      },
    });

    // Carry this cycle far enough to settle, so the temporary-investor fee is
    // exercised against real numbers rather than only in unit tests. Fee is
    // taken from the investor's profit and never from their capital (BRD 8).
    const uaePo = await prisma.purchaseOrder.create({
      data: {
        cycleId: uae.id,
        supplierId: suppliers[1]?.id ?? suppliers[0].id,
        reference: 'UAE-2026-0001',
        currency: 'AED',
        fxRateToEgp: D(13.2),
        orderedOn: new Date('2026-08-11'),
        status: 'CONFIRMED',
        items: {
          create: [
            {
              productId: helmet.id,
              orderedQty: D(40),
              receivedQty: D(40),
              unitPrice: D(100),
              lineTotal: D(4000),
            },
          ],
        },
      },
      include: { items: true },
    });

    await departInFull(uaeLeg.id, '2026-08-14', uaePo.items, partnerA.id);
    const uaeLines = await deliverInFull(
      uaeLeg.id,
      '2026-08-20',
      uaePo.items,
      partnerA.id,
    );

    // Goods 4,000 AED x 13.2 = 52,800 EGP over 40 units = 1,320/unit;
    // shipping 3,960 over 40 pieces = 99/unit; landed 1,419.
    const uaeBatch = await prisma.inventoryBatch.create({
      data: {
        cycleId: uae.id,
        productId: helmet.id,
        sourcePoItemId: uaePo.items[0].id,
        sourceDeliveryLineId: uaeLines.get(uaePo.items[0].id),
        arrivedOn: new Date('2026-08-20'),
        receivedQty: D(40),
        remainingQty: D(20),
        reservedQty: D(0),
        saleableQty: D(20),
        landedUnitCostEgp: D('1419.0000'),
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.financialTransaction.create({
      data: {
        type: 'PURCHASE_COST',
        category: 'purchase',
        direction: 'OUTFLOW',
        amount: D(56760),
        currency: 'EGP',
        cycleId: uae.id,
        reason: 'Landed cost of verified stock',
        createdBy: partnerA.id,
      },
    });

    const uaeSale = await prisma.saleOrder.create({
      data: {
        orderNo: await nextOrderNo(),
        customerId: customer.id,
        channel: 'B2B',
        status: 'CONFIRMED',
        currency: 'EGP',
        subtotal: D(40000),
        discount: D(0),
        total: D(40000),
        outstanding: D(40000),
        createdBy: partnerA.id,
        items: {
          create: [
            {
              productId: helmet.id,
              quantity: D(20),
              unitPrice: D(2000),
              lineTotal: D(40000),
            },
          ],
        },
      },
      include: { items: true },
    });
    await prisma.saleItemAllocation.create({
      data: {
        saleItemId: uaeSale.items[0].id,
        inventoryBatchId: uaeBatch.id,
        qty: D(20),
        unitCostEgp: D('1419.0000'),
        cogsEgp: D('28380.00'),
      },
    });
    await prisma.inventoryMovement.create({
      data: {
        batchId: uaeBatch.id,
        movementType: 'SALE',
        qtyDelta: D(-20),
        referenceType: 'SALE_ORDER',
        referenceId: uaeSale.id,
        createdBy: partnerA.id,
      },
    });
    // Paid in full, by bank transfer.
    await receivePayment({
      customerId: customer.id,
      saleOrderId: uaeSale.id,
      amount: 40000,
      method: 'BANK_TRANSFER',
      actorId: partnerA.id,
    });

    await prisma.importCycle.update({
      where: { id: uae.id },
      data: { status: 'SELLING' },
    });

    console.log(
      '✅ Created demo UAE-direct cycle CYC-DEMO-002: weight-charged leg, sale, temporary investor on a 15% fee',
    );
  } else {
    console.log('ℹ️  Demo cycles already present — skipping');
  }

  console.log('✅ Created products, provider, customer and demo cycles');

  console.log('🎉 Seeding complete!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
