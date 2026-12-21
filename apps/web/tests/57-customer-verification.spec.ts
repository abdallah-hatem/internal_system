// V2 lists every shop. The API still supports explicit verification and status filters.
import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { API, EMAIL, PASSWORD } from './support/fixtures';
import { WEB as BASE } from './support/env';

async function officeHeaders(request: APIRequestContext) {
  const res = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  return { Authorization: `Bearer ${(await res.json()).data.accessToken}` };
}

/** A fresh shop signing itself up, as the storefront does it. */
async function signUpShop(request: APIRequestContext) {
  const shopName = `Nasr City Motors ${Date.now().toString().slice(-5)}`;
  const email = `${shopName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.com`;
  const res = await request.post(`${API}/auth/portal/signup`, {
    data: { email, password: 'password123', shopName, phone: '+20-2-5550199' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return { shopName, email };
}

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

async function customerCard(page: Page, name: string) {
  await login(page);
  await page.locator('aside a[href="/en/customers"]').click();
  await expect(page).toHaveURL(/\/en\/customers$/);
  const main = page.getByRole('main');
  await main.getByPlaceholder(/search/i).fill(name);
  const card = main.getByTestId('customer-card').filter({ hasText: name });
  await expect(card).toBeVisible();
  await expect(card.getByTitle('Verify')).toHaveCount(0);
  return card;
}

async function findSignup(request: APIRequestContext, name: string, status?: string) {
  const query = new URLSearchParams({ search: name, pageSize: '20' });
  if (status) query.set('verification', status);
  const response = await request.get(`${API}/customers?${query}`, { headers: await officeHeaders(request) });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data.find((c: { displayName: string }) => c.displayName === name);
}

test.describe('Customer verification', () => {
  test('TC-VER-01: a self-signup is visible by default and only matches the unverified filter', async ({ page, request }) => {
    const { shopName } = await signUpShop(request);
    const shop = await findSignup(request, shopName);
    expect(shop.verificationStatus).toBe('UNVERIFIED');
    expect((await findSignup(request, shopName, 'UNVERIFIED')).id).toBe(shop.id);
    expect(await findSignup(request, shopName, 'VERIFIED')).toBeUndefined();
    await customerCard(page, shopName);
  });

  test('TC-VER-02: office verification changes status and keeps the same customer accessible', async ({ page, request }) => {
    const { shopName } = await signUpShop(request);
    const shop = await findSignup(request, shopName, 'UNVERIFIED');
    const response = await request.post(`${API}/customers/${shop.id}/verify`, { headers: await officeHeaders(request) });
    expect(response.ok()).toBeTruthy();
    expect(await findSignup(request, shopName, 'UNVERIFIED')).toBeUndefined();
    expect((await findSignup(request, shopName, 'VERIFIED')).id).toBe(shop.id);
    expect((await findSignup(request, shopName)).verificationStatus).toBe('VERIFIED');
    const card = await customerCard(page, shopName);
    await card.getByRole('link', { name: shopName, exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/customers/' + shop.id + '$'));
  });

  test('TC-VER-03: verifying twice is a double-click, not an error', async ({ request }) => {
    const h = await officeHeaders(request);
    const { shopName } = await signUpShop(request);
    const list = (await (
      await request.get(`${API}/customers?limit=200&verification=UNVERIFIED`, { headers: h })
    ).json()).data;
    const shop = list.find((c: any) => c.displayName === shopName);

    const first = await request.post(`${API}/customers/${shop.id}/verify`, { headers: h });
    expect(first.ok()).toBeTruthy();
    const second = await request.post(`${API}/customers/${shop.id}/verify`, { headers: h });
    expect(second.ok(), 'a second verify is a no-op, not a refusal').toBeTruthy();
    expect((await second.json()).data.verificationStatus).toBe('VERIFIED');
  });

  test('TC-VER-04: a shop cannot verify itself', async ({ request }) => {
    const h = await officeHeaders(request);
    const { shopName, email } = await signUpShop(request);
    const list = (await (
      await request.get(`${API}/customers?limit=200&verification=UNVERIFIED`, { headers: h })
    ).json()).data;
    const shop = list.find((c: any) => c.displayName === shopName);

    const portal = await request.post(`${API}/auth/portal/login`, {
      data: { email, password: 'password123' },
    });
    const portalToken = (await portal.json()).data.accessToken;

    // Vetting is the office's decision. A portal token reaching this would let
    // a stranger promote itself into the table balances hang off.
    const res = await request.post(`${API}/customers/${shop.id}/verify`, {
      headers: { Authorization: `Bearer ${portalToken}` },
    });
    expect(res.ok()).toBe(false);
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });
});
