/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: Store stats (BUSINESS_LOGIC §25, owner 2026-12-27)
 * ═══════════════════════════════════════════════════════════════════════
 *  Visits are sent the way the store sends them, to the public endpoint, and
 *  read back on the office page the way a partner reads them. Every visit here
 *  is told apart by a campaign of its own, so other specs' visits — and a
 *  second run — never answer for these.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { API, apiCtx, EMAIL, investorSession, PASSWORD } from './support/fixtures';
import { WEB as BASE } from './support/env';

const MINUTE = 60_000;
/** The store refuses to count robots, and a test runner names itself as one. */
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';

type Event = { name: string; minutesAgo: number } & Record<string, unknown>;
/** One visit as the store sends it. Ended long enough ago to have left, unless its events say otherwise. */
async function visit(request: APIRequestContext, events: Event[], campaign: string) {
  const id = randomUUID();
  const res = await request.post(`${API}/public/shop/visits`, {
    headers: { 'user-agent': PHONE },
    data: {
      visitor: randomUUID(),
      visit: id,
      language: 'ar',
      theme: 'dark',
      touch: true,
      from: { source: 'facebook', medium: 'ad', campaign },
      events: events.map(({ minutesAgo, ...e }) => ({ id: randomUUID(), ago: minutesAgo * MINUTE, ...e })),
    },
  });
  expect(res.status(), await res.text()).toBe(202);
  return id;
}

async function aProduct(request: APIRequestContext): Promise<{ id: string; name: string }> {
  const { headers } = await apiCtx(request);
  const res = await request.get(`${API}/products`, { headers, params: { pageSize: 1 } });
  const [product] = (await res.json()).data;
  return product;
}

async function openStats(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10_000 });
  await page.locator('aside nav a[href="/en/store-stats"]').click();
  await expect(page.getByTestId('path-to-order')).toBeVisible();
}
const figure = async (page: Page, testId: string) => Number(/\d[\d,]*/.exec((await page.getByTestId(testId).innerText()).replace(/^\D*/, ''))![0].replace(/,/g, ''));

test.describe('Store stats', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('TC-STATS-01: a visit that filled a cart and left is listed with its cart, its reason and every step', async ({ page, request }) => {
    const product = await aProduct(request);
    const tag = `left ${Date.now().toString(36)}`;
    const lines = [{ product: product.id, qty: 2 }];
    await visit(
      request,
      [
        { name: 'page', page: '/', minutesAgo: 50 },
        { name: 'search', page: '/products', words: 'no such thing', results: 0, minutesAgo: 49 },
        { name: 'add', page: '/products', product: product.id, qty: 2, lines, minutesAgo: 48 },
        { name: 'checkout', page: '/checkout', lines, minutesAgo: 47 },
        { name: 'wrong', page: '/checkout', fields: ['phone'], minutesAgo: 46 },
      ],
      tag,
    );
    await openStats(page);
    await page.getByTestId('step-checkout').getByRole('button').click();
    await expect(page).toHaveURL(/stopped=checkout/);
    // The newest is first, and none is newer than this one.
    const row = page.getByTestId('left-visit').first();
    await expect(row).toContainText(product.name);
    await expect(row).toContainText('At checkout');
    await expect(row).toContainText('Missing or wrong: Mobile number');

    await row.click();
    const story = page.getByRole('dialog');
    await expect(story).toContainText(tag);
    await expect(story.getByTestId('story-step')).toHaveCount(5);
    await expect(story.getByTestId('story-step').nth(1)).toContainText('nothing found');
    await page.keyboard.press('Escape');
    await expect(story).toBeHidden();
    await expect(page.getByTestId('stats-searches').getByRole('row').nth(1)).toContainText('Nothing');
  });

  test('TC-STATS-02: a visit still going on has not left; the same call twice counts once', async ({ page, request }) => {
    await visit(request, [{ name: 'page', page: '/', minutesAgo: 45 }], 'warm up');
    await openStats(page);
    const before = await figure(page, 'step-opened');
    const product = await aProduct(request);
    const events = [
      { id: randomUUID(), ago: 0, name: 'page', page: '/' },
      { id: randomUUID(), ago: 0, name: 'add', page: '/p', product: product.id, qty: 1, lines: [{ product: product.id, qty: 1 }] },
    ];
    const data = { visitor: randomUUID(), visit: randomUUID(), language: 'en', theme: 'light', events };
    for (let i = 0; i < 2; i++) {
      const res = await request.post(`${API}/public/shop/visits`, { headers: { 'user-agent': PHONE }, data });
      expect(res.status()).toBe(202);
    }
    const listed = page.getByTestId('left-without-ordering');
    const text = await listed.innerText();
    await page.reload();
    await expect.poll(() => figure(page, 'step-opened')).toBe(before + 1);
    await expect(page.getByTestId('path-to-order')).toContainText('still going on');
    expect((await listed.innerText()).match(/^.*left in the cart/m)?.[0]).toBe(text.match(/^.*left in the cart/m)?.[0]);
  });

  test('TC-STATS-03: the period is in the address, survives a refresh, and Back returns to the one before', async ({ page, request }) => {
    await visit(request, [{ name: 'page', page: '/', minutesAgo: 1 }], 'period');
    await openStats(page);
    await page.getByRole('main').getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Last 30 days' }).click();
    await expect(page).toHaveURL(/period=month/);
    await page.reload();
    await expect(page.getByRole('main').getByRole('combobox').first()).toContainText('Last 30 days');
    await page.goBack();
    await expect(page.getByRole('main').getByRole('combobox').first()).toContainText('Last 7 days');
  });

  test('TC-STATS-04: only a core partner reads them, and nothing in the answer can name a buyer', async ({ request }) => {
    const investor = await investorSession(request, 'stats');
    for (const path of ['/shop/stats', '/shop/stats/left', `/shop/stats/visits/${randomUUID()}`]) {
      const refused = await request.get(`${API}${path}`, { headers: investor.headers });
      expect(refused.status(), path).toBe(403);
      expect((await refused.json()).error.code, path).toBe('ROLE_NOT_ALLOWED');
      expect((await request.get(`${API}${path}`)).status(), path).toBe(401);
    }
    const id = await visit(request, [{ name: 'search', page: '/products', words: 'helmet 01012345678', results: 1, minutesAgo: 40 }], 'order SF-1234567');
    const { headers } = await apiCtx(request);
    const told = await (await request.get(`${API}/shop/stats/visits/${id}`, { headers })).text();
    expect(told).toContain('helmet');
    expect(told).not.toMatch(/01012345678|1234567/);
  });

  test('TC-STATS-05: on a phone, in Arabic, nothing runs off the side', async ({ page, request }) => {
    const product = await aProduct(request);
    await visit(request, [{ name: 'add', page: '/p', product: product.id, qty: 1, lines: [{ product: product.id, qty: 1 }], minutesAgo: 40 }], 'phone');
    await openStats(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/ar/store-stats`);
    await expect(page.getByTestId('path-to-order')).toBeVisible();
    await expect(page.getByTestId('left-visit').first()).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('main')!.scrollWidth - document.querySelector('main')!.clientWidth)).toBe(0);
    await page.getByTestId('left-visit').first().click();
    await expect(page.getByRole('dialog').getByTestId('story-step').first()).toBeVisible();
  });
});
