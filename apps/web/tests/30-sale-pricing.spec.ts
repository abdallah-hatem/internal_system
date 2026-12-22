/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: A sale line takes its price from the product
 * ═══════════════════════════════════════════════════════════════════════
 *  B2B and B2C prices were recorded against a product and used by nothing —
 *  a sale line asked for a unit price and offered no hint that a price
 *  existed. These cover the wiring.
 *
 *  Each test drives the form by clicking, and asserts on the input the seller
 *  actually reads, because that is where the previous round of these tests
 *  kept slipping past real bugs.
 */
import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { apiCtx, giveStock } from './support/fixtures';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

const B2B_PRICE = 1800;
const B2C_PRICE = 2100;
const OTHER_B2B = 640;
const OTHER_B2C = 900;

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

async function token(request: APIRequestContext) {
  const auth = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  return (await auth.json()).data.accessToken;
}

/** A product priced on both channels, and a B2B customer to sell it to. */
async function pricedProductAndCustomer(request: APIRequestContext) {
  const t = await token(request);
  const headers = { Authorization: `Bearer ${t}` };
  const stamp = Date.now();

  const prodRes = await request.post(`${API}/products`, {
    headers,
    data: { name: `Priced Part ${stamp}`, minStock: 0 },
  });
  expect(prodRes.ok(), await prodRes.text()).toBeTruthy();
  const product = (await prodRes.json()).data ?? (await prodRes.json());

  for (const [channel, amount] of [['B2B', B2B_PRICE], ['B2C', B2C_PRICE]] as const) {
    const res = await request.post(`${API}/products/${product.id}/prices`, {
      headers,
      data: { channel, currency: 'EGP', amount },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  // A second product at different prices, to prove a line re-prices when the
  // product changes rather than keeping the first one's figure.
  const otherRes = await request.post(`${API}/products`, {
    headers, data: { name: `Other Part ${stamp}`, minStock: 0 },
  });
  const other = (await otherRes.json()).data ?? (await otherRes.json());
  for (const [channel, amount] of [['B2B', OTHER_B2B], ['B2C', OTHER_B2C]] as const) {
    const res = await request.post(`${API}/products/${other.id}/prices`, {
      headers, data: { channel, currency: 'EGP', amount },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  // Both products need stock: one with none cannot be put on an order, so the
  // picker disables it and none of the pricing below could be exercised.
  const { mk } = await apiCtx(request);
  await giveStock(request, headers, mk, product.id, `Priced ${stamp}`, 500);
  await giveStock(request, headers, mk, other.id, `Other ${stamp}`, 500);

  const custRes = await request.post(`${API}/customers`, {
    headers,
    data: { displayName: `Shop ${stamp}`, type: 'B2B' },
  });
  expect(custRes.ok(), await custRes.text()).toBeTruthy();

  // A retail buyer, so switching customer changes the channel it prices at.
  const retailRes = await request.post(`${API}/customers`, {
    headers, data: { displayName: `Walkin ${stamp}`, type: 'B2C' },
  });
  expect(retailRes.ok(), await retailRes.text()).toBeTruthy();

  return {
    headers,
    productName: `Priced Part ${stamp}`,
    otherProductName: `Other Part ${stamp}`,
    customerName: `Shop ${stamp}`,
    retailName: `Walkin ${stamp}`,
  };
}

/** Open the new-order form with one empty line ready. */
async function openOrderForm(page: Page) {
  await page.goto(`${BASE}/en/sales`);
  await page.getByRole('button', { name: /new order/i }).click();
  // The form opens with one empty line already (U1); adding another here would
  // leave the picker below pointing at the second row and the price at the first.
}

async function pick(page: Page, name: string, label: string | RegExp) {
  const trigger = page
    .locator(`input[type="hidden"][name="${name}"]`)
    .locator('..')
    .getByRole('combobox');
  await trigger.click();
  await page.getByRole('listbox').getByRole('option').filter({ hasText: label }).first().click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/**
 * The line's unit price box.
 *
 * Amount fields are formatted as they are typed, so they are text inputs with
 * a numeric keypad rather than `type=number` — a browser will not render
 * "1,800.00" in a number input at all.
 */
function unitPrice(page: Page) {
  return page.locator('input[inputmode="decimal"]').first();
}

/** What an amount field shows for a given number. */
const shown = (n: number) => n.toLocaleString('en-US');

async function pickProduct(page: Page, productName: string) {
  // The product picker is the only combobox without a name, inside the row.
  const trigger = page.locator('form').getByRole('combobox').last();
  await trigger.click();
  await page.getByRole('listbox').getByRole('option').filter({ hasText: productName }).first().click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

test.describe('Sale line pricing', () => {
  test('TC-PRICE-01: choosing a product prices the line from the channel', async ({
    page,
    request,
  }) => {
    const { productName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    // Channel defaults to B2B.
    await pickProduct(page, productName);
    await expect(unitPrice(page)).toHaveValue(shown(B2B_PRICE));
  });

  test('TC-PRICE-02: switching channel re-prices a line still at list price', async ({
    page,
    request,
  }) => {
    const { productName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    await pickProduct(page, productName);
    await expect(unitPrice(page)).toHaveValue(shown(B2B_PRICE));

    await pick(page, 'channel', 'B2C');
    await expect(unitPrice(page)).toHaveValue(shown(B2C_PRICE));
  });

  test('TC-PRICE-03: a price the seller typed survives a channel change', async ({
    page,
    request,
  }) => {
    // The rule that matters. A negotiated price is a decision, and re-pricing
    // it from a list would quietly overwrite what was agreed with the shop.
    const { productName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    await pickProduct(page, productName);
    await unitPrice(page).fill('1950');

    await pick(page, 'channel', 'B2C');
    await expect(unitPrice(page)).toHaveValue('1,950');

    await pick(page, 'channel', 'B2B');
    await expect(unitPrice(page)).toHaveValue('1,950');
  });

  test('TC-PRICE-04: choosing a customer sets the channel to their kind', async ({
    page,
    request,
  }) => {
    const { customerName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    // Move away from the default so the change is visible.
    await pick(page, 'channel', 'B2C');
    await expect(page.locator('input[type="hidden"][name="channel"]')).toHaveValue('B2C');

    await pick(page, 'customerId', customerName);
    await expect(page.locator('input[type="hidden"][name="channel"]')).toHaveValue('B2B');
  });

  // Since 2026-10-18 (§3) a product with no price set sells at its default,
  // landed cost + 20%, and a stocked product always has a landed cost — so the
  // line takes the default and says where it came from, never a silent zero.
  test('TC-PRICE-05: a product with no price for the channel takes its default, and says so', async ({
    page,
    request,
  }) => {
    const t = await token(request);
    const headers = { Authorization: `Bearer ${t}` };
    const stamp = Date.now();
    const res = await request.post(`${API}/products`, {
      headers,
      data: { name: `Unpriced Part ${stamp}`, minStock: 0 },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const unpriced = (await res.json()).data;

    // Stocked, because this test is about a missing price and not a missing
    // product — without stock the picker disables it and the point is lost.
    const { mk } = await apiCtx(request);
    await giveStock(request, headers, mk, unpriced.id, `Unpriced ${stamp}`, 50);

    await login(page);
    await openOrderForm(page);
    await pickProduct(page, `Unpriced Part ${stamp}`);

    // Silence here would read as "zero is the price".
    await expect(page.getByText(/default \(landed \+ 20%\)/i).first()).toBeVisible();
    await expect(page.locator('[data-field="unitPrice"]').first()).not.toHaveValue(/^0?$/);
  });
});

test.describe('Sale line pricing — pushing on it', () => {
  test('TC-PRICE-06: a second product comes on its own line at its own price, and the first keeps its price', async ({ page, request }) => {
    // A line taking the other product's price is the kind of error that looks
    // entirely plausible on the row and is wrong by hundreds. A product is no
    // longer changed on its line: choosing another adds a line (2026-12-22).
    const { productName, otherProductName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    await pickProduct(page, productName);
    await expect(unitPrice(page)).toHaveValue(shown(B2B_PRICE));

    await pickProduct(page, otherProductName);
    const priceOf = (name: string) =>
      page.getByTestId('sale-line').filter({ hasText: name }).locator('[data-field="unitPrice"]');
    await expect(page.getByTestId('sale-line')).toHaveCount(2);
    await expect(priceOf(otherProductName)).toHaveValue(shown(OTHER_B2B));
    await expect(priceOf(productName)).toHaveValue(shown(B2B_PRICE));
  });

  test('TC-PRICE-07: switching to a retail customer re-prices at retail', async ({
    page,
    request,
  }) => {
    // The channel follows the customer, and the lines follow the channel.
    const { productName, retailName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    await pickProduct(page, productName);
    await expect(unitPrice(page)).toHaveValue(shown(B2B_PRICE));

    await pick(page, 'customerId', retailName);
    await expect(page.locator('input[type="hidden"][name="channel"]')).toHaveValue('B2C');
    await expect(unitPrice(page)).toHaveValue(shown(B2C_PRICE));
  });

  test('TC-PRICE-08: a typed price survives a customer switch too', async ({ page, request }) => {
    // The rule is about the seller's judgement, not about which control moved.
    // Testing it only against the channel picker would leave this route open.
    const { productName, retailName } = await pricedProductAndCustomer(request);
    await login(page);
    await openOrderForm(page);

    await pickProduct(page, productName);
    await unitPrice(page).fill('1975');

    await pick(page, 'customerId', retailName);
    await expect(page.locator('input[type="hidden"][name="channel"]')).toHaveValue('B2C');
    await expect(unitPrice(page)).toHaveValue('1,975');
  });
});
