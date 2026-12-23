import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../modules/audit/audit.service';
import { CustomersService } from '../modules/customers/customers.service';
import { LedgerService } from '../modules/ledger/ledger.service';
import { PaymentsService } from '../modules/payments/payments.service';
import { ProductsService } from '../modules/products/products.service';
import { PurchasesService } from '../modules/purchases/purchases.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { SalesService } from '../modules/sales/sales.service';
import { businessToday } from './dates';

/**
 * The orders and filters the office lists offer behind Filters and Sort
 * (owner 2026-12-24), against a real Postgres. Each one is a claim a person
 * acts on ("owes most" is who gets called first), so what is tried here is
 * what would make it untrue: a draft that owes nothing, a large sale that was
 * mostly returned, a figure split over two pages, someone who may not see the
 * stock asking for it by its order.
 *
 * Opt-in, a THROWAWAY database only (CLAUDE.md rule 6), as sales-list.db.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('sorting and filtering the office lists by figures', () => {
  let prisma: PrismaClient;
  let sales: SalesService;
  let customers: CustomersService;
  let products: ProductsService;
  let ledger: LedgerService;
  let paid: PaymentsService;
  let purchases: PurchasesService;
  let actorId: string;
  let cycleId: string;
  const tag = randomUUID().slice(0, 6);
  const id: Record<string, string> = {};

  type List = { data: { id: string }[]; meta: { total?: number } };
  const names = (l: unknown) =>
    (l as List).data.map((r) => Object.keys(id).find((k) => id[k] === r.id));

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    throw new Error('expected a refusal, got success');
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const payments = new PaymentsService(db, audit);
    const quiet = {
      createForMultipleUsers: () => Promise.resolve({ count: 0 }),
    };
    sales = new SalesService(db, audit, payments, quiet);
    customers = new CustomersService(db, audit, {} as never);
    products = new ProductsService(db, audit, quiet as never);
    ledger = new LedgerService(db, audit);
    paid = payments;
    purchases = new PurchasesService(db, audit, quiet as never);
    const returns = new ReturnsService(db, audit);

    const actor = (
      await prisma.user.create({
        data: {
          email: `sorts-${randomUUID()}@example.com`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
        },
      })
    ).id;
    actorId = actor;
    const cycle = await prisma.importCycle.create({
      data: {
        code: `SRT-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'SELLING',
      },
    });
    cycleId = cycle.id;
    const product = async (key: string, name: string, batches: number[]) => {
      id[key] = (
        await prisma.product.create({
          data: {
            sku: `${key}-${tag}`,
            name: `${name} ${tag}`,
            status: 'ACTIVE',
          },
        })
      ).id;
      for (const qty of batches) {
        await prisma.inventoryBatch.create({
          data: {
            cycleId: cycle.id,
            productId: id[key],
            receivedQty: qty,
            remainingQty: qty,
            saleableQty: qty,
            landedUnitCostEgp: 10,
            verificationStatus: 'VERIFIED',
          },
        });
      }
    };
    await product('gloves', 'Gloves', [500]);
    await product('none', 'Alarm', []);
    // Two batches: neither is the largest, together they are.
    await product('split', 'Visor', [400, 400]);

    for (const key of ['shopOwing', 'shopPaid', 'shopDraft']) {
      id[key] = (
        await prisma.customer.create({
          data: {
            type: 'B2B',
            displayName: `${{ shopOwing: 'Zed', shopPaid: 'Ali', shopDraft: 'Mina' }[key]} ${tag}`,
            verificationStatus: 'VERIFIED',
          },
        })
      ).id;
    }
    const sell = async (
      key: string,
      shop: string,
      qty: number,
      confirm = true,
    ) => {
      const made = (await sales.create(
        {
          customerId: id[shop],
          channel: 'B2B',
          currency: 'EGP',
          items: [{ productId: id.gloves, quantity: qty, unitPrice: 100 }],
          confirm,
        },
        actor,
      )) as { data?: { id: string }; id?: string };
      id[key] = made.data?.id ?? made.id!;
    };
    await sell('small', 'shopOwing', 3); // 300, owed
    await sell('returned', 'shopOwing', 90); // 9,000, all but one sent back
    await sell('paid', 'shopPaid', 20); // 2,000, paid
    await sell('draft', 'shopDraft', 50, false); // 5,000, a draft
    const item = await prisma.saleItem.findFirstOrThrow({
      where: { saleOrderId: id.returned },
    });
    await returns.create(
      {
        saleOrderId: id.returned,
        reason: 'CUSTOMER_REQUEST',
        items: [{ saleItemId: item.id, qty: 89, condition: 'SELLABLE' }],
      } as never,
      actor,
    );
    await payments.create(
      {
        customerId: id.shopPaid,
        amount: 2000,
        currency: 'EGP',
        method: 'CASH',
        receivedOn: businessToday(),
        orderId: id.paid,
      },
      actor,
    );
  }, 60_000);

  afterAll(() => prisma?.$disconnect());

  const orders = (q: Record<string, unknown>) =>
    sales.findAll({ search: tag, page: '1', pageSize: '20', ...q });

  it('largest: by what an order is worth now, so one sent back does not lead', async () => {
    expect(names(await orders({ sort: 'largest' }))).toEqual([
      'draft', // 5,000
      'paid', // 2,000
      'small', // 300
      'returned', // 9,000 sold, 100 left
    ]);
  });

  it('owes most: a draft and a paid order owe nothing, whatever they total', async () => {
    const order = names(await orders({ sort: 'owed' }));
    expect(order.slice(0, 2)).toEqual(['small', 'returned']);
    expect(order.slice(2).sort()).toEqual(['draft', 'paid']);
  });

  it('a figure sort pages without repeating or dropping an order', async () => {
    const pages = [];
    for (const page of ['1', '2', '3', '4']) {
      const l = await orders({ sort: 'largest', page, pageSize: '1' });
      expect((l as List).meta.total).toBe(4);
      pages.push(...names(l));
    }
    expect(pages).toEqual(['draft', 'paid', 'small', 'returned']);
    expect(
      names(await orders({ sort: 'largest', page: '5', pageSize: '1' })),
    ).toEqual([]);
  });

  it('a figure sort keeps the filters beside it', async () => {
    expect(names(await orders({ sort: 'largest', status: 'DRAFT' }))).toEqual([
      'draft',
    ]);
    expect(names(await orders({ sort: 'oldest' }))).toEqual([
      'small',
      'returned',
      'paid',
      'draft',
    ]);
  });

  it('a sort nobody offers is refused, not ignored', async () => {
    expect(await refusal(orders({ sort: 'cheapest' }))).toBe(
      'LIST_SORT_UNKNOWN',
    );
  });

  const shops = (q: Record<string, unknown>) =>
    customers.findAll({
      search: tag,
      page: '1',
      pageSize: '20',
      ...q,
    });

  it('customers: who owes, and who does not; a draft is not a debt', async () => {
    const owing = await shops({ owes: 'yes' });
    expect(names(owing)).toEqual(['shopOwing']);
    expect((owing as List).meta.total).toBe(1);
    expect(names(await shops({ owes: 'no', sort: 'name' }))).toEqual([
      'shopPaid',
      'shopDraft',
    ]);
    expect(names(await shops({ owes: 'yes', sort: 'balance' }))).toEqual([
      'shopOwing',
    ]);
    expect(names(await shops({ sort: 'name' }))).toEqual([
      'shopPaid',
      'shopDraft',
      'shopOwing',
    ]);
    expect(await refusal(shops({ owes: 'maybe' }))).toBe('LIST_FILTER_INVALID');
  });

  const goods = (
    q: Record<string, unknown>,
    viewer?: 'internal' | 'investor',
  ) =>
    products.findAll(
      { search: tag, page: '1', pageSize: '20', ...q },
      viewer as never,
    );

  it('products: most in stock adds up every batch; none comes last', async () => {
    expect(names(await goods({ sort: 'stock' }))).toEqual([
      'split',
      'gloves',
      'none',
    ]);
    expect(
      names(await goods({ sort: 'stock', page: '2', pageSize: '1' })),
    ).toEqual(['gloves']);
    expect(names(await goods({ sort: 'name' }))).toEqual([
      'none',
      'gloves',
      'split',
    ]);
  });

  it('someone who may not see the stock may not have it told by the order', async () => {
    const investor = { sub: randomUUID(), role: 'TEMP_INVESTOR' } as never;
    expect(await refusal(products.findAll({ sort: 'stock' }, investor))).toBe(
      'LIST_SORT_UNKNOWN',
    );
  });

  it('the ledger: a day includes all of itself, by the day the money moved', async () => {
    const row = async (
      key: string,
      amount: number,
      occurredOn: string | null,
      createdAt: string,
    ) => {
      id[key] = (
        await prisma.financialTransaction.create({
          data: {
            type: 'EXPENSE',
            category: 'rent',
            direction: 'OUTFLOW',
            amount,
            currency: 'EGP',
            reason: `sorts ${tag}`,
            occurredOn: occurredOn ? new Date(`${occurredOn}T00:00:00Z`) : null,
            createdAt: new Date(createdAt),
          },
        })
      ).id;
    };
    // Entered in October for a day in August.
    await row('entered', 10, '2026-08-05', '2026-10-01T10:00:00Z');
    // A flow's row, written late on the 5th in Cairo (UTC+3 in August).
    await row('late', 900, null, '2026-08-05T20:30:00Z');
    // Half past midnight on the 6th in Cairo, still the 5th in UTC.
    await row('next', 50, null, '2026-08-05T21:30:00Z');
    const rows = (q: Record<string, unknown>) =>
      ledger.findAll({
        search: `sorts ${tag}`,
        page: '1',
        pageSize: '20',
        ...q,
      });
    expect(
      names(await rows({ from: '2026-08-05', to: '2026-08-05' })).sort(),
    ).toEqual(['entered', 'late']);
    expect(names(await rows({ from: '2026-08-06' }))).toEqual(['next']);
    expect(names(await rows({ sort: 'largest' }))).toEqual([
      'late',
      'next',
      'entered',
    ]);
    expect(names(await rows({ sort: 'oldest' }))).toEqual([
      'late',
      'next',
      'entered',
    ]);
    expect(await refusal(rows({ from: '2026-08-06', to: '2026-08-05' }))).toBe(
      'DATE_RANGE_REVERSED',
    );
  });

  it('payments: oldest by the day the money came, not the day it was typed in', async () => {
    const pay = async (key: string, amount: number, receivedOn: string) => {
      const made = (await paid.create(
        {
          customerId: id.shopOwing,
          amount,
          currency: 'EGP',
          method: 'CASH',
          receivedOn,
        },
        actorId,
      )) as { data?: { id: string }; id?: string };
      id[key] = made.data?.id ?? made.id!;
    };
    await pay('august', 10, '2026-08-20');
    // Entered second, for a day before it.
    await pay('july', 20, '2026-07-02');
    const list = (sort?: string) =>
      paid.findAll({
        customerId: id.shopOwing,
        page: '1',
        pageSize: '20',
        ...(sort ? { sort } : {}),
      });
    expect(names(await list('oldest'))).toEqual(['july', 'august']);
    expect(names(await list())).toEqual(['august', 'july']);
  });

  it('purchase orders: oldest is newest the other way round', async () => {
    const supplier = await prisma.supplier.create({
      data: { name: `Sorts supplier ${tag}`, country: 'CN' },
    });
    for (const [key, at] of [
      ['poFirst', '2026-07-01T10:00:00Z'],
      ['poLast', '2026-07-05T10:00:00Z'],
      ['poMiddle', '2026-07-03T10:00:00Z'],
    ]) {
      id[key] = (
        await prisma.purchaseOrder.create({
          data: {
            supplierId: supplier.id,
            cycleId,
            reference: `${key} ${tag}`,
            currency: 'EGP',
            fxRateToEgp: 1,
            orderedOn: new Date('2026-07-01'),
            createdAt: new Date(at),
          },
        })
      ).id;
    }
    const list = (sort: string) =>
      purchases.findAll({
        supplierId: supplier.id,
        page: '1',
        pageSize: '20',
        sort,
      } as never);
    expect(names(await list('oldest'))).toEqual([
      'poFirst',
      'poMiddle',
      'poLast',
    ]);
    expect(names(await list('newest'))).toEqual([
      'poLast',
      'poMiddle',
      'poFirst',
    ]);
    expect(await refusal(list('cheapest'))).toBe('LIST_SORT_UNKNOWN');
  });
});
