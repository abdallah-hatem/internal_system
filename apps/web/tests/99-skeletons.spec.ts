/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: A screen that is loading shows the shape of what is coming
 * ═══════════════════════════════════════════════════════════════════════
 *  The owner, 2026-10-15: "loading a table is just a loader with Loading
 *  text, it needs to be a table skeleton as said in the skill."
 *
 *  Every list and detail screen showed a spinner and the word "Loading..."
 *  where its rows would be, so the page jumped from a short line to a full
 *  table when the data came. Each now renders a skeleton traced from its own
 *  rows (components/ui/skeleton.tsx), and this proves it the way a person
 *  sees it, at a desktop width and a phone width:
 *
 *  - while the API is held, a skeleton is on screen (`data-testid=skeleton`)
 *    and "Loading..." is not — it is only the 1px line a screen reader reads;
 *  - there are as many skeleton rows as a page of real rows (PAGE_SIZE, 10);
 *  - when the data arrives, the real row that lands where the first skeleton
 *    row was is the same height, within 2px — so nothing below it moves;
 *  - data already on screen stays on screen while it refreshes: typing in a
 *    search, or coming back to a list, never brings the skeleton back.
 *
 *  The API is held with `page.route` rather than slowed by a timer, so the
 *  skeleton is asserted while it is certainly there and the real rows after
 *  they certainly arrived. Screens are reached through the menu like a person
 *  (LEARNINGS 2026-10-11); only the login page is opened by address.
 */
import { test, expect, type Page } from '@playwright/test';
import { API, apiCtx, owedOrder, stockedProduct } from './support/fixtures';
import { login, messages } from './support/ui';
import { gateApi, go, type Gate } from './support/gate';
import { COMING_SKELETON_ROWS, FIGURE_SKELETON_ROWS } from '../src/components/dashboard/dashboard-model';

const m = messages('en');
const PAGE_SIZE = 10;
/**
 * Products and Categories are card grids on v2 (owner, 2026-12-17: "Motorsport
 * Telemetry cards 9/page", "Category cards 9/page by root"): a page, and so
 * its skeleton, is nine cards — products-view and categories-view's pageSize.
 */
const CARD_PAGE_SIZE = 9;
/**
 * The skeleton rows a detail screen or the dashboard holds: the sum of its
 * sections' `repeat(n, …RowSkeleton)` — the tiles, lists and tables each
 * section normally shows. A list screen holds a page, PAGE_SIZE.
 * - Dashboard: the headline figures, Needs attention's items and the rows, at every
 *   width (the briefing, 2026-12-22), five top products and five shops to collect from,
 *   and what is still to pay (2027-01-01)
 *   (dashboard/page.tsx, components/dashboard/*) — recent activity's ten rows
 *   went with the panel (owner, 2026-10-17);
 * - a customer opens on Orders, with four rows;
 * - a cycle opens on Overview, with four products and five timeline rows.
 */
// Counted from the dashboard's own lists (CLAUDE.md §11), so a regrouping cannot leave it stale.
const DASHBOARD_ROWS = FIGURE_SKELETON_ROWS + 5 + 5 + COMING_SKELETON_ROWS;
const CUSTOMER_ROWS = 4;
const CYCLE_ROWS = 4 + 5;
const stamp = Date.now().toString(36).toUpperCase();
// Short enough to sit on one line in Sales' customer column whatever the stamp:
// "Skeleton Shop <stamp>" was within a few pixels of the column's width, so it
// wrapped for some stamps ("MVZ23CUE", "MVZ4KX50") and not others, and Sales'
// first row came out two lines tall (CI, 2026-11-02; the Linux image, 1 in 1).
// The skeleton traces a one-line row; a name long enough to wrap is a
// different test (99-table-columns).
const CUSTOMER = `Skel ${stamp}`;

let cycleCode = '';

test.beforeAll(async ({ request }) => {
  // Real rows for every screen below, built the way the business makes them:
  // stock only through a cycle, a purchase order, a leg and a verified
  // receipt; a sale that is confirmed, so it is owed; a payment against it.
  const { headers, mk } = await apiCtx(request);
  const customer = await mk('customers', { displayName: CUSTOMER, type: 'B2B' });
  const { product, cycle } = await stockedProduct(request, headers, mk, `Skeleton ${stamp}`, 20);
  const owed = await owedOrder(mk, customer.id, product.id, 1_000);
  // On that order, as a payment normally is. Left on none it is his balance
  // (§7c, 2026-12-30), and a balance has a list of its own above the orders
  // that no skeleton can know is coming.
  const payment = await mk('payments', { customerId: customer.id, amount: 400, currency: 'EGP', method: 'CASH' });
  await mk(`payments/${payment.id}/allocations`, { saleOrderId: owed.id, amount: 400 });
  // Funded, as a cycle normally is: an unfunded one shows the "Funding not
  // entered yet" note above its cards once it loads (§8, 2026-10-18), which no
  // skeleton can know is coming, and every card lands lower.
  const detail = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  for (const p of (detail.data ?? detail).participants ?? []) {
    const put = await request.put(`${API}/cycles/participants/${p.id}`, { headers, data: { contributionAmount: 1_000 } });
    expect(put.ok(), await put.text()).toBeTruthy();
  }
  cycleCode = cycle.code;
  // Categories' first row of cards, as its skeleton traces one (categories-view
  // CategoryCardSkeleton): a root with its Arabic name and two subcategories.
  // A card is as tall as what it holds and a row as tall as its tallest card,
  // so the page's whole first row (three cards at the widest) is made here
  // rather than left to whatever the run before created — in a full run a
  // three-deep branch from 99-categories-collapse sat beside the first card and
  // the row came out 48px taller. "00…" sorts ahead of every other category
  // (99-categories-collapse's start "07…").
  for (const card of [1, 2, 3]) {
    const root = await mk('categories', { name: `00 Skeleton ${stamp} ${card}`, nameAr: `هيكل ${stamp} ${card}` });
    for (const n of ['a', 'b']) await mk('categories', { name: `00 Skeleton ${stamp} ${card}${n}`, parentId: root.id });
  }
});

/**
 * The dashboard greets by the part of the day, and its words set its height. A
 * run that measured at 11:59 and landed at noon in Cairo saw "Good morning"
 * become "Good afternoon" and every row move (CI, 2026-12-22, 10:00:10 UTC).
 */
const stopTheClock = (page: Page) => page.clock.setFixedTime(new Date());

const skeletons = (page: Page) => page.locator('[data-skeleton]').filter({ visible: true });
const skeletonRows = (page: Page) => page.getByTestId('skeleton-row').filter({ visible: true });

/** The skeleton is up, "Loading..." is not content, and it has `rows` rows. Returns the first row's box. */
async function expectSkeleton(page: Page, rows: number) {
  await expect(skeletons(page).first()).toBeVisible();
  // Anything carrying the word is the visually hidden status line (1×1px).
  const areas = await page
    .getByRole('main')
    .getByText(m.common.loading, { exact: true })
    .evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return r.width * r.height;
    }));
  expect(areas.every((a) => a <= 1), `"${m.common.loading}" is on screen as content`).toBe(true);
  await expect(skeletonRows(page)).toHaveCount(rows);
  const box = await skeletonRows(page).first().boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/**
 * After the data lands: the element now where the first skeleton row was —
 * same top, same width, so a row that moved does not count — and its height.
 * Of the elements that fit (a row and its table body can share a top), the
 * one closest in height. -1 when nothing is there: the layout moved.
 */
function realHeightAt(page: Page, box: { x: number; y: number; width: number; height: number }) {
  return page.evaluate(({ x, y, width, height }) => {
    // Every element under the point, not only the topmost: on a phone the
    // fixed bottom bar sits over a row that lands low on the page (a customer's
    // first order, below the Branches card since 2026-10-25), and the topmost
    // hit was the bar — read as "nothing landed there".
    const found: number[] = [];
    // A row that lands below the fold is scrolled to first: nothing off the
    // screen can be hit, so a cycle's first product (957px down an 844px phone
    // since the goods bar, 2026-12-27) read as "nothing landed there".
    // The page scrolls inside <main>, not the window.
    const page = document.querySelector('main')!;
    const from = page.scrollTop;
    if (y + 6 >= window.innerHeight) page.scrollTo({ top: from + y - window.innerHeight / 2, behavior: 'instant' });
    const top = y - (page.scrollTop - from);
    for (const hit of document.elementsFromPoint(x + 6, top + 6)) {
      let el: Element | null = hit;
      while (el && el !== document.body) {
        const r = el.getBoundingClientRect();
        if (Math.abs(r.width - width) < 4 && Math.abs(r.top - top) < 4) found.push(r.height);
        el = el.parentElement;
      }
    }
    page.scrollTo({ top: from, behavior: 'instant' });
    found.sort((a, b) => Math.abs(a - height) - Math.abs(b - height));
    return found[0] ?? -1;
  }, box);
}

async function expectSameHeight(page: Page, box: { x: number; y: number; width: number; height: number }) {
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);
  await expect
    .poll(async () => Math.abs((await realHeightAt(page, box)) - box.height), {
      message: `skeleton row ${box.height}px tall; the real row that landed in its place differs (or nothing landed there)`,
    })
    .toBeLessThanOrEqual(2);
}

interface Screen {
  name: string;
  /** Rows a skeleton of this screen holds. */
  rows: number;
  /** A response changed on its way, for a screen whose row height depends on what the run before left. */
  rewrite?: (url: string, body: unknown) => unknown;
  /** From the dashboard, get the held screen on its way. */
  open: (page: Page, gate: Gate) => Promise<void>;
}

const viaNav = (label: string): Screen['open'] => async (page, gate) => {
  gate.hold();
  await go(page, label);
};

const SCREENS: Screen[] = [
  { name: 'Products', rows: CARD_PAGE_SIZE, open: viaNav(m.nav.products) },
  {
    // A tab of Products since 2026-10-18, opened while Products is still
    // loading: the products page reads the categories for its filter, so once
    // it has landed the tab opens from the cache with no skeleton at all.
    name: 'Categories',
    rows: CARD_PAGE_SIZE,
    open: async (page, gate) => {
      gate.hold();
      await go(page, m.nav.products);
      await page.getByRole('main').getByRole('tab', { name: m.nav.categories, exact: true }).click();
      await expect(page).toHaveURL(/\?view=categories$/);
    },
  },
  {
    name: 'Inventory',
    rows: 6,
    open: viaNav(m.nav.inventory),
    // The first group is whatever an earlier spec left on top; one with pieces at shops says so on a line more
    // ("39 at shops", CI 2026-12-31). A short name and none at shops, as the skeleton traces.
    rewrite: (url, body) => {
      if (!/\/inventory(\?|$)/.test(url)) return undefined;
      for (const item of (body as { data?: { productName?: string; atShopsStock?: unknown; batches?: { atShopsQty?: unknown }[] }[] }).data ?? []) {
        item.productName = CUSTOMER;
        item.atShopsStock = 0;
        for (const batch of item.batches ?? []) batch.atShopsQty = 0;
      }
      return body;
    },
  },
  {
    name: 'Sales',
    rows: CARD_PAGE_SIZE,
    open: viaNav(m.nav.sales),
    // The first card is whichever shop an earlier spec sold to last, and a long
    // name wraps to a second line ("ST08 1797932976547820 Shop", CI 2026-12-22):
    // a one-line name on every card, as the skeleton traces.
    rewrite: (url, body) => {
      if (!/\/sales\/orders(\?|$)/.test(url)) return undefined;
      const rename = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(rename);
        else if (value && typeof value === 'object') {
          for (const [key, inner] of Object.entries(value)) {
            if (key === 'customer' && inner && typeof inner === 'object') (inner as { displayName?: string }).displayName = CUSTOMER;
            else rename(inner);
          }
        }
      };
      rename(body);
      return body;
    },
  },
  { name: 'Customers', rows: CARD_PAGE_SIZE, open: viaNav(m.nav.customers) },
  { name: 'Ledger', rows: PAGE_SIZE, open: viaNav(m.nav.ledger) },
  {
    name: 'a customer',
    rows: CUSTOMER_ROWS,
    open: async (page, gate) => {
      await go(page, m.nav.customers);
      const main = page.getByRole('main');
      await main.getByPlaceholder(m.customers.search).fill(CUSTOMER);
      const link = main.getByRole('link', { name: CUSTOMER, exact: true }).filter({ visible: true }).first();
      await expect(link).toBeVisible();
      gate.hold();
      await link.click();
      await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/);
    },
  },
  {
    name: 'a cycle',
    rows: CYCLE_ROWS,
    open: async (page, gate) => {
      await go(page, m.nav.cycles);
      const main = page.getByRole('main');
      await main.getByPlaceholder(m.cycles.search).fill(cycleCode);
      // The search is written to the address once typing rests; a card tapped before that is navigated away from.
      await expect(page).toHaveURL(new RegExp(`[?&]q=${cycleCode}(&|$)`), { timeout: 15000 });
      const desktop = main.getByTestId('cycle-card').filter({ hasText: cycleCode }).getByTestId('cycle-details');
      const target = (await desktop.isVisible()) ? desktop : main.getByText(cycleCode, { exact: true }).filter({ visible: true }).first();
      await expect(target).toBeVisible();
      gate.hold();
      await target.click();
      await expect(page).toHaveURL(/\/cycles\/[^/]+\/details$/);
    },
  },
];

/**
 * The first tile on a phone carries the worded profit pill and its (i). Beside
 * the icon, the pair wrapped under it only when it did not fit, so the tile's
 * height hung on the figure's length and the width: TC-SKEL-01 passed on the
 * Mac with a small seeded profit and failed on CI at 390 with "+135,775
 * profit", 22px taller than its skeleton (2026-11-07). The pill is on its own
 * line under the icon on a phone since. The figure is chosen here (the
 * dashboard's response, rewritten on its way) rather than left to whatever the
 * run before has sold, and tried short and long, at each phone width, in both
 * languages, with a loss too (a different word, the same line).
 */
test.describe('Skeletons: the profit pill on a phone', () => {
  const PROFITS = [25, 135_775, 1_234_568, -48_250];
  for (const width of [320, 375, 390, 430]) {
    for (const locale of ['en', 'ar'] as const) {
      test(`TC-SKEL-21 the first tile lands at its skeleton's height whatever the profit, at ${width}px (${locale})`, async ({ page }) => {
        test.setTimeout(90_000);
        await stopTheClock(page);
        await page.setViewportSize({ width, height: 844 });
        let profit = PROFITS[0];
        const gate = await gateApi(page, {
          rewrite: (url, body) => {
            if (!/\/analytics\/dashboard(\?|$)/.test(url)) return undefined;
            const wrapped = body as { data?: Record<string, unknown> } & Record<string, unknown>;
            (wrapped.data ?? wrapped).profitOnCollectedEgp = profit;
            return body;
          },
        });
        for (const p of PROFITS) {
          profit = p;
          gate.hold();
          if (p === PROFITS[0]) await login(page, locale);
          else await page.reload();
          const box = await expectSkeleton(page, DASHBOARD_ROWS);
          gate.release();
          // The pill landed, with the figure asked for.
          const pill = page.getByTestId('tile-cashFromSales').getByTestId('stat-badge');
          await expect(pill).toContainText(Math.abs(p).toLocaleString('en-US'));
          await expectSameHeight(page, box);
        }
      });
    }
  }
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`Skeletons at ${viewport.width}px`, () => {
    test.use({ viewport });

    // The dashboard shows the business's own totals, and a full run reaches
    // eight digits (earlier specs sell 9,000,000 at a time): "19,733,358.93
    // EGP" wrapped to two lines at 1440 and 390, and the real first row landed
    // 24–34px taller than the skeleton (CI 3/3, 2026-11-02). A tile's figure is
    // one line since, stepping down in size only as far as it must to fit.
    test(`TC-SKEL-01 the Dashboard shows its skeleton, not "Loading", at ${viewport.width}px`, async ({ page }) => {
      await stopTheClock(page);
      const gate = await gateApi(page);
      gate.hold();
      await login(page);
      const box = await expectSkeleton(page, DASHBOARD_ROWS);
      gate.release();
      await expectSameHeight(page, box);
    });

    for (const [i, screen] of SCREENS.entries()) {
      test(`TC-SKEL-${String(i + 2).padStart(2, '0')} ${screen.name} shows a traced skeleton at ${viewport.width}px`, async ({ page }) => {
        const gate = await gateApi(page, { rewrite: screen.rewrite });
        await login(page);
        await screen.open(page, gate);
        const box = await expectSkeleton(page, screen.rows);
        gate.release();
        await expectSameHeight(page, box);
      });
    }

    test(`TC-SKEL-20 a list already on screen never goes back to skeletons at ${viewport.width}px`, async ({ page }) => {
      const gate = await gateApi(page);
      await login(page);
      gate.hold();
      await go(page, m.nav.products);
      await expectSkeleton(page, CARD_PAGE_SIZE);
      gate.release();
      const main = page.getByRole('main');
      await expect(page.locator('[data-skeleton]')).toHaveCount(0);
      // The list opens oldest first (owner 2026-11-06), so the part made above is
      // not on page one: what must stay is whatever row is on screen now.
      // A product's card carries its name (v2: Products is a card grid).
      const rowName = main.getByTestId('product-card-name').filter({ visible: true }).first();
      await expect(rowName).toBeVisible();
      const firstRow = (await rowName.innerText()).trim();

      // Typing in the search while anything it asks for is held.
      gate.hold();
      await main.getByPlaceholder(m.products.search).pressSequentially(`Skeleton ${stamp}`, { delay: 30 });
      await page.waitForTimeout(800);
      await expect(page.locator('[data-skeleton]')).toHaveCount(0);
      await expect(main.getByText(firstRow, { exact: true }).filter({ visible: true }).first()).toBeVisible();
      gate.release();
      // Let through, the search lands and finds the part.
      await expect(main.getByText(`Skeleton ${stamp} Part`).filter({ visible: true }).first()).toBeVisible();

      // Away and back: the cached list is shown at once while it refreshes.
      await go(page, m.nav.inventory);
      await expect(page.locator('[data-skeleton]')).toHaveCount(0);
      gate.hold();
      await go(page, m.nav.products);
      await expect(main.getByPlaceholder(m.products.search)).toBeVisible();
      await page.waitForTimeout(800);
      await expect(page.locator('[data-skeleton]')).toHaveCount(0);
      gate.release();
    });
  });
}

// The columns holding still when the rows land, and every header title
// fitting its column (TC-SKEL-30/31, Products only), are now checked on every
// table by 99-table-columns.spec.ts.
