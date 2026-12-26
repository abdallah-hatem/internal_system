import { createHmac } from 'node:crypto';

import type { ShopOrderStatus } from '../../shared-contract/shop';
import {
  codeOf,
  DAY,
  dbSuite,
  newPhone,
  shopWorld,
} from './shop-world.for-spec';

/**
 * The office corrects a buyer's name, phone and address before the parcel
 * leaves (BUSINESS_LOGIC §24, owner 2026-12-27). The phone is half of what
 * opens an order, so most of this is about who can still open it afterwards.
 *
 *   INTEGRATION_DATABASE_URL=$DATABASE_URL npx jest shop-details.db
 */
dbSuite('Correcting the details of a shop order (Postgres)', () => {
  const w = shopWorld();
  const { prisma, confirm, orders } = w;
  beforeAll(w.open);
  afterAll(w.close);
  beforeEach(() => {
    w.send.mockClear();
    w.logged.mockClear();
  });

  const detailsOf = async (id: string) => {
    const o = await w.row(id);
    return {
      name: o.buyerName,
      phone: o.buyerPhone,
      city: o.city,
      line: o.addressLine,
      notes: o.addressNotes ?? undefined,
    };
  };
  /** As the pop-up sends it: every detail, some of them corrected. */
  const edit = async (id: string, change: Record<string, unknown>) =>
    w.details.edit(
      id,
      { version: await w.version(id), ...(await detailsOf(id)), ...change },
      w.ids.partner,
      '',
    );
  const keyOf = async (id: string) =>
    /#([A-Za-z0-9]+)$/m.exec(
      (await confirm.detail(id, '')).confirmAsk!.text,
    )![1];
  const numberOf = async (id: string) => (await w.row(id)).number;
  const customer = (id: string) =>
    prisma.customer.findUniqueOrThrow({ where: { id } });

  // ── When ────────────────────────────────────────────────────────────

  it('from placing until it ships, whichever way it is paid, and not after', async () => {
    const paid = await w.placed('INSTAPAY');
    await edit(paid, { city: 'Maadi' });
    await w.proofSent(paid);
    await edit(paid, { city: 'Zamalek' });
    await w.press(paid, 'paymentReceived');
    await edit(paid, { city: 'Dokki' });
    const cash = await w.placed('COD');
    await edit(cash, { city: 'Maadi' });
    await w.press(cash, 'confirm');
    await edit(cash, { city: 'Dokki' });
    expect((await w.row(paid)).city).toBe('Dokki');
    expect((await w.row(cash)).city).toBe('Dokki');

    for (const id of [paid, cash]) {
      await w.press(id, 'ship');
      expect(await codeOf(edit(id, { city: 'Giza' }))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
      await w.press(id, 'deliver');
      expect(await codeOf(edit(id, { phone: newPhone() }))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
      expect((await w.row(id)).city).toBe('Dokki');
    }
  });

  it.each(['CANCELLED', 'RETURNED'] as ShopOrderStatus[])(
    'not once it is %s',
    async (status) => {
      const id = await w.placed('COD');
      await prisma.shopOrder.update({ where: { id }, data: { status } });
      expect(await codeOf(edit(id, { city: 'Giza' }))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
    },
  );

  it('not an InstaPay order whose time to pay ran out, though nothing marked it yet', async () => {
    const id = await w.placed('INSTAPAY', { minutesAgo: 60 });
    expect(await codeOf(edit(id, { city: 'Giza' }))).toBe('SHOP_ORDER_EXPIRED');
  });

  it('a cash order whose hold lapsed is still waiting for its buyer, so it is corrected like any other', async () => {
    const id = await w.placed('COD', { minutesAgo: 600 });
    await edit(id, { city: 'Giza' });
    expect((await w.row(id)).city).toBe('Giza');
  });

  // ── What it leaves behind ───────────────────────────────────────────

  it('keeps what it replaced for the office, says who did it, and moves nothing', async () => {
    const id = await w.placed('COD', { name: 'Mona Adel' });
    const before = await w.row(id);
    const phone = newPhone();
    const { order, customer: none } = await edit(id, {
      phone,
      line: '9 Street 200',
      notes: 'Ring twice',
    });
    expect(none).toBeNull();
    expect(order).toMatchObject({
      status: 'AWAITING_CONFIRMATION',
      version: before.version + 1,
      buyerPhone: phone,
      addressLine: '9 Street 200',
      addressNotes: 'Ring twice',
      totalEgp: '175.00',
    });
    expect(order.history.at(-1)).toMatchObject({
      status: 'AWAITING_CONFIRMATION',
      note: null,
      changedFrom: {
        phone: before.buyerPhone,
        line: '12 Abbas El Akkad',
        notes: null,
      },
    });
    expect(order.history.at(-1)!.by).toContain('@example.com');
    // The clock it had to be paid or confirmed by did not start again.
    expect((await w.row(id)).holdExpiresAt).toEqual(before.holdExpiresAt);
    expect(w.logged).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SHOP_DETAILS_CHANGED',
        beforeJson: {
          phone: before.buyerPhone,
          address: '12 Abbas El Akkad',
          notes: null,
        },
        afterJson: {
          number: before.number,
          phone,
          address: '9 Street 200',
          notes: 'Ring twice',
        },
      }),
    );
  });

  it('tells the buyer none of it: no message, no step on their page, no old number or street', async () => {
    const id = await w.placed('COD', { email: 'rider@example.com' });
    const old = await w.row(id);
    await edit(id, { phone: newPhone(), line: '9 Street 200' });
    expect(w.send).not.toHaveBeenCalled();
    const page = await w.buyerSees(id);
    expect(page.timeline).toHaveLength(1);
    expect(JSON.stringify(page)).not.toContain(old.buyerPhone);
    expect(JSON.stringify(page)).not.toContain('Akkad');
    expect(page).not.toHaveProperty('history');
  });

  it('drops the pin with another city or street, and keeps it for a name, a phone or a note', async () => {
    const pin = async (change: Record<string, unknown>) => {
      const id = await w.placed('COD');
      return (await edit(id, change)).order.deliveryPin;
    };
    const kept = { lat: 30.05, lng: 31.33 };
    expect(await pin({ city: 'Maadi' })).toBeNull();
    expect(await pin({ line: '9 Street 200' })).toBeNull();
    expect(await pin({ name: 'Mona Adel' })).toEqual(kept);
    expect(await pin({ phone: newPhone() })).toEqual(kept);
    expect(await pin({ notes: 'Ring twice' })).toEqual(kept);
  });

  it('saved with nothing changed writes nothing', async () => {
    const id = await w.placed('COD');
    const before = await w.row(id);
    // The same number, typed with its country code.
    await edit(id, { phone: `+20 ${before.buyerPhone.slice(1)}`, notes: '  ' });
    const after = await w.row(id);
    expect(after.version).toBe(before.version);
    expect(after.events).toHaveLength(1);
    expect(w.logged).not.toHaveBeenCalled();
  });

  it('is not a sale made today: an order paid yesterday and corrected today stays yesterday’s', async () => {
    const id = await w.orderAt('INSTAPAY', 'READY', {
      lines: [{ qty: 1, price: 777 }],
    });
    await prisma.shopOrderEvent.updateMany({
      where: { shopOrderId: id },
      data: { at: new Date(Date.now() - 2 * DAY) },
    });
    const before = await w.office.todaySummary();
    await edit(id, { city: 'Maadi' });
    expect(await w.office.todaySummary()).toEqual(before);
  });

  // ── What it refuses ─────────────────────────────────────────────────

  it.each([
    ['a landline', { phone: '0223456789' }, 'PHONE_INVALID'],
    ['ten digits', { phone: '0101234567' }, 'PHONE_INVALID'],
    ['Arabic digits', { phone: '٠١٠١٢٣٤٥٦٧٨' }, 'PHONE_INVALID'],
    ['no phone', { phone: '' }, 'PHONE_INVALID'],
    ['a name of one letter', { name: ' M ' }, 'VALIDATION_FAILED'],
    ['no city', { city: '' }, 'VALIDATION_FAILED'],
    ['a street too short', { line: 'St 9' }, 'VALIDATION_FAILED'],
    ['a street too long', { line: 'x'.repeat(241) }, 'VALIDATION_FAILED'],
    ['notes too long', { notes: 'x'.repeat(301) }, 'VALIDATION_FAILED'],
    ['a detail left out', { city: undefined }, 'VALIDATION_FAILED'],
    ['no version', { version: undefined }, 'VALIDATION_FAILED'],
  ])('refuses %s, and writes nothing', async (_, change, code) => {
    const id = await w.placed('COD');
    const before = await w.row(id);
    expect(await codeOf(edit(id, change))).toBe(code);
    expect(await w.row(id)).toEqual(before);
  });

  it('never moves the governorate or the amount, whatever is sent with it', async () => {
    const id = await w.placed('COD');
    await edit(id, {
      city: 'Aswan',
      governorate: 'ASN',
      deliveryFee: 0,
      total: 1,
      status: 'PAID',
    });
    expect(await w.row(id)).toMatchObject({
      city: 'Aswan',
      governorate: 'CAI',
      status: 'AWAITING_CONFIRMATION',
    });
    expect(Number((await w.row(id)).total)).toBe(175);
  });

  it('an order that does not exist, and an id that is none', async () => {
    const body = {
      version: 1,
      name: 'Mona',
      phone: newPhone(),
      city: 'Maadi',
      line: '9 Street 200',
    };
    for (const id of ['9b2f7f0e-0000-4000-8000-000000000000', 'nope']) {
      expect(await codeOf(w.details.edit(id, body, w.ids.partner, ''))).toBe(
        'NOT_FOUND',
      );
    }
  });

  it('two partners at once: one is saved, the other is told', async () => {
    const id = await w.placed('COD');
    const codes = await Promise.all([
      codeOf(edit(id, { line: '1 First Street' })),
      codeOf(edit(id, { line: '2 Second Street' })),
    ]);
    expect(codes.filter(Boolean)).toEqual(['STALE_VERSION']);
    expect((await w.row(id)).events).toHaveLength(2);
  });

  // ── Who may open it ─────────────────────────────────────────────────

  it('the number before opens nothing any more: not the page, not the picture of a transfer', async () => {
    const id = await w.placed('INSTAPAY');
    const { number, buyerPhone: old } = await w.row(id);
    const phone = newPhone();
    await edit(id, { phone });
    expect(await codeOf(orders.readPublic(number, old, ''))).toBe('NOT_FOUND');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(
      await codeOf(
        orders.addProof(
          number,
          { phone: old },
          { buffer: png, size: png.length },
          '',
        ),
      ),
    ).toBe('NOT_FOUND');
    expect((await orders.readPublic(number, phone, '')).number).toBe(number);
  });

  it('a link sent to the number before stops working at once, and the partner is asked to send it again', async () => {
    const id = await w.placed('COD');
    const number = await numberOf(id);
    const key = await keyOf(id);
    await confirm.asked(id, w.ids.partner, '');
    const phone = newPhone();
    const { order } = await edit(id, { phone });

    expect([order.confirmAskedAt, order.confirmAskedBy]).toEqual([null, null]);
    for (const go of [
      () => confirm.open(number, { key }, ''),
      () => confirm.answer(number, { key, answer: 'CONFIRM' }, ''),
      () => confirm.answer(number, { key, answer: 'CANCEL' }, ''),
    ]) {
      expect(await codeOf(go())).toBe('NOT_FOUND');
    }
    expect((await w.row(id)).status).toBe('AWAITING_CONFIRMATION');

    // The new one goes to the new number, and is the one that confirms.
    const wa = new URL(order.confirmAsk!.url);
    expect(wa.searchParams.get('phone')).toBe(`20${phone.slice(1)}`);
    const next = await keyOf(id);
    expect(next).not.toBe(key);
    await confirm.answer(number, { key: next, answer: 'CONFIRM' }, '');
    expect((await w.row(id)).status).toBe('CONFIRMED');
  });

  it('put back to the first number, the first link stays dead: it may have been passed on', async () => {
    const id = await w.placed('COD');
    const key = await keyOf(id);
    const old = (await w.row(id)).buyerPhone;
    await edit(id, { phone: newPhone() });
    await edit(id, { phone: old });
    expect(await keyOf(id)).not.toBe(key);
    expect(await codeOf(confirm.open(await numberOf(id), { key }, ''))).toBe(
      'NOT_FOUND',
    );
  });

  it('every other link already sent still works: the key is the one it had before phones could change', async () => {
    const id = await w.placed('COD');
    const before = createHmac('sha256', w.env.SHOP_TICKET_SECRET!)
      .update(`cod-confirm|${id}`)
      .digest('base64url')
      .replace(/[-_]/g, '')
      .slice(0, 16);
    expect(await keyOf(id)).toBe(before);
    await confirm.asked(id, w.ids.partner, '');
    // Nor does correcting anything but the phone touch it, or what was asked.
    const { order } = await edit(id, { city: 'Maadi', name: 'Mona Adel' });
    expect(order.confirmAskedAt).not.toBeNull();
    const seen = await confirm.open(order.number, { key: before }, '');
    expect(seen.order.city).toBe('Maadi');
  });

  it('the buyer answers while a partner corrects the address: the answer counts', async () => {
    for (const answer of ['CONFIRM', 'CANCEL'] as const) {
      const id = await w.placed('COD');
      const number = await numberOf(id);
      const key = await keyOf(id);
      // The partner's version was read first; the order moves between the buyer's page and their press.
      const load = jest.spyOn(orders, 'load');
      load.mockImplementationOnce(async (of) => {
        const read = await orders.load(of);
        await edit(id, { city: 'Maadi' });
        return read;
      });
      const view = await confirm.answer(number, { key, answer }, '');
      load.mockRestore();
      expect(view.missed).toBeNull();
      expect(await w.row(id)).toMatchObject({
        city: 'Maadi',
        status: answer === 'CONFIRM' ? 'CONFIRMED' : 'CANCELLED',
      });
    }
  });

  it('the old number answers while its phone is being corrected: refused, and never shown where the new one lives', async () => {
    const id = await w.placed('COD');
    const number = await numberOf(id);
    const key = await keyOf(id);
    const load = jest.spyOn(orders, 'load');
    load.mockImplementationOnce(async (of) => {
      const read = await orders.load(of);
      await edit(id, { phone: newPhone(), line: '9 Secret Street' });
      return read;
    });
    const said = await codeOf(
      confirm.answer(number, { key, answer: 'CONFIRM' }, ''),
    );
    load.mockRestore();
    expect(said).toBe('NOT_FOUND');
    expect((await w.row(id)).status).toBe('AWAITING_CONFIRMATION');
  });

  // ── The customer its sale is on ─────────────────────────────────────

  it('corrected before it is a sale, the sale is made for the new number and nobody is made for the old', async () => {
    const id = await w.placed('COD', { name: 'Mona' });
    const old = (await w.row(id)).buyerPhone;
    const phone = newPhone();
    await edit(id, { phone, name: 'Mona Adel' });
    await w.press(id, 'confirm');
    expect(await customer((await w.saleOf(id)).customerId)).toMatchObject({
      phone,
      displayName: 'Mona Adel',
    });
    expect(await prisma.customer.count({ where: { phone: old } })).toBe(0);
  });

  it('a customer who is only this order is corrected with it, and the sale stays theirs', async () => {
    for (const method of ['COD', 'INSTAPAY'] as const) {
      const id = await w.orderAt(method, 'READY', { name: 'Mona' });
      const { customerId } = await w.saleOf(id);
      const phone = newPhone();
      const done = await edit(id, { phone, name: 'Mona Adel' });
      expect(done.customer).toEqual({
        outcome: 'CORRECTED',
        id: customerId,
        name: 'Mona Adel',
        phone,
      });
      expect(await customer(customerId)).toMatchObject({
        phone,
        displayName: 'Mona Adel',
      });
      expect((await w.saleOf(id)).customerId).toBe(customerId);
    }
  });

  it('only what changed: a name the office gave the customer survives a corrected phone', async () => {
    const id = await w.orderAt('COD', 'READY', { name: 'Mona' });
    const { customerId } = await w.saleOf(id);
    await prisma.customer.update({
      where: { id: customerId },
      data: { displayName: 'Mona (Nasr City)' },
    });
    const phone = newPhone();
    await edit(id, { phone });
    expect(await customer(customerId)).toMatchObject({
      displayName: 'Mona (Nasr City)',
      phone,
    });
    // An address is nobody's name or number.
    expect((await edit(id, { city: 'Maadi' })).customer).toBeNull();
    // Already corrected by hand on the Customers page: nothing to say.
    await prisma.customer.update({
      where: { id: customerId },
      data: { displayName: 'Mona Adel' },
    });
    expect((await edit(id, { name: 'Mona Adel' })).customer).toBeNull();
  });

  it('a customer with another order keeps their number, and the partner is told', async () => {
    const old = newPhone();
    const first = await w.orderAt('COD', 'READY', { phone: old, name: 'Mona' });
    const id = await w.orderAt('COD', 'READY', { phone: old, name: 'Mona' });
    const { customerId } = await w.saleOf(id);
    const done = await edit(id, { phone: newPhone(), name: 'Karim' });
    expect(done.customer).toEqual({
      outcome: 'HAS_MORE',
      id: customerId,
      name: 'Mona',
      phone: old,
    });
    expect(await customer(customerId)).toMatchObject({
      phone: old,
      displayName: 'Mona',
    });
    expect((await w.saleOf(id)).customerId).toBe(customerId);
    expect((await w.saleOf(first)).customerId).toBe(customerId);
  });

  it('so does one with money of theirs that is not for this order', async () => {
    const id = await w.orderAt('COD', 'READY');
    const { customerId } = await w.saleOf(id);
    await prisma.payment.create({
      data: {
        customerId,
        amount: 50,
        currency: 'EGP',
        receivedOn: new Date('2026-12-01'),
      },
    });
    expect((await edit(id, { phone: newPhone() })).customer?.outcome).toBe(
      'HAS_MORE',
    );
  });

  it('a number another customer has is never given to two, and never merged', async () => {
    const theirs = await w.orderAt('COD', 'READY', { name: 'Karim' });
    const taken = (await w.row(theirs)).buyerPhone;
    const id = await w.orderAt('COD', 'READY', { name: 'Mona' });
    const old = (await w.row(id)).buyerPhone;
    const { customerId } = await w.saleOf(id);
    const done = await edit(id, { phone: taken });
    expect(done.customer).toMatchObject({
      outcome: 'NUMBER_TAKEN',
      name: 'Mona',
      phone: old,
    });
    // The order itself is corrected all the same: that is who the courier calls.
    expect(done.order.buyerPhone).toBe(taken);
    expect((await w.saleOf(id)).customerId).toBe(customerId);
    expect(await prisma.customer.count({ where: { phone: taken } })).toBe(1);
  });

  it('another order of the old number confirmed at the same moment never lands on a customer with the new one', async () => {
    for (let round = 0; round < 6; round++) {
      const old = newPhone();
      const phone = newPhone();
      const id = await w.orderAt('COD', 'READY', { phone: old });
      const second = await w.placed('COD', { phone: old });
      await Promise.all([edit(id, { phone }), w.press(second, 'confirm')]);
      const theirs = await customer((await w.saleOf(second)).customerId);
      expect(theirs.phone).toBe(old);
    }
  });
});
