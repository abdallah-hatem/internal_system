/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: The notification bell
 * ═══════════════════════════════════════════════════════════════════════
 *  Notifications were being written all along — low stock, a shipment
 *  arriving, a cycle changing state — but the bell showed a hardcoded 3 and
 *  did nothing when clicked, so none of them reached anyone.
 */
import { test, expect, Page, type APIRequestContext } from '@playwright/test';
import { WEB as BASE, API } from './support/env';

const EMAIL = 'abdallah@motoparts.com';
const PASSWORD = 'password123';

async function login(page: Page) {
  await page.goto(`${BASE}/en/login`);
  await page.getByPlaceholder('name@company.com').fill(EMAIL);
  await page.getByPlaceholder('StrongPassword@123').fill(PASSWORD);
  await page.getByRole('button', { name: /login/i }).click();
  await expect(page).toHaveURL(/dashboard/, { timeout: 10000 });
}

async function auth(request: any) {
  const res = await request.post(`${API}/auth/login`, {
    data: { email: EMAIL, password: PASSWORD },
  });
  return { Authorization: `Bearer ${(await res.json()).data.accessToken}` };
}

const bell = (page: Page) => page.getByRole('button', { name: /notification/i });

/**
 * Raise a real notification.
 *
 * The seed writes cycles straight through Prisma, so it never goes past the
 * service that raises them and a freshly seeded database has none at all —
 * which quietly sent these tests down their empty branches.
 */
async function raiseNotification(request: any, h: any) {
  const res = await request.post(`${API}/cycles`, {
    headers: h,
    data: { originType: 'CHINA', currency: 'USD' },
  });
  expect(res.ok(), 'creating a cycle should raise a notification').toBeTruthy();
}
const badge = (page: Page) => page.getByTestId('notification-badge');

test.describe('Notification bell', () => {
  test('TC-NOT-01: no badge when nothing is unread', async ({ page, request }) => {
    const h = await auth(request);
    await request.post(`${API}/notifications/read-all`, { headers: h });

    await login(page);
    // A badge that is always there stops carrying information; it used to read
    // a hardcoded 3 whatever the truth was.
    await expect(badge(page)).toHaveCount(0);
  });

  test('TC-NOT-01b: the badge counts what is actually unread', async ({ page, request }) => {
    const h = await auth(request);
    await request.post(`${API}/notifications/read-all`, { headers: h });
    await raiseNotification(request, h);

    const all = (await (await request.get(`${API}/notifications`, { headers: h })).json()).data ?? [];
    const unread = all.filter((n: any) => !n.readAt).length;
    expect(unread, 'a new cycle should have raised at least one').toBeGreaterThan(0);

    await login(page);
    await expect(badge(page)).toHaveText(unread > 9 ? '9+' : String(unread));
  });

  test('TC-NOT-02: clicking the bell opens the recent notifications', async ({ page }) => {
    await login(page);
    await bell(page).click();

    const panel = page.getByRole('dialog');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('link', { name: /view all/i })).toBeVisible();
  });

  test('TC-NOT-03: marking all read clears the badge', async ({ page, request }) => {
    const h = await auth(request);
    await raiseNotification(request, h);

    await login(page);
    await expect(badge(page)).toBeVisible();
    await bell(page).click();
    await page.getByRole('button', { name: /mark all/i }).click();

    await expect(badge(page)).toHaveCount(0, { timeout: 10000 });
  });

  test('TC-NOT-04: the panel links through to the full list', async ({ page }) => {
    await login(page);
    await bell(page).click();
    // The panel's own link: the dashboard's To collect card has a "View all" too.
    await page.getByRole('dialog').or(page.locator('[data-radix-popper-content-wrapper]')).getByRole('link', { name: /view all/i }).click();

    await expect(page).toHaveURL(/\/notifications/, { timeout: 10000 });
  });

  test('TC-NOT-05: the header shows who is actually signed in', async ({ page }) => {
    await login(page);
    // Was a hardcoded "Admin / Core Partner", so every partner saw the same
    // name — on a system where every action is attributed to a person.
    // The header names the partner (2026-10-15: from the session cookie), not the email.
    await expect(page.getByRole('banner').getByText('Abdallah').first()).toBeVisible();
  });
});

test.describe('The inbox', () => {
  const ALIEN = '11111111-1111-4111-8111-111111111111';
  const list = async (request: APIRequestContext, h: Record<string, string>, params = '') =>
    (await (await request.get(`${API}/notifications?page=1&pageSize=50${params}`, { headers: h })).json());

  test('TC-NOT-06: the API filters by kind, counts each, and refuses one it does not have', async ({ request }) => {
    const h = await auth(request);
    await raiseNotification(request, h);
    const all = await list(request, h);
    expect(all.meta.counts.all).toBe(all.meta.total);
    expect(all.meta.counts.unread).toBe(all.meta.unreadCount);
    for (const kind of ['money', 'shop', 'stock', 'cycle'] as const) {
      const some = await list(request, h, `&show=${kind}`);
      expect(some.meta.total, kind).toBe(all.meta.counts[kind]);
      expect(some.data.every((n: { id: string; kind: string }) => n.kind === kind), kind).toBe(true);
    }
    expect((await list(request, h, '&show=cycle')).data.length).toBeGreaterThan(0);
    const bad = await request.get(`${API}/notifications?page=1&show=gossip`, { headers: h });
    expect([bad.status(), (await bad.json()).error.code]).toEqual([400, 'LIST_FILTER_INVALID']);
  });

  test('TC-NOT-07: several are read together, only the reader’s own, and bad lists are refused', async ({ request }) => {
    const h = await auth(request);
    await request.post(`${API}/notifications/read-all`, { headers: h });
    await raiseNotification(request, h);
    await raiseNotification(request, h);
    const mine = (await list(request, h, '&show=unread')).data.map((n: { id: string; kind: string }) => n.id);
    expect(mine.length).toBeGreaterThanOrEqual(2);

    // Another partner names my notifications: nothing of mine changes.
    const other = await request.post(`${API}/auth/login`, { data: { email: 'shady@motoparts.com', password: PASSWORD } });
    const theirs = { Authorization: `Bearer ${(await other.json()).data.accessToken}` };
    const tried = await request.post(`${API}/notifications/read`, { headers: theirs, data: { ids: mine } });
    expect((await tried.json()).data.count).toBe(0);
    expect((await list(request, h)).meta.unreadCount).toBe(mine.length);

    const one = await request.post(`${API}/notifications/read`, { headers: h, data: { ids: [mine[0], ALIEN] } });
    expect((await one.json()).data.count).toBe(1);
    const again = await request.post(`${API}/notifications/read`, { headers: h, data: { ids: [mine[0]] } });
    expect((await again.json()).data.count).toBe(0);
    expect((await list(request, h)).meta.unreadCount).toBe(mine.length - 1);

    for (const ids of [[], ['nope'], 'all', undefined, Array(201).fill(ALIEN)]) {
      const res = await request.post(`${API}/notifications/read`, { headers: h, data: { ids } });
      expect(res.status(), JSON.stringify(ids)?.slice(0, 40)).toBe(400);
    }
    expect((await request.post(`${API}/notifications/read`, { data: { ids: mine } })).status()).toBe(401);
  });

  test('TC-NOT-08: filter, tick and read from the page; the bell agrees, Back returns to the filter', async ({ page, request }) => {
    const h = await auth(request);
    await request.post(`${API}/notifications/read-all`, { headers: h });
    await raiseNotification(request, h);
    await raiseNotification(request, h);
    await login(page);
    await bell(page).click();
    await page.getByRole('dialog').getByRole('link', { name: /view all/i }).click();
    const filters = page.getByTestId('notification-filters');
    await filters.getByRole('button', { name: /^Unread/ }).click();
    await expect(page).toHaveURL(/show=unread/);
    const rows = page.getByTestId('notification-row');
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Mark selected as read' }).click();
    await expect(rows).toHaveCount(1);
    await expect(badge(page)).toHaveText('1');

    // The row's whole area opens it, not only the words of the link.
    await rows.first().click({ position: { x: 300, y: 12 } });
    await expect(page).toHaveURL(/\/cycles\//);
    await expect(badge(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/show=unread/);
    await expect(page.getByText('All caught up')).toBeVisible();
  });
});
