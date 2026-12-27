/* eslint-disable @typescript-eslint/no-explicit-any -- API responses are parsed JSON; each assertion names the field it checks */
/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Things the business does not allow
 * ═══════════════════════════════════════════════════════════════════════
 *  Every other suite here checks that a feature works. None of them tried to
 *  put the system into a state that makes no sense, which is why a shop could
 *  pay 500 against a 300 balance, money could be received a month from now,
 *  and a discount larger than the line produced an order totalling -9,899.
 *
 *  These tests are the opposite shape: each one asks for something the
 *  business would never accept and fails if it is allowed. They are cheap,
 *  they need no UI, and they are the tests that should have existed first.
 *
 *  Add to this file whenever a rule is agreed — the rule and its guard belong
 *  together, and a rule with no test here is a rule the code may already be
 *  breaking.
 */
import { test, expect, APIRequestContext } from '@playwright/test';
import { alreadyWalked, anInvestorUser, apiCtx, giveStock, stockedProduct, owedOrder, outstandingOf, refusedCallers, investorSession } from './support/fixtures';
import { psqlQuery, psqlStdin } from './support/database';
import { leftoverWorld } from './support/leftovers';
import { approved, cents, recordCost, runningCosts, settlement, settlementRows, soldOutCycle, usersByEmail, waitingFor, ownRunningCosts } from './support/running-costs';
import { API } from './support/env';

// Running costs a test here records are undone after it, so they do not come out of payouts later specs make (§8, 2026-12-22).
ownRunningCosts(test);

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

const dayFromNow = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

async function ctx(request: APIRequestContext) {
  const auth = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  const headers = { Authorization: `Bearer ${(await auth.json()).data.accessToken}` };
  const stamp = Date.now() + Math.floor(Math.random() * 1000);

  const mk = async (path: string, data: any) => {
    // A step the shipment already walked the cycle through (L3) is skipped.
    const walked = await alreadyWalked(request, headers, path, data);
    if (walked) return walked;
    const res = await request.post(`${API}/${path}`, { headers, data });
    expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  };

  const customer = await mk('customers', { displayName: `Inv ${stamp}`, type: 'B2B' });
  const product = await mk('products', { name: `Inv Part ${stamp}`, minStock: 0 });
  const supplier = await mk('suppliers', { name: `Inv Sup ${stamp}`, country: 'AE' });

  /**
   * Put real stock behind the product.
   *
   * An order cannot be confirmed without it, and an unconfirmed order owes
   * nothing — so without this the payment rules could not be exercised at all.
   * It is the whole import pipeline because that is genuinely the only way
   * stock comes into existence here.
   */
  const stockUp = async (qty = 100) => {
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1,
      orderedOn: dayFromNow(-30),
      items: [{ productId: product.id, orderedQty: qty, unitPrice: 10 }],
    });
    await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      provider: 'Inv Freight', costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
      // A cycle cannot pass a stage its shipment has not reached, so these
      // dates are what make the stock exist at all.
      departedOn: dayFromNow(-20), arrivedOn: dayFromNow(-5),
    });
    for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
      await mk(`cycles/${cycle.id}/transition`, { status });
    }
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const poItem = (full.data ?? full).purchaseOrders[0].items[0];
    await mk('receipts/verify', {
      cycleId: cycle.id,
      items: [{ purchaseOrderItemId: poItem.id, productId: product.id, receivedQty: qty }],
    });
  };

  /** An order for this customer, confirmed so its balance is genuinely owed. */
  const owe = async (amount: number) => {
    const order = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 1, unitPrice: amount, discount: 0 }],
    });
    await mk(`sales/orders/${order.id}/confirm`, { version: order.version });
    return order;
  };

  return { headers, mk, customer, product, supplier, request, stockUp, owe };
}

/** Post and return { status, message } without failing the test. */
async function attempt(request: APIRequestContext, headers: any, path: string, data: any) {
  const res = await request.post(`${API}/${path}`, { headers, data });
  let message = '';
  try {
    const body = await res.json();
    message = body?.error?.message ?? body?.message ?? '';
  } catch { /* non-JSON body */ }
  return { status: res.status(), message };
}

test.describe('Money cannot be dated forward', () => {
  test('TC-INV-01: a payment cannot be received in the future', async ({ request }) => {
    const { headers, customer } = await ctx(request);
    const r = await attempt(request, headers, 'payments', {
      customerId: customer.id, amount: 10, currency: 'EGP', method: 'CASH',
      receivedOn: dayFromNow(30),
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/future/i);
  });

  test('TC-INV-02: a purchase order cannot be placed in the future', async ({ request }) => {
    const { headers, mk, supplier, product } = await ctx(request);
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'AED' });
    const r = await attempt(request, headers, `cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'AED', fxRateToEgp: 13.85,
      orderedOn: dayFromNow(30),
      items: [{ productId: product.id, orderedQty: 1, unitPrice: 1 }],
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/future/i);
  });

  test('TC-INV-03: today is still allowed', async ({ request }) => {
    // The guard must not be off by a day. Comparing instants rather than
    // calendar days would reject today for anyone east of Greenwich.
    const { headers, customer, stockUp, owe } = await ctx(request);
    await stockUp();
    const order = await owe(100);

    const r = await attempt(request, headers, 'payments', {
      customerId: customer.id, amount: 100, currency: 'EGP', method: 'CASH',
      receivedOn: dayFromNow(0),
    });
    expect(r.status, r.message).toBeLessThan(400);
  });
});

test.describe('A shop cannot pay more than it owes', () => {
  test('TC-INV-04: paying 500 against a 300 balance is refused', async ({ request }) => {
    const { headers, customer, stockUp, owe } = await ctx(request);
    await stockUp();
    const order = await owe(300);

    const r = await attempt(request, headers, 'payments', {
      customerId: customer.id, amount: 500, currency: 'EGP', method: 'CASH',
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/owes|nothing to pay/i);
  });

  test('TC-INV-05: paying exactly what is owed is allowed', async ({ request }) => {
    const { headers, customer, stockUp, owe } = await ctx(request);
    await stockUp();
    const order = await owe(300);

    const r = await attempt(request, headers, 'payments', {
      customerId: customer.id, amount: 300, currency: 'EGP', method: 'CASH',
    });
    expect(r.status, r.message).toBeLessThan(400);
  });

  test('TC-INV-06: a payment cannot be allocated beyond an order\'s balance', async ({ request }) => {
    const { headers, mk, customer, stockUp, owe } = await ctx(request);
    await stockUp();
    const order = await owe(300);
    const payment = await mk('payments', {
      customerId: customer.id, amount: 300, currency: 'EGP', method: 'CASH',
    });

    const r = await attempt(request, headers, `payments/${payment.id}/allocations`, {
      saleOrderId: order.id, amount: 500,
    });
    expect(r.status, r.message).toBe(400);
  });
});

test.describe('An order cannot be worth less than nothing', () => {
  test('TC-INV-07: a discount larger than the line is refused', async ({ request }) => {
    // Real stock, so the order is refused for its discount rather than for
    // having nothing to sell — otherwise this passes on the wrong rule.
    const { headers, customer, product, stockUp } = await ctx(request);
    await stockUp(10);
    const r = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 1, unitPrice: 100, discount: 9999 }],
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/discount/i);
  });

  test('TC-INV-08: negative quantities and prices are refused', async ({ request }) => {
    const { headers, customer, product, stockUp } = await ctx(request);
    await stockUp(10);

    const qty = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: -5, unitPrice: 100, discount: 0 }],
    });
    expect(qty.status, qty.message).toBe(400);

    const price = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 1, unitPrice: -100, discount: 0 }],
    });
    expect(price.status, price.message).toBe(400);
  });
});

test.describe('Records must point at things that exist', () => {
  test('TC-INV-09: a payment for an unknown customer says so, rather than failing at 500', async ({
    request,
  }) => {
    const { headers } = await ctx(request);
    const r = await attempt(request, headers, 'payments', {
      customerId: '00000000-0000-4000-8000-000000000999',
      amount: 10, currency: 'EGP', method: 'CASH',
    });
    // A 500 here is its own bug: the foreign key failed deep in the driver and
    // surfaced as "An unexpected error occurred", which tells nobody anything.
    expect(r.status, r.message).toBe(404);
    expect(r.message).toMatch(/customer/i);
  });
});

test.describe('Revenue is counted once, when the money arrives', () => {
  test('TC-INV-10: confirming a sale raises no revenue; being paid does', async ({ request }) => {
    // DECIDED 2026-08-22. Revenue was booked twice — on confirm and again on
    // each payment — so 31,200 of orders produced 72,710 of ledger revenue.
    // The sale is not the money; the shop takes the goods and pays later.
    const { headers, mk, customer, stockUp, owe, request: req } = await ctx(request);
    await stockUp();

    // Only the rows this test adds: the list is the newest 200, so in a full run an old row leaves it as a new one
    // arrives, and a total of the whole list came out 50 short (CI, 2026-12-27).
    const revenueRows = async (): Promise<any[]> => {
      const res = await req.get(`${API}/ledger?limit=200`, { headers });
      return ((await res.json()).data ?? []).filter((r: any) => r.category === 'revenue');
    };
    const known = new Set((await revenueRows()).map((r) => r.id));
    const added = async () => (await revenueRows()).filter((r) => !known.has(r.id)).map((r) => Number(r.amount));

    await owe(300);

    // Sold, not collected: the ledger has not moved.
    expect(await added()).toEqual([]);

    await mk('payments', {
      customerId: customer.id, amount: 300, currency: 'EGP', method: 'CASH',
    });

    // Collected: counted once, for what actually arrived.
    expect(await added()).toEqual([300]);
  });

  test('TC-INV-11: the dashboard separates what was sold from what was collected', async ({
    request,
  }) => {
    // The gap between them is the money still to come, which is the figure the
    // owner asked to be able to see.
    const { headers, mk, customer, stockUp, owe, request: req } = await ctx(request);
    await stockUp();
    const order = await owe(1000);

    const dash = async () => {
      const res = await req.get(`${API}/analytics/dashboard`, { headers });
      return (await res.json()).data;
    };

    const sold = await dash();
    expect(Number(sold.receivables)).toBeGreaterThanOrEqual(1000);

    const payment = await mk('payments', {
      customerId: customer.id, amount: 400, currency: 'EGP', method: 'CASH',
    });

    // Recording the money and putting it against the debt are two steps at
    // this level — receivables move on the second, not the first. The customer
    // page does both in one action, which is why it exists.
    const banked = await dash();
    expect(Number(banked.collected) - Number(sold.collected)).toBe(400);
    expect(Number(banked.receivables)).toBe(Number(sold.receivables));

    await mk(`payments/${payment.id}/allocations`, {
      saleOrderId: order.id, amount: 400,
    });

    const applied = await dash();
    expect(Number(sold.receivables) - Number(applied.receivables)).toBe(400);
  });
});

test.describe('You cannot sell what you do not have', () => {
  test('TC-INV-12: an order for more than is in stock is refused', async ({ request }) => {
    // Only confirming checked this. An order for 600 against 60 in stock was
    // built, priced at 720,000 and saved, and objected to nowhere.
    const { headers, customer, product, stockUp } = await ctx(request);
    await stockUp(60);

    const r = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 600, unitPrice: 1200, discount: 0 }],
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/in stock/i);
  });

  test('TC-INV-13: two lines of the same product are counted together', async ({ request }) => {
    // 40 and 40 against 60 is 80. Checked line by line, each looks fine — which
    // is exactly how a per-item guard lets an over-sale through.
    const { headers, customer, product, stockUp } = await ctx(request);
    await stockUp(60);

    const r = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [
        { productId: product.id, quantity: 40, unitPrice: 1200, discount: 0 },
        { productId: product.id, quantity: 40, unitPrice: 1200, discount: 0 },
      ],
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/80/);
  });

  test('TC-INV-14: selling exactly what is there is allowed', async ({ request }) => {
    // The guard must stop at the boundary, not before it — refusing the last
    // 60 units of 60 would make stock unsellable.
    const { headers, customer, product, stockUp } = await ctx(request);
    await stockUp(60);

    const r = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 60, unitPrice: 1200, discount: 0 }],
    });
    expect(r.status, r.message).toBeLessThan(400);
  });

  test('TC-INV-15: stock already sold is no longer available to sell again', async ({
    request,
  }) => {
    // The second order must see what the first one took. Availability read from
    // received rather than saleable quantity would let the same units go twice.
    const { headers, mk, customer, product, stockUp } = await ctx(request);
    await stockUp(60);

    const first = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 50, unitPrice: 1200, discount: 0 }],
    });
    await mk(`sales/orders/${first.id}/confirm`, { version: first.version });

    const r = await attempt(request, headers, 'sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 20, unitPrice: 1200, discount: 0 }],
    });
    expect(r.status, r.message).toBe(400);
    expect(r.message).toMatch(/10\.000/);
  });
});

test.describe('Goods cannot be counted twice on the way (§1, §3 — 2026-10-10)', () => {
  /** A cycle with 10 ordered and its one leg departed, nothing arrived. */
  async function shipped(request: APIRequestContext) {
    const { headers, mk, product, supplier } = await ctx(request);
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1,
      orderedOn: dayFromNow(-25),
      items: [{ productId: product.id, orderedQty: 10, unitPrice: 10 }],
    });
    const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
      departedOn: dayFromNow(-20),
    });
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const item = (full.data ?? full).purchaseOrders[0].items[0];
    return { headers, mk, cycle, leg, item, product };
  }

  test('TC-INV-16: a leg cannot deliver more than entered it (delivered ≤ entered)', async ({ request }) => {
    const { headers, leg, item } = await shipped(request);
    const one = await attempt(request, headers, `shipping/legs/${leg.id}/deliveries`, {
      arrivedOn: dayFromNow(-5), lines: [{ purchaseOrderItemId: item.id, qty: 10 }],
    });
    expect(one.status, one.message).toBeLessThan(300);
    // Ten entered, ten came. An eleventh is a unit counted twice.
    const again = await attempt(request, headers, `shipping/legs/${leg.id}/deliveries`, {
      arrivedOn: dayFromNow(-4), lines: [{ purchaseOrderItemId: item.id, qty: 1 }],
    });
    expect(again.status, again.message).toBe(400);
  });

  test('TC-INV-17: received + lost can never pass what was ordered', async ({ request }) => {
    // Everything ordered was delivered and received into stock: nothing is
    // left that could be lost. Marking one lost would put 11 of 10 somewhere —
    // in stock and lost at once.
    const { headers, mk, cycle, leg, item, product } = await shipped(request);
    await mk(`shipping/legs/${leg.id}/deliveries`, {
      arrivedOn: dayFromNow(-5), lines: [{ purchaseOrderItemId: item.id, qty: 10 }],
    });
    for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
      await mk(`cycles/${cycle.id}/transition`, { status });
    }
    await mk('receipts/verify', {
      cycleId: cycle.id,
      items: [{ purchaseOrderItemId: item.id, productId: product.id, receivedQty: 10 }],
    });
    const lost = await attempt(request, headers, `shipping/legs/${leg.id}/losses`, {
      lines: [{ purchaseOrderItemId: item.id, qty: 1 }],
    });
    expect(lost.status, lost.message).toBe(400);
  });
});

test.describe('A line costs what it cost, once; a cycle settles only when accounted (§2, §8 — 2026-10-10)', () => {
  /**
   * 3 spark plugs that cost nothing, shipped for 100: 33.3333 a unit, so three
   * events at 33.33 would leave the line a piastre short. One leg departed.
   */
  async function threeForAHundred(request: APIRequestContext) {
    const { headers, mk, product, supplier } = await ctx(request);
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1,
      orderedOn: dayFromNow(-25),
      items: [{ productId: product.id, orderedQty: 3, unitPrice: 0 }],
    });
    const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      costBasis: 'FLAT', amount: 100, currency: 'EGP', fxRateToEgp: 1,
      departedOn: dayFromNow(-20),
    });
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const item = (full.data ?? full).purchaseOrders[0].items[0];
    return { headers, mk, cycle, leg, item };
  }

  /** A delivery of `qty`, and the cycle walked to Arrived Egypt behind it. */
  async function arrived(mk: any, cycle: any, leg: any, item: any, qty: number) {
    const delivery = await mk(`shipping/legs/${leg.id}/deliveries`, {
      arrivedOn: dayFromNow(-5), lines: [{ purchaseOrderItemId: item.id, qty }],
    });
    for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT']) {
      await mk(`cycles/${cycle.id}/transition`, { status });
    }
    return delivery;
  }

  test('TC-INV-18: batches + losses re-sum to the line’s landed total', async ({ request }) => {
    const { headers, mk, cycle, leg, item } = await threeForAHundred(request);
    const delivery = await arrived(mk, cycle, leg, item, 2);
    for (let i = 0; i < 2; i++) {
      await mk('receipts/verify', {
        cycleId: cycle.id, deliveryId: delivery.id,
        items: [{ deliveryLineId: delivery.lines[0].id, receivedQty: 1 }],
      });
    }
    await mk(`shipping/legs/${leg.id}/losses`, {
      lines: [{ purchaseOrderItemId: item.id, qty: 1 }],
    });

    // What each receipt cost is its ledger row; what the loss cost is its own.
    const ledger = await (await request.get(`${API}/ledger?cycleId=${cycle.id}&limit=20`, { headers })).json();
    const rows: any[] = ledger.data?.items ?? ledger.data ?? [];
    const received = rows
      .filter((t) => t.category === 'purchase' && t.relatedId === item.id)
      .reduce((s, t) => s + Math.round(Number(t.amount) * 100), 0);
    const shipment = (await (await request.get(`${API}/cycles/${cycle.id}/shipment`, { headers })).json()).data;
    const lost = shipment.legs
      .flatMap((l: any) => l.losses)
      .reduce((s: number, x: any) => s + Math.round(Number(x.costEgp) * 100), 0);
    const landed = await (await request.get(`${API}/costing/cycles/${cycle.id}/landed-cost`, { headers })).json();
    const total = Math.round(Number((landed.data ?? landed).items[0].totalLandedCostEgp) * 100);

    expect(total).toBe(10000);
    expect(received + lost, 'batches + losses must re-sum to the line total').toBe(total);
  });

  test('TC-INV-19: no settlement with goods on the way', async ({ request }) => {
    const { headers, mk, cycle, leg, item } = await threeForAHundred(request);
    const delivery = await arrived(mk, cycle, leg, item, 2);
    await mk('receipts/verify', {
      cycleId: cycle.id, deliveryId: delivery.id,
      items: [{ deliveryLineId: delivery.lines[0].id, receivedQty: 2 }],
    });

    // One unit still on the way: neither route into settlement is open.
    const moved = await attempt(request, headers, `cycles/${cycle.id}/transition`, { status: 'SETTLEMENT' });
    expect(moved.status, moved.message).toBe(400);
    const calc = await request.post(`${API}/settlements/calculate/${cycle.id}`, { headers });
    if (calc.ok()) {
      const settlement = (await calc.json()).data;
      const approved = await attempt(request, headers, `settlements/${settlement.id}/approve`, {});
      expect(approved.status, approved.message).toBe(400);
    }
    const now = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    expect((now.data ?? now).status).toBe('SELLING');
  });
});

test.describe('Compensation recovers a loss, never more (§6 — 2026-10-10)', () => {
  test('TC-INV-20: refunds on a loss never exceed its cost', async ({ request }) => {
    // 10 at 100 and a 400 leg: 140 a unit landed. 5 lost on the way = 700.
    const { headers, mk, product, supplier } = await ctx(request);
    const provider = await mk('providers', { name: `Inv Freight ${Date.now()}` });
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1,
      orderedOn: dayFromNow(-25),
      items: [{ productId: product.id, orderedQty: 10, unitPrice: 100 }],
    });
    const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', providerId: provider.id,
      costBasis: 'FLAT', amount: 400, currency: 'EGP', fxRateToEgp: 1,
      departedOn: dayFromNow(-20),
    });
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const item = (full.data ?? full).purchaseOrders[0].items[0];
    const [loss] = await mk(`shipping/legs/${leg.id}/losses`, {
      lines: [{ purchaseOrderItemId: item.id, qty: 5 }],
    });
    expect(Number(loss.costEgp)).toBe(700);

    const body = (amount: number, extra: object = {}) => ({
      amount, currency: 'EGP', fxRateToEgp: 1, recordedOn: dayFromNow(0),
      payer: { type: 'SHIPPING_PROVIDER', id: provider.id }, ...extra,
    });
    // Three at once that only fit two at a time, then one in another
    // currency that would cross the line in EGP but not in its own figure.
    await Promise.all([300, 300, 300].map((a) =>
      attempt(request, headers, `shipping/losses/${loss.id}/refunds`, body(a))));
    const usd = await attempt(request, headers, `shipping/losses/${loss.id}/refunds`,
      body(3, { currency: 'USD', fxRateToEgp: 50 }));
    expect(usd.status, usd.message).toBe(400);

    const shipment = (await (await request.get(`${API}/cycles/${cycle.id}/shipment`, { headers })).json()).data;
    const read = shipment.losses.find((x: any) => x.id === loss.id);
    const refunded = read.refunds.reduce((s: number, r: any) => s + Math.round(Number(r.amountEgp) * 100), 0);
    expect(refunded, 'refunds must stay within the loss cost').toBeLessThanOrEqual(70000);
    expect(refunded).toBe(60000);
    expect(Number(read.unrecoveredEgp)).toBe(100);
  });
});

/** The scheduler's secret on a local API (scripts/dev.sh sets this default). */
const CRON = process.env.CRON_SECRET ?? 'local-cron-secret';

test.describe('An overdue instalment is told once, to every partner (§7 — 2026-10-11)', () => {
  test('TC-INV-21: the daily check run again tells nobody anything twice', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const customer = await mk('customers', { displayName: `Inv Overdue ${Date.now()}`, type: 'B2B' });
    const { product } = await stockedProduct(request, headers, mk, `InvOverdue-${Date.now()}`, 5);
    await owedOrder(mk, customer.id, product.id, 10_000);
    await mk('payment-plans', {
      customerId: customer.id,
      agreedOn: dayFromNow(-20),
      instalments: [{ dueOn: dayFromNow(-10), amount: 3000 }, { dueOn: dayFromNow(-2), amount: 2000 }],
    });

    const run = async () => {
      const res = await request.get(`${API}/jobs/overdue-payments`, { headers: { Authorization: `Bearer ${CRON}` } });
      expect(res.status(), await res.text()).toBe(200);
      return res.json();
    };
    const first = await run();
    const second = await run();
    const third = await run();

    expect(first.notifications, 'the first run tells each partner about each instalment').toBeGreaterThanOrEqual(2);
    expect([second.notifications, third.notifications]).toEqual([0, 0]);

    const notes = (await (await request.get(`${API}/notifications?limit=100`, { headers })).json()).data
      .filter((n: any) => n.eventType === 'PAYMENT_OVERDUE' && n.payloadJson?.customerId === customer.id);
    expect(notes.map((n: any) => n.params.amount).sort()).toEqual(['2,000.00', '3,000.00']);
  });

  test('TC-INV-22b: reading the overdue summary tells nobody', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const count = async () =>
      ((await (await request.get(`${API}/notifications?limit=100`, { headers })).json()).data ?? [])
        .filter((n: any) => n.eventType === 'PAYMENT_OVERDUE').length;
    const before = await count();
    for (let i = 0; i < 3; i++) await request.get(`${API}/payment-plans/overdue`, { headers });
    expect(await count()).toBe(before);
  });

  test('TC-INV-22: an investor is not told about shops’ debts', async ({ request }) => {
    // Customer data is the office's (roles, 2026-10-10): the check names only core partners.
    // An investor no longer signs in at the office (2026-10-19), so the token is investorSession's.
    const { headers } = await investorSession(request, 'inv22');
    await request.get(`${API}/jobs/overdue-payments`, { headers: { Authorization: `Bearer ${CRON}` } });
    const notes = (await (await request.get(`${API}/notifications?limit=100`, { headers })).json()).data ?? [];
    expect(notes.filter((n: any) => n.eventType === 'PAYMENT_OVERDUE')).toEqual([]);
  });
});

test.describe('A sale that takes stock under its minimum says so, once (§3 — 2026-10-11)', () => {
  /** Low-stock alerts naming this product in partner A's bell. */
  async function lowAlerts(request: APIRequestContext, headers: any, productId: string) {
    const notes = (await (await request.get(`${API}/notifications?limit=100`, { headers })).json()).data ?? [];
    return notes.filter(
      (n: any) => n.eventType === 'LOW_STOCK_DETECTED' && n.payloadJson?.products?.some((p: any) => p.productId === productId),
    );
  }
  /** A product with a minimum of 10 and 12 really received — not low yet. */
  async function twelveOverTen(request: APIRequestContext, label: string) {
    const { headers, mk } = await apiCtx(request);
    const product = await mk('products', { name: `${label} ${Date.now()}`, minStock: 10 });
    await giveStock(request, headers, mk, product.id, `${label}-${Date.now()}`, 12);
    return { headers, mk, product };
  }
  const shopSale = (customerId: string, productId: string, quantity: number) => ({
    customerId, channel: 'B2B', currency: 'EGP', confirm: true,
    items: [{ productId, quantity, unitPrice: 100, discount: 0 }],
  });

  test('TC-INV-23: a sale crossing the minimum alerts once; more sales while low stay quiet', async ({ request }) => {
    const { headers, mk, product } = await twelveOverTen(request, 'Inv Low');
    const customer = await mk('customers', { displayName: `Inv Low Shop ${Date.now()}`, type: 'B2B' });
    expect(await lowAlerts(request, headers, product.id), 'receiving 12 over a minimum of 10 is not low').toEqual([]);

    await mk('sales/orders', shopSale(customer.id, product.id, 2)); // 10 left: at the minimum, not low
    expect(await lowAlerts(request, headers, product.id)).toEqual([]);

    await mk('sales/orders', shopSale(customer.id, product.id, 1)); // 9: crossed
    await mk('sales/orders', shopSale(customer.id, product.id, 4)); // 5: still low
    await mk('sales/orders', shopSale(customer.id, product.id, 5)); // 0: still low

    const alerts = await lowAlerts(request, headers, product.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].payloadJson.products.find((p: any) => p.productId === product.id)).toMatchObject({
      currentStock: 9, minStock: 10,
    });
  });

  test('TC-INV-24: a walk-in sale crossing the minimum alerts too; a refused one does not', async ({ request }) => {
    const { headers, mk, product } = await twelveOverTen(request, 'Inv Low Walk-in');
    const walkIn = (quantity: number) => ({
      walkIn: true, currency: 'EGP', items: [{ productId: product.id, quantity, unitPrice: 450, discount: 0 }],
    });

    const tooMany = await attempt(request, headers, 'sales/orders', walkIn(13));
    expect(tooMany.status, tooMany.message).toBe(400);
    expect(await lowAlerts(request, headers, product.id)).toEqual([]);

    await mk('sales/orders', walkIn(4)); // 8: crossed
    expect(await lowAlerts(request, headers, product.id)).toHaveLength(1);
  });

  test('TC-INV-25: back above the minimum and down again is a new alert', async ({ request }) => {
    const { headers, mk, product } = await twelveOverTen(request, 'Inv Low Again');
    const customer = await mk('customers', { displayName: `Inv Again Shop ${Date.now()}`, type: 'B2B' });
    const draft = await mk('sales/orders', { ...shopSale(customer.id, product.id, 5), confirm: false });
    await mk(`sales/orders/${draft.id}/confirm`, { version: draft.version }); // 7: crossed
    await mk(`sales/orders/${draft.id}/cancel`, {}); // 12 again: not low
    await mk('sales/orders', shopSale(customer.id, product.id, 3)); // 9: crossed again

    expect(await lowAlerts(request, headers, product.id)).toHaveLength(2);
  });
});

test.describe('A statement closes at the balance the app shows (§7b — 2026-10-11)', () => {
  /** The closing balance of a statement running to today, and the balance the shop's page and list show. */
  async function both(request: APIRequestContext, headers: any, customerId: string) {
    const st = (await (await request.get(`${API}/customers/${customerId}/statement`, { headers })).json()).data;
    const page = (await (await request.get(`${API}/customers/${customerId}`, { headers })).json()).data;
    return { st, shown: Number(page.outstandingBalance) };
  }

  test('TC-INV-26: sales, payments oldest first, a credit note, a full cash return and a reversal — the statement closes at the balance, row by row', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const stamp = Date.now();
    const { product } = await stockedProduct(request, headers, mk, `Inv Statement ${stamp}`, 40);
    const customer = await mk('customers', { displayName: `Inv Statement Shop ${stamp}`, type: 'B2B' });
    const sell = async (quantity: number, unitPrice: number) =>
      mk('sales/orders', {
        customerId: customer.id, channel: 'B2B', currency: 'EGP', confirm: true,
        items: [{ productId: product.id, quantity, unitPrice, discount: 0 }],
      });

    const a = await sell(1, 3000);
    const b = await sell(2, 2000);
    // Neither of these owes anything, and neither may appear.
    await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 1, unitPrice: 9999, discount: 0 }],
    });
    const cancelled = await sell(1, 7777);
    await mk(`sales/orders/${cancelled.id}/cancel`, {});

    await mk('payments', { customerId: customer.id, amount: 3500, currency: 'EGP', applyOldestFirst: true });
    const bItem = (await (await request.get(`${API}/sales/orders/${b.id}`, { headers })).json()).data.items[0];
    await mk('returns', { saleOrderId: b.id, reason: 'one came back', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: bItem.id, qty: 1 }] });

    const c = await sell(1, 1000);
    const onC = await mk('payments', { customerId: customer.id, amount: 200, currency: 'EGP', orderId: c.id });
    const cItem = (await (await request.get(`${API}/sales/orders/${c.id}`, { headers })).json()).data.items[0];
    await mk('returns', { saleOrderId: c.id, reason: 'all of it back', refundMethod: 'CASH', items: [{ saleItemId: cItem.id, qty: 1 }] });
    await mk(`payments/${onC.id}/reverse`, { reason: 'cheque bounced' });

    const { st, shown } = await both(request, headers, customer.id);
    // a 0, b 4000 - 500 - 2000 = 1500, c owed again after the reversal: 1000.
    expect(shown).toBe(2500);
    expect(Number(st.closingBalance)).toBe(shown);
    expect(Number(st.openingBalance)).toBe(0);
    const refs = st.rows.map((r: any) => r.reference);
    expect(refs).toContain(a.orderNo);
    expect(refs).not.toContain(cancelled.orderNo);
    expect(st.rows.filter((r: any) => r.kind === 'SALE')).toHaveLength(3);
    // Every row's balance is the one before it plus what it did.
    let running = Number(st.openingBalance);
    for (const row of st.rows) {
      running = Math.round((running + Number(row.effect)) * 100) / 100;
      expect(Number(row.balance), `${row.kind} ${row.reference}`).toBe(running);
    }
    expect(running).toBe(shown);
  });

  test('TC-INV-27: every customer in the system — whatever earlier suites left — closes at the balance the list shows', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const list = (await (await request.get(`${API}/customers?verification=ALL&limit=200`, { headers })).json()).data;
    expect(list.length).toBeGreaterThan(0);
    for (const customer of list) {
      const st = (await (await request.get(`${API}/customers/${customer.id}/statement`, { headers })).json()).data;
      expect(Number(st.closingBalance), customer.displayName).toBe(Number(customer.outstandingBalance));
    }
  });

  test('TC-INV-28: a statement is the office\'s — an investor and a shop owner are refused, a stranger id is not found, and a walk-in has none', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const customer = await mk('customers', { displayName: `Inv Statement Fence ${Date.now()}`, type: 'B2B' });
    for (const who of await refusedCallers(request, 'inv-st')) {
      const res = await request.get(`${API}/customers/${customer.id}/statement`, { headers: who.headers });
      expect(res.status(), who.who).toBe(403);
      expect((await res.json()).error.code, who.who).toBe(who.code);
    }
    const missing = await request.get(`${API}/customers/00000000-0000-0000-0000-000000000000/statement`, { headers });
    expect(missing.status()).toBe(404);
    const junk = await request.get(`${API}/customers/not-a-shop/statement`, { headers });
    expect(junk.status()).toBe(404);
    const reversed = await request.get(`${API}/customers/${customer.id}/statement?from=2026-10-02&to=2026-10-01`, { headers });
    expect((await reversed.json()).error.code).toBe('DATE_RANGE_REVERSED');

    // A walk-in sale, so the walk-in record exists; it has no account to state.
    const { product } = await stockedProduct(request, headers, mk, `Inv Statement Walk-in ${Date.now()}`, 2);
    const walkIn = await mk('sales/orders', {
      walkIn: true, currency: 'EGP', items: [{ productId: product.id, quantity: 1, unitPrice: 300, discount: 0 }],
    });
    const none = await request.get(`${API}/customers/${walkIn.customerId}/statement`, { headers });
    expect(none.status()).toBe(400);
    expect((await none.json()).error.code).toBe('WALK_IN_NO_STATEMENT');
  });
});

test.describe('Returning part of an order leaves the rest owed (§5 — found 2026-10-11)', () => {
  test('TC-INV-29: one of two units back on credit note — the order is not RETURNED and the shop still owes the other', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const stamp = Date.now();
    const { product } = await stockedProduct(request, headers, mk, `Inv Half Back ${stamp}`, 10);
    const customer = await mk('customers', { displayName: `Inv Half Back Shop ${stamp}`, type: 'B2B' });
    const order = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP', confirm: true,
      items: [{ productId: product.id, quantity: 2, unitPrice: 1000, discount: 0 }],
    });
    const item = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data.items[0];
    await mk('returns', { saleOrderId: order.id, reason: 'one came back', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 1 }] });

    const after = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data;
    expect(after.status).not.toBe('RETURNED');
    expect(Number(after.outstanding)).toBe(1000);
    const shop = (await (await request.get(`${API}/customers/${customer.id}`, { headers })).json()).data;
    expect(Number(shop.outstandingBalance)).toBe(1000);

    // The second unit back is the whole order: now it is RETURNED, owing nothing.
    await mk('returns', { saleOrderId: order.id, reason: 'and the other', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 1 }] });
    const done = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data;
    expect(done.status).toBe('RETURNED');
    const cleared = (await (await request.get(`${API}/customers/${customer.id}`, { headers })).json()).data;
    expect(Number(cleared.outstandingBalance)).toBe(0);
  });
});

/**
 * Two cycles, both selling, hold one product at different landed costs; one
 * sale takes more than the older batch has left (§3 FIFO, §8 cycle profit —
 * asked by the owner 2026-10-11). Built the way the business builds stock
 * (CLAUDE.md §4): cycle → purchase order → leg → delivery → receipt, for a
 * fresh product, received one after the other on different arrival days.
 */
test.describe('One sale across two cycles: FIFO, each batch at its own cost (§3, §8 — 2026-10-11)', () => {
  const daysAgoIso = (n: number) => dayFromNow(-n);

  /** A UAE-direct cycle of `qty` units of `productId` landing at exactly `unit` EGP, received into stock now. */
  async function cycleReceived(
    request: APIRequestContext,
    headers: any,
    mk: (path: string, data: any) => Promise<any>,
    productId: string,
    unit: number,
    qty: number,
    arrivedDaysAgo: number,
  ) {
    const supplier = await mk('suppliers', { name: `FIFO Sup ${Date.now()}${unit}`, country: 'AE' });
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    // A cycle starts with its partners at zero; one puts the money in, so
    // settlement has a basis to split on (§10 — no basis, no split).
    const seeded = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data.participants;
    const funded = await request.put(`${API}/cycles/participants/${seeded[0].id}`, {
      headers, data: { contributionAmount: unit * qty },
    });
    expect(funded.ok(), await funded.text()).toBeTruthy();
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: daysAgoIso(arrivedDaysAgo + 20),
      items: [{ productId, orderedQty: qty, unitPrice: unit }],
    });
    // Free freight, so a unit lands at exactly what it cost.
    const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
      provider: 'FIFO Freight', costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
      departedOn: daysAgoIso(arrivedDaysAgo + 10),
    });
    const full = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data;
    const item = full.purchaseOrders[0].items[0];
    for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT']) {
      await mk(`cycles/${cycle.id}/transition`, { status });
    }
    const delivery = await mk(`shipping/legs/${leg.id}/deliveries`, {
      arrivedOn: daysAgoIso(arrivedDaysAgo), lines: [{ purchaseOrderItemId: item.id, qty }],
    });
    await mk(`cycles/${cycle.id}/transition`, { status: 'ARRIVED_EGYPT' });
    await mk('receipts/verify', {
      cycleId: cycle.id, deliveryId: delivery.id,
      items: [{ deliveryLineId: delivery.lines[0].id, receivedQty: qty }],
    });
    const after = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data;
    expect(after.status, 'the first receipt puts the cycle on sale').toBe('SELLING');
    return cycle;
  }

  async function batches(request: APIRequestContext, headers: any, productId: string) {
    const body = await (await request.get(`${API}/inventory?productId=${productId}`, { headers })).json();
    const row = (body.data ?? []).find((p: any) => p.productId === productId);
    return new Map<string, any>((row?.batches ?? []).map((b: any) => [b.cycleId, b]));
  }

  async function profitOf(request: APIRequestContext, headers: any, cycleId: string) {
    const all = (await (await request.get(`${API}/analytics/cycle-profitability`, { headers })).json()).data;
    return all.find((c: any) => c.cycleId === cycleId);
  }

  test('TC-INV-30: 3 sold with 2 left in the older batch — 2 at 900 then 1 at 1,100; each cycle counts only its own units; cancel and return give each batch its own back', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const product = await mk('products', { name: `FIFO Helmet ${Date.now()}`, minStock: 0 });
    const older = await cycleReceived(request, headers, mk, product.id, 900, 2, 12);
    const newer = await cycleReceived(request, headers, mk, product.id, 1100, 5, 4);
    const customer = await mk('customers', { displayName: `FIFO Shop ${Date.now()}`, type: 'B2B' });

    const sale = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP', confirm: true,
      items: [{ productId: product.id, quantity: 3, unitPrice: 1500, discount: 0 }],
    });
    const detail = (await (await request.get(`${API}/sales/orders/${sale.id}`, { headers })).json()).data;
    const allocs = detail.items[0].allocations;
    const b = await batches(request, headers, product.id);
    const olderBatch = b.get(older.id);
    const newerBatch = b.get(newer.id);

    // The older-received batch is drawn first and emptied; the rest from the newer.
    expect(allocs).toHaveLength(2);
    const fromOlder = allocs.find((a: any) => a.inventoryBatchId === olderBatch.id);
    const fromNewer = allocs.find((a: any) => a.inventoryBatchId === newerBatch.id);
    expect([Number(fromOlder.qty), Number(fromOlder.unitCostEgp), Number(fromOlder.cogsEgp)]).toEqual([2, 900, 1800]);
    expect([Number(fromNewer.qty), Number(fromNewer.unitCostEgp), Number(fromNewer.cogsEgp)]).toEqual([1, 1100, 1100]);
    expect(Number(olderBatch.remainingQty)).toBe(0);
    expect(Number(newerBatch.remainingQty)).toBe(4);

    // Revenue follows each allocation: 2 × 1,500 to the older cycle, 1 × 1,500 to the newer.
    const pOlder = await profitOf(request, headers, older.id);
    const pNewer = await profitOf(request, headers, newer.id);
    expect([pOlder.totalRevenue, pOlder.totalCost, pOlder.profit, pOlder.unitsSold]).toEqual([3000, 1800, 1200, 2]);
    expect([pNewer.totalRevenue, pNewer.totalCost, pNewer.profit, pNewer.unitsSold]).toEqual([1500, 1100, 400, 1]);
    // The two add up to the sale's own profit: 4,500 − 2,900.
    expect(pOlder.profit + pNewer.profit).toBe(4500 - 2900);

    // Settlement sees the same split.
    const preview = async (cycleId: string) =>
      (await (await request.get(`${API}/settlements/preview/${cycleId}`, { headers })).json()).data;
    const sOlder = await preview(older.id);
    const sNewer = await preview(newer.id);
    expect([Number(sOlder.revenueEgp), Number(sOlder.cogsEgp)]).toEqual([3000, 1800]);
    expect([Number(sNewer.revenueEgp), Number(sNewer.cogsEgp)]).toEqual([1500, 1100]);
    expect(Number(sOlder.grossProfitEgp) + Number(sNewer.grossProfitEgp)).toBeCloseTo(
      3000 - 1800 - Number(sOlder.expensesEgp) + 1500 - 1100 - Number(sNewer.expensesEgp), 2,
    );

    // A third, cheaper batch arriving later re-prices nothing already sold.
    const third = await cycleReceived(request, headers, mk, product.id, 700, 5, 1);
    const again = (await (await request.get(`${API}/sales/orders/${sale.id}`, { headers })).json()).data.items[0].allocations;
    expect(again.map((a: any) => Number(a.cogsEgp)).sort()).toEqual([1100, 1800]);
    expect((await profitOf(request, headers, older.id)).totalCost).toBe(1800);
    expect((await profitOf(request, headers, third.id)).unitsSold).toBe(0);

    // Every unit back, on credit: each batch gets its own back, and nothing moves to the third.
    const line = detail.items[0];
    await mk('returns', { saleOrderId: sale.id, reason: 'all three back', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: line.id, qty: 3 }] });
    let now = await batches(request, headers, product.id);
    expect([now.get(older.id).remainingQty, now.get(newer.id).remainingQty, now.get(third.id).remainingQty].map(Number)).toEqual([2, 5, 5]);

    // The same sale again then cancelled: the older batch first again, and each gets its own back.
    const second = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP', confirm: true,
      items: [{ productId: product.id, quantity: 3, unitPrice: 1500, discount: 0 }],
    });
    now = await batches(request, headers, product.id);
    expect([now.get(older.id).remainingQty, now.get(newer.id).remainingQty, now.get(third.id).remainingQty].map(Number)).toEqual([0, 4, 5]);
    await mk(`sales/orders/${second.id}/cancel`, {});
    now = await batches(request, headers, product.id);
    expect([now.get(older.id).remainingQty, now.get(newer.id).remainingQty, now.get(third.id).remainingQty].map(Number)).toEqual([2, 5, 5]);
  });

  test('TC-INV-48: the below-cost check costs a sale at exactly the COGS confirming records — across batches, over two lines, with a discount (§4, L4)', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const product = await mk('products', { name: `Cost Check ${Date.now()}`, minStock: 0 });
    await cycleReceived(request, headers, mk, product.id, 900, 2, 12);
    await cycleReceived(request, headers, mk, product.id, 1100, 5, 4);
    const customer = await mk('customers', { displayName: `Cost Check Shop ${Date.now()}`, type: 'B2B' });
    const items = [
      { productId: product.id, quantity: 3, unitPrice: 950, discount: 0 },
      { productId: product.id, quantity: 2, unitPrice: 1200, discount: 250 },
    ];

    const check = await request.post(`${API}/sales/price-check`, { headers, data: { currency: 'EGP', items } });
    expect(check.ok(), await check.text()).toBeTruthy();
    const said = (await check.json()).data;
    // 2 × 900 + 1 × 1,100 = 2,900 against 2,850; then 2 × 1,100 = 2,200 against 2,150.
    expect(said.lines.map((l: any) => [l.costEgp, l.lossEgp])).toEqual([['2900.00', '50.00'], ['2200.00', '50.00']]);
    expect(said.totalLossEgp).toBe('100.00');

    // A warning, not a refusal: the same lines confirm.
    const sale = await mk('sales/orders', { customerId: customer.id, channel: 'B2B', currency: 'EGP', confirm: true, items });
    const detail = (await (await request.get(`${API}/sales/orders/${sale.id}`, { headers })).json()).data;
    const cogs = detail.items.map((i: any) =>
      (i.allocations ?? []).reduce((t: number, a: any) => t + Math.round(Number(a.cogsEgp) * 100), 0) / 100,
    );
    expect(cogs).toEqual(said.lines.map((l: any) => Number(l.costEgp)));
  });
});

test.describe('A payment is reversed once (§7 — found 2026-10-11)', () => {
  test('TC-INV-31: reversing the same payment twice — the second is refused, and the order owes what it owed after the first', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const stamp = Date.now();
    const { product } = await stockedProduct(request, headers, mk, `Inv Reverse ${stamp}`, 5);
    const customer = await mk('customers', { displayName: `Inv Reverse Shop ${stamp}`, type: 'B2B' });
    const order = await owedOrder(mk, customer.id, product.id, 1000);
    const payment = await mk('payments', { customerId: customer.id, amount: 400, currency: 'EGP', orderId: order.id });
    expect(await outstandingOf(request, headers, order.id)).toBe(600);

    await mk(`payments/${payment.id}/reverse`, { reason: 'cheque bounced' });
    expect(await outstandingOf(request, headers, order.id)).toBe(1000);

    const again = await request.post(`${API}/payments/${payment.id}/reverse`, { headers, data: { reason: 'clicked twice' } });
    expect(again.status()).toBe(400);
    expect((await again.json()).error?.code).toBe('PAYMENT_ALREADY_REVERSED');
    // Never more than the order is worth.
    expect(await outstandingOf(request, headers, order.id)).toBe(1000);
  });
});

// ─── A purchase paid by a friend (§18 — L1, 2026-10-11) ─────────────────

/**
 * An order of 30,000 AED at 13.00 (390,000 EGP) and 13,000 EGP of freight,
 * every unit received — so the only thing between the cycle and settlement is
 * whatever a friend is still owed. Built the business's way (rule 4).
 */
async function friendCycle(
  request: APIRequestContext,
  label: string,
  opts: { freight?: number; partnersFund?: boolean } = {},
) {
  const freight = opts.freight ?? 13000;
  const { headers, mk } = await apiCtx(request);
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const product = await mk('products', { name: `${label} ${stamp} Part`, minStock: 0 });
  const supplier = await mk('suppliers', { name: `${label} ${stamp} Supplier`, country: 'AE' });
  const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'AED' });
  const po = await mk(`cycles/${cycle.id}/purchases`, {
    supplierId: supplier.id, currency: 'AED', fxRateToEgp: 13, orderedOn: dayFromNow(-30),
    items: [{ productId: product.id, orderedQty: 100, unitPrice: 300 }],
  });
  await mk(`cycles/${cycle.id}/shipping-legs`, {
    sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt',
    costBasis: 'FLAT', amount: freight, currency: 'EGP', fxRateToEgp: 1,
    departedOn: dayFromNow(-20), arrivedOn: dayFromNow(-10),
  });
  for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
    await mk(`cycles/${cycle.id}/transition`, { status });
  }
  const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  const item = (full.data ?? full).purchaseOrders[0].items[0];
  await mk('receipts/verify', {
    cycleId: cycle.id,
    items: [{ purchaseOrderItemId: item.id, productId: product.id, receivedQty: 100 }],
  });
  // The partners fund the freight, the friend the goods (§18 "Split equally").
  const partners = ((full.data ?? full).participants as any[]).filter((p) => p.participantType === 'CORE_PARTNER');
  for (const [i, p] of (opts.partnersFund === false ? [] : partners).entries()) {
    const share = i === partners.length - 1 ? 13000 - 4333.33 * (partners.length - 1) : 4333.33;
    const res = await request.put(`${API}/cycles/participants/${p.id}`, { headers, data: { contributionAmount: share } });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  const lender = await mk('lenders', { name: `${label} Friend ${stamp}` });
  return { headers, mk, cycle, po, lender, stamp, product, partners };
}

const codeOf = async (res: any) => (await res.json()).error?.code;

test.describe('A purchase paid by a friend, repaid in pounds (§18 — L1)', () => {
  test('TC-INV-32: nothing clears more than is owed, and every way of doing too much, twice or in the wrong place is refused with a code', async ({ request }) => {
    const { headers, mk, cycle, po, lender, stamp } = await friendCycle(request, 'Inv L1');
    const post = (path: string, data: any) => request.post(`${API}/${path}`, { headers, data });

    // More than the cycle's cost — 390,000 of goods + 13,000 of freight =
    // 403,000 EGP, 31,000 AED at 13 (§18, 2026-10-16) — alone or across two friends.
    expect(await codeOf(await post(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 31000.01 }))).toBe('FINANCING_EXCEEDS_CYCLE_COST');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 20000 });
    const second = await mk('lenders', { name: `Inv L1 Second ${stamp}` });
    expect(await codeOf(await post(`purchases/${po.id}/financings`, { lenderId: second.id, amount: 11000.01 }))).toBe('FINANCING_EXCEEDS_CYCLE_COST');
    // The same friend twice on one order.
    expect(await codeOf(await post(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1 }))).toBe('LENDER_ALREADY_FINANCES_ORDER');
    // Zero, negative, a date that has not come.
    expect((await post(`purchases/${po.id}/financings`, { lenderId: second.id, amount: 0 })).status()).toBe(400);
    expect(await codeOf(await post(`purchases/${po.id}/financings`, { lenderId: second.id, amount: 5, paidOn: dayFromNow(3) }))).toBe('DATE_IN_FUTURE');
    // Things that do not exist: a clear 404, never a 500.
    for (const [path, data] of [
      [`purchases/00000000-0000-4000-8000-00000000dead/financings`, { lenderId: lender.id, amount: 5 }],
      [`purchases/${po.id}/financings`, { lenderId: '00000000-0000-4000-8000-00000000dead', amount: 5 }],
      [`lender-financings/not-a-uuid/repayments`, { amountEgp: 5, rateToEgp: 13 }],
      [`lender-repayments/00000000-0000-4000-8000-00000000dead/reverse`, { reason: 'nothing there' }],
    ] as const) {
      const res = await post(path, data);
      expect([path, res.status()]).toEqual([path, 404]);
      expect(await codeOf(res)).toBe('NOT_FOUND');
    }

    // Repayments: a rate of zero, one piastre past the payoff, a day in the future or before he paid.
    const pay = (data: any) => post(`lender-financings/${f.id}/repayments`, { ...data });
    expect(await codeOf(await pay({ amountEgp: 100, rateToEgp: 0 }))).toBe('RATE_NOT_POSITIVE');
    const quote = (await (await request.get(`${API}/lender-financings/${f.id}/quote?rateToEgp=13.7`, { headers })).json()).data;
    expect(quote.settlingEgp).toBe('274000.00');
    expect(await codeOf(await pay({ amountEgp: 274000.01, rateToEgp: 13.7 }))).toBe('LENDER_REPAYMENT_EXCEEDS_OWED');
    expect(await codeOf(await pay({ amountEgp: 0.05, rateToEgp: 13.7 }))).toBe('LENDER_REPAYMENT_CLEARS_NOTHING');
    expect(await codeOf(await pay({ amountEgp: 100, rateToEgp: 13.7, paidOn: dayFromNow(2) }))).toBe('DATE_IN_FUTURE');
    const early = await mk(`purchases/${po.id}/financings`, { lenderId: second.id, amount: 100, paidOn: dayFromNow(-1) });
    expect(await codeOf(await post(`lender-financings/${early.id}/repayments`, { amountEgp: 100, rateToEgp: 13, paidOn: dayFromNow(-2) }))).toBe('LENDER_REPAYMENT_BEFORE_FINANCING');

    // Paid off exactly, then nothing more.
    const done = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 274000, rateToEgp: 13.7 });
    expect(done.owed).toBe('0.00');
    expect(await codeOf(await pay({ amountEgp: 1, rateToEgp: 13.7 }))).toBe('LENDER_REPAYMENT_EXCEEDS_OWED');

    // The second time: reversing twice, removing after a repayment.
    const rid = done.repayments[0].id;
    await mk(`lender-repayments/${rid}/reverse`, { reason: 'wrong day' });
    expect(await codeOf(await post(`lender-repayments/${rid}/reverse`, { reason: 'again' }))).toBe('LENDER_REPAYMENT_ALREADY_REVERSED');
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 1300, rateToEgp: 13 });
    expect(await codeOf(await post(`lender-financings/${f.id}/remove`, { reason: 'mistake' }))).toBe('FINANCING_HAS_REPAYMENTS');
    // A reason is required for every undo.
    expect((await post(`lender-financings/${early.id}/remove`, { reason: '   ' })).status()).toBe(400);

    // The wrong context: a cycle with a friend's payment cannot be cancelled;
    // a cancelled cycle takes none.
    const { mk: mk2 } = await apiCtx(request);
    const other = await mk2('cycles', { originType: 'UAE_DIRECT', currency: 'AED' });
    const product = await mk2('products', { name: `Inv L1 Cancel ${stamp}`, minStock: 0 });
    const supplier = await mk2('suppliers', { name: `Inv L1 Cancel Sup ${stamp}`, country: 'AE' });
    const otherPo = await mk2(`cycles/${other.id}/purchases`, {
      supplierId: supplier.id, currency: 'AED', fxRateToEgp: 13, orderedOn: dayFromNow(-1),
      items: [{ productId: product.id, orderedQty: 1, unitPrice: 100 }],
    });
    const otherF = await mk2(`purchases/${otherPo.id}/financings`, { lenderId: lender.id, amount: 100 });
    expect(await codeOf(await post(`cycles/${other.id}/transition`, { status: 'CANCELLED' }))).toBe('CYCLE_HAS_LENDER_FINANCING');
    await mk2(`lender-financings/${otherF.id}/remove`, { reason: 'friend did not pay after all' });
    expect(await codeOf(await post(`lender-financings/${otherF.id}/remove`, { reason: 'twice' }))).toBe('FINANCING_REMOVED');
    await mk2(`cycles/${other.id}/transition`, { status: 'CANCELLED' });
    expect(await codeOf(await post(`purchases/${otherPo.id}/financings`, { lenderId: second.id, amount: 1 }))).toBe('CYCLE_CLOSED_FOR_FINANCING');
    void cycle;
  });

  test('TC-INV-33: cash out is the pounds actually paid — repayments out, reversals back, the friend\'s payment in at the order rate', async ({ request }) => {
    const { headers, mk, cycle, po, lender } = await friendCycle(request, 'Inv L1 Cash');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    const r1 = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 137000, rateToEgp: 13.7 });
    const r2 = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 125555.55, rateToEgp: 12.5555 });
    await mk(`lender-repayments/${r2.repayments[1].id}/reverse`, { reason: 'bounced' });
    const r3 = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 100000, rateToEgp: 12.5 });
    void r1;

    const rows: any[] = (await (await request.get(`${API}/ledger?cycleId=${cycle.id}&limit=200`, { headers })).json()).data;
    const net = (category: string) =>
      rows
        .filter((r) => r.category === category)
        .reduce((s, r) => s + (r.direction === 'INFLOW' ? 1 : -1) * Number(r.amount), 0);
    // 137,000 + 100,000 left the accounts; the reversed 125,555.55 came back.
    const standing = r3.repayments.filter((r: any) => !r.reversedAt).reduce((s: number, r: any) => s + Number(r.amountEgp), 0);
    expect(standing).toBeCloseTo(237000, 2);
    expect(net('lender_repayment')).toBeCloseTo(-237000, 2);
    // His money paying our supplier is in, once, at the order's rate.
    expect(net('lender_financing')).toBeCloseTo(390000, 2);
    // No account on any row: money accounts were removed (owner 2026-10-14).
    expect(rows.filter((r) => r.category === 'lender_repayment').every((r) => !('account' in r) && !('accountId' in r))).toBeTruthy();
  });

  test('TC-INV-34: the exchange difference is cycle profit — settlement, the cycle\'s figure and the dashboard agree, and it is not an operating expense', async ({ request }) => {
    const { headers, mk, cycle, po, lender } = await friendCycle(request, 'Inv L1 Profit');
    const dash = async () => (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;
    const before = await dash();

    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    // Up (+7,000) then down (-1,000 on 10,000 at 12.9): +6,000 net so far.
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 137000, rateToEgp: 13.7 });
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 129000, rateToEgp: 12.9 });
    const view = (await (await request.get(`${API}/purchases/${po.id}/financings`, { headers })).json()).data.financings[0];
    expect(view.exchangeDiffEgp).toBe('6000.00');

    const after = await dash();
    expect(after.netProfit).toBeCloseTo(before.netProfit - 6000, 2);
    expect(after.exchangeDifferenceEgp).toBeCloseTo((before.exchangeDifferenceEgp ?? 0) + 6000, 2);
    // Not an operating expense: totalExpenses does not move.
    expect(after.totalExpenses).toBeCloseTo(before.totalExpenses, 2);

    const preview = (await (await request.get(`${API}/settlements/preview/${cycle.id}`, { headers })).json()).data;
    expect(preview.exchangeDifferenceEgp).toBe('6000.00');
    expect(Number(preview.grossProfitEgp)).toBeCloseTo(-6000, 2);
    const profitability: any[] = (await (await request.get(`${API}/analytics/cycle-profitability`, { headers })).json()).data;
    const mine = profitability.find((c) => c.cycleId === cycle.id);
    expect(mine.exchangeDifferenceEgp).toBe(6000);
    expect(mine.profit).toBeCloseTo(Number(preview.grossProfitEgp), 2);
    // "Investment" is what the cycle consumed: goods and freight once, plus
    // the exchange difference — never the goods again through the repayments.
    expect(mine.investment).toBeCloseTo(403000 + 6000, 2);

    // A dirham that fell is a gain: 10,000 at 12 costs 120,000 for 130,000 of debt.
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 120000, rateToEgp: 12 });
    const last = (await (await request.get(`${API}/settlements/preview/${cycle.id}`, { headers })).json()).data;
    expect(last.exchangeDifferenceEgp).toBe('-4000.00');
    expect((await dash()).netProfit).toBeCloseTo(before.netProfit + 4000, 2);
  });

  test('TC-INV-35: a cycle cannot settle while a friend is owed — by the plain transition or by approving — and can once he is repaid', async ({ request }) => {
    const { headers, mk, cycle, po, lender } = await friendCycle(request, 'Inv L1 Gate');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 260000, rateToEgp: 13 });

    const t = await request.post(`${API}/cycles/${cycle.id}/transition`, { headers, data: { status: 'SETTLEMENT' } });
    expect(t.status()).toBe(400);
    const body = (await t.json()).error;
    expect(body.code).toBe('LENDER_DEBT_OUTSTANDING');
    expect(body.params.owed).toBe(`${lender.name} 10,000.00 AED`);

    const draft = (await mk(`settlements/calculate/${cycle.id}`, {}));
    const approve = await request.post(`${API}/settlements/${draft.id}/approve`, { headers, data: {} });
    expect(approve.status()).toBe(400);
    expect(await codeOf(approve)).toBe('LENDER_DEBT_OUTSTANDING');

    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 130000, rateToEgp: 13 });
    const ok = await request.post(`${API}/settlements/${draft.id}/approve`, { headers, data: {} });
    expect(ok.status(), await ok.text()).toBe(201);
    // Settled: a repayment on it cannot now be undone underneath the partners.
    const view = (await (await request.get(`${API}/purchases/${po.id}/financings`, { headers })).json()).data.financings[0];
    const undo = await request.post(`${API}/lender-repayments/${view.repayments[0].id}/reverse`, { headers, data: { reason: 'late change' } });
    expect(await codeOf(undo)).toBe('LENDER_CYCLE_SETTLED');
  });

  test('TC-INV-36: a friend\'s overdue instalment tells every partner once, by the existing morning job', async ({ request }) => {
    const { headers, mk, po, lender } = await friendCycle(request, 'Inv L1 Late');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    // A plan cannot promise more than is owed.
    const tooMuch = await request.post(`${API}/lender-financings/${f.id}/plan`, {
      headers, data: { instalments: [{ dueOn: dayFromNow(10), amount: 30000.01 }] },
    });
    expect(await codeOf(tooMuch)).toBe('LENDER_PLAN_EXCEEDS_OWED');
    await mk(`lender-financings/${f.id}/plan`, {
      agreedOn: dayFromNow(-10),
      instalments: [{ dueOn: dayFromNow(-2), amount: 10000 }, { dueOn: dayFromNow(30), amount: 20000 }],
    });
    const again = await request.post(`${API}/lender-financings/${f.id}/plan`, {
      headers, data: { instalments: [{ dueOn: dayFromNow(10), amount: 1 }] },
    });
    expect(await codeOf(again)).toBe('LENDER_PLAN_EXISTS');

    const cron = { Authorization: `Bearer ${process.env.CRON_SECRET ?? 'local-cron-secret'}` };
    for (let i = 0; i < 2; i++) {
      const run = await request.get(`${API}/jobs/overdue-payments`, { headers: cron });
      expect(run.status(), await run.text()).toBe(200);
    }
    for (const email of ['abdallah@motoparts.com', 'shady@motoparts.com', 'fares@motoparts.com']) {
      const login = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
      const h = { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
      const notes: any[] = (await (await request.get(`${API}/notifications?limit=100`, { headers: h })).json()).data ?? [];
      const mine = notes.filter((n) => n.eventType === 'LENDER_OVERDUE' && n.payloadJson?.financingId === f.id);
      expect([email, mine.length]).toEqual([email, 1]);
      expect(mine[0].code).toBe('LENDER_INSTALMENT_OVERDUE');
      expect(mine[0].params.amount).toBe('10,000.00');
    }
  });
});

// ─── §18 edge cases named one by one (L1 review, 2026-10-11) ────────────

test.describe('A friend\'s loan: the cases the review asked to see refused (§18 — L1)', () => {
  test('TC-INV-37: financing an order that has no lines is refused', async ({ request }) => {
    const { headers, mk, lender } = await friendCycle(request, 'Inv L1 Empty');
    const stamp = Date.now();
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'AED' });
    const supplier = await mk('suppliers', { name: `Inv L1 Empty Sup ${stamp}`, country: 'AE' });
    // The API will not make one (PO_NEEDS_ITEM), but drafts with no lines
    // exist from before that rule (§15) — built here as such a row.
    const empty = { id: crypto.randomUUID() };
    psqlStdin(`
      INSERT INTO purchase_orders (id, cycle_id, supplier_id, reference, currency, fx_rate_to_egp, ordered_on, status, updated_at)
      VALUES ('${empty.id}', '${cycle.id}', '${supplier.id}', 'PO-EMPTY-${stamp}', 'AED', 13, CURRENT_DATE - 1, 'DRAFT', now());`);
    const res = await request.post(`${API}/purchases/${empty.id}/financings`, { headers, data: { lenderId: lender.id, amount: 100 } });
    expect(res.status()).toBe(400);
    expect(await codeOf(res)).toBe('FINANCING_ORDER_EMPTY');
  });

  // Owner 2026-10-14: "we don't need money accounts". The concept is gone, not
  // hidden: no endpoint lists them, a repayment cannot carry one, and neither a
  // repayment nor a ledger row has an account to show (§9, §18).
  test('TC-INV-38: money accounts are gone — /ledger/accounts is 404 and a repayment naming an account is refused as an unknown field', async ({ request }) => {
    const { headers, mk, cycle, po, lender } = await friendCycle(request, 'Inv L1 Acct');
    const listed = await request.get(`${API}/ledger/accounts`, { headers });
    expect(listed.status()).toBe(404);
    expect(await codeOf(listed)).toBe('NOT_FOUND');

    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    const plain = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 130, rateToEgp: 13 });
    expect(plain.repayments[0]).not.toHaveProperty('account');
    const ledger: any[] = (await (await request.get(`${API}/ledger?cycleId=${cycle.id}&limit=200`, { headers })).json()).data;
    for (const row of ledger) {
      expect(row).not.toHaveProperty('account');
      expect(row).not.toHaveProperty('accountId');
    }

    // Any id at all — a well-formed one, the nil one — is an unknown field now,
    // refused before anything is written, never quietly dropped.
    for (const accountId of ['00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000']) {
      const res = await request.post(`${API}/lender-financings/${f.id}/repayments`, {
        headers, data: { amountEgp: 1300, rateToEgp: 13, accountId },
      });
      expect([accountId, res.status()]).toEqual([accountId, 400]);
      const body = await res.json();
      expect(body.error.code).toBe('VALIDATION_FAILED');
      expect(body.error.params.fields).toBe('accountId');
      expect(body.error.message).toMatch(/accountId should not exist/);
    }
    const owed = (await (await request.get(`${API}/purchases/${po.id}/financings`, { headers })).json()).data.financings[0].owed;
    expect(owed).toBe('990.00');
  });

  test('TC-INV-39: repaying a financing that was removed is refused', async ({ request }) => {
    const { headers, mk, po, lender } = await friendCycle(request, 'Inv L1 Removed');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    await mk(`lender-financings/${f.id}/remove`, { reason: 'recorded on the wrong order' });
    const res = await request.post(`${API}/lender-financings/${f.id}/repayments`, {
      headers, data: { amountEgp: 1300, rateToEgp: 13 },
    });
    expect(res.status()).toBe(400);
    expect(await codeOf(res)).toBe('FINANCING_REMOVED');
    const rows: any[] = (await (await request.get(`${API}/ledger?category=lender_repayment&limit=200`, { headers })).json()).data;
    expect(rows.filter((r) => r.relatedId && r.reason?.includes(lender.name))).toEqual([]);
  });

  test('TC-INV-40: reversing a repayment with a blank reason is refused', async ({ request }) => {
    const { headers, mk, po, lender } = await friendCycle(request, 'Inv L1 Reason');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    const view = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 1300, rateToEgp: 13 });
    for (const reason of ['', '   ']) {
      const res = await request.post(`${API}/lender-repayments/${view.repayments[0].id}/reverse`, { headers, data: { reason } });
      expect([JSON.stringify(reason), res.status()]).toEqual([JSON.stringify(reason), 400]);
    }
    const after = (await (await request.get(`${API}/purchases/${po.id}/financings`, { headers })).json()).data.financings[0];
    expect(after.owed).toBe('900.00');
    expect(after.repayments[0].reversedAt).toBeNull();
  });

  test('TC-INV-41: a plan when nothing is owed is refused (LENDER_NOTHING_OWED)', async ({ request }) => {
    const { headers, mk, po, lender } = await friendCycle(request, 'Inv L1 Nothing');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 13000, rateToEgp: 13 });
    const res = await request.post(`${API}/lender-financings/${f.id}/plan`, {
      headers, data: { instalments: [{ dueOn: dayFromNow(10), amount: 1 }] },
    });
    expect(res.status()).toBe(400);
    expect(await codeOf(res)).toBe('LENDER_NOTHING_OWED');
  });

  test('TC-INV-42: every write on a friend\'s loan refuses an investor (ROLE_NOT_ALLOWED) and a portal token (WRONG_SURFACE); a partner still may', async ({ request }) => {
    const { mk, po, lender } = await friendCycle(request, 'Inv L1 Roles');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    const repaid = await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 1300, rateToEgp: 13 });
    const planned = await mk(`lender-financings/${f.id}/plan`, { instalments: [{ dueOn: dayFromNow(10), amount: 100 }] });
    const writes: [string, Record<string, unknown>][] = [
      ['lenders', { name: 'Not allowed' }],
      [`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1 }],
      [`lender-financings/${f.id}/repayments`, { amountEgp: 13, rateToEgp: 13 }],
      [`lender-financings/${f.id}/remove`, { reason: 'not mine to remove' }],
      [`lender-repayments/${repaid.repayments[0].id}/reverse`, { reason: 'not mine to reverse' }],
      [`lender-financings/${f.id}/plan`, { instalments: [{ dueOn: dayFromNow(5), amount: 1 }] }],
      [`lender-plans/${planned.plan.id}/cancel`, { reason: 'not mine to cancel' }],
    ];
    const callers = await refusedCallers(request, 'l1roles');
    expect(callers.map((c) => c.code).sort()).toEqual(['ROLE_NOT_ALLOWED', 'WRONG_SURFACE']);
    for (const caller of callers) {
      for (const [path, data] of writes) {
        const res = await request.post(`${API}/${path}`, { headers: caller.headers, data });
        expect([caller.who, path, res.status()]).toEqual([caller.who, path, 403]);
        expect([caller.who, path, await codeOf(res)]).toEqual([caller.who, path, caller.code]);
      }
    }
    // Nothing moved, and the partner can still do each of them.
    await mk(`lender-plans/${planned.plan.id}/cancel`, { reason: 'agreed a new one' });
    await mk(`lender-repayments/${repaid.repayments[0].id}/reverse`, { reason: 'wrong day' });
    await mk(`lender-financings/${f.id}/plan`, { instalments: [{ dueOn: dayFromNow(5), amount: 1 }] });
    const gone = await mk(`lender-financings/${f.id}/remove`, { reason: 'recorded twice' });
    expect(gone.removedAt).not.toBeNull();
  });

  test('TC-INV-43: wrong owner — another friend\'s financing, or a plan id where a financing id belongs, is not found on these routes', async ({ request }) => {
    const { headers, mk, po, lender, stamp } = await friendCycle(request, 'Inv L1 Owner');
    const other = await mk('lenders', { name: `Inv L1 Owner Other ${stamp}` });
    const mine = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });
    const theirs = await mk(`purchases/${po.id}/financings`, { lenderId: other.id, amount: 500 });
    const planned = await mk(`lender-financings/${theirs.id}/plan`, { instalments: [{ dueOn: dayFromNow(10), amount: 100 }] });

    // A lender's page lists only what he paid: his friend's financing is not his.
    const page = (await (await request.get(`${API}/lenders/${lender.id}`, { headers })).json()).data;
    expect(page.financings.map((f: any) => f.id)).toEqual([mine.id]);
    // Every route is keyed by the financing (or plan, or repayment) itself, so
    // the lender is whoever that record names. An id of one kind used where
    // another belongs — a plan id on a financing route, a financing id on a
    // plan or repayment route — is not found, never quietly matched.
    const crossed: [string, Record<string, unknown>][] = [
      [`lender-financings/${planned.plan.id}/repayments`, { amountEgp: 13, rateToEgp: 13 }],
      [`lender-financings/${planned.plan.id}/plan`, { instalments: [{ dueOn: dayFromNow(5), amount: 1 }] }],
      [`lender-financings/${planned.plan.id}/remove`, { reason: 'crossed ids' }],
      [`lender-plans/${theirs.id}/cancel`, { reason: 'crossed ids' }],
      [`lender-plans/${mine.id}/cancel`, { reason: 'crossed ids' }],
      [`lender-repayments/${mine.id}/reverse`, { reason: 'crossed ids' }],
    ];
    for (const [path, data] of crossed) {
      const res = await request.post(`${API}/${path}`, { headers, data });
      expect([path, res.status()]).toEqual([path, 404]);
      expect(await codeOf(res)).toBe('NOT_FOUND');
    }
    const quote = await request.get(`${API}/lender-financings/${planned.plan.id}/quote?rateToEgp=13`, { headers });
    expect(quote.status()).toBe(404);
    // Their plan is untouched by any of it.
    const still = (await (await request.get(`${API}/lenders/${other.id}`, { headers })).json()).data.financings[0];
    expect(still.plan.id).toBe(planned.plan.id);
  });

  test('TC-INV-44: owed to lenders in a currency with no current rate is shown in that currency, left out of the pounds, and says so', async ({ request }) => {
    const { headers, mk, lender } = await friendCycle(request, 'Inv L1 NoRate');
    const before = (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data.owedToLenders;
    // A currency no rate has ever been entered for.
    const cycle = await mk('cycles', { originType: 'CHINA', currency: 'HKD' });
    const supplier = await mk('suppliers', { name: `Inv L1 HK ${Date.now()}`, country: 'HK' });
    const product = await mk('products', { name: `Inv L1 HK part ${Date.now()}`, minStock: 0 });
    const po = await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'HKD', fxRateToEgp: 6.2, orderedOn: dayFromNow(-1),
      items: [{ productId: product.id, orderedQty: 10, unitPrice: 100 }],
    });
    await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 1000 });

    const owed = (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data.owedToLenders;
    const hkd = owed.lines.find((l: any) => l.currency === 'HKD');
    expect(before.lines.find((l: any) => l.currency === 'HKD')).toBeUndefined();
    expect(hkd).toEqual({ currency: 'HKD', owed: '1000.00', rateToEgp: null, owedEgp: null });
    expect(owed.missingRate).toBe(true);
    // Not counted as zero pounds, and not counted at the order's rate either.
    expect(Number(owed.totalEgp)).toBeCloseTo(Number(before.totalEgp), 2);
  });
});

// ─── A cycle a friend paid for: the partners repay him (owner 2026-10-19, §8 §18) ──
// Replaces 2026-10-11's equal split ("a cycle a friend paid for entirely splits
// its profit equally"): the owner — "I need to show that we split money among us
// to repay the lender … it does not have to be equally maybe 30,30,40".

test.describe('A cycle a friend paid for: the partners repay him, and profit follows their shares (§8, §18 — 2026-10-19)', () => {
  /**
   * 30,000 AED at 13.00 (390,000 EGP) paid by the friend, free freight; the
   * friend repaid at the order's own rate (no exchange difference); all 100
   * sold for 480,000 — 90,000 of profit. What the partners fund is still the
   * whole 390,000: his payment is a loan they repay.
   */
  async function soldFriendCycle(request: APIRequestContext, label: string, freight: number) {
    const built = await friendCycle(request, label, { freight, partnersFund: false });
    const { mk, po, lender, product, stamp } = built;
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 390000, rateToEgp: 13 });
    const shop = await mk('customers', { displayName: `${label} Shop ${stamp}`, type: 'B2B' });
    await mk('sales/orders', {
      customerId: shop.id, channel: 'B2B', currency: 'EGP', confirm: true,
      items: [{ productId: product.id, quantity: 100, unitPrice: 4800, discount: 0 }],
    });
    return built;
  }

  test('TC-INV-45: a friend paid it all — nothing entered refuses CYCLE_NOT_FUNDED; the partners enter 30/30/40 of repaying him and 90,000 of profit splits 27,000 / 27,000 / 36,000, nothing to an investor; preview, approve and the partners page agree', async ({ request }) => {
    const { headers, mk, cycle, stamp } = await soldFriendCycle(request, 'Inv L2 Whole', 0);
    const investor = await anInvestorUser(request, headers);
    await mk(`cycles/${cycle.id}/participants`, {
      participantType: 'TEMP_INVESTOR', investorUserId: investor.id, contributionAmount: 0, investorFeePct: 15,
    });
    // A new cycle starts with the partners' equal split (§8, 2026-12-16) and an investor joining leaves it partial.
    // This case is the split by contribution, so the partners say otherwise first: "Split by contribution".
    const cleared = await request.put(`${API}/cycles/${cycle.id}/split`, { headers, data: { split: [] } });
    expect(cleared.ok(), await cleared.text()).toBeTruthy();
    const costing = (await (await request.get(`${API}/costing/cycles/${cycle.id}/landed-cost`, { headers })).json());
    // The partners still fund all of it (2026-10-19): the friend lent it to them.
    expect([costing.totals.landedEgp, costing.totals.lenderFinancedEgp, costing.totals.toFundEgp]).toEqual(['390000.00', '390000.00', '390000.00']);
    expect(costing.totals.profitBasis).toBe('NONE');
    expect('fundedByLenders' in costing.totals).toBe(false);

    const participants: any[] = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data.participants;
    const core = participants.filter((p) => p.participantType === 'CORE_PARTNER');
    const inv = participants.find((p) => p.participantType === 'TEMP_INVESTOR');
    expect(core).toHaveLength(3);
    expect(participants.every((p) => Number(p.contributionAmount) === 0)).toBeTruthy();

    // Nothing entered: no equal split any more — refused, preview and calculate alike.
    const none = await request.get(`${API}/settlements/preview/${cycle.id}`, { headers });
    expect(none.status()).toBe(400);
    expect(await codeOf(none)).toBe('CYCLE_NOT_FUNDED');

    // Their shares of repaying him: 30 / 30 / 40 of 390,000.
    const shares = [117000, 117000, 156000];
    for (const [i, p] of core.entries()) {
      const res = await request.put(`${API}/cycles/participants/${p.id}`, { headers, data: { contributionAmount: shares[i] } });
      expect(res.ok(), await res.text()).toBeTruthy();
    }

    // Preview.
    const pr = await request.get(`${API}/settlements/preview/${cycle.id}`, { headers });
    expect(pr.status(), await pr.text()).toBe(200);
    const preview = (await pr.json()).data;
    expect(preview.grossProfitEgp).toBe('90000.00');
    const line = (id: string) => preview.lines.find((l: any) => l.participantId === id);
    // Capital back as put in, plus profit 30/30/40.
    expect(core.map((p) => line(p.id).payoutEgp)).toEqual(['144000.00', '144000.00', '192000.00']);
    expect([line(inv.id).payoutEgp, line(inv.id).sharePct]).toEqual(['0.00', '0.0000']);

    // The partners page shows the same split before it settles.
    const participation: any[] = (await (await request.get(`${API}/users/participation`, { headers })).json()).data;
    const accruedOn = (userId: string) =>
      participation.find((u) => u.id === userId)?.cycles.find((c: any) => c.id === cycle.id)?.accruedProfitEgp;
    expect(core.map((p) => accruedOn(p.partnerUserId))).toEqual([27000, 27000, 36000]);
    // The cycle's own profit, as the dashboard reads it.
    const prof: any[] = (await (await request.get(`${API}/analytics/cycle-profitability`, { headers })).json()).data;
    expect(prof.find((c) => c.cycleId === cycle.id).profit).toBe(90000);

    // Calculate and approve: the same figures are settled.
    const draft = await mk(`settlements/calculate/${cycle.id}`, {});
    const ok = await request.post(`${API}/settlements/${draft.id}/approve`, { headers, data: {} });
    expect(ok.status(), await ok.text()).toBe(201);
    const settled = (await ok.json()).data;
    const amountsOf = (pid: string, component: string) =>
      settled.lines.filter((l: any) => l.participantId === pid && l.component === component).map((l: any) => Number(l.amount));
    expect(core.map((p) => amountsOf(p.id, 'PROFIT_SHARE'))).toEqual([[27000], [27000], [36000]]);
    expect(amountsOf(inv.id, 'PROFIT_SHARE')).toEqual([0]);
    expect(settled.lines.filter((l: any) => l.component === 'INVESTOR_FEE')).toEqual([]);
    expect(stamp).toBeTruthy();
  });

  test('TC-INV-46: a cycle a friend paid for only partly, with nothing recorded from the partners, still refuses — preview and calculate alike', async ({ request }) => {
    const { headers, cycle } = await soldFriendCycle(request, 'Inv L2 Part', 13000);
    const costing = (await (await request.get(`${API}/costing/cycles/${cycle.id}/landed-cost`, { headers })).json());
    // The whole cost, his 390,000 included (2026-10-19).
    expect(costing.totals.toFundEgp).toBe('403000.00');
    const pr = await request.get(`${API}/settlements/preview/${cycle.id}`, { headers });
    expect(pr.status()).toBe(400);
    expect(await codeOf(pr)).toBe('CYCLE_NOT_FUNDED');
    const calc = await request.post(`${API}/settlements/calculate/${cycle.id}`, { headers, data: {} });
    expect(calc.status()).toBe(400);
    expect(await codeOf(calc)).toBe('CYCLE_NOT_FUNDED');
  });

  test('TC-INV-47: a custom split still overrides — and settles a cycle a friend paid for entirely with nothing entered', async ({ request }) => {
    const { headers, cycle, partners } = await soldFriendCycle(request, 'Inv L2 Custom', 0);
    const pcts = [50, 30, 20];
    for (const [i, p] of partners.entries()) {
      const res = await request.put(`${API}/cycles/participants/${p.id}`, { headers, data: { customProfitPct: pcts[i] } });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
    const preview = (await (await request.get(`${API}/settlements/preview/${cycle.id}`, { headers })).json()).data;
    expect(partners.map((p: any) => preview.lines.find((l: any) => l.participantId === p.id).payoutEgp)).toEqual(['45000.00', '27000.00', '18000.00']);
  });
});

// ─── L5: leftover stock moved to another cycle at its cost (§8) ──────────

test.describe('Leftovers moved between cycles (L5, §8)', () => {
  const dashboard = async (request: APIRequestContext, headers: any) =>
    (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;
  const preview = async (request: APIRequestContext, headers: any, id: string) =>
    (await (await request.get(`${API}/settlements/preview/${id}`, { headers })).json()).data;
  const profitability = async (request: APIRequestContext, headers: any, id: string) =>
    ((await (await request.get(`${API}/analytics/cycle-profitability`, { headers })).json()).data as any[]).find((c) => c.cycleId === id);

  test('TC-INV-51: value is conserved — what leaves A at cost is exactly what B funds and what each side of the ledger pair says; A’s profit does not move; five moves at once never take more than the shelf', async ({ request }) => {
    const { headers, a, b, pad } = await leftoverWorld(request, 'Inv L5 Conserve');
    const before = await preview(request, headers, a.id);
    expect(before.grossProfitEgp).toBe('1000.00'); // 10 × (200 − 100): not zero (§10)
    const fundB = async () => Number((await (await request.get(`${API}/costing/cycles/${b.id}/landed-cost`, { headers })).json()).totals.toFundEgp);
    const fundBefore = await fundB();

    // Five moves of 20 from a shelf of 30, sent at once: one stands.
    const send = () => request.post(`${API}/cycles/${a.id}/transfers`, { headers, data: { toCycleId: b.id, reason: 'race', lines: [{ productId: pad.id, qty: 20 }] } });
    const results = await Promise.all([send(), send(), send(), send(), send()]);
    const ok = results.filter((r) => r.ok());
    expect(ok, (await Promise.all(results.map((r) => r.text()))).join(' | ')).toHaveLength(1);
    for (const refused of results.filter((r) => !r.ok())) {
      expect((await refused.json()).error.code).toBe('TRANSFER_MORE_THAN_ON_SHELF');
    }
    const moved = (await ok[0].json()).data;

    const after = await preview(request, headers, a.id);
    expect(after.grossProfitEgp).toBe(before.grossProfitEgp);
    expect(Number(before.unsoldValueEgp) - Number(after.unsoldValueEgp)).toBe(2000);
    expect(moved.totalCostEgp).toBe('2000.00');
    expect((await fundB()) - fundBefore).toBe(2000);
    const ledger = async (cycleId: string) =>
      ((await (await request.get(`${API}/ledger?cycleId=${cycleId}&limit=200`, { headers })).json()).data as any[])
        .filter((r) => r.category === 'cycle_transfer')
        .map((r) => [r.direction, Number(r.amount), 'accountId' in r]);
    expect(await ledger(a.id)).toEqual([['INFLOW', 2000, false]]);
    expect(await ledger(b.id)).toEqual([['OUTFLOW', 2000, false]]);
    expect((await profitability(request, headers, a.id)).profit).toBe(1000);
  });

  test('TC-INV-52: the business’s cash in, cash out, cash on hand and net profit are the same before a move, after it, and after undoing it', async ({ request }) => {
    const { headers, mk, a, b, pad } = await leftoverWorld(request, 'Inv L5 Cash');
    const pick = (d: any) => [d.totalCashIn, d.totalCashOut, d.cashOnHand, d.netProfit, d.inventoryValue];
    const before = pick(await dashboard(request, headers));
    const t = await mk(`cycles/${a.id}/transfers`, { toCycleId: b.id, reason: 'cash', lines: [{ productId: pad.id, qty: 30 }] });
    expect(pick(await dashboard(request, headers))).toEqual(before);
    await mk(`stock-transfers/${t.id}/undo`, { reason: 'back' });
    expect(pick(await dashboard(request, headers))).toEqual(before);
  });

  test('TC-INV-53: after B sells moved units, preview, approve, the partners page and analytics agree — for A and for B', async ({ request }) => {
    const { headers, mk, a, b, pad, customer } = await leftoverWorld(request, 'Inv L5 Agree', { bFunding: 3000 });
    await mk(`cycles/${a.id}/transfers`, { toCycleId: b.id, reason: 'agree', lines: [{ productId: pad.id, qty: 30 }] });
    const order = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: pad.id, quantity: 5, unitPrice: 300, discount: 0 }],
    });
    await mk(`sales/orders/${order.id}/confirm`, { version: order.version });

    const participation: any[] = (await (await request.get(`${API}/users/participation`, { headers })).json()).data;
    for (const [cycle, profit] of [[a, 1000], [b, 1000]] as const) {
      const pr = await preview(request, headers, cycle.id);
      expect(pr.grossProfitEgp, cycle.code).toBe(`${profit}.00`); // B: 5 × (300 − 100)
      expect((await profitability(request, headers, cycle.id)).profit, cycle.code).toBe(profit);
      const accrued = participation
        .flatMap((u) => u.cycles.filter((c: any) => c.id === cycle.id))
        .reduce((s: number, c: any) => s + c.accruedProfitEgp, 0);
      expect(accrued, cycle.code).toBe(profit);
    }
    // B's units still on the shelf are its own unsold stock, at A's cost.
    expect((await preview(request, headers, b.id)).unsoldValueEgp).toBe('2500.00');

    // Approve A: the same figures are settled, and it has nothing to write off.
    const draft = await mk(`settlements/calculate/${a.id}`, {});
    const approved = (await (await request.post(`${API}/settlements/${draft.id}/approve`, { headers, data: {} })).json()).data;
    expect(Number(approved.grossProfitEgp)).toBe(1000);
    expect(Number(approved.unitsRemaining)).toBe(0);
  });

  // §8, owner 2026-12-01: a move can carry its share of A's costs. Sized
  // cumulatively (review of PR #25): the parts of every move together are the
  // line's share of all that moved — never more than the line, never the
  // other sign — and the carry's ledger pair cancels, while it stands and
  // once undone.
  const carriedOut = async (request: APIRequestContext, headers: any, id: string) =>
    ((await (await request.get(`${API}/cycles/${id}/transfers`, { headers })).json()).data.out as any[]);

  test('TC-INV-97: a carried part never exceeds its line, nor takes the other sign — three moves of a quarter each, odd piastres', async ({ request }) => {
    const { headers, mk, a, b, pad } = await leftoverWorld(request, 'Inv Carry Cap');
    // 1,000.01 of salaries and a 0.03 bank fee on A; goods cost 4,000.00.
    await mk('ledger', { kind: 'EXPENSE', category: 'salaries', amount: 1000.01, currency: 'EGP', occurredOn: dayFromNow(-1), cycleId: a.id });
    await mk('ledger', { kind: 'EXPENSE', category: 'bank_fees', amount: 0.03, currency: 'EGP', occurredOn: dayFromNow(-1), cycleId: a.id });
    for (let i = 0; i < 3; i++) {
      await mk(`cycles/${a.id}/transfers`, { toCycleId: b.id, reason: `cap ${i}`, lines: [{ productId: pad.id, qty: 10 }], carryCosts: true });
    }
    const moves = (await carriedOut(request, headers, a.id)).filter((t) => t.status === 'ACTIVE');
    expect(moves).toHaveLength(3);
    const byLine = new Map<string, { total: number; parts: number[] }>();
    for (const t of moves) {
      expect(t.carriesCosts).toBe(true);
      for (const c of t.carriedCosts) {
        const total = Number(c.totalEgp);
        const part = Number(c.carriedEgp);
        expect(Math.sign(part) === Math.sign(total) || part === 0, `${c.category} ${part} of ${total}`).toBe(true);
        expect(Math.abs(part)).toBeLessThanOrEqual(Math.abs(total));
        const e = byLine.get(c.category) ?? { total, parts: [] };
        e.parts.push(part);
        byLine.set(c.category, e);
      }
      // The stored total is its lines, exactly.
      const sum = t.carriedCosts.reduce((s: number, c: any) => s + Math.round(Number(c.carriedEgp) * 100), 0);
      expect(sum).toBe(Math.round(Number(t.carriedTotalEgp) * 100));
    }
    for (const [category, e] of byLine) {
      const cents = e.parts.reduce((s, x) => s + Math.round(x * 100), 0);
      expect(Math.abs(cents), category).toBeLessThanOrEqual(Math.round(Math.abs(e.total) * 100));
      // Three quarters of the line, rounded once: 750.01 of 1,000.01; 0.02 of 0.03.
      expect(cents, category).toBe(Math.round(Math.round(e.total * 100) * 0.75));
    }
  });

  test('TC-INV-98: the carry’s ledger pair cancels — A’s costs down by what B’s go up, while it stands and once undone; cash and net profit never move', async ({ request }) => {
    const { headers, mk, a, b, pad } = await leftoverWorld(request, 'Inv Carry Pair');
    await mk('ledger', { kind: 'EXPENSE', category: 'salaries', amount: 800, currency: 'EGP', occurredOn: dayFromNow(-1), cycleId: a.id });
    const pick = (d: any) => [d.totalCashIn, d.totalCashOut, d.cashOnHand, d.netProfit];
    const before = pick(await dashboard(request, headers));
    const aBefore = await preview(request, headers, a.id);
    const t = await mk(`cycles/${a.id}/transfers`, { toCycleId: b.id, reason: 'pair', lines: [{ productId: pad.id, qty: 20 }], carryCosts: true });
    // 2,000 of 4,000 of goods: half of 800.
    expect(t.carry.totalEgp).toBe('400.00');
    const pair = async () => {
      const rows = async (id: string) =>
        ((await (await request.get(`${API}/ledger?cycleId=${id}&limit=200`, { headers })).json()).data as any[])
          .filter((r) => r.category === 'cycle_carried_cost')
          .reduce((s, r) => s + (r.direction === 'INFLOW' ? 1 : -1) * Math.round(Number(r.amount) * 100), 0);
      return [await rows(a.id), await rows(b.id)];
    };
    expect(await pair()).toEqual([40000, -40000]);
    expect(pick(await dashboard(request, headers))).toEqual(before);
    const aNow = await preview(request, headers, a.id);
    expect(Math.round((Number(aNow.grossProfitEgp) - Number(aBefore.grossProfitEgp)) * 100)).toBe(40000);
    await mk(`stock-transfers/${t.id}/undo`, { reason: 'back' });
    expect(await pair()).toEqual([0, 0]);
    expect(pick(await dashboard(request, headers))).toEqual(before);
    expect((await preview(request, headers, a.id)).grossProfitEgp).toBe(aBefore.grossProfitEgp);
  });
});

test.describe('A manual ledger entry can’t lie (L6, §9)', () => {
  const dashboard = async (request: APIRequestContext, headers: any) =>
    (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;
  const preview = async (request: APIRequestContext, headers: any, id: string) =>
    (await (await request.get(`${API}/settlements/preview/${id}`, { headers })).json()).data;
  const profitability = async (request: APIRequestContext, headers: any, id: string) =>
    ((await (await request.get(`${API}/analytics/cycle-profitability`, { headers })).json()).data as any[]).find((c) => c.cycleId === id);
  const post = (request: APIRequestContext, headers: any, data: any) =>
    request.post(`${API}/ledger`, { headers, data });
  const refusal = async (res: any) => ({ status: res.status(), code: (await res.json()).error?.code });
  /** Rows carrying this note — none may exist after a refusal. */
  const rowsNoted = async (request: APIRequestContext, headers: any, note: string) =>
    ((await (await request.get(`${API}/ledger?limit=200`, { headers })).json()).data as any[]).filter((r) => r.reason === note);
  const rent = (over: any = {}) => ({ kind: 'EXPENSE', category: 'rent', amount: 300, currency: 'EGP', occurredOn: dayFromNow(-1), ...over });

  test('TC-INV-54: no category a flow writes can be typed by hand, as an expense or as income, in either direction', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const note = `inv54 ${Date.now()}`;
    const system = ['purchase', 'shipping', 'settlement', 'contribution', 'lender_financing', 'lender_repayment', 'supplier_refund', 'loss_refund', 'revenue', 'refund', 'Rent', 'misc'];
    for (const category of system) {
      for (const [kind, direction] of [['EXPENSE', 'OUTFLOW'], ['OTHER_INCOME', 'INFLOW']]) {
        const r = await refusal(await post(request, headers, { kind, direction, category, amount: 100, currency: 'EGP', note }));
        expect(r, `${category} as ${kind}`).toEqual({ status: 400, code: 'LEDGER_CATEGORY_NOT_MANUAL' });
      }
    }
    expect((await refusal(await post(request, headers, rent({ category: 'cycle_transfer', note })))).code).toBe('LEDGER_CATEGORY_RESERVED');
    // Costs carried with leftovers (§8, 2026-12-01): written only by the move.
    expect((await refusal(await post(request, headers, rent({ category: 'cycle_carried_cost', note })))).code).toBe('LEDGER_CATEGORY_RESERVED');
    // The old body shape: a free type, a direction, no kind.
    const old = await post(request, headers, { type: 'PURCHASE_COST', category: 'purchase', direction: 'INFLOW', amount: 100, currency: 'EGP' });
    expect(old.status()).toBe(400);
    expect(await rowsNoted(request, headers, note)).toHaveLength(0);
  });

  test('TC-INV-55: too little, backwards, the wrong way round, a lie about where it came from, a cycle that is not there or is shut — each refused, nothing written', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const note = `inv55 ${Date.now()}`;
    const shut = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${shut.id}/transition`, { status: 'CANCELLED' });
    const cases: [string, any, number, string][] = [
      ['zero', rent({ amount: 0 }), 400, 'LEDGER_AMOUNT_NOT_POSITIVE'],
      ['negative', rent({ amount: -300 }), 400, 'LEDGER_AMOUNT_NOT_POSITIVE'],
      ['tomorrow', rent({ occurredOn: dayFromNow(1) }), 400, 'DATE_IN_FUTURE'],
      ['not a day', rent({ occurredOn: '2026-02-30' }), 400, 'BAD_DATE'],
      ['expense as money in', rent({ direction: 'INFLOW' }), 400, 'LEDGER_DIRECTION_MISMATCH'],
      ['income as money out', { ...rent(), kind: 'OTHER_INCOME', category: 'interest', direction: 'OUTFLOW' }, 400, 'LEDGER_DIRECTION_MISMATCH'],
      ['interest as an expense', rent({ category: 'interest' }), 400, 'LEDGER_CATEGORY_WRONG_KIND'],
      ['a system type', rent({ type: 'SETTLEMENT_PAYOUT' }), 400, 'LEDGER_TYPE_NOT_MANUAL'],
      ['dollars with no rate', rent({ currency: 'USD' }), 400, 'LEDGER_RATE_NOT_POSITIVE'],
      ['pounds at 2', rent({ fxRateToEgp: 2 }), 400, 'LEDGER_EGP_RATE'],
      ['posing as a flow', rent({ relatedType: 'SALE_RETURN', relatedId: shut.id }), 400, 'VALIDATION_FAILED'],
      ['extra freight, no cycle', rent({ category: 'extra_freight' }), 400, 'LEDGER_CYCLE_REQUIRED'],
      ['a cycle id that is no cycle', rent({ cycleId: '00000000-0000-4000-8000-000000000999' }), 404, 'NOT_FOUND'],
      ['a cycle code for an id', rent({ cycleId: shut.code }), 404, 'NOT_FOUND'],
      ['a cancelled cycle', rent({ cycleId: shut.id }), 400, 'LEDGER_CYCLE_NOT_OPEN'],
    ];
    for (const [what, body, status, code] of cases) {
      expect(await refusal(await post(request, headers, { ...body, note })), what).toEqual({ status, code });
    }
    expect(await rowsNoted(request, headers, note)).toHaveLength(0);
  });

  test('TC-INV-56: only a core partner writes an entry — the office, an investor and a shop are refused with a code; the partner is not', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const email = `inv56-office-${stamp}@motoparts.com`;
    const made = await request.post(`${API}/auth/register`, { headers, data: { email, password: PASSWORD, displayName: `Office ${stamp}`, role: 'ADMIN_SUPPORT' } });
    expect(made.ok(), await made.text()).toBeTruthy();
    const office = { Authorization: `Bearer ${(await (await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } })).json()).data.accessToken}` };
    const note = `inv56 ${stamp}`;
    for (const caller of [{ who: 'ADMIN_SUPPORT', headers: office, code: 'ROLE_NOT_ALLOWED' }, ...(await refusedCallers(request, 'inv56'))]) {
      const r = await refusal(await post(request, caller.headers, rent({ note })));
      expect(r, caller.who).toEqual({ status: 403, code: caller.code });
    }
    expect(await rowsNoted(request, headers, note)).toHaveLength(0);
    // The office still reads the ledger.
    expect((await request.get(`${API}/ledger?limit=1`, { headers: office })).ok()).toBeTruthy();
    const ok = await post(request, headers, rent({ note }));
    expect(ok.status(), await ok.text()).toBe(201);
    const row = (await ok.json()).data;
    expect(row).toMatchObject({ type: 'EXPENSE', category: 'rent', direction: 'OUTFLOW', currency: 'EGP' });
    expect(Number(row.amount)).toBe(300);
    expect(row.occurredOn.slice(0, 10)).toBe(dayFromNow(-1));
  });

  test('TC-INV-57: an expense and other income charged to a cycle move its settlement and its page by the same amount, and the dashboard by the same; undone, they all come back', async ({ request }) => {
    const { headers, a } = await leftoverWorld(request, 'Inv L6 Cycle');
    // 10 sold at 200 that cost 100: 1,000 profit before anything is charged.
    expect((await preview(request, headers, a.id)).grossProfitEgp).toBe('1000.00');
    expect((await profitability(request, headers, a.id)).profit).toBe(1000);
    const before = await dashboard(request, headers);

    const ok = async (body: any) => {
      const res = await post(request, headers, body);
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()).data;
    };
    const rentRow = await ok(rent({ cycleId: a.id }));
    await ok(rent({ category: 'extra_freight', amount: 200, cycleId: a.id }));
    await ok({ kind: 'OTHER_INCOME', category: 'interest', amount: 50, currency: 'EGP', cycleId: a.id });
    // In dollars: 10 at 50 is 500 pounds, and pounds are what is counted.
    const usd = await ok(rent({ category: 'bank_fees', amount: 10, currency: 'USD', fxRateToEgp: 50, cycleId: a.id }));
    expect(Number(usd.amount)).toBe(500);
    expect(usd.originalCurrency).toBe('USD');

    // 1,000 − 300 − 200 − 500 + 50 = 50, on both.
    expect((await preview(request, headers, a.id)).grossProfitEgp).toBe('50.00');
    const page = await profitability(request, headers, a.id);
    expect(page).toMatchObject({ profit: 50, expensesEgp: 1000, otherIncomeEgp: 50 });
    const after = await dashboard(request, headers);
    expect(Math.round((after.totalExpenses - before.totalExpenses) * 100) / 100).toBe(1000);
    expect(Math.round((after.totalOtherIncomeEgp - before.totalOtherIncomeEgp) * 100) / 100).toBe(50);
    expect(Math.round((after.netProfit - before.netProfit) * 100) / 100).toBe(-950);
    expect(after.totalRevenue).toBe(before.totalRevenue);

    // The second time: undo the rent. It stops counting everywhere.
    const rev = await request.post(`${API}/ledger/${rentRow.id}/reverse`, { headers, data: { reason: 'entered twice' } });
    expect(rev.ok(), await rev.text()).toBeTruthy();
    expect((await preview(request, headers, a.id)).grossProfitEgp).toBe('350.00');
    expect((await profitability(request, headers, a.id)).profit).toBe(350);
    const undone = await dashboard(request, headers);
    expect(Math.round((undone.totalExpenses - before.totalExpenses) * 100) / 100).toBe(700);
    expect(Math.round((undone.netProfit - before.netProfit) * 100) / 100).toBe(-650);
    // And it cannot be undone twice.
    const again = await request.post(`${API}/ledger/${rentRow.id}/reverse`, { headers, data: { reason: 'again' } });
    expect((await refusal(again)).code).toBe('ENTRY_ALREADY_REVERSED');
  });

  test('TC-INV-58: a sale returned for cash comes off Revenue once and is not an expense', async ({ request }) => {
    const { headers, mk, customer } = await leftoverWorld(request, 'Inv L6 Return');
    const orders: any[] = (await (await request.get(`${API}/sales/orders?customerId=${customer.id}&limit=10`, { headers })).json()).data;
    const order = orders[0];
    await mk('payments', { customerId: customer.id, amount: 2000, currency: 'EGP', orderId: order.id });
    const item = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data.items[0];
    const before = await dashboard(request, headers);
    // Two of the ten come back for cash: 400 of revenue, 200 of cost back on the shelf.
    await mk('returns', { saleOrderId: order.id, reason: 'two came back', refundMethod: 'CASH', items: [{ saleItemId: item.id, qty: 2 }] });
    const after = await dashboard(request, headers);
    const d = (k: string) => Math.round((after[k] - before[k]) * 100) / 100;
    expect(d('totalRevenue')).toBe(-400);
    expect(d('totalCogs')).toBe(-200);
    expect(d('totalExpenses')).toBe(0);
    expect(d('netProfit')).toBe(-200);
  });
});

// ─── L8: goods leave in parts (owner, 2026-10-12) ───────────────────────
// Every rule the departures agreed gets a test here (CLAUDE.md §1): what can
// leave, when it can, what can come after it, and that every unit is still
// in exactly one place.

test.describe('Goods that leave in parts', () => {
  const ago = (n: number) => dayFromNow(-n);

  /** A China cycle, 40 ordered 60 days ago, both legs recorded, nothing departed. */
  async function china(request: APIRequestContext) {
    const { headers, mk } = await apiCtx(request);
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const product = await mk('products', { name: `InvL8 ${stamp} Part`, minStock: 0 });
    const supplier = await mk('suppliers', { name: `InvL8 ${stamp} Sup`, country: 'CN' });
    const cycle = await mk('cycles', { originType: 'CHINA', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: ago(60),
      items: [{ productId: product.id, orderedQty: 40, unitPrice: 100 }],
    });
    const legs = [
      await mk(`cycles/${cycle.id}/shipping-legs`, { sequence: 1, origin: 'Guangzhou, CN', destination: 'Dubai, UAE', costBasis: 'FLAT', amount: 400, currency: 'EGP', fxRateToEgp: 1 }),
      await mk(`cycles/${cycle.id}/shipping-legs`, { sequence: 2, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1 }),
    ];
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const item = (full.data ?? full).purchaseOrders[0].items[0];
    const call = async (path: string, data: unknown) => {
      const res = await request.post(`${API}/${path}`, { headers, data });
      const body = await res.json().catch(() => ({}));
      return { status: res.status(), code: body?.error?.code, body };
    };
    const lines = (qty: number) => [{ purchaseOrderItemId: item.id, qty }];
    const depart = (legIdx: number, day: string, qty?: number) =>
      call(`shipping/legs/${legs[legIdx].id}/departures`, { departedOn: day, ...(qty === undefined ? {} : { lines: lines(qty) }) });
    const deliver = (legIdx: number, day: string, qty: number) =>
      call(`shipping/legs/${legs[legIdx].id}/deliveries`, { arrivedOn: day, lines: lines(qty) });
    const lose = (legIdx: number, qty: number) => call(`shipping/legs/${legs[legIdx].id}/losses`, { lines: lines(qty) });
    const shipment = async () => {
      const r = await (await request.get(`${API}/cycles/${cycle.id}/shipment`, { headers })).json();
      return r.data ?? r;
    };
    return { headers, mk, cycle, legs, item, depart, deliver, lose, shipment };
  }

  test('TC-INV-L8-01: a leg never sends on more than entered it — on leg 1 more than was ordered, on leg 2 more than leg 1 delivered', async ({ request }) => {
    const w = await china(request);
    expect((await w.depart(0, ago(30), 41)).code).toBe('DEPARTURE_EXCEEDS_WAITING');
    expect((await w.depart(0, ago(30), 40)).status).toBeLessThan(300);
    expect((await w.depart(0, ago(29), 1)).code).toBe('DEPARTURE_EXCEEDS_WAITING');
    await w.deliver(0, ago(20), 25);
    expect((await w.depart(1, ago(18), 26)).code).toBe('DEPARTURE_EXCEEDS_WAITING');
    expect((await w.depart(1, ago(18), 25)).status).toBeLessThan(300);
    const s = await w.shipment();
    for (const leg of s.legs) {
      for (const l of leg.lines) expect(l.departed, `leg ${leg.sequence}`).toBeLessThanOrEqual(l.entered);
    }
  });

  test('TC-INV-L8-02: only what left arrives or is lost — delivered plus lost never exceeds what left', async ({ request }) => {
    const w = await china(request);
    expect((await w.deliver(0, ago(20), 1)).code).toBe('LEG_NOT_DEPARTED');
    expect((await w.lose(0, 1)).code).toBe('LOSS_EXCEEDS_IN_TRANSIT');
    await w.depart(0, ago(30), 10);
    expect((await w.deliver(0, ago(20), 11)).code).toBe('DELIVERY_EXCEEDS_IN_TRANSIT');
    await w.deliver(0, ago(20), 7);
    expect((await w.lose(0, 4)).code).toBe('LOSS_EXCEEDS_IN_TRANSIT');
    await w.lose(0, 3);
    const leg1 = (await w.shipment()).legs[0].lines[0];
    expect(leg1.delivered + leg1.lost).toBeLessThanOrEqual(leg1.departed);
    expect(leg1.atOrigin).toBe(30);
  });

  test('TC-INV-L8-03: nothing leaves before it could be there — before the order, or before leg 1 brought it to Dubai — nor arrives before it left', async ({ request }) => {
    const w = await china(request);
    expect((await w.depart(0, ago(61), 5)).code).toBe('DEPARTURE_BEFORE_ORDER');
    await w.depart(0, ago(40), 10);
    await w.depart(0, ago(20), 30);
    // On day 30-ago only the first 10 had left.
    expect((await w.deliver(0, ago(30), 11)).code).toBe('DELIVERY_BEFORE_GOODS_LEFT');
    await w.deliver(0, ago(30), 10);
    expect((await w.depart(1, ago(31), 1)).code).toBe('DEPARTURE_BEFORE_ARRIVAL');
    expect((await w.depart(1, ago(30), 10)).status).toBeLessThan(300);
  });

  test('TC-INV-L8-04: nothing departs, and nothing is undone, on a cycle that is cancelled', async ({ request }) => {
    const w = await china(request);
    await w.mk(`cycles/${w.cycle.id}/transition`, { status: 'CANCELLED' });
    expect((await w.depart(0, ago(10), 1)).code).toBe('CYCLE_CLOSED');
    expect((await w.shipment()).legs.flatMap((l: any) => l.departures)).toEqual([]);
  });

  test('TC-INV-L8-05: whatever happened in whatever order, every unit is in exactly one place and the places add up to what was ordered', async ({ request }) => {
    const w = await china(request);
    await w.depart(0, ago(40), 25);
    await w.deliver(0, ago(30), 20);
    await w.lose(0, 2);
    await w.depart(0, ago(29), 10);
    await w.depart(1, ago(25), 12);
    await w.deliver(1, ago(10), 9);
    await w.lose(1, 1);
    const s = await w.shipment();
    const t = s.totals;
    expect(t.atOrigin + t.onTheWay + t.waiting + t.received + t.lost).toBe(t.ordered);
    expect(t.ordered).toBe(40);
    // Per leg: entered = waiting at origin + on the way + delivered + lost (the last leg's
    // delivered is waiting or received), never a unit short or spare.
    for (const leg of s.legs) {
      const l = leg.lines[0];
      expect(l.atOrigin + l.onTheWay + l.delivered + l.lost, `leg ${leg.sequence}`).toBe(l.entered);
    }
  });
});

// ─── Costs with no cycle are the core partners' (owner, 2026-10-11, and again 2026-12-22) ─
// Between 2026-11-08 and 2026-12-22 they were shared to the running cycles instead.
// Every rule the owner agreed gets its guard here (CLAUDE.md §1). Running
// costs are the whole business's, so each test reads what is already waiting
// and asserts on what its own payout changes.

test.describe('Running costs come out of the core partners’ payouts (§8, 2026-12-22)', () => {
  const dashboard = async (request: APIRequestContext, headers: any) =>
    (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;
  const pay = async (request: APIRequestContext, headers: any, id: string) => {
    const res = await request.post(`${API}/settlements/${id}/pay`, { headers, data: {} });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const reverse = async (request: APIRequestContext, headers: any, id: string) => {
    const res = await request.post(`${API}/settlements/${id}/reverse`, { headers, data: { reason: 'paid the wrong figures' } });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const line = (s: any, userId: string) =>
    s.breakdown.participants.find((p: any) => s.lines.find((l: any) => l.participantId === p.participantId)?.participant?.partnerUserId === userId);

  test('TC-INV-59: a cost is charged once in total — each partner his own share, the next payout takes nothing more of it, and taken + waiting is always what was spent', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const b = user('shady@motoparts.com');
    await recordCost(request, headers, { amount: 3000, note: `inv59 ${Date.now()}` });
    const before = await runningCosts(request, headers);
    const owedA = waitingFor(before, a.id);
    expect(owedA, 'A owes something').toBeGreaterThan(0);

    // A and B fund it heavily, so both payouts cover all they owe.
    const first = await soldOutCycle(request, 'Inv RC First', [[a.id, 'CORE_PARTNER', 60000], [b.id, 'CORE_PARTNER', 40000]]);
    const id1 = await approved(first.mk, first.cycle.id);
    await pay(request, headers, id1);
    const after = await runningCosts(request, headers);
    expect(waitingFor(after, a.id)).toBe(0);
    expect(waitingFor(after, b.id)).toBe(0);
    expect(cents(Number(after.chargedEgp) + Number(after.waitingEgp))).toBe(cents(after.spentEgp));
    const s1 = await settlement(request, headers, id1);
    expect(cents(line(s1, a.id).runningCostsEgp)).toBe(-cents(owedA));

    // The second payout to A, from another cycle: nothing left of his to take.
    const second = await soldOutCycle(request, 'Inv RC Second', [[a.id, 'CORE_PARTNER', 10000]]);
    const id2 = await approved(second.mk, second.cycle.id);
    await pay(request, headers, id2);
    const s2 = await settlement(request, headers, id2);
    expect(line(s2, a.id).runningCostsStatus).toBe('none');
    expect(cents((await runningCosts(request, headers)).chargedEgp)).toBe(cents(after.chargedEgp));
  });

  test('TC-INV-60: reversing the settlement puts its running costs back to waiting, and its ledger rows net to nothing', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    await recordCost(request, headers, { amount: 900, category: 'utilities' });
    const before = await runningCosts(request, headers);
    const w = await soldOutCycle(request, 'Inv RC Reverse', [[a.id, 'CORE_PARTNER', 50000]]);
    const id = await approved(w.mk, w.cycle.id);
    const cash0 = (await dashboard(request, headers)).cashOnHand;
    await pay(request, headers, id);
    expect(waitingFor(await runningCosts(request, headers), a.id)).toBe(0);
    await reverse(request, headers, id);
    const back = await runningCosts(request, headers);
    expect(cents(waitingFor(back, a.id))).toBe(cents(waitingFor(before, a.id)));
    expect(cents(back.chargedEgp)).toBe(cents(before.chargedEgp));
    expect(cents((await dashboard(request, headers)).cashOnHand)).toBe(cents(cash0));
    const rows = await settlementRows(request, headers, id);
    const net = rows.filter((r) => r.category === 'running_cost_share').reduce((s, r) => s + (r.direction === 'INFLOW' ? 1 : -1) * Number(r.amount), 0);
    expect(rows.some((r) => r.category === 'running_cost_share')).toBe(true);
    expect(cents(net)).toBe(0);
  });

  test('TC-INV-61: a temporary investor is never charged, however big his payout; a partner’s cash out is his payout less his share', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const investor = user('investor@motoparts.com');
    await recordCost(request, headers, { amount: 1200, category: 'salaries' });
    const owedA = waitingFor(await runningCosts(request, headers), a.id);
    const w = await soldOutCycle(request, 'Inv RC Investor', [[a.id, 'CORE_PARTNER', 20000], [investor.id, 'TEMP_INVESTOR', 80000, 10]]);
    const id = await approved(w.mk, w.cycle.id);
    const cash0 = (await dashboard(request, headers)).cashOnHand;
    await pay(request, headers, id);
    const s = await settlement(request, headers, id);
    const inv = s.breakdown.participants.find((p: any) => p.type === 'TEMP_INVESTOR');
    expect(inv.runningCostsStatus).toBe('none');
    expect(inv.runningCostsEgp).toBe('0.00');
    // 2,000 profit, 80% his: 1,600, less a 10% fee of 160 → 1,440 + 80,000.
    expect(inv.paidEgp).toBe('81440.00');
    const pa = line(s, a.id);
    // 20,000 + 400 + the 160 fee, less his share of what was waiting.
    expect(cents(pa.paidEgp)).toBe(cents(20560 - owedA));
    const payouts = (await settlementRows(request, headers, id)).filter((r) => r.type === 'SETTLEMENT_PAYOUT');
    expect(payouts.map((r) => cents(r.amount)).sort((x, y) => x - y)).toEqual([cents(pa.paidEgp), cents(inv.paidEgp)].sort((x, y) => x - y));
    // Cash leaves for exactly what was handed over.
    const cash1 = (await dashboard(request, headers)).cashOnHand;
    expect(cents(cash0) - cents(cash1)).toBe(cents(pa.paidEgp) + cents(inv.paidEgp));
  });

  test('TC-INV-62: a cost charged to a cycle is that cycle’s, never a running cost; rent never touches a cycle’s profit', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const w = await soldOutCycle(request, 'Inv RC Profit', [[a.id, 'CORE_PARTNER', 5000]]);
    const preview = async () => (await (await request.get(`${API}/settlements/preview/${w.cycle.id}`, { headers })).json()).data.grossProfitEgp;
    expect(await preview()).toBe('2000.00');
    const spent0 = (await runningCosts(request, headers)).spentEgp;
    await recordCost(request, headers, { amount: 500, category: 'extra_freight', cycleId: w.cycle.id });
    expect((await runningCosts(request, headers)).spentEgp, 'a cycle cost is not spent as running costs').toBe(spent0);
    expect(await preview()).toBe('1500.00');
    await recordCost(request, headers, { amount: 7000 });
    expect(await preview(), 'rent never moves a cycle’s profit').toBe('1500.00');
    const id = await approved(w.mk, w.cycle.id);
    await pay(request, headers, id);
    const s = await settlement(request, headers, id);
    expect(Number(s.grossProfitEgp)).toBe(1500);
    expect(s.breakdown.costs).toEqual([{ kind: 'charge', category: 'extra_freight', amountEgp: '500.00' }]);
  });

  test('TC-INV-63: a running cost already taken from a payout cannot be reversed until that settlement is; a period that ends before it starts is refused; an investor cannot read them', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const rent = await recordCost(request, headers, { amount: 600 });
    const w = await soldOutCycle(request, 'Inv RC Undo', [[a.id, 'CORE_PARTNER', 50000]]);
    const id = await approved(w.mk, w.cycle.id);
    await pay(request, headers, id);
    const refused = await request.post(`${API}/ledger/${rent.id}/reverse`, { headers, data: { reason: 'wrong month' } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).error.code).toBe('RUNNING_COST_CHARGED');
    await reverse(request, headers, id);
    const allowed = await request.post(`${API}/ledger/${rent.id}/reverse`, { headers, data: { reason: 'wrong month' } });
    expect(allowed.ok(), await allowed.text()).toBeTruthy();

    const backwards = await request.get(`${API}/settlements/running-costs?from=2026-09-30&to=2026-07-01`, { headers });
    expect(backwards.status()).toBe(400);
    expect((await backwards.json()).error.code).toBe('DATE_RANGE_REVERSED');
    for (const caller of await refusedCallers(request, 'inv63')) {
      const r = await request.get(`${API}/settlements/running-costs`, { headers: caller.headers });
      expect(r.status(), caller.who).toBe(403);
      expect((await r.json()).error.code, caller.who).toBe(caller.code);
    }
  });

  test('TC-INV-64: cash on hand counts only cash handed back — a 300 cash refund is 300, a credit-note return is nothing', async ({ request }) => {
    const { headers, mk, customer } = await leftoverWorld(request, 'Inv L7 Cash');
    const order = ((await (await request.get(`${API}/sales/orders?customerId=${customer.id}&limit=10`, { headers })).json()).data as any[])[0];
    // 1,500 of the 2,000 paid, so 500 is still owed: a credit note can only lower
    // what is owed (§5, 2026-11-06), and paid in full the credit step is refused.
    await mk('payments', { customerId: customer.id, amount: 1500, currency: 'EGP', orderId: order.id });
    const item = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data.items[0];
    const cash = async () => cents((await dashboard(request, headers)).cashOnHand);
    const c0 = await cash();
    // One pad back for cash: 200 handed over.
    await mk('returns', { saleOrderId: order.id, reason: 'one came back for cash', refundMethod: 'CASH', items: [{ saleItemId: item.id, qty: 1 }] });
    const c1 = await cash();
    expect(c0 - c1).toBe(cents(200));
    await mk('returns', { saleOrderId: order.id, reason: 'one more, on credit', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 1 }] });
    expect(await cash()).toBe(c1);
  });

  // Owner 2026-11-06: the dashboard's Cash from sales — payments not reversed,
  // less cash refunded (api common/cash-from-sales.ts). Written with the
  // feature; not yet run (the owner asked for no e2e runs that day).
  test('TC-INV-64b: cash from sales — a payment in, a cash refund out once, a credit note nothing, a reversed payment gone', async ({ request }) => {
    const { headers, mk, customer } = await leftoverWorld(request, 'Inv Cash Sales');
    const order = ((await (await request.get(`${API}/sales/orders?customerId=${customer.id}&limit=10`, { headers })).json()).data as any[])[0];
    const fromSales = async () => cents((await dashboard(request, headers)).cashFromSalesEgp);
    const s0 = await fromSales();
    const first = await mk('payments', { customerId: customer.id, amount: 1000, currency: 'EGP', orderId: order.id });
    expect((await fromSales()) - s0).toBe(cents(1000));
    await mk('payments', { customerId: customer.id, amount: 500, currency: 'EGP', orderId: order.id });
    const s1 = await fromSales();
    expect(s1 - s0).toBe(cents(1500));
    const item = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data.items[0];
    await mk('returns', { saleOrderId: order.id, reason: 'one back for cash', refundMethod: 'CASH', items: [{ saleItemId: item.id, qty: 1 }] });
    const s2 = await fromSales();
    expect(s1 - s2, 'a 200 cash refund is 200 off, not 400').toBe(cents(200));
    await mk('returns', { saleOrderId: order.id, reason: 'one more, on credit', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 1 }] });
    expect(await fromSales(), 'a credit note hands no cash back').toBe(s2);
    const rev = await request.post(`${API}/payments/${first.id}/reverse`, { headers, data: { reason: 'bounced' } });
    expect(rev.ok(), await rev.text()).toBeTruthy();
    expect(s2 - (await fromSales()), 'a reversed payment was never collected').toBe(cents(1000));
  });
});

// ─── L7 alignment review (2026-10-12): a cost's shares are fixed on its own day,
// and the guards the review asked to see named.

test.describe('A running cost’s shares are fixed on its own day (§8)', () => {
  const pay = async (request: APIRequestContext, headers: any, id: string) => {
    const res = await request.post(`${API}/settlements/${id}/pay`, { headers, data: {} });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const setStatus = async (request: APIRequestContext, headers: any, id: string, status: string) => {
    const res = await request.put(`${API}/users/${id}`, { headers, data: { status } });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const shareOf = (rc: any, userId: string) => Number(rc.partners.find((p: any) => p.userId === userId)?.shareEgp ?? 0);
  /** The seeded partners have been partners since January, as the real three have. */
  const partnersSinceJanuary = () =>
    psqlStdin(`UPDATE partners SET created_at = '2026-01-01T08:00:00Z' WHERE user_id IN (SELECT id FROM users WHERE email IN ('abdallah@motoparts.com','shady@motoparts.com','fares@motoparts.com'));`);

  test('TC-INV-65: C leaves with his share unpaid — A and B are never charged more than their own share, and C’s stays waiting, shown as his', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    // The seed's partners by name since 2026-10-19 (partner.a/b/c until then).
    const [a, b, c] = ['abdallah', 'shady', 'fares'].map((x) => user(`${x}@motoparts.com`));
    const before = await runningCosts(request, headers);
    await recordCost(request, headers, { amount: 900 });
    const after = await runningCosts(request, headers);
    const owed = (u: any) => shareOf(after, u.id) - shareOf(before, u.id);
    expect(cents(owed(c)), 'C owes a share of it').toBeGreaterThan(0);

    // The three funded a cycle together; C leaves before it is paid out.
    const w = await soldOutCycle(request, 'Inv RC Leaves', [[a.id, 'CORE_PARTNER', 50000], [b.id, 'CORE_PARTNER', 50000], [c.id, 'CORE_PARTNER', 50000]]);
    const id = await approved(w.mk, w.cycle.id);
    await setStatus(request, headers, c.id, 'SUSPENDED');
    try {
      const waitingA = waitingFor(after, a.id);
      const waitingB = waitingFor(after, b.id);
      await pay(request, headers, id);
      const s = await settlement(request, headers, id);
      const lineOf = (uid: string) => s.breakdown.participants.find((p: any) => s.lines.find((l: any) => l.participantId === p.participantId)?.participant?.partnerUserId === uid);
      // Each takes exactly what he himself owed — not a penny of C's.
      expect(cents(lineOf(a.id).runningCostsEgp)).toBe(-cents(waitingA));
      expect(cents(lineOf(b.id).runningCostsEgp)).toBe(-cents(waitingB));
      expect(lineOf(c.id).runningCostsStatus, 'C, no longer a partner, is not charged').toBe('none');
      const now = await runningCosts(request, headers);
      const cRow = now.partners.find((p) => p.userId === c.id) as any;
      expect(cRow, 'C still listed while he owes').toBeTruthy();
      expect(cRow.active).toBe(false);
      expect(cents(cRow.waitingEgp)).toBeGreaterThanOrEqual(cents(owed(c)));
      expect(cents(shareOf(now, a.id))).toBe(cents(shareOf(after, a.id)));
    } finally {
      await setStatus(request, headers, c.id, 'ACTIVE');
    }
  });

  test('TC-INV-66: D joins after the cost’s day — he is never charged for it; a cost on his watch is his too', async ({ request }) => {
    const { headers } = await apiCtx(request);
    partnersSinceJanuary();
    const stamp = `${Date.now()}`;
    const email = `inv66-partner-${stamp}@motoparts.com`;
    const made = await request.post(`${API}/auth/register`, { headers, data: { email, password: PASSWORD, displayName: `Partner D ${stamp}`, role: 'CORE_PARTNER' } });
    expect(made.ok(), await made.text()).toBeTruthy();
    const user = await usersByEmail(request, headers);
    const d = user(email);
    await recordCost(request, headers, { amount: 1200, occurredOn: dayFromNow(-2) });
    expect(shareOf(await runningCosts(request, headers, { from: dayFromNow(-2), to: dayFromNow(-2) }), d.id)).toBe(0);
    const w = await soldOutCycle(request, 'Inv RC Joins', [[d.id, 'CORE_PARTNER', 50000]]);
    const id = await approved(w.mk, w.cycle.id);
    await pay(request, headers, id);
    const s = await settlement(request, headers, id);
    expect(s.breakdown.participants[0].runningCostsStatus, 'D is charged nothing of a cost before his day').toBe('none');
    // A cost on his watch is his too.
    await recordCost(request, headers, { amount: 400, category: 'utilities' });
    expect(shareOf(await runningCosts(request, headers, { from: dayFromNow(0), to: dayFromNow(0) }), d.id)).toBeGreaterThan(0);
    // He leaves again, so later tests share among the seeded three.
    await setStatus(request, headers, d.id, 'INACTIVE');
  });

  test('TC-INV-67: a core partner who is also an investor on the cycle — only his core-partner line is charged', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    await recordCost(request, headers, { amount: 600 });
    const w = await soldOutCycle(request, 'Inv RC Both', [[a.id, 'CORE_PARTNER', 20000], [a.id, 'TEMP_INVESTOR', 30000, 0]]);
    const id = await approved(w.mk, w.cycle.id);
    await pay(request, headers, id);
    const s = await settlement(request, headers, id);
    const byType = (t: string) => s.breakdown.participants.find((p: any) => p.type === t);
    expect(byType('CORE_PARTNER').runningCostsStatus).toBe('charged');
    expect(byType('TEMP_INVESTOR').runningCostsStatus).toBe('none');
    expect(s.lines.filter((l: any) => l.component === 'RUNNING_COSTS').map((l: any) => l.participant.participantType)).toEqual(['CORE_PARTNER']);
  });

  test('TC-INV-68: a running_cost_share is never typed by hand, and one cannot be reversed on its own', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    for (const kind of ['EXPENSE', 'OTHER_INCOME']) {
      const r = await request.post(`${API}/ledger`, { headers, data: { kind, category: 'running_cost_share', amount: 100, currency: 'EGP' } });
      expect(r.status(), kind).toBe(400);
      expect((await r.json()).error.code, kind).toBe('LEDGER_CATEGORY_NOT_MANUAL');
    }
    await recordCost(request, headers, { amount: 300 });
    const w = await soldOutCycle(request, 'Inv RC Memo', [[a.id, 'CORE_PARTNER', 20000]]);
    const id = await approved(w.mk, w.cycle.id);
    await pay(request, headers, id);
    const memo = (await settlementRows(request, headers, id)).find((r) => r.category === 'running_cost_share');
    expect(memo).toBeTruthy();
    const rev = await request.post(`${API}/ledger/${memo.id}/reverse`, { headers, data: { reason: 'undo it alone' } });
    expect(rev.status()).toBe(400);
    expect((await rev.json()).error.code).toBe('ENTRY_OWNED_ELSEWHERE');
  });

  test('TC-INV-68b: two costs with no cycle, two open cycles, one with nothing sold — neither profit moves, and the empty one shows no loss (owner 2026-12-22: "why profit -430")', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const sold = await soldOutCycle(request, 'Inv RC Open', [[a.id, 'CORE_PARTNER', 5000]]);
    const empty = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP', participants: [{ participantType: 'CORE_PARTNER', partnerUserId: a.id, contributionAmount: 1000 }] });
    const profit = async (id: string) =>
      (await (await request.get(`${API}/settlements/preview/${id}`, { headers })).json()).data.grossProfitEgp;
    expect([await profit(sold.cycle.id), await profit(empty.id)]).toEqual(['2000.00', '0.00']);
    const net = async () => Number((await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data.netProfit);
    const before = await net();
    await recordCost(request, headers, { amount: 215 });
    await recordCost(request, headers, { amount: 645 });
    expect([await profit(sold.cycle.id), await profit(empty.id)]).toEqual(['2000.00', '0.00']);
    expect(cents(before - (await net())), 'the business bears it, once').toBe(cents(860));
  });

  test('TC-INV-68c: a partner cannot take early the profit his waiting costs will take', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const w = await soldOutCycle(request, 'Inv RC Early', [[a.id, 'CORE_PARTNER', 5000]]);
    await w.mk('payments', { customerId: w.customer.id, amount: 3000, currency: 'EGP', orderId: w.order.id });
    const cost = await recordCost(request, headers, { amount: 400 });
    const waits = waitingFor(await runningCosts(request, headers), a.id);
    expect(waits).toBeGreaterThan(0);
    const take = (amountEgp: number) =>
      request.post(`${API}/cycles/${w.cycle.id}/profit-draws`, { headers, data: { partnerUserId: a.id, amountEgp } });
    const over = await take(Math.round((2000 - waits + 0.01) * 100) / 100);
    expect(over.status()).toBe(400);
    expect((await over.json()).error).toMatchObject({ code: 'PROFIT_DRAW_OVER_AVAILABLE' });
    const undone = await request.post(`${API}/ledger/${cost.id}/reverse`, { headers, data: { reason: 'typed twice' } });
    expect(undone.ok(), await undone.text()).toBeTruthy();
  });

  test('TC-INV-69: Mark paid and reversal — refused to an investor and to the office with a code, done by a core partner', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const stamp = `${Date.now()}`;
    const email = `inv69-office-${stamp}@motoparts.com`;
    const made = await request.post(`${API}/auth/register`, { headers, data: { email, password: PASSWORD, displayName: `Office ${stamp}`, role: 'ADMIN_SUPPORT' } });
    expect(made.ok(), await made.text()).toBeTruthy();
    const office = { Authorization: `Bearer ${(await (await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } })).json()).data.accessToken}` };
    const callers = [{ who: 'ADMIN_SUPPORT', headers: office, code: 'ROLE_NOT_ALLOWED' }, ...(await refusedCallers(request, 'inv69'))];
    const w = await soldOutCycle(request, 'Inv L7 Who', [[a.id, 'CORE_PARTNER', 20000]]);
    const id = await approved(w.mk, w.cycle.id);
    for (const caller of callers) {
      const r = await request.post(`${API}/settlements/${id}/pay`, { headers: caller.headers, data: {} });
      expect(r.status(), `pay: ${caller.who}`).toBe(403);
      expect((await r.json()).error.code, `pay: ${caller.who}`).toBe(caller.code);
    }
    expect((await settlement(request, headers, id)).status).toBe('APPROVED');
    await pay(request, headers, id);
    for (const caller of callers) {
      const r = await request.post(`${API}/settlements/${id}/reverse`, { headers: caller.headers, data: { reason: 'not mine to undo' } });
      expect(r.status(), `reverse: ${caller.who}`).toBe(403);
      expect((await r.json()).error.code, `reverse: ${caller.who}`).toBe(caller.code);
    }
    expect((await settlement(request, headers, id)).status).toBe('PAID');
    const ok = await request.post(`${API}/settlements/${id}/reverse`, { headers, data: { reason: 'the partner undoes it' } });
    expect(ok.ok(), await ok.text()).toBeTruthy();
    expect((await settlement(request, headers, id)).status).toBe('REVERSED');
  });
});

test.describe('A corrected leg cost re-costs the cycle, and nothing disagrees afterwards (§2, 2026-10-17)', () => {
  /** A UAE-direct cycle: 10 ordered at 10, a leg at 0, everything received, 4 sold. */
  async function soldWithLegAtZero(request: APIRequestContext) {
    const { headers, mk, product, supplier, customer } = await ctx(request);
    const cycle = await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' });
    await mk(`cycles/${cycle.id}/purchases`, {
      supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: dayFromNow(-30),
      items: [{ productId: product.id, orderedQty: 10, unitPrice: 10 }],
    });
    const leg = await mk(`cycles/${cycle.id}/shipping-legs`, {
      sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', provider: 'Inv Freight',
      costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
      departedOn: dayFromNow(-20), arrivedOn: dayFromNow(-5),
    });
    for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
      await mk(`cycles/${cycle.id}/transition`, { status });
    }
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const poItem = (full.data ?? full).purchaseOrders[0].items[0];
    await mk('receipts/verify', { cycleId: cycle.id, items: [{ purchaseOrderItemId: poItem.id, productId: product.id, receivedQty: 10 }] });
    const order = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity: 4, unitPrice: 50, discount: 0 }],
    });
    await mk(`sales/orders/${order.id}/confirm`, { version: order.version });
    return { headers, cycle, leg, poItem };
  }

  test('TC-INV-70: after a correction every sale of the cycle costs what its batch now costs, and the purchase rows re-sum to the landed cost', async ({ request }) => {
    const { headers, cycle, leg } = await soldWithLegAtZero(request);
    const res = await request.put(`${API}/shipping/legs/${leg.id}`, { headers, data: { costBasis: 'FLAT', amount: 50 } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const disagreeing = psqlQuery(`
      SELECT count(*) FROM sale_item_allocations a JOIN inventory_batches b ON b.id = a.inventory_batch_id
       WHERE b.cycle_id = '${cycle.id}' AND (a.unit_cost_egp <> b.landed_unit_cost_egp OR a.cogs_egp <> round(a.qty * b.landed_unit_cost_egp, 2))`);
    expect(Number(disagreeing.trim())).toBe(0);
    const purchases = psqlQuery(`SELECT sum(amount) FROM financial_transactions WHERE cycle_id = '${cycle.id}' AND type = 'PURCHASE_COST'`);
    // 100 of goods and the 50 fee.
    expect(Number(purchases.trim())).toBe(150);
  });

  test('TC-INV-71: a correction once a settlement is drafted is refused by its code and moves nothing', async ({ request }) => {
    const { headers, cycle, leg } = await soldWithLegAtZero(request);
    psqlStdin(`INSERT INTO settlements (id, cycle_id, status, updated_at) VALUES (gen_random_uuid(), '${cycle.id}', 'DRAFT', now());`);
    const res = await request.put(`${API}/shipping/legs/${leg.id}`, { headers, data: { costBasis: 'FLAT', amount: 50 } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.code).toBe('LEG_COST_LOCKED_SETTLEMENT');
    const unit = psqlQuery(`SELECT landed_unit_cost_egp FROM inventory_batches WHERE cycle_id = '${cycle.id}'`);
    expect(Number(unit.trim())).toBe(10);
  });
});

test.describe('Samples left at a shop are not a sale (§4, samples at shops, 2026-10-18)', () => {
  /** Samples of `qty` units of a stocked product left at the context's shop. */
  async function samplesLeft(request: APIRequestContext, qty = 3) {
    const c = await ctx(request);
    await c.stockUp(10);
    const order = await c.mk('sales/orders', {
      samples: true, customerId: c.customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: c.product.id, quantity: qty }],
    });
    return { ...c, order };
  }
  const code = async (res: { json(): Promise<any> }) => (await res.json())?.error?.code;
  const dashboard = async (request: APIRequestContext, headers: any) => {
    const body = await (await request.get(`${API}/analytics/dashboard`, { headers })).json();
    return body.data ?? body;
  };

  test('TC-INV-72: samples owe nothing and add nothing to revenue or receivables; a payment against them is refused by its code', async ({ request }) => {
    const first = await ctx(request);
    const before = await dashboard(request, first.headers);
    const { headers, customer, order } = await samplesLeft(request);
    expect(order.status).toBe('SAMPLES');
    expect(Number(order.total)).toBe(0);
    const after = await dashboard(request, headers);
    expect(after.totalRevenue).toBe(before.totalRevenue);
    expect(after.receivables).toBe(before.receivables);
    const shop = await (await request.get(`${API}/customers/${customer.id}`, { headers })).json();
    expect(Number((shop.data ?? shop).outstandingBalance)).toBe(0);
    const res = await request.post(`${API}/payments`, {
      headers,
      data: { customerId: customer.id, amount: 10, currency: 'EGP', method: 'CASH', orderId: order.id },
    });
    expect(res.status()).toBe(400);
    expect(await code(res)).toBe('SAMPLES_NOT_PAYABLE');
  });

  test('TC-INV-73: completing a sale from samples with more than went out and the shelf holds, or with nothing on it, is refused by its code; completing twice is refused the second time', async ({ request }) => {
    // 10 received, 3 out as samples: 7 on the shelf, so at most 10 can be sold.
    const { headers, order, product } = await samplesLeft(request, 3);
    const convert = (items: unknown[]) =>
      request.post(`${API}/sales/orders/${order.id}/samples/convert`, { headers, data: { items } });
    const line = (quantity: number) => ({ productId: product.id, quantity, unitPrice: 50 });
    const tooMany = await convert([line(11)]);
    expect(tooMany.status()).toBe(400);
    expect(await code(tooMany)).toBe('SAMPLES_EXTRA_NOT_IN_STOCK');
    expect(await code(await convert([]))).toBe('SAMPLES_NOTHING_KEPT');
    const sold = await convert([line(4)]);
    expect(sold.ok()).toBeTruthy();
    expect(Number((await sold.json()).data.total)).toBe(200);
    expect(await code(await convert([line(4)]))).toBe('SAMPLES_ALREADY_DECIDED');
  });

  test('TC-INV-74: a cycle with units out as samples cannot be settled', async ({ request }) => {
    const { headers, order } = await samplesLeft(request, 2);
    const detail = await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json();
    const cycleId = (detail.data ?? detail).items[0].allocations[0].inventoryBatch.cycleId;
    const res = await request.post(`${API}/settlements/calculate/${cycleId}`, { headers });
    expect(res.status()).toBe(400);
    expect(await code(res)).toBe('CYCLE_HAS_SAMPLES_OUT');
  });
});

// ─── Rules agreed 2026-10-18, pinned 2026-10-19 ──────────────────────────

/**
 * A cycle of `qty` units landed at 10 each (EGP, a free leg), every unit
 * received, funded by partner A so it has a basis to settle on (rule 10).
 * Built the business's way (rule 4): order, leg, walk, check-in.
 */
async function shelfCycle(request: APIRequestContext, label: string, qty = 10) {
  const { headers, mk } = await apiCtx(request);
  const a = (await usersByEmail(request, headers))('abdallah@motoparts.com');
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const product = await mk('products', { name: `${label} ${stamp} Part`, minStock: 0 });
  const supplier = await mk('suppliers', { name: `${label} ${stamp} Supplier`, country: 'AE' });
  const customer = await mk('customers', { displayName: `${label} ${stamp} Shop`, type: 'B2B' });
  const cycle = await mk('cycles', {
    originType: 'UAE_DIRECT', currency: 'EGP',
    participants: [{ participantType: 'CORE_PARTNER', partnerUserId: a.id, contributionAmount: qty * 10 }],
  });
  const po = await mk(`cycles/${cycle.id}/purchases`, {
    supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: dayFromNow(-30),
    items: [{ productId: product.id, orderedQty: qty, unitPrice: 10 }],
  });
  await mk(`cycles/${cycle.id}/shipping-legs`, {
    sequence: 1, origin: 'Dubai, UAE', destination: 'Cairo, Egypt', provider: `${label} Freight`,
    costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1,
    departedOn: dayFromNow(-20), arrivedOn: dayFromNow(-5),
  });
  for (const status of ['FUNDING', 'PURCHASING', 'PREPARING', 'ARRIVED_UAE', 'IN_TRANSIT_TO_EGYPT', 'ARRIVED_EGYPT', 'VERIFICATION']) {
    await mk(`cycles/${cycle.id}/transition`, { status });
  }
  const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  const poItem = (full.data ?? full).purchaseOrders[0].items[0];
  await mk('receipts/verify', { cycleId: cycle.id, items: [{ purchaseOrderItemId: poItem.id, productId: product.id, receivedQty: qty }] });

  /** A confirmed sale of `quantity` at `unitPrice`. */
  const sell = async (quantity: number, unitPrice = 50) => {
    const order = await mk('sales/orders', {
      customerId: customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: product.id, quantity, unitPrice, discount: 0 }],
    });
    await mk(`sales/orders/${order.id}/confirm`, { version: order.version });
    return order;
  };
  /** Samples of `quantity` left at the shop. */
  const leave = (quantity: number) => mk('sales/orders', {
    samples: true, customerId: customer.id, channel: 'B2B', currency: 'EGP',
    items: [{ productId: product.id, quantity }],
  });
  /** The stock screen's reading of this product. */
  const stock = async () => {
    const body = await (await request.get(`${API}/inventory?productId=${product.id}`, { headers })).json();
    const row = (body.data ?? body)[0];
    return { shelf: Number(row.totalStock), atShops: Number(row.atShopsStock), all: Number(row.allStock) };
  };
  /** Units sold: what confirmed sales of this product drew. */
  const sold = () => Number(psqlQuery(`
    SELECT coalesce(sum(a.qty), 0) FROM sale_item_allocations a
      JOIN sale_items i ON i.id = a.sale_item_id JOIN sale_orders o ON o.id = i.sale_order_id
     WHERE i.product_id = '${product.id}' AND o.status IN ('CONFIRMED', 'PARTIALLY_PAID', 'PAID')`).trim());
  const preview = async () => {
    const res = await request.get(`${API}/settlements/preview/${cycle.id}`, { headers });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).data;
  };
  return { headers, mk, cycle, po, product, customer, sell, leave, stock, sold, preview };
}

const dashOf = async (request: APIRequestContext, headers: any) =>
  (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data;
const pnlOf = async (request: APIRequestContext, headers: any, query = '') => {
  const res = await request.get(`${API}/analytics/profit-and-loss${query}`, { headers });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).data;
};
const errCode = async (res: { json(): Promise<any> }) => (await res.json())?.error?.code;

test.describe('Samples are not on the shelf and not sold (§4, samples at shops, 2026-10-18)', () => {
  test('TC-INV-75: every unit received is in exactly one place — shelf + at shops + sold = received — before and after the shop buys some', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Smp Count');
    const samples = await c.leave(3);
    await c.sell(2);
    let s = await c.stock();
    expect(s).toEqual({ shelf: 5, atShops: 3, all: 8 });
    expect(c.sold()).toBe(2);
    expect(s.shelf + s.atShops + c.sold()).toBe(10);
    // The three at the shop cannot be sold a second time from the shelf.
    const tooMany = await attempt(request, c.headers, 'sales/orders', {
      customerId: c.customer.id, channel: 'B2B', currency: 'EGP',
      items: [{ productId: c.product.id, quantity: 6, unitPrice: 50, discount: 0 }],
    });
    expect(tooMany.status, tooMany.message).toBe(400);

    // The shop keeps one of the three: two come back to the shelf, one is sold — once.
    const res = await request.post(`${API}/sales/orders/${samples.id}/samples/convert`, {
      headers: c.headers, data: { items: [{ productId: c.product.id, quantity: 1, unitPrice: 50 }] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    s = await c.stock();
    expect(s).toEqual({ shelf: 7, atShops: 0, all: 7 });
    expect(c.sold()).toBe(3);
    expect(s.shelf + s.atShops + c.sold()).toBe(10);
  });

  // Samples into the current order (§4, owner 2026-10-27). Written, not run.
  test('TC-INV-75b: a sale that buys samples into it moves their units, never a second time and never from another shop — shelf + at shops + sold = received throughout', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Smp Into');
    const samples = await c.leave(3);
    const sale = async (quantity: number, customerId = c.customer.id) => {
      const res = await request.post(`${API}/sales/orders`, {
        headers: c.headers,
        data: {
          customerId, channel: 'B2B', currency: 'EGP', confirm: true,
          items: [{ productId: c.product.id, quantity, unitPrice: 50, discount: 0, fromSamplesOrderId: samples.id }],
        },
      });
      return { status: res.status(), code: res.ok() ? null : await errCode(res) };
    };
    // Another shop cannot buy this shop's samples.
    const other = await c.mk('customers', { displayName: `Inv Smp Into Other ${Date.now()}`, type: 'B2B' });
    const theirs = await sale(1, other.id);
    expect(theirs.status).toBe(400);
    expect(theirs.code).toBe('SAMPLES_OTHER_SHOP');
    // Two of the three: no second draw from the shelf.
    expect((await sale(2)).status).toBe(201);
    let s = await c.stock();
    expect(s).toEqual({ shelf: 7, atShops: 1, all: 8 });
    expect(c.sold()).toBe(2);
    // The last one and one more: the more comes from the shelf, the order closes.
    expect((await sale(2)).status).toBe(201);
    s = await c.stock();
    expect(s).toEqual({ shelf: 6, atShops: 0, all: 6 });
    expect(c.sold()).toBe(4);
    expect(s.shelf + s.atShops + c.sold()).toBe(10);
    // Nothing left to buy from it.
    const again = await sale(1);
    expect(again.status).toBe(400);
    expect(again.code).toBe('SAMPLES_ALREADY_DECIDED');
  });

  test('TC-INV-76: samples written off cost their own cycle exactly their landed cost — in its settlement and in the P&L — and write no ledger row', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Smp WO');
    const other = await shelfCycle(request, 'Inv Smp WO Other');
    await c.sell(4); // 200 of sales at 40 of cost
    await other.sell(4);
    const samples = await c.leave(2); // 2 × 10 landed
    const ledgerBefore = Number(psqlQuery('SELECT count(*) FROM financial_transactions').trim());
    const dashBefore = await dashOf(request, c.headers);
    const pnlBefore = await pnlOf(request, c.headers);
    const otherBefore = await other.preview();

    const res = await request.post(`${API}/sales/orders/${samples.id}/samples/write-off`, { headers: c.headers, data: { reason: 'shop lost them' } });
    expect(res.ok(), await res.text()).toBeTruthy();

    const p = await c.preview();
    expect(cents(p.revenueEgp)).toBe(cents(200));
    expect(cents(p.cogsEgp)).toBe(cents(40));
    expect(cents(p.grossProfitEgp)).toBe(cents(140));
    const line = (p.costs as any[]).find((l) => l.category === 'samples_written_off');
    expect(line, JSON.stringify(p.costs)).toBeTruthy();
    expect(cents(line.amountEgp)).toBe(cents(20));
    // Nobody else's cycle carries it.
    expect((await other.preview()).grossProfitEgp).toBe(otherBefore.grossProfitEgp);

    const dashAfter = await dashOf(request, c.headers);
    expect(cents(dashBefore.netProfit) - cents(dashAfter.netProfit)).toBe(cents(20));
    expect(dashAfter.totalRevenue).toBe(dashBefore.totalRevenue);
    expect(dashAfter.totalCogs).toBe(dashBefore.totalCogs);
    const pnlAfter = await pnlOf(request, c.headers);
    const wo = (d: any) => cents((d.expensesByCategory as any[]).find((e) => e.category === 'samples_written_off')?.amountEgp ?? 0);
    expect(wo(pnlAfter) - wo(pnlBefore)).toBe(cents(20));
    expect(cents(pnlBefore.netProfitEgp) - cents(pnlAfter.netProfitEgp)).toBe(cents(20));
    expect(Number(psqlQuery('SELECT count(*) FROM financial_transactions').trim())).toBe(ledgerBefore);
  });

  test('TC-INV-77: samples out stop the settlement at every step — the plain transition, approve and pay — and the shop deciding lets it through', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Smp Gate');
    await c.sell(4);
    const out = await c.leave(2);
    const t = await request.post(`${API}/cycles/${c.cycle.id}/transition`, { headers: c.headers, data: { status: 'SETTLEMENT' } });
    expect(t.status()).toBe(400);
    expect(await errCode(t)).toBe('CYCLE_HAS_SAMPLES_OUT');
    await c.mk(`sales/orders/${out.id}/samples/return`, {});

    // A draft made while nothing was out; samples left afterwards stop the approval.
    const draft = await c.mk(`settlements/calculate/${c.cycle.id}`, {});
    const late = await c.leave(1);
    const approve = await request.post(`${API}/settlements/${draft.id}/approve`, { headers: c.headers, data: {} });
    expect(approve.status()).toBe(400);
    expect(await errCode(approve)).toBe('CYCLE_HAS_SAMPLES_OUT');
    await c.mk(`sales/orders/${late.id}/samples/return`, {});
    await c.mk(`settlements/${draft.id}/approve`, {});

    // Approved, then samples left: the payout stops on them before anything else.
    await c.leave(1);
    const pay = await request.post(`${API}/settlements/${draft.id}/pay`, { headers: c.headers, data: { acceptRemainingStock: true } });
    expect(pay.status()).toBe(400);
    expect(await errCode(pay)).toBe('CYCLE_HAS_SAMPLES_OUT');
    expect((await settlement(request, c.headers, draft.id)).status).toBe('APPROVED');
  });

  // Return some samples, not all (§4, owner 2026-10-28). Written, not run.
  test('TC-INV-93: part of the samples back — shelf + at shops + sold = received throughout; never more than is out; the gate holds until the rest are decided', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Smp Part');
    const samples = await c.leave(3);
    const back = (quantity: number) =>
      request.post(`${API}/sales/orders/${samples.id}/samples/return`, {
        headers: c.headers, data: { lines: [{ productId: c.product.id, quantity }] },
      });
    let r = await back(4);
    expect(r.status()).toBe(400);
    expect(await errCode(r)).toBe('SAMPLES_RETURN_MORE_THAN_OUT');
    r = await back(0);
    expect(await errCode(r)).toBe('QTY_NOT_POSITIVE');
    expect(await c.stock()).toEqual({ shelf: 7, atShops: 3, all: 10 });

    expect((await back(2)).ok()).toBeTruthy();
    let s = await c.stock();
    expect(s).toEqual({ shelf: 9, atShops: 1, all: 10 });
    expect(s.shelf + s.atShops + c.sold()).toBe(10);
    const t = await request.post(`${API}/cycles/${c.cycle.id}/transition`, { headers: c.headers, data: { status: 'SETTLEMENT' } });
    expect(await errCode(t)).toBe('CYCLE_HAS_SAMPLES_OUT');

    // The last one is bought: sold once, from the sample.
    const buy = await request.post(`${API}/sales/orders/${samples.id}/samples/convert`, {
      headers: c.headers, data: { items: [{ productId: c.product.id, quantity: 1, unitPrice: 50 }] },
    });
    expect(buy.ok(), await buy.text()).toBeTruthy();
    s = await c.stock();
    expect(s).toEqual({ shelf: 9, atShops: 0, all: 9 });
    expect(c.sold()).toBe(1);
    expect(s.shelf + s.atShops + c.sold()).toBe(10);
  });
});

test.describe('Funding stops changing once the split is agreed (§8, owner 2026-10-18)', () => {
  test('TC-INV-78: after approval — a contribution edit, Split equally, a new participant and removing a friend\'s payment are refused by FUNDING_LOCKED_AFTER_SETTLEMENT; recording one is refused too; nothing moves', async ({ request }) => {
    const { headers, mk, cycle, po, lender, partners, stamp } = await friendCycle(request, 'Inv Lock Appr');
    const f = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 30000 });
    await mk(`lender-financings/${f.id}/repayments`, { amountEgp: 390000, rateToEgp: 13 });
    const draft = await mk(`settlements/calculate/${cycle.id}`, {});
    await mk(`settlements/${draft.id}/approve`, {});

    const put = (id: string, data: any) => request.put(`${API}/cycles/participants/${id}`, { headers, data });
    const edit = await put(partners[0].id, { contributionAmount: 99999 });
    expect(edit.status()).toBe(400);
    const body = (await edit.json()).error;
    expect(body.code).toBe('FUNDING_LOCKED_AFTER_SETTLEMENT');
    expect(body.params.reason).toBe('SETTLEMENT_APPROVED');
    // "Split equally" is one equal edit per partner, down the same path.
    for (const p of partners) {
      expect(await errCode(await put(p.id, { contributionAmount: 13000 / partners.length }))).toBe('FUNDING_LOCKED_AFTER_SETTLEMENT');
    }
    const investor = await anInvestorUser(request, headers);
    const add = await request.post(`${API}/cycles/${cycle.id}/participants`, {
      headers, data: { participantType: 'TEMP_INVESTOR', investorUserId: investor.id, contributionAmount: 1000 },
    });
    expect(await errCode(add)).toBe('FUNDING_LOCKED_AFTER_SETTLEMENT');
    const remove = await request.post(`${API}/lender-financings/${f.id}/remove`, { headers, data: { reason: 'late change' } });
    expect(await errCode(remove)).toBe('FUNDING_LOCKED_AFTER_SETTLEMENT');
    // An approved cycle stands at Settlement, which closes it to friends'
    // payments before the funding lock is reached — refused either way.
    const second = await mk('lenders', { name: `Inv Lock Second ${stamp}` });
    const record = await request.post(`${API}/purchases/${po.id}/financings`, { headers, data: { lenderId: second.id, amount: 1 } });
    expect(record.status()).toBe(400);
    expect(['FUNDING_LOCKED_AFTER_SETTLEMENT', 'CYCLE_CLOSED_FOR_FINANCING']).toContain(await errCode(record));

    const now = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data;
    expect(now.participants.length).toBe(partners.length);
    for (const p of partners) {
      const was = p.id === partners[partners.length - 1].id ? 13000 - 4333.33 * (partners.length - 1) : 4333.33;
      expect(cents(now.participants.find((x: any) => x.id === p.id).contributionAmount)).toBe(cents(was));
    }
  });

  test('TC-INV-79: paid and closed — funding is locked; reversing the settlement opens it again', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const a = (await usersByEmail(request, headers))('abdallah@motoparts.com');
    const { mk, cycle } = await soldOutCycle(request, 'Inv Lock Paid', [[a.id, 'CORE_PARTNER', 1000]]);
    const id = await approved(mk, cycle.id);
    const pay = await request.post(`${API}/settlements/${id}/pay`, { headers, data: {} });
    expect(pay.ok(), await pay.text()).toBeTruthy();
    const detail = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data;
    const mine = detail.participants.find((p: any) => p.partnerUserId === a.id);
    const edit = await request.put(`${API}/cycles/participants/${mine.id}`, { headers, data: { contributionAmount: 2000 } });
    expect(edit.status()).toBe(400);
    const err = (await edit.json()).error;
    expect(err.code).toBe('FUNDING_LOCKED_AFTER_SETTLEMENT');
    expect(['SETTLEMENT_PAID', 'CYCLE_CLOSED']).toContain(err.params.reason);

    const rev = await request.post(`${API}/settlements/${id}/reverse`, { headers, data: { reason: 'paid the wrong figures' } });
    expect(rev.ok(), await rev.text()).toBeTruthy();
    const open = await request.put(`${API}/cycles/participants/${mine.id}`, { headers, data: { contributionAmount: 2000 } });
    expect(open.ok(), await open.text()).toBeTruthy();
  });

  test('TC-INV-80: a draft calculated before the funding changed cannot be approved (SETTLEMENT_STALE_FUNDING); calculated again, it can', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const user = await usersByEmail(request, headers);
    const a = user('abdallah@motoparts.com');
    const b = user('shady@motoparts.com');
    const { mk, cycle } = await soldOutCycle(request, 'Inv Stale', [[a.id, 'CORE_PARTNER', 500], [b.id, 'CORE_PARTNER', 500]]);
    const draft = await mk(`settlements/calculate/${cycle.id}`, {});
    const detail = (await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json()).data;
    const pa = detail.participants.find((p: any) => p.partnerUserId === a.id);
    const edit = await request.put(`${API}/cycles/participants/${pa.id}`, { headers, data: { contributionAmount: 900 } });
    expect(edit.ok(), await edit.text()).toBeTruthy();
    const stale = await request.post(`${API}/settlements/${draft.id}/approve`, { headers, data: {} });
    expect(stale.status()).toBe(400);
    expect(await errCode(stale)).toBe('SETTLEMENT_STALE_FUNDING');
    expect((await settlement(request, headers, draft.id)).status).toBe('DRAFT');
    const fresh = await mk(`settlements/calculate/${cycle.id}`, {});
    await mk(`settlements/${fresh.id}/approve`, {});
    expect((await settlement(request, headers, fresh.id)).status).toBe('APPROVED');
  });
});

test.describe('The profit and loss is the dashboard\'s own figures (owner 2026-10-18)', () => {
  test('TC-INV-81: with no period the P&L equals the dashboard exactly, and its buckets add up to the totals', async ({ request }) => {
    // Something to count, so a zero cannot hide a disagreement (rule 10).
    const c = await shelfCycle(request, 'Inv PnL');
    await c.sell(3, 70);
    const dash = await dashOf(request, c.headers);
    const pnl = await pnlOf(request, c.headers);
    expect(pnl.allTime).toBe(true);
    expect(pnl.netProfitEgp).not.toBe(0);
    expect(pnl.salesEgp).toBe(dash.totalRevenue);
    expect(pnl.cogsEgp).toBe(dash.totalCogs);
    expect(pnl.expensesEgp).toBe(dash.totalExpenses);
    expect(pnl.recoveredEgp).toBe(dash.totalRecoveredEgp);
    expect(pnl.otherIncomeEgp).toBe(dash.totalOtherIncomeEgp);
    expect(pnl.exchangeDifferenceEgp).toBe(dash.exchangeDifferenceEgp);
    expect(pnl.netProfitEgp).toBe(dash.netProfit);
    // `buckets` since the P&L redesign (days, weeks or months); `months` before it.
    const parts: any[] = pnl.buckets ?? pnl.months;
    expect(parts.length).toBeGreaterThan(0);
    const sum = (k: string) => parts.reduce((s, b) => s + cents(b[k] ?? 0), 0);
    expect(sum('netProfitEgp')).toBe(cents(pnl.netProfitEgp));
    if (parts[0].salesEgp !== undefined) expect(sum('salesEgp')).toBe(cents(pnl.salesEgp));
    if (parts[0].expensesEgp !== undefined) expect(sum('expensesEgp')).toBe(cents(pnl.expensesEgp));
  });
});

test.describe('A default price is a suggestion, never a set price (§3, owner 2026-10-18)', () => {
  test('TC-INV-82: selling at the default (landed + 20%) or at any other price saves the line\'s price and writes no ProductPrice row; the default stays a default', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv DefPrice');
    const listed = async () => (await (await request.get(`${API}/products/${c.product.id}`, { headers: c.headers })).json()).data.listPrices;
    const before = await listed();
    expect(before.B2B).toMatchObject({ amount: '12.00', source: 'DEFAULT' });

    const atDefault = await c.sell(2, 12);
    const atOther = await c.sell(1, 15);
    const lineOf = async (id: string) => (await (await request.get(`${API}/sales/orders/${id}`, { headers: c.headers })).json()).data.items[0];
    expect(Number((await lineOf(atDefault.id)).unitPrice)).toBe(12);
    expect(Number((await lineOf(atOther.id)).unitPrice)).toBe(15);
    expect(Number(psqlQuery(`SELECT count(*) FROM product_prices WHERE product_id = '${c.product.id}'`).trim())).toBe(0);
    const after = await listed();
    expect(after.B2B.source).toBe('DEFAULT');
    expect(after.B2C?.source ?? 'DEFAULT').toBe('DEFAULT');
  });
});

test.describe('A cancelled order owes nothing and counts in nothing (§4, fixed 2026-10-18)', () => {
  test('TC-INV-83: cancelled after confirming — outstanding 0, the shop owes nothing, revenue, cost, receivables and profit are as before, and it cannot be paid', async ({ request }) => {
    const c = await shelfCycle(request, 'Inv Cancel');
    const owes = async () => Number((await (await request.get(`${API}/customers/${c.customer.id}`, { headers: c.headers })).json()).data.outstandingBalance);
    const dashBefore = await dashOf(request, c.headers);
    const order = await c.sell(2, 250);
    const confirmed = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers: c.headers })).json()).data;
    expect(Number(confirmed.outstanding)).toBe(500);
    expect(await owes()).toBe(500);

    await c.mk(`sales/orders/${order.id}/cancel`, {});
    const after = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers: c.headers })).json()).data;
    expect(after.status).toBe('CANCELLED');
    expect(Number(after.outstanding)).toBe(0);
    expect(await owes()).toBe(0);
    const dashAfter = await dashOf(request, c.headers);
    for (const k of ['totalRevenue', 'totalCogs', 'receivables', 'netProfit']) {
      expect(dashAfter[k], k).toBe(dashBefore[k]);
    }
    expect((await c.stock()).shelf).toBe(10);
    const pay = await request.post(`${API}/payments`, {
      headers: c.headers,
      data: { customerId: c.customer.id, amount: 10, currency: 'EGP', method: 'CASH', orderId: order.id },
    });
    expect(pay.status()).toBe(400);
  });
});

test.describe('A partner’s running account (§8, owner 2026-10-25: "equal thirds, no negative, paid straight to supplier")', () => {
  /** A fresh cycle on the shelf, with Shady and Fares added beside Abdallah, and each person's account. */
  async function accountsWorld(request: APIRequestContext, label: string) {
    const c = await shelfCycle(request, label);
    const who = await usersByEmail(request, c.headers);
    const [a, s, f] = ['abdallah@motoparts.com', 'shady@motoparts.com', 'fares@motoparts.com'].map((e) => who(e).id);
    for (const id of [s, f]) {
      await request.post(`${API}/cycles/${c.cycle.id}/participants`, {
        headers: c.headers,
        data: { participantType: 'CORE_PARTNER', partnerUserId: id, contributionAmount: 0 },
      });
    }
    const advance = (id: string, data: any) =>
      request.post(`${API}/partner-accounts/${id}/advances`, { headers: c.headers, data: { cycleId: c.cycle.id, ...data } });
    const balance = async (id: string) => {
      const body = await (await request.get(`${API}/partner-accounts`, { headers: c.headers })).json();
      return Number((body.data as any[]).find((x) => x.partnerUserId === id).balanceEgp);
    };
    return { ...c, a, s, f, advance, balance };
  }

  test('TC-INV-84: an advance is paid straight to a supplier — cash on hand, profit and the P&L do not move', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Acct Cash');
    const dash = await dashOf(request, w.headers);
    const pnl = await pnlOf(request, w.headers);
    const res = await w.advance(w.s, { amount: 1000 });
    expect(res.ok(), await res.text()).toBeTruthy();
    expect(await dashOf(request, w.headers)).toEqual(dash);
    expect(await pnlOf(request, w.headers)).toEqual(pnl);
  });

  test('TC-INV-85: an advance of zero, below zero, or dated tomorrow is refused', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Acct Limits');
    expect(await errCode(await w.advance(w.s, { amount: 0 }))).toBe('ACCOUNT_AMOUNT_NOT_POSITIVE');
    expect(await errCode(await w.advance(w.s, { amount: -10 }))).toBe('ACCOUNT_AMOUNT_NOT_POSITIVE');
    expect(await errCode(await w.advance(w.s, { amount: 10, paidOn: dayFromNow(1) }))).toBe('DATE_IN_FUTURE');
  });

  test('TC-INV-86: a contribution larger than an account is refused, and nothing is drawn from anyone', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Acct Short');
    const before = [await w.balance(w.a), await w.balance(w.s), await w.balance(w.f)];
    await w.advance(w.s, { amount: 1_000_000 });
    const res = await request.post(`${API}/cycles/${w.cycle.id}/account-contributions`, {
      headers: w.headers,
      // Fares's third is above what his account holds.
      data: { totalEgp: Math.round((before[2] + 1000) * 3) },
    });
    expect(await errCode(res)).toBe('ACCOUNT_BALANCE_TOO_LOW');
    expect([await w.balance(w.a), await w.balance(w.s) - 1_000_000, await w.balance(w.f)]).toEqual(before);
  });

  test('TC-INV-87: equal thirds of a non-zero total re-sum to it exactly; taking out more than is left is refused', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Acct Thirds');
    for (const id of [w.a, w.s, w.f]) await w.advance(id, { amount: 400 });
    const res = await request.post(`${API}/cycles/${w.cycle.id}/account-contributions`, { headers: w.headers, data: { totalEgp: 1000 } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const lines = (await res.json()).data.lines as { amountEgp: string }[];
    expect(lines.map((l) => l.amountEgp)).toEqual(['333.33', '333.33', '333.34']);
    const left = await w.balance(w.f);
    const out = await request.post(`${API}/partner-accounts/${w.f}/withdrawals`, { headers: w.headers, data: { amountEgp: left + 0.01 } });
    // What is left of his 400 was advanced for this cycle, so it is tied to it
    // and cannot be taken out at all (§8, GUESS 2026-10-26) — refused with that
    // reason rather than the plain "too low", and nothing is drawn.
    expect(await errCode(out)).toBe('ACCOUNT_MONEY_TIED_TO_CYCLES');
    expect(await w.balance(w.f)).toBe(left);
  });

  test('TC-INV-88: partners only — an investor is refused every account endpoint, coded', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Acct Roles');
    const investor = await investorSession(request, 'InvAcct');
    const calls = [
      request.get(`${API}/partner-accounts`, { headers: investor.headers }),
      request.post(`${API}/partner-accounts/${w.s}/advances`, { headers: investor.headers, data: { cycleId: w.cycle.id, amount: 10 } }),
      request.post(`${API}/cycles/${w.cycle.id}/account-contributions`, { headers: investor.headers, data: { totalEgp: 10 } }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status()).toBe(403);
      expect(await errCode(res)).toBe('ROLE_NOT_ALLOWED');
    }
  });

  // "Paid by" on an expense (§9, owner 2026-10-26; written 2026-10-27, not run).
  test('TC-INV-92: an expense a partner paid moves no cash on hand, is still an expense, credits him — and its reversal takes the credit back', async ({ request }) => {
    const w = await accountsWorld(request, 'Inv Paid By');
    const dash = await dashOf(request, w.headers);
    const before = await w.balance(w.s);
    const res = await request.post(`${API}/ledger`, {
      headers: w.headers,
      data: { kind: 'EXPENSE', category: 'fuel', amount: 300, currency: 'EGP', paidByUserId: w.s },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const after = await dashOf(request, w.headers);
    expect(after.cashOnHand).toBe(dash.cashOnHand);
    expect(after.totalExpenses).toBeCloseTo(dash.totalExpenses + 300, 2);
    expect(await w.balance(w.s)).toBeCloseTo(before + 300, 2);
    const id = (await res.json()).data.id;
    const undo = await request.post(`${API}/ledger/${id}/reverse`, { headers: w.headers, data: { reason: 'typed twice' } });
    expect(undo.ok(), await undo.text()).toBeTruthy();
    expect(await w.balance(w.s)).toBeCloseTo(before, 2);
    expect((await dashOf(request, w.headers)).cashOnHand).toBe(dash.cashOnHand);
  });
});

// Preparing (BUSINESS_LOGIC §1, owner 2026-10-27): the order is confirmed and
// the supplier prepares it, before anything leaves. Unit and database tests:
// apps/api/src/modules/cycles/preparing-status.db.spec.ts.
test.describe('Preparing', () => {
  async function purchasingCycle(request: APIRequestContext, withOrder: boolean) {
    const { headers, mk } = await apiCtx(request);
    const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const cycle = await mk('cycles', { originType: 'CHINA', currency: 'EGP' });
    for (const status of ['FUNDING', 'PURCHASING']) await mk(`cycles/${cycle.id}/transition`, { status });
    if (withOrder) {
      const supplier = await mk('suppliers', { name: `Prep ${tag} Supplier`, country: 'CN' });
      const product = await mk('products', { name: `Prep ${tag} Part`, minStock: 0 });
      await mk(`cycles/${cycle.id}/purchases`, {
        supplierId: supplier.id, currency: 'EGP', fxRateToEgp: 1, orderedOn: dayFromNow(-10),
        items: [{ productId: product.id, orderedQty: 5, unitPrice: 10 }],
      });
    }
    return { headers, cycle };
  }
  const move = (request: APIRequestContext, headers: Record<string, string>, id: string, status: string) =>
    request.post(`${API}/cycles/${id}/transition`, { headers, data: { status } });

  test('TC-INV-89: a cycle with nothing ordered cannot be preparing an order', async ({ request }) => {
    const { headers, cycle } = await purchasingCycle(request, false);
    expect(await errCode(await move(request, headers, cycle.id, 'PREPARING'))).toBe('CYCLE_HAS_NO_ORDER');
  });

  test('TC-INV-90: Purchasing cannot skip Preparing to In transit, nor Preparing jump to Arrived Egypt', async ({ request }) => {
    const { headers, cycle } = await purchasingCycle(request, true);
    // A first leg, not yet departed: with no legs at all nothing is checked
    // (TC-LEG-06), so In transit would be let through and prove nothing.
    const leg = await request.post(`${API}/cycles/${cycle.id}/shipping-legs`, {
      headers,
      data: { sequence: 1, origin: 'Guangzhou, CN', destination: 'Dubai, UAE', costBasis: 'FLAT', amount: 0, currency: 'EGP', fxRateToEgp: 1 },
    });
    expect(leg.ok(), await leg.text()).toBeTruthy();
    expect(await errCode(await move(request, headers, cycle.id, 'IN_TRANSIT'))).toBe('BAD_STATUS_TRANSITION');
    expect((await move(request, headers, cycle.id, 'PREPARING')).ok()).toBeTruthy();
    expect(await errCode(await move(request, headers, cycle.id, 'ARRIVED_EGYPT'))).toBe('BAD_STATUS_TRANSITION');
    // Nothing has left, so In transit is refused too — by the shipment.
    expect(await errCode(await move(request, headers, cycle.id, 'IN_TRANSIT'))).toBe('LEG_NOT_DEPARTED');
  });

  test('TC-INV-91: Preparing confirms the order — no line can be added to it afterwards, even back in Purchasing', async ({ request }) => {
    const { headers, cycle } = await purchasingCycle(request, true);
    expect((await move(request, headers, cycle.id, 'PREPARING')).ok()).toBeTruthy();
    expect((await move(request, headers, cycle.id, 'PURCHASING')).ok()).toBeTruthy();
    const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
    const po = (full.data ?? full).purchaseOrders[0];
    expect(po.status).toBe('CONFIRMED');
    const add = await request.post(`${API}/purchases/items`, {
      headers, data: { purchaseOrderId: po.id, productId: po.items[0].productId, orderedQty: 1, unitPrice: 1 },
    });
    expect(add.ok()).toBeFalsy();
  });
});

// What made a bar (BUSINESS_LOGIC §12 Profit and loss, owner 2026-10-28): the
// popup is the bar's own parts, so it cannot disagree with it. Database tests:
// apps/api/src/modules/analytics/profit-breakdown.db.spec.ts.
test.describe('What made a profit and loss bar', () => {
  test('TC-INV-94: every bar of this month and of all time equals its breakdown — sales, gross, expenses, net — and each list adds up to its line', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const month = await pnlOf(request, headers, `?from=${dayFromNow(0).slice(0, 8)}01&to=${dayFromNow(0)}`);
    const all = await pnlOf(request, headers);
    for (const bar of [...month.buckets, ...all.buckets.slice(-3)]) {
      const res = await request.get(`${API}/analytics/profit-and-loss/breakdown?from=${bar.from}&to=${bar.to}`, { headers });
      expect(res.ok(), await res.text()).toBeTruthy();
      const d = (await res.json()).data;
      expect([bar.key, d.totals.salesEgp, d.totals.grossProfitEgp, d.totals.expensesEgp, d.totals.netProfitEgp]).toEqual([
        bar.key, bar.salesEgp, bar.grossProfitEgp, bar.expensesEgp, bar.netProfitEgp,
      ]);
      expect(d.sections.orders.totals.revenueEgp).toBe(d.totals.salesEgp);
      expect(d.sections.expenses.totals.amountEgp).toBe(d.totals.expensesEgp);
      expect(d.sections.exchange.totals.amountEgp).toBe(d.totals.exchangeDifferenceEgp);
    }
  });

  test('TC-INV-95: a breakdown is of one bar — no period, more than 31 days, or a period not yet started is refused with a code', async ({ request }) => {
    const { headers } = await apiCtx(request);
    const ask = (q: string) => request.get(`${API}/analytics/profit-and-loss/breakdown${q}`, { headers });
    expect(await errCode(await ask(''))).toBe('PNL_BREAKDOWN_NEEDS_PERIOD');
    expect(await errCode(await ask('?from=2026-01-01&to=2026-03-01'))).toBe('PNL_BREAKDOWN_TOO_LONG');
    expect(await errCode(await ask(`?from=${dayFromNow(2)}&to=${dayFromNow(2)}`))).toBe('PERIOD_NOT_STARTED');
    expect(await errCode(await ask(`?from=${dayFromNow(-1)}&to=${dayFromNow(-1)}&page=0`))).toBe('LIST_PAGE_INVALID');
  });
});

// ─── A credit note can only lower what is still owed (§5, owner 2026-11-06).
// ORD-2026-00016 was paid in full, returned whole on the default credit note,
// and 2,000 vanished: nothing owed went down and no cash left the books.
test.describe('A credit note cannot credit more than is owed (§5, owner 2026-11-06)', () => {
  const dashboard = async (request: APIRequestContext, headers: Record<string, string>) =>
    (await (await request.get(`${API}/analytics/dashboard`, { headers })).json()).data as { cashOnHand: number | string };

  test('TC-INV-96: paid in full — a credit note is refused with a code; named nothing, the refund is cash and leaves the books', async ({ request }) => {
    const { headers, mk, customer } = await leftoverWorld(request, 'Inv Credit Over Owed');
    const order = ((await (await request.get(`${API}/sales/orders?customerId=${customer.id}&limit=10`, { headers })).json()).data as { id: string }[])[0];
    await mk('payments', { customerId: customer.id, amount: 2000, currency: 'EGP', orderId: order.id });
    const item = (await (await request.get(`${API}/sales/orders/${order.id}`, { headers })).json()).data.items[0];
    const cash = async () => cents((await dashboard(request, headers)).cashOnHand);

    const credit = await request.post(`${API}/returns`, {
      headers,
      data: { saleOrderId: order.id, reason: 'all of it back', refundMethod: 'CREDIT_NOTE', items: [{ saleItemId: item.id, qty: 10 }] },
    });
    expect(credit.status()).toBe(400);
    expect(await errCode(credit)).toBe('RETURN_CREDIT_OVER_OWED');

    const c0 = await cash();
    const back = await mk('returns', { saleOrderId: order.id, reason: 'all of it back', items: [{ saleItemId: item.id, qty: 10 }] });
    expect(back.refundMethod).toBe('CASH');
    expect(c0 - (await cash())).toBe(cents(2000));
    expect(await outstandingOf(request, headers, order.id)).toBe(0);
  });
});

/* ══════════════════════════════════════════════════════════════════════
 * The public shop (BUSINESS_LOGIC §24, plan §4, 2026-12-17)
 *
 * A rider's order is priced by the server, holds its units, and becomes a sale
 * only when the office takes the money (InstaPay) or confirms by phone (COD).
 * Each test below asks for something the shop must never allow.
 * ══════════════════════════════════════════════════════════════════════ */

const SHOP = `${API}/public/shop`;
const uuid = () => crypto.randomUUID();
/** A fresh Egyptian mobile per order, so one test's buyer is never another's. */
const riderPhone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

/** A product the shop can sell: real stock through the import pipeline, a B2C price, published. */
async function shopProduct(request: APIRequestContext, label: string, qty = 5, price = 500) {
  const { headers, mk } = await apiCtx(request);
  const { product } = await stockedProduct(request, headers, mk, label, qty);
  await mk(`products/${product.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: price });
  const put = await request.put(`${API}/website/products/${product.id}`, { headers, data: { publishedOnWebsite: true } });
  expect(put.ok(), await put.text()).toBeTruthy();
  return { headers, mk, product, price };
}

function checkout(productId: string, over: Record<string, any> = {}) {
  return {
    idempotencyKey: uuid(),
    locale: 'ar',
    buyer: { name: 'Rider Test', phone: riderPhone() },
    address: { governorate: 'CAI', city: 'Nasr City', line: '12 Abbas El Akkad St' },
    paymentMethod: 'INSTAPAY',
    lines: [{ productId, qty: 1 }],
    ...over,
  };
}

async function placeOrder(request: APIRequestContext, body: any) {
  const res = await request.post(`${SHOP}/orders`, { data: body });
  const json = await res.json();
  return { status: res.status(), order: json.data, error: json.error };
}

async function sendProof(request: APIRequestContext, number: string, phone: string, file = PNG, mimeType = 'image/png') {
  const res = await request.post(`${SHOP}/orders/${number}/payment-proof`, {
    multipart: { phone, reference: 'REF123', file: { name: 'proof.png', mimeType, buffer: file } },
  });
  const json = await res.json();
  return { status: res.status(), order: json.data, error: json.error };
}

/** The office's view of a shop order, by its number. */
async function officeOrder(request: APIRequestContext, headers: any, number: string) {
  const res = await request.get(`${API}/shop/orders?search=${number}`, { headers });
  expect(res.ok(), await res.text()).toBeTruthy();
  const found = (await res.json()).data.find((o: any) => o.number === number);
  expect(found, `office list has ${number}`).toBeTruthy();
  return found;
}

async function act(request: APIRequestContext, headers: any, id: string, action: string, data: any) {
  const res = await request.post(`${API}/shop/orders/${id}/${action}`, { headers, data });
  const json = await res.json();
  return { status: res.status(), data: json.data, error: json.error };
}

/** An InstaPay order with its proof sent: what the office approves. */
async function proofSent(request: APIRequestContext, headers: any, productId: string, qty = 1) {
  const body = checkout(productId, { lines: [{ productId, qty }] });
  const placed = await placeOrder(request, body);
  expect(placed.status, JSON.stringify(placed.error)).toBe(201);
  const proof = await sendProof(request, placed.order.number, body.buyer.phone);
  expect(proof.status, JSON.stringify(proof.error)).toBe(200);
  return { body, order: await officeOrder(request, headers, placed.order.number) };
}

/** A cash order confirmed by phone. */
async function codConfirmed(request: APIRequestContext, headers: any, productId: string, qty = 1) {
  const body = checkout(productId, { paymentMethod: 'COD', lines: [{ productId, qty }] });
  const placed = await placeOrder(request, body);
  expect(placed.status, JSON.stringify(placed.error)).toBe(201);
  expect(placed.order.status).toBe('AWAITING_CONFIRMATION');
  const o = await officeOrder(request, headers, placed.order.number);
  const confirmed = await act(request, headers, o.id, 'confirm', { version: o.version });
  expect(confirmed.status, JSON.stringify(confirmed.error)).toBe(200);
  return { body, order: confirmed.data.order };
}

const moneyRows = (orderId: string, saleOrderId: string) => ({
  payments: Number(psqlQuery(`SELECT coalesce(sum(amount),0) FROM payment_allocations WHERE sale_order_id = '${saleOrderId}'`)),
  fee: Number(psqlQuery(`SELECT coalesce(sum(CASE WHEN direction = 'INFLOW' THEN amount ELSE -amount END),0) FROM financial_transactions WHERE related_type = 'SHOP_ORDER' AND related_id = '${orderId}'`)),
});

/** How many more of this product the shop would take right now, found by asking for it. */
async function canStillOrder(request: APIRequestContext, productId: string, qty: number) {
  const r = await placeOrder(request, checkout(productId, { paymentMethod: 'COD', lines: [{ productId, qty }] }));
  return r.status === 201 ? r.order : null;
}

test.describe('The public shop cannot be made to say something untrue (§24)', () => {
  test('TC-INV-97: the price is the server\'s B2C price — a price sent by the cart is ignored', async ({ request }) => {
    const { product } = await shopProduct(request, `ShopPrice ${Date.now()}`, 5, 750);
    const tampered: any = checkout(product.id, { lines: [{ productId: product.id, qty: 2, unitPrice: 1 }] });
    tampered.subtotalEgp = '2.00';
    tampered.totalEgp = '2.00';
    const r = await placeOrder(request, tampered);
    expect(r.status, JSON.stringify(r.error)).toBe(201);
    expect(r.order.lines[0].unitPriceEgp).toBe('750.00');
    expect(r.order.subtotalEgp).toBe('1500.00');
    expect(r.order.deliveryFeeEgp).toBe('75.00');
    expect(r.order.totalEgp).toBe('1575.00');
  });

  test('TC-INV-98: more than can be sold is refused — and the refusal never says how many are left', async ({ request }) => {
    const { product } = await shopProduct(request, `ShopMore ${Date.now()}`, 3);
    const r = await placeOrder(request, checkout(product.id, { lines: [{ productId: product.id, qty: 4 }] }));
    expect(r.status).toBe(400);
    expect(r.error.code).toBe('NOT_ENOUGH_STOCK');
    expect(Object.keys(r.error.params)).toEqual(['product']);
    // Zero and fractions never become an order either.
    for (const qty of [0, -1, 1.5]) {
      const bad = await placeOrder(request, checkout(product.id, { lines: [{ productId: product.id, qty }] }));
      expect(bad.status, `qty ${qty}`).toBe(400);
    }
    // And the public product never carries a count.
    const listed = await (await request.get(`${SHOP}/products?search=${encodeURIComponent(product.name)}`)).json();
    expect(listed.data[0].stockBand).toBe('LOW_STOCK');
    expect(JSON.stringify(listed.data[0])).not.toMatch(/"(qty|quantity|available|cost|landed|batch|cycle)/i);
  });

  test('TC-INV-99: two checkouts racing for the last unit — one order, one refusal', async ({ request }) => {
    const { product } = await shopProduct(request, `ShopRace ${Date.now()}`, 1);
    const [a, b] = await Promise.all([
      placeOrder(request, checkout(product.id)),
      placeOrder(request, checkout(product.id)),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    expect([a, b].find((r) => r.status === 400)!.error.code).toBe('NOT_ENOUGH_STOCK');
  });

  test('TC-INV-100: the same idempotency key twice — even at once — is one order', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopKey ${Date.now()}`, 5);
    const body = checkout(product.id);
    const first = await placeOrder(request, body);
    const again = await placeOrder(request, body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.order.number).toBe(first.order.number);

    const twin = checkout(product.id);
    const [x, y] = await Promise.all([placeOrder(request, twin), placeOrder(request, twin)]);
    expect([x.status, y.status].sort()).toEqual([200, 201]);
    expect(x.order.number).toBe(y.order.number);
    const list = await (await request.get(`${API}/shop/orders?search=${twin.buyer.phone}`, { headers })).json();
    expect(list.data).toHaveLength(1);

    // A key answers only to the phone that placed it.
    const stolen = await placeOrder(request, { ...body, buyer: { ...body.buyer, phone: riderPhone() } });
    expect(stolen.status).toBe(409);
    expect(stolen.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  test('TC-INV-101: an order is read only with its number AND its phone', async ({ request }) => {
    const { product } = await shopProduct(request, `ShopPhone ${Date.now()}`, 5);
    const body = checkout(product.id);
    const { order } = await placeOrder(request, body);
    const wrong = await request.get(`${SHOP}/orders/${order.number}?phone=${riderPhone()}`);
    expect(wrong.status()).toBe(404);
    const none = await request.get(`${SHOP}/orders/${order.number}`);
    expect(none.status()).toBe(404);
    const right = await request.get(`${SHOP}/orders/${order.number}?phone=${body.buyer.phone}`);
    expect(right.status()).toBe(200);
    expect(JSON.stringify((await right.json()).data)).not.toMatch(/addressLine|buyerPhone|cost/);
    const proof = await sendProof(request, order.number, riderPhone());
    expect(proof.status).toBe(404);
  });

  test('TC-INV-102: a proof is an image or PDF under 5 MB, and only while awaiting payment', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopProof ${Date.now()}`, 5);
    const body = checkout(product.id);
    const { order } = await placeOrder(request, body);
    const text = await sendProof(request, order.number, body.buyer.phone, Buffer.from('not an image at all'), 'image/png');
    expect(text.error.code).toBe('PROOF_TYPE');
    const huge = await sendProof(request, order.number, body.buyer.phone, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]));
    expect(huge.error.code).toBe('PROOF_TOO_LARGE');
    const ok = await sendProof(request, order.number, body.buyer.phone);
    expect(ok.order.status).toBe('PAYMENT_SUBMITTED');
    const o = await officeOrder(request, headers, order.number);
    expect((await act(request, headers, o.id, 'payment-received', { version: o.version })).status).toBe(200);
    const late = await sendProof(request, order.number, body.buyer.phone);
    expect(late.status).toBe(400);
    expect(late.error.code).toBe('ORDER_NOT_AWAITING_PAYMENT');
    // The proof is the office's: no login, no file.
    const file = await request.get(o.proofs[0].url);
    expect(file.status()).toBe(401);
    const asPartner = await request.get(o.proofs[0].url, { headers });
    expect(asPartner.status()).toBe(200);
  });

  test('TC-INV-103: payment received once — exactly the total, a paid sale, and a second approval refused', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopPaid ${Date.now()}`, 5, 400);
    const { order } = await proofSent(request, headers, product.id, 2);
    const [one, two] = await Promise.all([
      act(request, headers, order.id, 'payment-received', { version: order.version }),
      act(request, headers, order.id, 'payment-received', { version: order.version }),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const ok = one.status === 200 ? one : two;
    expect([one, two].find((r) => r.status === 409)!.error.code).toBe('STALE_VERSION');
    expect(ok.data.order.status).toBe('PAID');
    expect(ok.data.whatsappUrl).toMatch(/^https:\/\/api\.whatsapp\.com\/send\?phone=20/);
    const fresh = await act(request, headers, order.id, 'payment-received', { version: ok.data.order.version });
    expect(fresh.error.code).toBe('SHOP_ORDER_WRONG_STATUS');

    const sale = (await (await request.get(`${API}/sales/orders/${ok.data.order.saleOrderId}`, { headers })).json()).data;
    expect(sale.status).toBe('PAID');
    expect(Number(sale.outstanding)).toBe(0);
    expect(Number(sale.total)).toBe(800);
    expect(sale.customer.type).toBe('B2C');
    const money = moneyRows(order.id, sale.id);
    expect(money.payments + money.fee).toBe(Number(ok.data.order.totalEgp));
    expect(psqlQuery(`SELECT method FROM payments p JOIN payment_allocations a ON a.payment_id = p.id WHERE a.sale_order_id = '${sale.id}'`)).toBe('INSTAPAY');
  });

  test('TC-INV-104: nothing ships before it is ready — unpaid InstaPay, unconfirmed COD', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopShip ${Date.now()}`, 5);
    const insta = await placeOrder(request, checkout(product.id));
    let o = await officeOrder(request, headers, insta.order.number);
    expect((await act(request, headers, o.id, 'ship', { version: o.version })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
    const { order: submitted } = await proofSent(request, headers, product.id);
    expect((await act(request, headers, submitted.id, 'ship', { version: submitted.version })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
    const cod = await placeOrder(request, checkout(product.id, { paymentMethod: 'COD' }));
    o = await officeOrder(request, headers, cod.order.number);
    expect((await act(request, headers, o.id, 'ship', { version: o.version })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
    // InstaPay is never "refused at the door", and COD has no InstaPay approval.
    expect((await act(request, headers, o.id, 'payment-received', { version: o.version })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
  });

  test('TC-INV-105: an InstaPay order with no proof in 20 minutes expires, holds nothing, and a picture after that is a late payment', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopExpire ${Date.now()}`, 2);
    const unpaid = checkout(product.id, { lines: [{ productId: product.id, qty: 2 }] });
    const placed = await placeOrder(request, unpaid);
    expect(placed.status, JSON.stringify(placed.error)).toBe(201);
    // Placed with a deadline 20 minutes out (owner 2026-12-17), not a day.
    const minutes = (new Date(placed.order.holdExpiresAt).getTime() - Date.now()) / 6e4;
    expect(minutes).toBeGreaterThan(19);
    expect(minutes).toBeLessThanOrEqual(20.05);
    expect(await canStillOrder(request, product.id, 1)).toBeNull();
    // The 20 minutes pass.
    psqlStdin(`UPDATE shop_orders SET hold_expires_at = now() - interval '1 minute' WHERE number = '${placed.order.number}';
               UPDATE inventory_reservations SET expires_at = now() - interval '1 minute' WHERE shop_order_id = (SELECT id FROM shop_orders WHERE number = '${placed.order.number}');`);
    const o = await officeOrder(request, headers, placed.order.number);
    expect(o.status).toBe('EXPIRED');
    expect((await act(request, headers, o.id, 'cancel', { version: o.version, reason: 'Too late' })).error.code).toBe('SHOP_ORDER_EXPIRED');
    expect(psqlQuery(`SELECT count(*) FROM inventory_reservations WHERE shop_order_id = '${o.id}' AND status = 'ACTIVE'`)).toBe('0');
    expect(await canStillOrder(request, product.id, 2)).not.toBeNull();

    const insta = checkout(product.id);
    const late = await placeOrder(request, insta);
    expect(late.status).toBe(400); // the 2 went to the order just above
    const { product: p2 } = await shopProduct(request, `ShopExpire2 ${Date.now()}`, 2);
    const mine = checkout(p2.id);
    const placed2 = await placeOrder(request, mine);
    psqlStdin(`UPDATE shop_orders SET hold_expires_at = now() - interval '1 minute' WHERE number = '${placed2.order.number}'`);
    const proof = await sendProof(request, placed2.order.number, mine.buyer.phone);
    // Kept, not thrown away (2026-12-24): the money may have been sent. Checked as late, its units held again.
    expect(proof.status, JSON.stringify(proof.error)).toBe(200);
    expect([proof.order.status, proof.order.paidLate]).toEqual(['PAYMENT_SUBMITTED', true]);
    const seen = await officeOrder(request, headers, placed2.order.number);
    expect([seen.paidLate, seen.unitsHeld]).toEqual([true, true]);
    // Not found: expired again, nothing held, and no money anywhere.
    const gone = await act(request, headers, seen.id, 'payment-not-found', { version: seen.version, reason: 'Nothing arrived' });
    expect([gone.data.order.status, gone.data.order.unitsHeld]).toEqual(['EXPIRED', false]);
    // Eight days on it is taken no more.
    psqlStdin(`UPDATE shop_orders SET hold_expires_at = now() - interval '8 days' WHERE number = '${placed2.order.number}'`);
    expect((await sendProof(request, placed2.order.number, mine.buyer.phone)).error.code).toBe('SHOP_ORDER_EXPIRED');
    const sweep = await request.get(`${API}/jobs/sweep-holds`, { headers: { Authorization: 'Bearer local-cron-secret' } });
    expect(sweep.ok()).toBeTruthy();
  });

  test('TC-INV-106: cancelling after payment requires the refund, and records it', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopRefund ${Date.now()}`, 2, 300);
    const { order } = await proofSent(request, headers, product.id, 2);
    const paid = await act(request, headers, order.id, 'payment-received', { version: order.version });
    const refused = await act(request, headers, order.id, 'cancel', { version: paid.data.order.version, reason: 'Buyer changed his mind' });
    expect(refused.error.code).toBe('REFUND_REQUIRED');
    const done = await act(request, headers, order.id, 'cancel', { version: paid.data.order.version, reason: 'Buyer changed his mind', refunded: true });
    expect(done.status, JSON.stringify(done.error)).toBe(200);
    expect(done.data.order.status).toBe('CANCELLED');
    // The buyer is told how much was sent back (2026-12-24).
    expect(done.data.order.cancelMoney).toBe('REFUNDED');
    expect(done.data.whatsappText).toContain(Number(order.totalEgp).toLocaleString('en-US', { minimumFractionDigits: 2 }));
    const saleId = done.data.order.saleOrderId;
    expect(psqlQuery(`SELECT status FROM sale_orders WHERE id = '${saleId}'`)).toBe('RETURNED');
    expect(psqlQuery(`SELECT refund_method || ' ' || refund_egp FROM sale_returns WHERE sale_order_id = '${saleId}'`)).toBe('CASH 600.00');
    expect(moneyRows(order.id, saleId).fee).toBe(0); // the fee's income undone too
    expect(await canStillOrder(request, product.id, 2)).not.toBeNull();
  });

  test('TC-INV-106b: cancelling while a transfer is checked — the partner answers for the money, and no money is recorded', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopAnswer ${Date.now()}`, 4, 300);
    const { order } = await proofSent(request, headers, product.id, 2);
    const cancel = (o: any, extra: Record<string, unknown>) => act(request, headers, o.id, 'cancel', { version: o.version, reason: 'Sold out', ...extra });
    expect((await cancel(order, {})).error.code).toBe('SHOP_MONEY_ANSWER_REQUIRED');
    expect((await cancel(order, { moneyArrived: true })).error.code).toBe('REFUND_REQUIRED');
    const rows = () => psqlQuery(`SELECT count(*) FROM financial_transactions WHERE related_id = '${order.id}'`);
    const done = await cancel(order, { moneyArrived: true, refunded: true });
    expect(done.status, JSON.stringify(done.error)).toBe(200);
    expect([done.data.order.status, done.data.order.cancelMoney, done.data.order.reason]).toEqual(['CANCELLED', 'SENT_BACK', 'Sold out']);
    expect(done.data.order.history.at(-1)).toMatchObject({ note: 'Sold out', money: 'SENT_BACK' });
    expect(rows()).toBe('0');
    const { order: other } = await proofSent(request, headers, product.id, 2);
    const no = await cancel(other, { moneyArrived: false });
    expect(no.data.order.cancelMoney).toBe('IF_SENT');
  });

  test('TC-INV-107: COD delivered records exactly the total, once', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopCod ${Date.now()}`, 5, 250);
    const { order } = await codConfirmed(request, headers, product.id, 3);
    expect(psqlQuery(`SELECT status FROM sale_orders WHERE id = '${order.saleOrderId}'`)).toBe('CONFIRMED');
    expect(moneyRows(order.id, order.saleOrderId).payments).toBe(0);
    const shipped = await act(request, headers, order.id, 'ship', { version: order.version });
    const delivered = await act(request, headers, order.id, 'deliver', { version: shipped.data.order.version });
    expect(delivered.status, JSON.stringify(delivered.error)).toBe(200);
    const money = moneyRows(order.id, order.saleOrderId);
    expect(money.payments).toBe(750);
    expect(money.payments + money.fee).toBe(Number(order.totalEgp));
    expect(psqlQuery(`SELECT status FROM sale_orders WHERE id = '${order.saleOrderId}'`)).toBe('PAID');
    const again = await act(request, headers, order.id, 'deliver', { version: delivered.data.order.version });
    expect(again.error.code).toBe('SHOP_ORDER_WRONG_STATUS');
    expect(moneyRows(order.id, order.saleOrderId).payments).toBe(750);
  });

  test('TC-INV-107b: the buyer keeps part of a COD order — the cash taken is what the sale still owes and the fee, once', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopPart ${Date.now()}`, 5, 250);
    const bringBack = async (saleOrderId: string, qty: number) => {
      const saleItemId = psqlQuery(`SELECT id FROM sale_items WHERE sale_order_id = '${saleOrderId}'`);
      const res = await request.post(`${API}/returns`, { headers, data: { saleOrderId, reason: 'Kept the rest', items: [{ saleItemId, qty }] } });
      expect(res.ok(), await res.text()).toBeTruthy();
    };
    const { order } = await codConfirmed(request, headers, product.id, 3);
    const shipped = await act(request, headers, order.id, 'ship', { version: order.version });
    const version = shipped.data.order.version;
    await bringBack(order.saleOrderId, 1);
    const seen = await officeOrder(request, headers, order.number);
    const due = (500 + Number(order.deliveryFeeEgp)).toFixed(2);
    expect(seen.cashDueEgp).toBe(due);
    // The total nobody owes any more is not taken, shown or not.
    expect((await act(request, headers, order.id, 'deliver', { version })).error.code).toBe('SHOP_CASH_CHANGED');
    expect((await act(request, headers, order.id, 'deliver', { version, cashEgp: order.totalEgp })).error.code).toBe('SHOP_CASH_CHANGED');
    const done = await act(request, headers, order.id, 'deliver', { version, cashEgp: due });
    expect(done.status, JSON.stringify(done.error)).toBe(200);
    expect(moneyRows(order.id, order.saleOrderId)).toEqual({ payments: 500, fee: Number(order.deliveryFeeEgp) });

    // All of it back by hand: nothing to take, and "refused at the door" closes it without a second return.
    const { order: whole } = await codConfirmed(request, headers, product.id, 2);
    const out = await act(request, headers, whole.id, 'ship', { version: whole.version });
    await bringBack(whole.saleOrderId, 2);
    expect((await act(request, headers, whole.id, 'deliver', { version: out.data.order.version })).error.code).toBe('SHOP_SALE_RETURNED');
    const closed = await act(request, headers, whole.id, 'returned', { version: out.data.order.version, reason: 'Kept none', fee: 'NOT_OWED' });
    expect(closed.data.order.status).toBe('RETURNED');
    expect(psqlQuery(`SELECT count(*) FROM sale_returns WHERE sale_order_id = '${whole.saleOrderId}'`)).toBe('1');
    expect(moneyRows(whole.id, whole.saleOrderId)).toEqual({ payments: 0, fee: 0 });
  });

  test('TC-INV-108: refused at the door puts the units back, and takes the delivery fee only when the courier did', async ({ request }) => {
    // Three: two go to the door and come back, so two can be ordered again only if they did.
    const { headers, product } = await shopProduct(request, `ShopRefused ${Date.now()}`, 3, 250);
    const { order } = await codConfirmed(request, headers, product.id, 2);
    const shipped = await act(request, headers, order.id, 'ship', { version: order.version });
    const refused = { version: shipped.data.order.version, reason: 'Buyer refused it' };
    expect((await act(request, headers, order.id, 'returned', refused)).error.code).toBe('SHOP_FEE_ANSWER_REQUIRED');
    const back = await act(request, headers, order.id, 'returned', { ...refused, fee: 'PAID' });
    expect(back.status, JSON.stringify(back.error)).toBe(200);
    expect(back.data.order.status).toBe('RETURNED');
    expect(psqlQuery(`SELECT status || ' ' || outstanding FROM sale_orders WHERE id = '${order.saleOrderId}'`)).toBe('RETURNED 0.00');
    expect(moneyRows(order.id, order.saleOrderId)).toEqual({ payments: 0, fee: Number(order.deliveryFeeEgp) });
    expect(await canStillOrder(request, product.id, 2)).not.toBeNull();
    // An InstaPay order is never "returned" this way.
    const { order: insta } = await proofSent(request, headers, product.id);
    expect((await act(request, headers, insta.id, 'returned', { version: insta.version, reason: 'x y' })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
  });

  test('TC-INV-108b: a delivered order comes back in part, then the rest — the amount shown is the amount recorded, and the fee goes back once', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopReturn ${Date.now()}`, 3, 250);
    const { order } = await codConfirmed(request, headers, product.id, 3);
    const shipped = await act(request, headers, order.id, 'ship', { version: order.version });
    const done = await act(request, headers, order.id, 'deliver', { version: shipped.data.order.version });
    const saleItemId = done.data.order.returnable.lines[0].saleItemId;
    const one = [{ saleItemId, qty: 1, condition: 'DAMAGED' }];
    const quote = await act(request, headers, order.id, 'return-quote', { lines: one, giveFeeBack: true });
    const fee = Number(order.deliveryFeeEgp);
    expect(Number(quote.data.totalEgp)).toBe(250 + fee);

    const body = { version: done.data.order.version, reason: 'Cracked', lines: one, giveFeeBack: true, refunded: true, refundEgp: quote.data.totalEgp };
    expect((await act(request, headers, order.id, 'return', { ...body, refundEgp: '1.00' })).error.code).toBe('SHOP_REFUND_CHANGED');
    expect((await act(request, headers, order.id, 'return', { ...body, refunded: false })).error.code).toBe('SHOP_RETURN_SEND_MONEY');
    expect((await act(request, headers, order.id, 'return', { ...body, lines: [{ ...one[0], qty: 4 }] })).error.code).toBe('RETURN_EXCEEDS_RETURNABLE');
    const part = await act(request, headers, order.id, 'return', body);
    expect(part.status, JSON.stringify(part.error)).toBe(200);
    expect(part.data.order.status).toBe('DELIVERED');
    expect(moneyRows(order.id, order.saleOrderId).fee).toBe(0);
    expect(psqlQuery(`SELECT refund_method || ' ' || refund_egp FROM sale_returns WHERE sale_order_id = '${order.saleOrderId}'`)).toBe('CASH 250.00');
    // Damaged: not one unit of it can be ordered again.
    expect(await canStillOrder(request, product.id, 1)).toBeNull();

    const rest = { lines: [{ saleItemId, qty: 2, condition: 'GOOD' }], version: part.data.order.version, reason: 'Changed their mind', refunded: true, refundEgp: '500.00' };
    expect((await act(request, headers, order.id, 'return', { ...rest, giveFeeBack: true, refundEgp: (500 + fee).toFixed(2) })).error.code).toBe('SHOP_FEE_NOT_WITH_US');
    const all = await act(request, headers, order.id, 'return', { ...rest, giveFeeBack: false });
    expect([all.data.order.status, all.data.order.returnedAs]).toEqual(['RETURNED', 'RETURNED']);
    expect((await act(request, headers, order.id, 'return', { ...rest, giveFeeBack: false, version: all.data.order.version })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
    expect(await canStillOrder(request, product.id, 2)).not.toBeNull();
  });

  test('TC-INV-108c: refused because it was faulty — its condition has to be said, and damaged units are not sold again', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopFaulty ${Date.now()}`, 1, 250);
    const { order } = await codConfirmed(request, headers, product.id, 1);
    const shipped = await act(request, headers, order.id, 'ship', { version: order.version });
    const body = { version: shipped.data.order.version, reason: 'Broken', fee: 'NOT_OWED' };
    expect((await act(request, headers, order.id, 'returned', body)).error.code).toBe('SHOP_CONDITION_REQUIRED');
    const { saleItemId } = shipped.data.order.returnable.lines[0];
    const back = await act(request, headers, order.id, 'returned', { ...body, lines: [{ saleItemId, qty: 1, condition: 'DAMAGED' }] });
    expect(back.status, JSON.stringify(back.error)).toBe(200);
    expect(back.data.order.returnedAs).toBe('REFUSED');
    expect(await canStillOrder(request, product.id, 1)).toBeNull();
  });

  test('TC-INV-108d: a corrected phone closes the order to the old number, moves no money, and stops at shipping', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopDetails ${Date.now()}`, 1, 250);
    const { order } = await codConfirmed(request, headers, product.id, 1);
    const old = order.buyerPhone;
    const phone = `011${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const body = { version: order.version, name: order.buyerName, phone, city: 'Maadi', line: '9 Street 200' };
    expect((await act(request, headers, order.id, 'details', { ...body, phone: '0223456789' })).error.code).toBe('PHONE_INVALID');
    const books = moneyRows(order.id, order.saleOrderId);
    const done = await act(request, headers, order.id, 'details', { ...body, governorate: 'ASN', totalEgp: '1.00' });
    expect(done.status, JSON.stringify(done.error)).toBe(200);
    expect([done.data.order.governorate, done.data.order.totalEgp]).toEqual([order.governorate, order.totalEgp]);
    expect(moneyRows(order.id, order.saleOrderId)).toEqual(books);
    const opens = async (p: string) => (await request.get(`${API}/public/shop/orders/${order.number}?phone=${p}`)).status();
    expect([await opens(old), await opens(phone)]).toEqual([404, 200]);
    expect((await act(request, headers, order.id, 'details', body)).error.code).toBe('STALE_VERSION');
    const shipped = await act(request, headers, order.id, 'ship', { version: done.data.order.version });
    expect((await act(request, headers, order.id, 'details', { ...body, version: shipped.data.order.version, city: 'Giza' })).error.code).toBe('SHOP_ORDER_WRONG_STATUS');
  });

  test('TC-INV-108e: three orders of one phone may wait at a time — sent together or one by one, and the third asked for again is still theirs', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopWaiting ${Date.now()}`, 20, 250);
    const buyer = { name: 'Rider Test', phone: riderPhone() };
    const bodies = Array.from({ length: 6 }, (_, i) => checkout(product.id, { buyer, paymentMethod: i % 2 ? 'COD' : 'INSTAPAY' }));
    const all = await Promise.all(bodies.map((b) => placeOrder(request, b)));
    expect(all.filter((r) => r.status === 201)).toHaveLength(3);
    expect(all.filter((r) => r.status !== 201).map((r) => [r.status, r.error.code])).toEqual(Array(3).fill([400, 'SHOP_TOO_MANY_WAITING']));
    expect(psqlQuery(`SELECT count(*) FROM shop_orders WHERE buyer_phone = '${buyer.phone}'`)).toBe('3');
    // Their own checkout asked for again: the same order, not a refusal.
    const i = all.findIndex((r) => r.status === 201);
    const again = await placeOrder(request, bodies[i]);
    expect([again.status, again.order?.number]).toEqual([200, all[i]!.order.number]);
    // The same number typed another way is the same phone; somebody else's is not.
    expect((await placeOrder(request, checkout(product.id, { buyer: { ...buyer, phone: `+2${buyer.phone}` } }))).error.code).toBe('SHOP_TOO_MANY_WAITING');
    expect((await placeOrder(request, checkout(product.id))).status).toBe(201);
    // One of them over: there is room for one, and only one.
    const o = await officeOrder(request, headers, all[i]!.order.number);
    expect((await act(request, headers, o.id, 'cancel', { version: o.version, reason: 'Changed their mind' })).status).toBe(200);
    expect((await placeOrder(request, checkout(product.id, { buyer }))).status).toBe(201);
    expect((await placeOrder(request, checkout(product.id, { buyer }))).error.code).toBe('SHOP_TOO_MANY_WAITING');
  });

  test('TC-INV-108f: a phone that refused two parcels cannot choose cash, is not told why, and can still pay by InstaPay; our mistake is never counted', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopNoCash ${Date.now()}`, 20, 250);
    const buyer = { name: 'Rider Test', phone: riderPhone() };
    const cash = () => checkout(product.id, { buyer, paymentMethod: 'COD' });
    const refusedAtDoor = async (extra: (lines: { saleItemId: string }[]) => Record<string, unknown>) => {
      const placed = await placeOrder(request, cash());
      expect(placed.status, JSON.stringify(placed.error)).toBe(201);
      let o = await officeOrder(request, headers, placed.order.number);
      for (const step of ['confirm', 'ship']) o = (await act(request, headers, o.id, step, { version: o.version })).data.order;
      const back = await act(request, headers, o.id, 'returned', { version: o.version, reason: 'Not at home', ...extra(o.returnable.lines) });
      expect(back.status, JSON.stringify(back.error)).toBe(200);
      return back.data.order;
    };
    await refusedAtDoor(() => ({ fee: 'NOT_PAID' }));
    // Ours: faulty. Not held against them, so one real refusal is still one.
    await refusedAtDoor(([l]) => ({ fee: 'NOT_OWED', lines: [{ saleItemId: l!.saleItemId, qty: 1, condition: 'DAMAGED' }] }));
    const last = await refusedAtDoor(() => ({ fee: 'PAID' }));

    const refused = await placeOrder(request, cash());
    expect([refused.status, refused.error.code]).toEqual([400, 'COD_NOT_FOR_THIS_ORDER']);
    expect(JSON.stringify(refused.error)).not.toMatch(/refus|return|before|\b2\b/i);
    const paid = await placeOrder(request, { ...cash(), paymentMethod: 'INSTAPAY' });
    expect(paid.status, JSON.stringify(paid.error)).toBe(201);
    expect(paid.order).not.toHaveProperty('phonePast');

    const seen = await officeOrder(request, headers, last.number);
    expect(seen.phonePast).toEqual({ delivered: 0, refused: 1, excused: 1, returned: 0, cancelled: 0, expired: 0, open: 1, noCash: true });
  });

  test('TC-INV-109: things that do not exist are a 400 or 404, never a 500', async ({ request }) => {
    const { headers } = await apiCtx(request);
    for (const id of [uuid(), 'not-a-uuid']) {
      const r = await act(request, headers, id, 'payment-received', { version: 1 });
      expect(r.status, id).toBe(404);
      expect((await request.get(`${API}/shop/orders/${id}`, { headers })).status()).toBe(404);
    }
    const ghost = await placeOrder(request, checkout(uuid()));
    expect(ghost.status).toBe(400);
    expect(ghost.error.code).toBe('PRODUCT_UNAVAILABLE');
    expect((await sendProof(request, 'SF-0000000', riderPhone())).status).toBe(404);
    expect((await request.get(`${SHOP}/products/no-such-product-here`)).status()).toBe(404);
    const garbage = await request.post(`${SHOP}/orders`, { data: { lines: 'all of them' } });
    expect(garbage.status()).toBe(400);
  });

  test('TC-INV-110: only a core partner works the online orders — the wrong role is refused, the right one works', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopRole ${Date.now()}`, 5);
    const { order } = await proofSent(request, headers, product.id);
    const investor = await investorSession(request, 'ShopRole');
    for (const [method, path] of [['get', 'shop/orders'], ['post', `shop/orders/${order.id}/payment-received`], ['get', 'website/shop-settings']] as const) {
      const res = await request[method](`${API}/${path}`, { headers: investor.headers, data: { version: order.version } });
      expect(res.status(), path).toBe(403);
      expect((await res.json()).error.code).toBe('ROLE_NOT_ALLOWED');
      const anon = await request[method](`${API}/${path}`, { data: { version: order.version } });
      expect(anon.status(), path).toBe(401);
    }
    const works = await act(request, headers, order.id, 'payment-received', { version: order.version });
    expect(works.status).toBe(200);
  });

  test('TC-INV-111: what is not listable cannot be bought — unpublished, priced at nothing, never received, switched off', async ({ request }) => {
    const { headers, mk } = await apiCtx(request);
    const { product: unpublished } = await stockedProduct(request, headers, mk, `ShopHidden ${Date.now()}`, 5);
    await mk(`products/${unpublished.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: 100 });
    const { product: unpriced } = await stockedProduct(request, headers, mk, `ShopUnpriced ${Date.now()}`, 5);
    await mk(`products/${unpriced.id}/prices`, { channel: 'B2C', currency: 'EGP', amount: 0 });
    // No retail price is not enough to hide a product: it sells at its default
    // (owner 2026-12-23). One never received has no default either.
    const neverReceived = await mk('products', { name: `ShopNever ${Date.now()} Part`, minStock: 0 });
    for (const p of [unpriced, neverReceived]) {
      const put = await request.put(`${API}/website/products/${p.id}`, { headers, data: { publishedOnWebsite: true } });
      expect(put.ok(), await put.text()).toBeTruthy();
    }
    const { product: off } = await shopProduct(request, `ShopOff ${Date.now()}`, 5);
    const status = await request.put(`${API}/products/${off.id}/status`, { headers, data: { status: 'INACTIVE' } });
    expect(status.ok(), await status.text()).toBeTruthy();
    for (const p of [unpublished, unpriced, neverReceived, off]) {
      const r = await placeOrder(request, checkout(p.id));
      expect(r.error?.code, p.name).toBe('PRODUCT_UNAVAILABLE');
      expect((await request.get(`${SHOP}/products/${p.slug ?? 'x'}`)).status()).toBe(404);
    }
  });

  test('TC-INV-112: the shop\'s settings are rules — closed, an unserved governorate, the COD cap, no InstaPay', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopRules ${Date.now()}`, 5, 1000);
    const before = (await (await request.get(`${API}/website/shop-settings`, { headers })).json()).data;
    const put = (s: any) => request.put(`${API}/website/shop-settings`, { headers, data: s });
    try {
      expect((await put({ ...before, ordersOpen: false })).ok()).toBeTruthy();
      expect((await placeOrder(request, checkout(product.id))).error.code).toBe('SHOP_CLOSED');

      const fees = before.deliveryFees.map((f: any) => (f.governorate === 'ASN' ? { ...f, enabled: false } : f));
      expect((await put({ ...before, deliveryFees: fees, codMaxTotalEgp: '500.00', instapayAddress: '' })).ok()).toBeTruthy();
      const aswan = checkout(product.id, { paymentMethod: 'COD', address: { governorate: 'ASN', city: 'Aswan', line: '1 Corniche El Nil' } });
      expect((await placeOrder(request, aswan)).error.code).toBe('GOVERNORATE_NOT_DELIVERED');
      expect((await placeOrder(request, checkout(product.id, { paymentMethod: 'COD' }))).error.code).toBe('COD_LIMIT');
      expect((await placeOrder(request, checkout(product.id))).error.code).toBe('INSTAPAY_UNAVAILABLE');
      const zero = await put({ ...before, codMaxTotalEgp: '0' });
      expect((await zero.json()).error.code).toBe('COD_LIMIT_INVALID');
      expect((await placeOrder(request, checkout(product.id, { website: 'http://spam' }))).error.code).toBe('SPAM');
      expect((await placeOrder(request, checkout(product.id, { buyer: { name: 'Rider', phone: '0201234567' } }))).error.code).toBe('PHONE_INVALID');
    } finally {
      expect((await put(before)).ok()).toBeTruthy();
    }
    // Free delivery from a threshold, on the goods.
    try {
      expect((await put({ ...before, freeDeliveryFromEgp: '1000.00' })).ok()).toBeTruthy();
      const free = await placeOrder(request, checkout(product.id));
      expect(free.order.deliveryFeeEgp).toBe('0.00');
      expect(free.order.totalEgp).toBe('1000.00');
    } finally {
      await put(before);
    }
  });

  test('TC-INV-113: payment not found sends it back with a reason, renews the hold, and keeps every proof', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopNotFound ${Date.now()}`, 5);
    const { body, order } = await proofSent(request, headers, product.id);
    const no = await act(request, headers, order.id, 'payment-not-found', { version: order.version, reason: 'Nothing arrived' });
    expect(no.status, JSON.stringify(no.error)).toBe(200);
    expect(no.data.order.status).toBe('AWAITING_PAYMENT');
    expect(no.data.order.reason).toBe('Nothing arrived');
    // Another 20 minutes from the rejection (owner 2026-12-17), not a day.
    const minutes = (new Date(no.data.order.holdExpiresAt).getTime() - Date.now()) / 6e4;
    expect(minutes).toBeGreaterThan(19);
    expect(minutes).toBeLessThanOrEqual(20.05);
    expect(no.data.whatsappText).toContain('Nothing arrived');
    const again = await sendProof(request, order.number, body.buyer.phone);
    expect(again.order.proofsSent).toBe(2);
    const o = await officeOrder(request, headers, order.number);
    expect(o.proofs).toHaveLength(2);
    expect(o.history.map((h: any) => h.status)).toEqual(['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'AWAITING_PAYMENT', 'PAYMENT_SUBMITTED']);
  });

  test('TC-INV-115: a portal request whose hold lapsed cannot be approved over a rider\'s held units', async ({ request }) => {
    // One unit. A shop owner asks for it; his hold lapses while the request
    // waits; a rider orders it on the public shop; then the office approves
    // the request. Excluding the request's own holds once dropped every hold
    // that belonged to no request — the rider's — so the approval sold it.
    const { headers, product } = await shopProduct(request, `ShopVsPortal ${Date.now()}`, 1);
    const login = await request.post(`${API}/auth/portal/login`, { data: { email: 'shop.owner@example.com', password: 'password123' } });
    expect(login.ok(), await login.text()).toBeTruthy();
    const shopHeaders = { Authorization: `Bearer ${(await login.json()).data.accessToken}` };
    const asked = await request.post(`${API}/portal/requests`, { headers: shopHeaders, data: { items: [{ productId: product.id, quantity: 1 }] } });
    expect(asked.ok(), await asked.text()).toBeTruthy();
    const req = (await asked.json()).data;
    psqlStdin(`UPDATE inventory_reservations SET expires_at = now() - interval '1 minute' WHERE order_request_id = '${req.id}'`);
    const rider = await placeOrder(request, checkout(product.id, { paymentMethod: 'COD' }));
    expect(rider.status, JSON.stringify(rider.error)).toBe(201);
    const approve = await request.post(`${API}/order-requests/${req.id}/approve`, {
      headers, data: { lines: [{ productId: product.id, qtyApproved: 1 }] },
    });
    expect(approve.status(), await approve.text()).toBe(400);
    const refusal = (await approve.json()).error;
    expect(refusal.code).toBe('NOT_ENOUGH_STOCK');
    // Refused at the check, which names what is free — not later by the sale.
    expect(Number(refusal.params.available)).toBe(0);
  });

  test('TC-INV-116: a cash order past its 20 minutes is not expired — confirming takes the stock again, and is refused NOT_ENOUGH_STOCK when it was sold meanwhile', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopCodLapse ${Date.now()}`, 2);
    const lapse = (number: string) =>
      psqlStdin(`UPDATE shop_orders SET hold_expires_at = now() - interval '1 minute' WHERE number = '${number}';
                 UPDATE inventory_reservations SET expires_at = now() - interval '1 minute' WHERE shop_order_id = (SELECT id FROM shop_orders WHERE number = '${number}');`);

    // Stock still there: the call comes after the 20 minutes, and it is confirmed.
    const a = checkout(product.id, { paymentMethod: 'COD' });
    const placedA = await placeOrder(request, a);
    expect(placedA.status, JSON.stringify(placedA.error)).toBe(201);
    // The buyer is shown no deadline for a cash order, and never that anything is held.
    expect(placedA.order.holdExpiresAt).toBeNull();
    lapse(placedA.order.number);
    const sweep = await request.get(`${API}/jobs/sweep-holds`, { headers: { Authorization: 'Bearer local-cron-secret' } });
    expect(sweep.ok()).toBeTruthy();
    const oA = await officeOrder(request, headers, placedA.order.number);
    expect(oA.status).toBe('AWAITING_CONFIRMATION');
    expect(new Date(oA.holdExpiresAt).getTime()).toBeLessThan(Date.now());
    expect(psqlQuery(`SELECT count(*) FROM inventory_reservations WHERE shop_order_id = '${oA.id}' AND status = 'ACTIVE'`)).toBe('0');
    const okA = await act(request, headers, oA.id, 'confirm', { version: oA.version });
    expect(okA.status, JSON.stringify(okA.error)).toBe(200);
    expect(okA.data.order.status).toBe('CONFIRMED');

    // Stock gone: B lapses, C takes the last unit, B's call comes too late.
    const b = checkout(product.id, { paymentMethod: 'COD' });
    const placedB = await placeOrder(request, b);
    expect(placedB.status, JSON.stringify(placedB.error)).toBe(201);
    lapse(placedB.order.number);
    const c = await canStillOrder(request, product.id, 1);
    expect(c, 'the lapsed hold no longer keeps the last unit').not.toBeNull();
    const oB = await officeOrder(request, headers, placedB.order.number);
    const refused = await act(request, headers, oB.id, 'confirm', { version: oB.version });
    expect(refused.status).toBe(400);
    expect(refused.error.code).toBe('NOT_ENOUGH_STOCK');
    const stillB = await officeOrder(request, headers, placedB.order.number);
    expect(stillB.status).toBe('AWAITING_CONFIRMATION');
    expect(stillB.saleOrderId).toBeNull();
    expect(stillB.version).toBe(oB.version);
    // C, whose hold is live, confirms; B is cancelled with the reason given to the buyer.
    const oC = await officeOrder(request, headers, c!.number);
    expect((await act(request, headers, oC.id, 'confirm', { version: oC.version })).status).toBe(200);
    const cancelled = await act(request, headers, oB.id, 'cancel', { version: stillB.version, reason: 'Sold out before we could call' });
    expect(cancelled.status, JSON.stringify(cancelled.error)).toBe(200);
    // Nothing was sold twice.
    expect(psqlQuery(`SELECT coalesce(sum(saleable_qty), 0)::int FROM inventory_batches WHERE product_id = '${product.id}'`)).toBe('0');
  });

  test('TC-INV-114: a cancelled order holds no stock, and a cancel needs a reason', async ({ request }) => {
    const { headers, product } = await shopProduct(request, `ShopCancel ${Date.now()}`, 2);
    const placed = await placeOrder(request, checkout(product.id, { lines: [{ productId: product.id, qty: 2 }] }));
    expect(await canStillOrder(request, product.id, 1)).toBeNull();
    const o = await officeOrder(request, headers, placed.order.number);
    expect((await act(request, headers, o.id, 'cancel', { version: o.version })).status).toBe(400);
    const done = await act(request, headers, o.id, 'cancel', { version: o.version, reason: 'Duplicate order' });
    expect(done.data.order.status).toBe('CANCELLED');
    expect(await canStillOrder(request, product.id, 2)).not.toBeNull();
    // A confirmed cash order's sale is cancelled with it: the units come back.
    const { product: p2 } = await shopProduct(request, `ShopCancelCod ${Date.now()}`, 2);
    const { order: cod } = await codConfirmed(request, headers, p2.id, 2);
    const gone = await act(request, headers, cod.id, 'cancel', { version: cod.version, reason: 'Buyer cancelled by phone' });
    expect(gone.status, JSON.stringify(gone.error)).toBe(200);
    expect(psqlQuery(`SELECT status FROM sale_orders WHERE id = '${cod.saleOrderId}'`)).toBe('CANCELLED');
    expect(await canStillOrder(request, p2.id, 2)).not.toBeNull();
  });
});
