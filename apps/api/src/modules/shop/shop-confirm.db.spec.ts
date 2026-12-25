import { randomUUID } from 'crypto';
import type { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { ReturnsService } from '../returns/returns.service';
import { SalesService } from '../sales/sales.service';
import type { ShopEmailService } from './shop-email.service';
import { ShopConfirmService } from './shop-confirm.service';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';
import { SHOP_HOLD_MINUTES } from '../../shared-contract/shop';

/**
 * A cash order confirmed by its buyer in the link sent to their WhatsApp (BUSINESS_LOGIC §24, owner 2026-12-25), against
 * a real Postgres: what the link may do, what it may never do, and who wins when two answers meet.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-confirm.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;
const MINUTE = 60_000;

suite('a cash order confirmed on WhatsApp (Postgres)', () => {
  let prisma: PrismaClient;
  let office: ShopOfficeService;
  let confirm: ShopConfirmService;
  let cycleId: string;
  let partner: string;
  const env: Record<string, string | undefined> = {};
  const send = jest.fn().mockResolvedValue(true);
  const logged = jest.fn().mockResolvedValue(undefined);
  /** What the partners were told by the shop, and by the Sales page's own news. */
  const told = jest.fn((_to: string[], _n: Record<string, unknown>) =>
    Promise.resolve({ count: 1 }),
  );
  const soldNews = jest.fn(() => Promise.resolve({ count: 1 }));
  const news = () => told.mock.calls.map(([, n]) => n.eventType);

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: logged } as unknown as AuditService;
    const settings = new ShopSettingsService(db, audit);
    const payments = new PaymentsService(db, audit);
    const sales = new SalesService(db, audit, payments, {
      createForMultipleUsers: soldNews,
    });
    const orders = new ShopOrdersService(
      db,
      settings,
      { createForMultipleUsers: told } as unknown as NotificationsService,
      { send } as unknown as ShopEmailService,
    );
    office = new ShopOfficeService(
      db,
      orders,
      sales,
      payments,
      new ReturnsService(db, audit),
      audit,
    );
    confirm = new ShopConfirmService(
      db,
      { get: (k: string) => env[k] } as unknown as ConfigService,
      settings,
      orders,
      office,
      audit,
    );
    const tag = randomUUID().slice(0, 8);
    const person = (name: string) =>
      prisma.user.create({
        data: {
          email: `${name}-${tag}@example.com`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
        },
      });
    await person('first');
    partner = (await person('asker')).id;
    cycleId = (
      await prisma.importCycle.create({
        data: {
          code: `WAC-${tag}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'SELLING',
        },
      })
    ).id;
  });
  beforeEach(() => {
    env.SHOP_TICKET_SECRET = 's'.repeat(40);
    env.STORE_ORIGIN = 'https://shop.test';
    [send, logged, told, soldNews].forEach((f) => f.mockClear());
  });
  afterAll(async () => {
    await prisma.importCycle.update({
      where: { id: cycleId },
      data: { status: 'CLOSED' },
    });
    await prisma.$disconnect();
  });

  /** A cash order as checkout leaves it, on a product of its own with `stock` units, placed `minutesAgo`. */
  async function placed(
    opts: {
      qty?: number;
      stock?: number;
      minutesAgo?: number;
      method?: 'COD' | 'INSTAPAY';
      product?: string;
      locale?: 'en' | 'ar';
    } = {},
  ) {
    const qty = opts.qty ?? 1;
    const tag = randomUUID().slice(0, 8);
    const productId =
      opts.product ??
      (
        await prisma.product.create({
          data: { name: `Intercom ${tag}`, nameAr: 'سماعة', sku: `WAC-${tag}` },
        })
      ).id;
    if (!opts.product) {
      await prisma.inventoryBatch.create({
        data: {
          cycleId,
          productId,
          receivedQty: opts.stock ?? 10,
          remainingQty: opts.stock ?? 10,
          saleableQty: opts.stock ?? 10,
          landedUnitCostEgp: 40,
          verificationStatus: 'VERIFIED',
        },
      });
    }
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { productId },
    });
    const at = new Date(Date.now() - (opts.minutesAgo ?? 0) * MINUTE);
    const holdExpiresAt = new Date(at.getTime() + SHOP_HOLD_MINUTES * MINUTE);
    const method = opts.method ?? 'COD';
    const status =
      method === 'COD' ? 'AWAITING_CONFIRMATION' : 'AWAITING_PAYMENT';
    return prisma.shopOrder.create({
      data: {
        number: `SF-${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        idempotencyKey: randomUUID(),
        locale: opts.locale ?? 'en',
        status,
        paymentMethod: method,
        buyerName: 'Rider',
        buyerPhone: `010${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        buyerEmail: 'rider@example.com',
        governorate: 'CAI',
        city: 'Nasr City',
        addressLine: '12 Abbas El Akkad',
        deliveryLatitude: 30.05,
        deliveryLongitude: 31.33,
        subtotal: qty * 500,
        deliveryFee: 75,
        total: qty * 500 + 75,
        holdExpiresAt,
        createdAt: at,
        lines: {
          create: {
            productId,
            qty,
            unitPrice: 500,
            lineTotal: qty * 500,
          },
        },
        events: { create: { status, at } },
        reservations: {
          create: {
            batchId: batch.id,
            qty,
            expiresAt: holdExpiresAt,
            status: 'ACTIVE',
          },
        },
      },
      include: { lines: true },
    });
  }
  type Placed = Awaited<ReturnType<typeof placed>>;

  /** The key as the buyer has it: read out of the message, after the "#". */
  const keyOf = async (o: Placed) =>
    /#([A-Za-z0-9]+)$/m.exec(
      (await confirm.detail(o.id, '')).confirmAsk!.text,
    )![1];
  const say = async (
    o: Placed,
    answer: 'CONFIRM' | 'CANCEL',
    more: Record<string, unknown> = {},
  ) => confirm.answer(o.number, { key: await keyOf(o), answer, ...more }, '');
  const stored = (o: Placed) =>
    prisma.shopOrder.findUniqueOrThrow({
      where: { id: o.id },
      include: { events: { orderBy: { at: 'asc' } }, reservations: true },
    });
  const onShelf = async (o: Placed) =>
    Number(
      (
        await prisma.inventoryBatch.findFirstOrThrow({
          where: { productId: o.lines[0].productId },
        })
      ).saleableQty,
    );
  const salesOf = (o: Placed) =>
    prisma.saleOrder.findMany({
      where: { customer: { phone: o.buyerPhone } },
    });
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (e as HttpException).getResponse() as {
        code?: string;
        params?: Record<string, unknown>;
        message?: string;
      };
    }
    return undefined;
  };

  describe('the message the office sends', () => {
    it('holds the items, the total, the address and the private link, in the language of the order', async () => {
      const o = await placed({ qty: 2 });
      const { confirmAsk } = await confirm.detail(o.id, '');
      expect(confirmAsk!.text).toContain(' × 2');
      expect(confirmAsk!.text).toContain('*1,075.00 EGP* in cash');
      expect(confirmAsk!.text).toContain('Cairo, Nasr City, 12 Abbas El Akkad');
      expect(confirmAsk!.text).toMatch(
        new RegExp(
          `^https://shop\\.test/en/confirm/${o.number}#[A-Za-z0-9]{16}$`,
          'm',
        ),
      );
      const wa = new URL(confirmAsk!.url);
      expect(wa.searchParams.get('phone')).toBe(`20${o.buyerPhone.slice(1)}`);
      expect(wa.searchParams.get('text')).toBe(confirmAsk!.text);

      const arabic = (
        await confirm.detail((await placed({ locale: 'ar' })).id, '')
      ).confirmAsk!.text;
      expect(arabic).toContain('سماعة × 1');
      expect(arabic).toMatch(/^https:\/\/shop\.test\/ar\/confirm\//m);
    });

    it('is not offered without the secret or the address of the shop, once answered, nor for InstaPay', async () => {
      const o = await placed();
      env.SHOP_TICKET_SECRET = 'short';
      expect((await confirm.detail(o.id, '')).confirmAsk).toBeNull();
      env.SHOP_TICKET_SECRET = 's'.repeat(40);
      env.STORE_ORIGIN = 'http://not-safe.test';
      expect((await confirm.detail(o.id, '')).confirmAsk).toBeNull();
      env.STORE_ORIGIN = 'https://shop.test';
      await say(o, 'CONFIRM');
      expect((await confirm.detail(o.id, '')).confirmAsk).toBeNull();
      const transfer = await placed({ method: 'INSTAPAY' });
      expect((await confirm.detail(transfer.id, '')).confirmAsk).toBeNull();
    });

    it('sent: when and by whom is kept, again when sent again, and the order can still be confirmed by the office', async () => {
      const o = await placed();
      const first = await confirm.asked(o.id, partner, '');
      expect(first.confirmAskedBy).toMatch(/^asker-/);
      expect(Date.now() - Date.parse(first.confirmAskedAt!)).toBeLessThan(5000);
      const again = await confirm.asked(o.id, partner, '');
      expect(Date.parse(again.confirmAskedAt!)).toBeGreaterThanOrEqual(
        Date.parse(first.confirmAskedAt!),
      );
      // The version a partner's screen holds from before the message is still good.
      await office.confirm(o.id, { version: o.version }, partner, '');
      expect((await stored(o)).status).toBe('CONFIRMED');
    });

    it('cannot be marked sent on an order already answered, on InstaPay, or on none', async () => {
      const o = await placed();
      await say(o, 'CONFIRM');
      const transfer = await placed({ method: 'INSTAPAY' });
      for (const id of [o.id, transfer.id]) {
        expect((await refusal(confirm.asked(id, partner, '')))?.code).toBe(
          'SHOP_ORDER_WRONG_STATUS',
        );
        const row = await prisma.shopOrder.findUniqueOrThrow({ where: { id } });
        expect(row.confirmAskedAt).toBeNull();
      }
      for (const id of [randomUUID(), 'nonsense'])
        expect((await refusal(confirm.asked(id, partner, '')))?.code).toBe(
          'NOT_FOUND',
        );
    });
  });

  describe('opening the link', () => {
    it('shows the order, its phone and its address, and changes nothing', async () => {
      const o = await placed();
      const before = await stored(o);
      const seen = await confirm.open(o.number, { key: await keyOf(o) }, '');
      expect(seen.order.status).toBe('AWAITING_CONFIRMATION');
      expect(seen.order.totalEgp).toBe('575.00');
      expect(seen.delivery).toEqual({
        phone: o.buyerPhone,
        line: '12 Abbas El Akkad',
        notes: null,
      });
      expect(await stored(o)).toEqual(before);
      expect(told).not.toHaveBeenCalled();
    });

    it('a wrong key, the key of another order, an InstaPay order and no order are all the same "not found"', async () => {
      const [mine, other, transfer] = [
        await placed(),
        await placed(),
        await placed({ method: 'INSTAPAY' }),
      ];
      const key = await keyOf(mine);
      const wrong = 'a'.repeat(16);
      for (const [number, k] of [
        [mine.number, wrong],
        [other.number, key],
        [transfer.number, key],
        // Its own key too: only a cash order has this link.
        [transfer.number, keyAfter(transfer)],
        ['SF-0000000', key],
      ]) {
        expect(
          (await refusal(confirm.open(number, { key: k }, '')))?.code,
        ).toBe('NOT_FOUND');
        expect(
          (
            await refusal(
              confirm.answer(number, { key: k, answer: 'CONFIRM' }, ''),
            )
          )?.code,
        ).toBe('NOT_FOUND');
      }
      expect((await stored(other)).status).toBe('AWAITING_CONFIRMATION');
    });

    it('no key, half a key or something that is not one is refused before anything is read', async () => {
      const o = await placed();
      const key = await keyOf(o);
      for (const k of [undefined, '', key.slice(1), `${key}0`, ['a'], { a: 1 }])
        expect(
          (await refusal(confirm.open(o.number, { key: k }, '')))?.code,
        ).toBe('VALIDATION_FAILED');
    });
  });

  describe('Confirm', () => {
    it('makes the sale the office would have made, unpaid, for the partner who asked, and tells the partners once', async () => {
      const o = await placed({ qty: 2 });
      await confirm.asked(o.id, partner, '');
      const seen = await say(o, 'CONFIRM');
      expect(seen.order.status).toBe('CONFIRMED');
      expect(seen.delivery).toBeNull();
      const [sale] = await salesOf(o);
      expect(Number(sale.total)).toBe(1000);
      expect(Number(sale.outstanding)).toBe(1000);
      expect(sale.createdBy).toBe(partner);
      expect(await onShelf(o)).toBe(8);
      const row = await stored(o);
      expect(row.saleOrderId).toBe(sale.id);
      expect(row.events.map((e) => [e.status, e.byUserId, e.note])).toEqual([
        ['AWAITING_CONFIRMATION', null, null],
        ['CONFIRMED', null, null],
      ]);
      expect(news()).toEqual(['SHOP_ORDER_CONFIRMED_BY_BUYER']);
      expect(soldNews).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('works when the message was never marked sent', async () => {
      const o = await placed();
      await say(o, 'CONFIRM');
      const [sale] = await salesOf(o);
      expect(sale.createdBy).not.toBeNull();
    });

    it('twice, and from two phones at once: one sale, both told it is confirmed', async () => {
      const o = await placed();
      const both = await Promise.all([say(o, 'CONFIRM'), say(o, 'CONFIRM')]);
      const third = await confirm.answer(
        o.number,
        { key: keyAfter(o), answer: 'CONFIRM' },
        '',
      );
      expect([...both, third].map((v) => v.order.status)).toEqual(
        Array(3).fill('CONFIRMED'),
      );
      expect(await salesOf(o)).toHaveLength(1);
      expect(await onShelf(o)).toBe(9);
      expect(news()).toEqual(['SHOP_ORDER_CONFIRMED_BY_BUYER']);
    });

    it('while a partner cancels: one of them wins, and no sale is left on a cancelled order', async () => {
      const o = await placed();
      await Promise.allSettled([
        say(o, 'CONFIRM'),
        office.cancel(
          o.id,
          { version: 1, reason: 'Wrong number' },
          partner,
          '',
        ),
      ]);
      const row = await stored(o);
      const sales = await salesOf(o);
      if (row.status === 'CANCELLED') {
        expect(sales).toHaveLength(0);
        expect(await onShelf(o)).toBe(10);
      } else {
        expect(row.status).toBe('CONFIRMED');
        expect(sales).toHaveLength(1);
      }
    });

    it('after the 20 minutes takes the stock again', async () => {
      const o = await placed({ stock: 1, minutesAgo: 600 });
      expect((await say(o, 'CONFIRM')).order.status).toBe('CONFIRMED');
      expect(await onShelf(o)).toBe(0);
    });

    it('sold out meanwhile: refused with no count, nothing changes, the partners are told once however often it is tried', async () => {
      const late = await placed({ stock: 1, minutesAgo: 600 });
      const quick = await placed({ product: late.lines[0].productId });
      await say(quick, 'CONFIRM');
      told.mockClear();
      const first = await refusal(say(late, 'CONFIRM'));
      expect(first?.code).toBe('SHOP_CONFIRM_SOLD_OUT');
      expect(JSON.stringify(first)).not.toMatch(/available/);
      expect(news()).toEqual(['SHOP_ORDER_CONFIRM_SOLD_OUT']);
      // The alert as the real service writes it.
      const [to, n] = told.mock.calls[0];
      await prisma.notification.create({
        data: {
          userId: to[0],
          eventType: n.eventType as string,
          title: 'x',
          payloadJson: n.payload as object,
        },
      });
      await refusal(say(late, 'CONFIRM'));
      expect(told).toHaveBeenCalledTimes(1);
      expect((await stored(late)).status).toBe('AWAITING_CONFIRMATION');
      expect(await salesOf(late)).toHaveLength(0);
      // They can still let it go.
      expect((await say(late, 'CANCEL')).order.status).toBe('CANCELLED');
    });

    it('with the address corrected: the new one is delivered to, the old pin is gone, the old address stays in the history', async () => {
      const o = await placed();
      await say(o, 'CONFIRM', {
        address: {
          city: 'Maadi',
          line: '9 Road 9, floor 3',
          notes: 'Ring twice',
        },
      });
      const row = await stored(o);
      expect(row).toMatchObject({
        status: 'CONFIRMED',
        governorate: 'CAI',
        city: 'Maadi',
        addressLine: '9 Road 9, floor 3',
        addressNotes: 'Ring twice',
        deliveryLatitude: null,
        deliveryLongitude: null,
      });
      expect(row.total.toFixed(2)).toBe('575.00');
      expect(row.events[1].note).toBe('Nasr City, 12 Abbas El Akkad');
    });

    it('with only a note added keeps the pin, and says nothing of an old address', async () => {
      const o = await placed();
      await say(o, 'CONFIRM', {
        address: { city: o.city, line: o.addressLine, notes: 'Blue door' },
      });
      const row = await stored(o);
      expect(row.deliveryLatitude).toBe(30.05);
      expect(row.addressNotes).toBe('Blue door');
      expect(row.events[1].note).toBeNull();
    });

    it('with an address nobody could deliver to is refused, and nothing is confirmed', async () => {
      const o = await placed();
      for (const address of [
        { city: 'M', line: '9 Road 9, floor 3' },
        { city: 'Maadi', line: '9' },
        { city: 'Maadi', line: '    \n   ' },
        { city: 'Maadi', line: 'x'.repeat(241) },
        { city: 'Maadi', line: '9 Road 9', notes: 'x'.repeat(301) },
      ])
        expect((await refusal(say(o, 'CONFIRM', { address })))?.code).toBe(
          'VALIDATION_FAILED',
        );
      expect((await stored(o)).status).toBe('AWAITING_CONFIRMATION');
    });

    it('cannot move the order to another governorate, whose delivery costs another amount', async () => {
      const o = await placed();
      await say(o, 'CONFIRM', {
        address: {
          city: 'Luxor',
          line: '1 Temple street',
          governorate: 'LXR',
          deliveryFee: 0,
        },
      });
      const row = await stored(o);
      expect(row.governorate).toBe('CAI');
      expect(row.deliveryFee.toFixed(2)).toBe('75.00');
    });
  });

  describe('the office was quicker', () => {
    it('a cancel or a new address that came too late is said, and the same answer sent twice is not', async () => {
      const o = await placed();
      const key = await keyOf(o);
      const say2 = async (body: object) =>
        (await confirm.answer(o.number, { key, ...body }, '')).missed;
      await office.confirm(o.id, { version: 1 }, partner, '');
      expect(await say2({ answer: 'CANCEL' })).toBe('CANCEL');
      const moved = { city: 'Maadi', line: '9 Road 9' };
      expect(await say2({ answer: 'CONFIRM', address: moved })).toBe('ADDRESS');
      expect(await stored(o)).toMatchObject({
        status: 'CONFIRMED',
        city: o.city,
        addressLine: o.addressLine,
      });
      expect(await say2({ answer: 'CONFIRM' })).toBeNull();
      const same = { city: o.city, line: o.addressLine };
      expect(await say2({ answer: 'CONFIRM', address: same })).toBeNull();
      expect((await confirm.open(o.number, { key }, '')).missed).toBeNull();
    });

    it('their own answer, sent again after the signal dropped, lost nothing', async () => {
      const o = await placed();
      const address = { city: 'Maadi', line: '9 Road 9', notes: 'Ring twice' };
      expect((await say(o, 'CONFIRM', { address })).missed).toBeNull();
      const again = { key: keyAfter(o), answer: 'CONFIRM', address };
      expect((await confirm.answer(o.number, again, '')).missed).toBeNull();
      const p = await placed();
      expect((await say(p, 'CANCEL')).missed).toBeNull();
      const cancel = { key: keyAfter(p), answer: 'CANCEL' };
      expect((await confirm.answer(p.number, cancel, '')).missed).toBeNull();
    });

    it('a note for the courier that was replaced stays in the history', async () => {
      const o = await placed();
      await prisma.shopOrder.update({
        where: { id: o.id },
        data: { addressNotes: 'Blue door' },
      });
      await say(o, 'CONFIRM', {
        address: { city: o.city, line: o.addressLine, notes: 'Green door' },
      });
      const said = await prisma.shopOrderEvent.findFirstOrThrow({
        where: { shopOrderId: o.id, status: 'CONFIRMED' },
      });
      expect(said.note).toBe(`${o.city}, ${o.addressLine} · Blue door`);
    });
  });

  it('Confirm after the office confirmed: shown as confirmed, still one sale and one alert to nobody', async () => {
    const o = await placed();
    const key = await keyOf(o);
    await office.confirm(o.id, { version: 1 }, partner, '');
    const seen = await confirm.answer(o.number, { key, answer: 'CONFIRM' }, '');
    expect(seen.order.status).toBe('CONFIRMED');
    expect(seen.delivery).toBeNull();
    expect(await salesOf(o)).toHaveLength(1);
    expect(news()).toEqual([]);
  });

  describe('Cancel', () => {
    it('lets the units go, makes no sale, tells the partners, and cannot be taken back', async () => {
      const o = await placed();
      expect((await say(o, 'CANCEL')).order.status).toBe('CANCELLED');
      const row = await stored(o);
      expect(row.reason).toBeNull();
      expect(row.reservations.map((r) => r.status)).toEqual(['RELEASED']);
      expect(await salesOf(o)).toHaveLength(0);
      expect(news()).toEqual(['SHOP_ORDER_CANCELLED_BY_BUYER']);
      const after = await confirm.answer(
        o.number,
        { key: keyAfter(o), answer: 'CONFIRM' },
        '',
      );
      expect(after.order.status).toBe('CANCELLED');
      expect(await salesOf(o)).toHaveLength(0);
    });

    it('never touches an order already confirmed or shipped', async () => {
      const o = await placed();
      const key = await keyOf(o);
      await office.confirm(o.id, { version: 1 }, partner, '');
      const cancel = () =>
        confirm.answer(o.number, { key, answer: 'CANCEL' }, '');
      expect((await cancel()).order.status).toBe('CONFIRMED');
      await office.ship(o.id, { version: 2 }, partner, '');
      expect((await cancel()).order.status).toBe('SHIPPED');
      const [sale] = await salesOf(o);
      expect(sale.status).toBe('CONFIRMED');
      expect(news()).toEqual([]);
    });

    it('while a partner confirms: never a cancelled order with a live sale', async () => {
      const o = await placed();
      const key = await keyOf(o);
      await Promise.allSettled([
        confirm.answer(o.number, { key, answer: 'CANCEL' }, ''),
        office.confirm(o.id, { version: 1 }, partner, ''),
      ]);
      const row = await stored(o);
      expect(await salesOf(o)).toHaveLength(row.status === 'CONFIRMED' ? 1 : 0);
      expect(['CONFIRMED', 'CANCELLED']).toContain(row.status);
    });
  });

  /** The key once the message is no longer offered: the one the buyer still has. */
  function keyAfter(o: Placed): string {
    return (confirm as unknown as { keyOf(id: string): string }).keyOf(o.id);
  }
});
