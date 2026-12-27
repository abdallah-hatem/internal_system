import { businessToday } from '../../common/dates';
import { SHOP_CONFIRM_DAYS } from '../../shared-contract/shop';
import { NotificationsService } from '../notifications/notifications.service';
import type { PushService } from '../notifications/push.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { ShopFollowUpService } from './shop-follow-up.service';
import { DAY, dbSuite, HOUR, MINUTE, shopWorld } from './shop-world.for-spec';

/**
 * Orders nobody acts on (BUSINESS_LOGIC §24, owner 2026-12-27: "yes we need
 * reminders"): who is told, when, how often, and the week's end of a cash order
 * nobody confirmed.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-follow-up.db
 */
dbSuite('Shop orders nobody acts on (Postgres)', () => {
  const w = shopWorld();
  const { prisma, office, confirm } = w;
  const db = prisma as unknown as PrismaService;
  const pushed = jest.fn(
    (_to: string[], _say: (user: string, locale: string) => unknown) =>
      Promise.resolve({ sent: 0, removed: 0 }),
  );
  const notifications = new NotificationsService(db, {
    sendToUsers: pushed,
  } as unknown as PushService);
  const followUp = new ShopFollowUpService(db, office, notifications);
  /** Midday in Cairo, winter or summer: nobody is asleep. */
  const NOON = new Date(`${businessToday()}T10:00:00Z`);
  const later = (ms: number) => new Date(NOON.getTime() + ms);

  beforeAll(w.open);
  afterAll(w.close);
  beforeEach(async () => {
    // Every order that waits is counted, so the ones other suites left are over.
    await prisma.shopOrder.updateMany({
      where: {
        status: { notIn: ['DELIVERED', 'RETURNED', 'CANCELLED', 'EXPIRED'] },
      },
      data: { status: 'EXPIRED' },
    });
    await prisma.notification.deleteMany({
      where: { eventType: { endsWith: '_WAITING' } },
    });
    [pushed, w.send, w.logged].forEach((f) => f.mockClear());
  });

  type At = 'CHECK' | 'CONFIRM' | 'SHIP' | 'DELIVER';
  /** An order that got to where it waits `ms` before midday. */
  async function waiting(at: At, ms: number, name = 'Rider') {
    let id: string;
    if (at === 'CHECK') {
      id = await w.placed('INSTAPAY', { name });
      await w.proofSent(id);
    } else if (at === 'CONFIRM') id = await w.placed('COD', { name });
    else {
      id = await w.orderAt('COD', at === 'SHIP' ? 'READY' : 'SHIPPED', {
        name,
      });
    }
    await gotThere(id, ms);
    return id;
  }
  async function gotThere(id: string, ms: number) {
    const { status } = await w.row(id);
    const time = later(-ms);
    await prisma.shopOrderEvent.updateMany({
      where: { shopOrderId: id, status },
      data: { at: time },
    });
    if (status === 'AWAITING_CONFIRMATION') {
      await prisma.shopOrder.update({
        where: { id },
        data: { createdAt: time },
      });
    }
  }
  /** The alerts written, as this suite's partner has them, oldest first. */
  const alerts = async () =>
    (
      await prisma.notification.findMany({
        where: {
          userId: w.ids.partner,
          eventType: { endsWith: '_WAITING' },
        },
        orderBy: [{ createdAt: 'asc' }, { eventType: 'asc' }],
      })
    ).map((n) => ({
      event: n.eventType,
      params: n.params as Record<string, unknown>,
      payload: n.payloadJson as Record<string, unknown>,
    }));
  const numberOf = async (id: string) => (await w.row(id)).number;

  // ── Reminders ───────────────────────────────────────────────────────

  it.each([
    ['a payment to check', 'CHECK', HOUR, 'SHOP_PAYMENT_WAITING'],
    ['a cash order to confirm', 'CONFIRM', DAY, 'SHOP_CONFIRM_WAITING'],
    ['a ready order to ship', 'SHIP', DAY, 'SHOP_SHIP_WAITING'],
    ['a shipped order to close', 'DELIVER', 7 * DAY, 'SHOP_DELIVERY_WAITING'],
  ] as const)(
    '%s: nothing a minute early, then one alert that opens it',
    async (_, at, wait, event) => {
      const id = await waiting(at, wait - MINUTE, 'Mona Adel');
      expect(await followUp.remind(NOON)).toBe(0);
      expect(await alerts()).toEqual([]);
      expect(await followUp.remind(later(MINUTE))).toBe(1);
      expect(await alerts()).toEqual([
        {
          event,
          params: { count: 1, number: await numberOf(id), buyer: 'Mona Adel' },
          payload: { shopOrderId: id },
        },
      ]);
    },
  );

  it('an order that waits for nobody of ours is never one of them', async () => {
    const unpaid = await w.placed('INSTAPAY');
    await gotThere(unpaid, 30 * DAY);
    const done = await w.orderAt('COD', 'DELIVERED');
    await gotThere(done, 30 * DAY);
    expect(await followUp.remind(NOON)).toBe(0);
  });

  it('several of a kind are one alert: how many, the one that waited longest, and the list', async () => {
    await waiting('CHECK', 2 * HOUR, 'Second');
    const oldest = await waiting('CHECK', 5 * HOUR, 'First');
    await waiting('CHECK', 10 * MINUTE, 'Not late');
    // Placed long before the others, but its picture came last.
    const late = await waiting('CHECK', 90 * MINUTE, 'Third');
    await prisma.shopOrder.update({
      where: { id: late },
      data: { createdAt: later(-9 * DAY) },
    });
    await waiting('SHIP', 2 * DAY, 'Other');
    expect(await followUp.remind(NOON)).toBe(2);
    const [check, ship] = await alerts();
    expect(check).toEqual({
      event: 'SHOP_PAYMENT_WAITING',
      params: { count: 3, number: await numberOf(oldest), buyer: 'First' },
      payload: {},
    });
    expect(ship.event).toBe('SHOP_SHIP_WAITING');
  });

  it('is said again a day later and not before, until somebody acts', async () => {
    const id = await waiting('CONFIRM', DAY);
    await followUp.remind(NOON);
    for (const ms of [5 * MINUTE, 3 * HOUR, DAY - MINUTE]) {
      expect(await followUp.remind(later(ms))).toBe(0);
    }
    expect(await followUp.remind(later(DAY))).toBe(1);
    await w.press(id, 'confirm');
    // Somebody acted a day after the first alert: what waits now is the shipping, from then.
    await gotThere(id, -DAY);
    expect(await followUp.remind(later(2 * DAY - MINUTE))).toBe(0);
    expect(await alerts()).toHaveLength(2);
  });

  it('another one getting late is news, and names them all; the day then starts again for all', async () => {
    await waiting('CONFIRM', DAY, 'First');
    await followUp.remind(NOON);
    await waiting('CONFIRM', DAY - HOUR, 'Second');
    expect(await followUp.remind(later(HOUR))).toBe(1);
    expect((await alerts())[1].params).toMatchObject({
      count: 2,
      buyer: 'First',
    });
    // Not once for each of them the next day.
    expect(await followUp.remind(later(DAY))).toBe(0);
    expect(await followUp.remind(later(DAY + HOUR))).toBe(1);
  });

  it('what it was reminded of before it moved does not count for where it is now', async () => {
    const id = await waiting('CHECK', 2 * HOUR);
    await followUp.remind(NOON);
    await w.press(id, 'paymentReceived');
    // Paid an hour after that reminder.
    await gotThere(id, -HOUR);
    expect(await followUp.remind(later(24 * HOUR + 30 * MINUTE))).toBe(0);
    expect(await followUp.remind(later(25 * HOUR))).toBe(1);
    expect((await alerts())[1].event).toBe('SHOP_SHIP_WAITING');
  });

  it('a picture sent again the same day waits its own hour, whatever was said of the first', async () => {
    const id = await waiting('CHECK', 2 * HOUR);
    await followUp.remind(NOON);
    await office.paymentNotFound(
      id,
      { version: await w.version(id), reason: 'No transfer' },
      w.ids.partner,
      '',
    );
    await w.proofSent(id);
    await gotThere(id, -HOUR);
    expect(await followUp.remind(later(2 * HOUR - MINUTE))).toBe(0);
    expect(await followUp.remind(later(2 * HOUR))).toBe(1);
  });

  it('correcting its address is not acting on it: it goes on waiting from when it did', async () => {
    const id = await waiting('CONFIRM', DAY);
    await w.details.edit(
      id,
      {
        version: await w.version(id),
        name: 'Rider',
        phone: (await w.row(id)).buyerPhone,
        city: 'Maadi',
        line: '9 Street 200',
      },
      w.ids.partner,
      '',
    );
    expect(await followUp.remind(NOON)).toBe(1);
  });

  it('nobody is woken: nothing from 22:00 to 09:00 in Cairo, in winter or summer', async () => {
    const hours: [string, number][] = [
      ['2026-12-27T19:59:00Z', 1],
      ['2026-12-27T20:00:00Z', 0],
      ['2026-12-27T22:30:00Z', 0],
      ['2026-12-28T06:59:00Z', 0],
      ['2026-12-28T07:00:00Z', 1],
      ['2026-07-10T18:59:00Z', 1],
      ['2026-07-10T19:00:00Z', 0],
      ['2026-07-11T05:59:00Z', 0],
      ['2026-07-11T06:00:00Z', 1],
    ];
    const id = await waiting('CHECK', 0);
    for (const [at, alertsSent] of hours) {
      const now = new Date(at);
      await prisma.shopOrderEvent.updateMany({
        where: { shopOrderId: id },
        data: { at: new Date(now.getTime() - 5 * HOUR) },
      });
      await prisma.shopOrder.update({
        where: { id },
        data: { remindedAt: null },
      });
      expect([at, await followUp.remind(now)]).toEqual([at, alertsSent]);
    }
  });

  it('two servers at once send it once, and a run after them sends nothing', async () => {
    await waiting('CHECK', 2 * HOUR);
    await waiting('SHIP', 2 * DAY);
    const sent = await Promise.all(
      [1, 2, 3, 4].map(() => followUp.remind(NOON)),
    );
    expect(sent.sort()).toEqual([0, 0, 0, 2]);
    expect(await followUp.remind(later(5 * MINUTE))).toBe(0);
    expect(await alerts()).toHaveLength(2);
  });

  it('goes to every active core partner, on the bell and the phone, and to nobody else', async () => {
    const person = (role: 'CORE_PARTNER' | 'TEMP_INVESTOR', status: string) =>
      prisma.user.create({
        data: {
          email: `follow-${role}-${status}-${Math.random()}@example.com`,
          passwordHash: 'x',
          role,
          status: status as 'ACTIVE',
        },
      });
    const [on, off, other] = await Promise.all([
      person('CORE_PARTNER', 'ACTIVE'),
      person('CORE_PARTNER', 'INACTIVE'),
      person('TEMP_INVESTOR', 'ACTIVE'),
    ]);
    const id = await waiting('CHECK', 2 * HOUR, 'Mona');
    await followUp.remind(NOON);
    const reached = (
      await prisma.notification.findMany({
        where: { eventType: 'SHOP_PAYMENT_WAITING' },
      })
    ).map((n) => n.userId);
    expect(reached).toEqual(expect.arrayContaining([w.ids.partner, on.id]));
    expect(reached).not.toContain(off.id);
    expect(reached).not.toContain(other.id);
    expect(pushed).toHaveBeenCalledTimes(1);
    const [to, say] = pushed.mock.calls[0];
    expect([...to].sort()).toEqual([...reached].sort());
    const number = await numberOf(id);
    expect(say(on.id, 'en')).toMatchObject({
      title: `InstaPay payments still to check: 1. The oldest is ${number} from Mona`,
      url: `/notifications/open?event=SHOP_PAYMENT_WAITING&shopOrderId=${id}`,
    });
    expect(say(on.id, 'ar')).toMatchObject({
      title: `تحويلات إنستاباي لم تُراجع بعد: 1. أقدمها ${number} من Mona`,
    });
    await prisma.user.update({
      where: { id: on.id },
      data: { status: 'INACTIVE' },
    });
  });

  it('an alert that could not be written is not counted as sent', async () => {
    await waiting('CHECK', 2 * HOUR);
    const failing = jest
      .spyOn(notifications, 'createWithin')
      .mockRejectedValueOnce(new Error('no room'));
    await expect(followUp.remind(NOON)).rejects.toThrow('no room');
    failing.mockRestore();
    expect(await followUp.remind(later(5 * MINUTE))).toBe(1);
  });

  it('with no active partner nothing is marked, so the first one back hears of it', async () => {
    await waiting('CHECK', 2 * HOUR);
    const active = { role: 'CORE_PARTNER' as const, status: 'ACTIVE' as const };
    const ids = (await prisma.user.findMany({ where: active })).map(
      (u) => u.id,
    );
    await prisma.user.updateMany({
      where: { id: { in: ids } },
      data: { status: 'INACTIVE' },
    });
    expect(await followUp.remind(NOON)).toBe(0);
    await prisma.user.updateMany({
      where: { id: { in: ids } },
      data: { status: 'ACTIVE' },
    });
    expect(await followUp.remind(later(5 * MINUTE))).toBe(1);
  });

  // ── The week's end of a cash order nobody confirmed ─────────────────

  const WEEK = SHOP_CONFIRM_DAYS * DAY;
  const keyOf = async (id: string) =>
    /#([A-Za-z0-9]+)$/m.exec(
      (await confirm.detail(id, '')).confirmAsk!.text,
    )![1];

  it('is cancelled after seven days and not a minute before, and says the clock did it', async () => {
    const id = await w.placed('COD', { email: 'rider@example.com' });
    await gotThere(id, WEEK - MINUTE);
    const key = await keyOf(id);
    expect(await followUp.cancelUnanswered(NOON)).toBe(0);
    expect((await w.row(id)).status).toBe('AWAITING_CONFIRMATION');

    expect(await followUp.cancelUnanswered(later(MINUTE))).toBe(1);
    const row = await w.row(id);
    expect(row).toMatchObject({
      status: 'CANCELLED',
      reason: 'It was not confirmed within 7 days.',
      saleOrderId: null,
      holdExpiresAt: null,
    });
    expect(row.reservations.map((r) => r.status)).toEqual(['RELEASED']);
    expect((await w.seen(id)).history.at(-1)).toMatchObject({
      status: 'CANCELLED',
      by: null,
      byClock: true,
    });
    expect(w.logged).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SHOP_CANCEL',
        afterJson: expect.objectContaining({ by: 'CLOCK' }) as unknown,
      }),
    );

    // The buyer: the page, the email, and the link they never pressed.
    expect(await w.buyerSees(id)).toMatchObject({
      status: 'CANCELLED',
      reason: 'It was not confirmed within 7 days.',
    });
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.send.mock.calls[0][2]).toContain(
      'was cancelled: It was not confirmed within 7 days.',
    );
    const link = await confirm.answer(
      row.number,
      { key, answer: 'CONFIRM' },
      '',
    );
    expect([link.order.status, link.missed, link.delivery]).toEqual([
      'CANCELLED',
      null,
      null,
    ]);
    expect((await w.row(id)).saleOrderId).toBeNull();
  });

  it('the reason is in the language they ordered in', async () => {
    const id = await w.placed('COD', { locale: 'ar' });
    await gotThere(id, WEEK);
    await followUp.cancelUnanswered(NOON);
    expect((await w.row(id)).reason).toBe('لم يتم تأكيده خلال 7 أيام.');
  });

  it('a cancellation by the buyer is still theirs, and says no more than that', async () => {
    const id = await w.placed('COD');
    const { number } = await w.row(id);
    await confirm.answer(
      number,
      { key: await keyOf(id), answer: 'CANCEL' },
      '',
    );
    expect((await w.seen(id)).history.at(-1)).toMatchObject({
      status: 'CANCELLED',
      by: null,
      byClock: false,
    });
    expect((await w.row(id)).reason).toBeNull();
  });

  it('only a cash order still waiting: not one confirmed or shipped, nor one paid by InstaPay', async () => {
    const ids = [
      await w.orderAt('COD', 'READY'),
      await w.orderAt('COD', 'SHIPPED'),
      await w.orderAt('INSTAPAY', 'READY'),
      await waiting('CHECK', 0),
    ];
    await prisma.shopOrder.updateMany({
      where: { id: { in: ids } },
      data: { createdAt: later(-30 * DAY) },
    });
    expect(await followUp.cancelUnanswered(NOON)).toBe(0);
  });

  it('confirmed between being seen and being cancelled: the sale stands', async () => {
    const id = await w.placed('COD');
    await gotThere(id, WEEK);
    const cancel = office.cancelByClock.bind(office);
    const meanwhile = jest
      .spyOn(office, 'cancelByClock')
      .mockImplementationOnce(async (o) => {
        await w.press(id, 'confirm');
        return cancel(o);
      });
    expect(await followUp.cancelUnanswered(NOON)).toBe(0);
    meanwhile.mockRestore();
    expect((await w.row(id)).status).toBe('CONFIRMED');
    expect((await w.saleOf(id)).status).toBe('CONFIRMED');
  });

  it('confirmed at the same moment, over and over: an order is confirmed with a sale, or cancelled without one', async () => {
    for (let round = 0; round < 8; round++) {
      const id = await w.placed('COD');
      await gotThere(id, WEEK);
      await Promise.allSettled([
        w.press(id, 'confirm'),
        followUp.cancelUnanswered(NOON),
        followUp.cancelUnanswered(NOON),
      ]);
      const row = await w.row(id);
      expect([row.status, row.saleOrderId !== null]).toEqual(
        row.status === 'CONFIRMED' ? ['CONFIRMED', true] : ['CANCELLED', false],
      );
      expect(row.events).toHaveLength(2);
    }
  });

  it('one that cannot be cancelled does not keep the others waiting', async () => {
    const [first, second] = [await w.placed('COD'), await w.placed('COD')];
    await gotThere(first, WEEK + HOUR);
    await gotThere(second, WEEK);
    const failing = jest
      .spyOn(office, 'cancelByClock')
      .mockRejectedValueOnce(new Error('the database went away'));
    expect(await followUp.cancelUnanswered(NOON)).toBe(1);
    failing.mockRestore();
    expect((await w.row(first)).status).toBe('AWAITING_CONFIRMATION');
    expect((await w.row(second)).status).toBe('CANCELLED');
  });
});
