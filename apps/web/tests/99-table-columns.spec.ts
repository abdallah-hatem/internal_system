import { showAllSales } from './support/ui';
/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: a table's columns hold still, and its words fit them
 * ═══════════════════════════════════════════════════════════════════════
 *  The owner, 2026-10-15: the columns jumped when the data replaced the
 *  skeleton (a table sized to its content took one set of widths from the
 *  skeleton's bars and another from the real names and amounts), and a header
 *  title wrapped onto two lines in Arabic. Every table in the office now goes
 *  through one component (components/ui/data-table.tsx): fixed layout, one
 *  list of widths for the header, the skeleton and the rows, each column sized
 *  for its title in both languages.
 *
 *  For every list screen with a table, reached through the menu with the API
 *  held, in English and in Arabic at 1440px:
 *
 *  - TC-COL-01 every cell edge of the first skeleton row equals the first real
 *    row's — no column moves when the rows land;
 *  - TC-COL-02 every header title is on one line and its text fits inside its
 *    cell's padding — measured from the text, not from scrollWidth, which
 *    does not see a title running into its own padding;
 *  - TC-COL-03 nothing in a real cell runs outside its cell: a long name wraps
 *    or is cut inside it, money and dates fit; and the table fits its card, so
 *    no column is scrolled out of sight at 1440.
 *
 *  The tables that are not lists (an order's lines, an invoice, a statement,
 *  a cycle's goods and shipment, a settlement, the running costs, a lender's
 *  repayments, a plan's instalments, a product's batches) get TC-COL-02 and
 *  TC-COL-03 the same way (TC-COL-04); the invoice and the statement also fit
 *  A4 on paper with every column shown (TC-COL-05). The sales list,
 *  Cycles and Customers also show every column at
 *  1280 (TC-COL-06). The widest rows there are — an 8-digit balance and profit,
 *  a 7-digit loss, a cycle still in setup, a date in August — are found by
 *  search and measured at 1280 and 1440 (TC-COL-07). Every date cell on every
 *  screen is measured against the widest date of any month, so a column sized
 *  on this month's dates fails before the month that does not fit arrives.
 *
 *  The fixtures build every row the way the business does — stock only
 *  through a cycle, a purchase and a verified receipt; a confirmed sale; a
 *  payment — with names long enough that a column that does not wrap or cut
 *  them shows it.
 *
 *  TABLE_SHOTS=1 also saves each list loading and loaded, at 1440, 1024 and
 *  390, in both languages, to .ui-audit/table-columns/ for looking at.
 */
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { aCorePartnerUser, apiCtx, daysAgo, owedOrder, stockedProduct } from './support/fixtures';
import { API } from './support/env';
import { BASE, login, messages, openCustomer, openNav, openView, type Locale } from './support/ui';
import { PAGE_VIEWS } from '../src/lib/page-views';
import { gateApi, go } from './support/gate';
import { recordCost, soldOutCycle, ownRunningCosts } from './support/running-costs';

const stamp = Date.now().toString(36).toUpperCase();
/** Long enough to need two lines in its column, and to be cut after them. */
const LONG = `Heavy-duty front brake disc assembly for long-range touring motorcycles, left side ${stamp}`;
const SHOP = `Al-Mansoura Motorcycle Spare Parts Trading and Distribution Company ${stamp}`;
const SHOTS = process.env.TABLE_SHOTS === '1';
const SHOT_DIR = '../../.ui-audit/table-columns';

let orderNo = '';
let cycleCode = '';
let productId = '';
let settledCode = '';

/**
 * The largest figures the office shows (2026-11-02, found in a full run): an
 * 8-digit balance spilled 13px out of Customers' column and an 8-digit profit
 * 8px out of Cycles', at 1440. "19,847,808.93 EGP" owed and a cycle that lost
 * "-4,692,036.46 EGP" — a sale below a very dear purchase — are as long as a
 * figure gets here; a cycle still in setup carries the widest Actions
 * ("Continue setup" beside Details). Rent paid on 10 August lands a
 * ledger row in August, the widest Arabic month ("10 أغسطس 2026").
 */
const BIG_SHOP = `Biggest Balance Motor Parts ${stamp}`;
const BIG_OWED = 19_847_808.93;
const AUGUST_RENT = 1_234.56;
let bigCycleCode = '';
let lossCycleCode = '';
let setupCycleCode = '';

async function build(request: APIRequestContext) {
  const { headers, mk } = await apiCtx(request);
  const customer = await mk('customers', {
    displayName: SHOP,
    type: 'B2B',
    phone: '+201000000777',
    email: `purchasing.department.mansoura.${stamp.toLowerCase()}@example-trading-company.com`,
  });
  const { product, cycle } = await stockedProduct(request, headers, mk, LONG, 50);
  cycleCode = cycle.code;
  productId = product.id;
  const order = await owedOrder(mk, customer.id, product.id, 123_456);
  orderNo = order.orderNo;
  // Put on the shop's orders, as Record payment does: a contract's plan is what the sale still owes (2026-10-17).
  await mk('payments', { customerId: customer.id, amount: 100_000, currency: 'EGP', method: 'BANK_TRANSFER', reference: `TRANSFER-REF-${stamp}-000123456789`, applyOldestFirst: true });
  await mk('providers', {
    name: `Gulf and Mediterranean International Shipping and Freight Forwarding ${stamp}`,
    contactPerson: 'Mohamed Abdel-Rahman El-Sayed',
    phone: '+971 50 123 4567',
    email: `operations.desk.${stamp.toLowerCase()}@gulf-mediterranean-freight.example.com`,
  });
  // A contract on the order: its plan is what the 23,456 still owed comes to
  // (123,456 less the 100,000 paid above), so it lists on Payments' Contracts.
  await mk(`sales/orders/${order.id}/contract-plan`, {
    instalments: [{ dueOn: daysAgo(-7), amount: 10_000, note: 'First of the agreed weekly instalments' }, { dueOn: daysAgo(-14), amount: 13_456 }],
  });
  // A friend who paid for part of the order, repaid once.
  const lender = await mk('lenders', { name: `Mahmoud Abdel-Aziz El-Shennawy, cousin of the Dubai supplier ${stamp}`, phone: '+971 55 765 4321' });
  const full = await (await request.get(`${API}/cycles/${cycle.id}`, { headers })).json();
  const po = (full.data ?? full).purchaseOrders[0];
  const financing = await mk(`purchases/${po.id}/financings`, { lenderId: lender.id, amount: 300 });
  await mk(`lender-financings/${financing.id}/repayments`, { amountEgp: 120, rateToEgp: 1 });
  // A running cost, so the Partners page shows its table.
  await recordCost(request, headers, { amount: 12_345, category: 'rent' });
  // A sold-out cycle with a partner on it, its settlement worked out, so the
  // settlement's participants show.
  const partner = await aCorePartnerUser(request, headers);
  const sold = await soldOutCycle(request, `Settled ${LONG.slice(0, 40)}`, [[partner.id, 'CORE_PARTNER', 1000]]);
  await mk(`settlements/calculate/${sold.cycle.id}`, {});
  settledCode = sold.cycle.code;

  // The largest figures (see BIG_SHOP). With the loss-making sale (10) the
  // shop owes exactly BIG_OWED.
  const bigShop = await mk('customers', { displayName: BIG_SHOP, type: 'B2B', phone: '+201000000778' });
  const big = await stockedProduct(request, headers, mk, `Biggest ${stamp}`, 5);
  bigCycleCode = big.cycle.code;
  await owedOrder(mk, bigShop.id, big.product.id, Math.round((BIG_OWED - 10) * 100) / 100);
  const loss = await stockedProduct(request, headers, mk, `Loss ${stamp}`, 1, undefined, 4_692_046.46);
  lossCycleCode = loss.cycle.code;
  await owedOrder(mk, bigShop.id, loss.product.id, 10);
  // A running cost paid in August: a ledger row dated 10 August.
  await recordCost(request, headers, { amount: AUGUST_RENT, category: 'rent', occurredOn: '2026-08-10' });
  // Planning: the wizard is not finished, so the row offers Continue setup.
  setupCycleCode = (await mk('cycles', { originType: 'UAE_DIRECT', currency: 'EGP' })).code;
}

// Running costs a test here records are undone after it, so they do not come out of payouts later specs make (§8, 2026-12-22).
ownRunningCosts(test, 'all');

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  await build(request);
});

// ─── Measuring ──────────────────────────────────────────────────────────

/** Header titles that wrap or run past their cell's padding, in every visible table. */
function headerProblems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const table of document.querySelectorAll('main table, [role="dialog"] table')) {
      if (!(table as HTMLElement).offsetParent) continue;
      for (const th of table.querySelectorAll(':scope > thead th')) {
        const el = th as HTMLElement;
        if (!el.offsetParent || !el.textContent?.trim()) continue;
        // A title only a screen reader hears (an actions column's `sr-only`
        // "Actions") is never drawn, so it cannot wrap or overflow on screen;
        // measured, its text came out wider than the 1px box that holds it.
        const hidden = [...el.querySelectorAll('.sr-only')].map((n) => n.textContent ?? '').join('').trim();
        if (hidden && hidden === el.textContent.trim()) continue;
        const cs = getComputedStyle(el);
        const content = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect().width;
        const lines = Math.round((el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight));
        if (lines !== 1) out.push(`"${el.textContent}" wraps to ${lines} lines`);
        if (text > content + 0.5) out.push(`"${el.textContent}" is ${Math.ceil(text)}px in a ${content}px cell`);
      }
    }
    return out;
  });
}

/**
 * A table wider than its card at this width: it scrolls sideways, so the
 * columns at its far end are out of sight. At 1440 nothing may.
 */
function scrollProblems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const table of document.querySelectorAll('main table, [role="dialog"] table')) {
      if (!(table as HTMLElement).offsetParent) continue;
      let box = table.parentElement;
      while (box && getComputedStyle(box).overflowX === 'visible') box = box.parentElement;
      if (box && box.scrollWidth > box.clientWidth + 1) {
        const first = table.querySelector('thead th')?.textContent ?? '';
        out.push(`the table starting "${first}" is ${box.scrollWidth}px in a ${box.clientWidth}px card`);
      }
    }
    return out;
  });
}

/**
 * Anything in a real row drawn outside its cell's padding. Text and boxes
 * inside something that clips (a cut label, a two-line name) are skipped —
 * the clipping box itself is measured.
 */
async function cellProblems(page: Page) {
  // Measured once nothing is moving: an expanded row's chevron turns with a CSS
  // transition, and mid-turn its box is a couple of pixels wider than the cell
  // ("" spills 2px, 2026-10-20), which no reader ever sees at rest.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  return page.evaluate(() => {
    const out: string[] = [];
    const clips = (el: Element) => {
      const o = getComputedStyle(el);
      return o.overflowX !== 'visible' || o.overflowY !== 'visible';
    };
    for (const table of document.querySelectorAll('main table, [role="dialog"] table')) {
      if (!(table as HTMLElement).offsetParent) continue;
      const rows = [...table.querySelectorAll(':scope > tbody > tr')].filter((r) => !r.closest('[data-skeleton]')).slice(0, 10);
      for (const tr of rows) {
        for (const td of tr.querySelectorAll(':scope > td')) {
          const cell = td as HTMLTableCellElement;
          if (!cell.offsetParent || cell.colSpan > 1) continue;
          const r = cell.getBoundingClientRect();
          const cs = getComputedStyle(cell);
          const left = r.left + parseFloat(cs.paddingLeft) - 1;
          const right = r.right - parseFloat(cs.paddingRight) + 1;
          const walk = (node: Node, clipped: boolean) => {
            for (const child of node.childNodes) {
              let box: DOMRect | null = null;
              if (child.nodeType === Node.TEXT_NODE) {
                if (clipped || !child.textContent?.trim()) continue;
                const range = document.createRange();
                range.selectNodeContents(child);
                box = range.getBoundingClientRect();
              } else if (child instanceof HTMLElement || child instanceof SVGElement) {
                const b = child.getBoundingClientRect();
                if (!clipped && b.width > 0) box = b;
              }
              if (box && box.width > 0 && (box.left < left || box.right > right)) {
                out.push(`"${(cell.textContent ?? '').trim().slice(0, 40)}" spills ${Math.round(Math.max(left - box.left, box.right - right))}px out of its cell`);
                return;
              }
              if (child instanceof Element) walk(child, clipped || clips(child));
            }
          };
          walk(cell, clips(cell));
        }
      }
    }
    return [...new Set(out)];
  });
}

/**
 * A date cell whose column could not hold the widest date of its kind. The
 * rows on screen carry whatever month today's data has, so a column sized on
 * November's dates spilled in August: "10 أغسطس 2026" is 90px in Plex Arabic
 * at text-xs, wider than the 88 a 7.5rem column held (2026-11-02). Every cell
 * that shows a date is measured against the widest date its column can be
 * asked to show — every month, every day, and every hour where it carries a
 * time — in the cell's own font, so the check holds whatever month it runs in.
 */
function dateProblems(page: Page) {
  return page.evaluate(() => {
    const ar = document.documentElement.lang === 'ar';
    // As lib/dates.ts formatDate writes them.
    const fmt = (d: Date, time: boolean) => {
      if (ar) {
        return new Intl.DateTimeFormat('ar-EG', {
          numberingSystem: 'latn', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
          ...(time ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
        }).format(d);
      }
      const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
      return time ? `${date}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' })}` : date;
    };
    const months = Array.from({ length: 12 }, (_, m) => fmt(new Date(Date.UTC(2026, m, 15)), false).replace(/[\d,\s]+/g, ' ').trim());
    // The whole text is a date (and maybe a time), not a sentence that holds one.
    const isDate = (s: string) => {
      const month = months.find((m) => s.includes(m));
      return !!month && /\b20\d\d\b/.test(s) && /^[\d\s,،:]*(AM|PM|ص|م)?$/.test(s.replace(month, '').trim());
    };
    // Measured inside the date's own element, so it inherits every font
    // property the date is drawn with (`font` alone comes back empty once
    // tabular-nums or a feature setting is in play, and the probe then measured
    // at the page's 16px).
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;top:0';
    const widest = new Map<string, [number, string]>();
    const widestFor = (el: Element, time: boolean): [number, string] => {
      const cs = getComputedStyle(el);
      const key = [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.fontVariantNumeric, cs.fontFeatureSettings, cs.letterSpacing, time].join('|');
      const known = widest.get(key);
      if (known) return known;
      el.appendChild(probe);
      let best: [number, string] = [0, ''];
      for (let m = 0; m < 12; m++) {
        for (let day = 1; day <= 28; day++) {
          for (const hour of time ? [0, 1, 10, 11, 12, 13, 22, 23] : [12]) {
            const s = fmt(new Date(Date.UTC(2026, m, day, hour, time ? 58 : 0)), time);
            probe.textContent = s;
            const w = probe.getBoundingClientRect().width;
            if (w > best[0]) best = [w, s];
          }
        }
      }
      probe.remove();
      widest.set(key, best);
      return best;
    };
    const out: string[] = [];
    for (const table of document.querySelectorAll('main table, [role="dialog"] table')) {
      if (!(table as HTMLElement).offsetParent) continue;
      const rows = [...table.querySelectorAll(':scope > tbody > tr')].filter((r) => !r.closest('[data-skeleton]')).slice(0, 10);
      // A table sized by its content, no cell wrapping (a batch's movements,
      // inside its row): its date column grows with the date, so a short
      // «1 يناير» is no sign that «10 أغسطس» would not fit. It failed in January
      // (CI run 53176246172). A column of a set width is still judged.
      const cells = rows.flatMap((r) => [...r.querySelectorAll(':scope > td')]);
      if (getComputedStyle(table).tableLayout === 'auto' && cells.length > 0 && cells.every((c) => getComputedStyle(c).whiteSpace === 'nowrap')) continue;
      for (const tr of rows) {
        for (const td of tr.querySelectorAll(':scope > td')) {
          const cell = td as HTMLTableCellElement;
          if (!cell.offsetParent || cell.colSpan > 1) continue;
          const cs = getComputedStyle(cell);
          const room = cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          const texts: Node[] = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node);
          for (const node of texts) {
            const text = node.textContent?.trim() ?? '';
            if (!isDate(text) || !node.parentElement) continue;
            const [w, s] = widestFor(node.parentElement, /\d:\d\d/.test(text));
            if (w > room + 0.5) out.push(`"${text}" could be "${s}", ${Math.ceil(w)}px in a ${Math.floor(room)}px column`);
          }
        }
      }
    }
    return [...new Set(out)];
  });
}

/** Left and right of every cell in the first row matching `selector`, in the n-th visible table of main. */
function edgesOf(page: Page, tableIndex: number, selector: string) {
  return page.evaluate(
    ({ tableIndex, selector }) => {
      const tables = [...document.querySelectorAll('main table, [role="dialog"] table')].filter((t) => (t as HTMLElement).offsetParent);
      const row = tables[tableIndex]?.querySelector(selector);
      return row ? [...row.querySelectorAll(':scope > td')].map((td) => {
        const b = td.getBoundingClientRect();
        return [Math.round(b.left), Math.round(b.right)];
      }) : null;
    },
    { tableIndex, selector },
  );
}

/** Which visible table in main holds the skeleton rows. */
function skeletonTableIndex(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('main table, [role="dialog"] table')]
      .filter((t) => (t as HTMLElement).offsetParent)
      .findIndex((t) => t.querySelector('tr[data-testid="skeleton-row"]')),
  );
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
};

// ─── The lists ──────────────────────────────────────────────────────────

type NavKey = keyof ReturnType<typeof messages>['nav'];
// Products left this list on v2: it is a card grid (owner, 2026-12-17, "Motorsport
// Telemetry cards 9/page"), with no table to hold columns; its cards' skeleton is
// 99-skeletons' TC-SKEL-02.
const cardIds: Partial<Record<NavKey, string>> = {
  sales: 'sale-row', customers: 'customer-card', cycles: 'cycle-card',
  purchases: 'purchase-card', shipments: 'shipment-card',
  // Sentences by day since 2026-12-22, not a table.
  auditLogs: 'audit-row',
  // The day book since 2026-12-22 (Payments B): rows under their days, not a table.
  payments: 'payment-row',
  // Cards since 2026-12-24.
  suppliers: 'supplier-card', providers: 'provider-card', lenders: 'lender-card',
};
/** Rows drawn while loading: a grid of cards holds 9 unless said, a list of rows its page of 10. */
const cardSkeletons: Partial<Record<NavKey, number>> = { auditLogs: 10, payments: 10, suppliers: 12, providers: 12, lenders: 3 };

async function cardLayout(page: Page, id: string) {
  const cards = page.getByRole('main').getByTestId(id).filter({ visible: true });
  await expect(cards.first()).toBeVisible();
  return cards.evaluateAll((nodes) => nodes.map((node) => {
    const bounds = node.getBoundingClientRect();
    const overflow = [node, ...node.querySelectorAll('div, span, p, bdi, button, a')]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible')
      .map((el) => el.textContent?.slice(0, 45));
    return { x: Math.round(bounds.left), width: Math.round(bounds.width), overflow,
      inView: bounds.left >= -1 && bounds.right <= window.innerWidth + 1 };
  }));
}

async function checkCards(page: Page, id: string) {
  await expect(page.getByRole('main').getByTestId('skeleton-row')).toHaveCount(0);
  const layout = await cardLayout(page, id);
  for (const card of layout) {
    expect(card.inView).toBe(true);
    expect(card.overflow).toEqual([]);
    expect(Math.abs(card.width - layout[0].width)).toBeLessThanOrEqual(1);
  }
  return layout;
}

const LISTS: { name: string; nav: NavKey; columns: number }[] = [
  // On the shelf, At shops and All since samples (2026-10-18), with the expander and the product.
  // Seven since the always-zero Reserved column went (2026-10-19).
  { name: 'Inventory', nav: 'inventory', columns: 7 },
  { name: 'Sales', nav: 'sales', columns: 8 },
  { name: 'Customers', nav: 'customers', columns: 6 },
  // + By, who recorded the row (owner 2026-10-22).
  { name: 'Ledger', nav: 'ledger', columns: 4 },
  { name: 'Payments', nav: 'payments', columns: 8 },
  { name: 'Purchases', nav: 'purchases', columns: 8 },
  { name: 'Shipments', nav: 'shipments', columns: 9 },
  { name: 'Suppliers', nav: 'suppliers', columns: 5 },
  { name: 'Providers', nav: 'providers', columns: 5 },
  // Seven since ROI moved under Profit to fit 1280 (2026-11-04).
  { name: 'Cycles', nav: 'cycles', columns: 7 },
  { name: 'Lenders', nav: 'lenders', columns: 4 },
  { name: 'Audit logs', nav: 'auditLogs', columns: 6 },
];

// Arabic is drawn in IBM Plex Sans Arabic on every OS since 2026-11-02 (before,
// next/font's Arial fallback drew it wherever Arial was installed, and the
// columns were sized against Arial: Linux CI, with Plex Arabic, failed
// TC-COL-01.07, 01.11 and 04.04 in Arabic). The `ar` checks hold whatever the OS.
for (const locale of ['en', 'ar'] as const) {
  test.describe(`Table columns (${locale}, 1440px)`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    for (const [i, list] of LISTS.entries()) {
      // Numbered as before Products left the list (it was TC-COL-01.01), so each id still names its screen.
      const id = String(i + 2).padStart(2, '0');
      test(`TC-COL-01.${id} ${list.name}: no column moves when the rows land, and every title and cell fits (${locale})`, async ({ page }) => {
        const m = messages(locale);
        const gate = await gateApi(page);
        await login(page, locale);
        gate.hold();
        // Purchases, shipments, providers and the audit log are tabs since
        // 2026-10-18: their page from the menu, then the tab.
        const view = Object.values(PAGE_VIEWS).flatMap((v) => v.slice(1) as readonly { slug: string; navKey: string }[]).find((v) => v.navKey === list.nav);
        if (list.nav === 'suppliers') await openView(page, 'suppliers', locale);
        else if (list.nav === 'lenders' || list.nav === 'payments') await page.goto(`${BASE}/${locale}/${list.nav}`);
        else if (view) await openView(page, view.slug, locale);
        else await openNav(page, m.nav[list.nav] as string);
        const cardId = cardIds[list.nav];
        if (cardId) {
          const loading = await cardLayout(page, 'skeleton-row');
          expect(loading).toHaveLength(cardSkeletons[list.nav] ?? 9);
          await shot(page, `${list.nav}-${locale}-1440-loading`);
          gate.release();
          const loaded = await checkCards(page, cardId);
          for (const [index, card] of loaded.entries()) {
            // A list that is not paged (lenders) may hold more than was traced: the rows repeat.
            const traced = loading[index % loading.length];
            expect(card.x).toBe(traced.x);
            expect(card.width).toBe(traced.width);
          }
          await shot(page, `${list.nav}-${locale}-1440-loaded`);
          return;
        }
        await expect(page.locator('main table tr[data-testid="skeleton-row"]').filter({ visible: true }).first()).toBeVisible();
        const index = await skeletonTableIndex(page);
        expect(index).toBeGreaterThanOrEqual(0);
        const before = await edgesOf(page, index, 'tr[data-testid="skeleton-row"]');
        expect(before?.length, 'skeleton cells, one per column').toBe(list.columns);
        const ths = await page.evaluate((i) => [...document.querySelectorAll('main table, [role="dialog"] table')].filter((t) => (t as HTMLElement).offsetParent)[i].querySelectorAll('thead th').length, index);
        expect(ths, 'header cells').toBe(list.columns);
        // Titles are the real ones while loading: they must fit already.
        expect(await headerProblems(page), 'TC-COL-02 while loading').toEqual([]);
        await shot(page, `${list.nav}-${locale}-1440-loading`);

        gate.release();
        await expect(page.locator('main tr[data-testid="skeleton-row"]')).toHaveCount(0);
        await expect
          .poll(() => edgesOf(page, index, ':scope > tbody > tr:not([data-skeleton] tr)'), { message: 'TC-COL-01: the first real row lands in the skeleton\'s columns' })
          .toEqual(before);
        expect(await headerProblems(page), 'TC-COL-02').toEqual([]);
        expect(await cellProblems(page), 'TC-COL-03').toEqual([]);
        expect(await dateProblems(page), 'TC-COL-03: every month\'s date fits').toEqual([]);
        expect(await scrollProblems(page), 'TC-COL-03: the whole table in sight at 1440').toEqual([]);
        await shot(page, `${list.nav}-${locale}-1440-loaded`);
      });
    }
  });
}

// ─── At 1280 ────────────────────────────────────────────────────────────

/**
 * A laptop at 1280: the lists that ran out of room there (2026-11-02, seen in
 * the visual baselines) — the sales list was 1096px in a 974px card, so in
 * Arabic its Date column was cut off at the left edge (in English, at the
 * right). Every column in sight, every title and cell inside it: TC-COL-06.
 */
const AT_1280: { name: string; nav: NavKey }[] = [
  { name: 'Sales', nav: 'sales' },
  // 1060px of columns in a 954px card cut its Actions off (2026-11-02).
  { name: 'Cycles', nav: 'cycles' },
  { name: 'Customers', nav: 'customers' },
];

for (const locale of ['en', 'ar'] as const) {
  test.describe(`Table columns (${locale}, 1280px)`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });
    for (const [i, list] of AT_1280.entries()) {
      test(`TC-COL-06.${String(i + 1).padStart(2, '0')} ${list.name}: every column in sight at 1280 (${locale})`, async ({ page }) => {
        await login(page, locale);
        await openNav(page, messages(locale).nav[list.nav] as string);
        const cardId = cardIds[list.nav];
        if (cardId) {
          await checkCards(page, cardId);
          await shot(page, `${list.nav}-${locale}-1280-loaded`);
          return;
        }
        await expect(page.locator('main table tbody tr:not([data-testid="skeleton-row"])').filter({ visible: true }).first()).toBeVisible();
        await expect(page.locator('main tr[data-testid="skeleton-row"]').filter({ visible: true })).toHaveCount(0);
        expect(await scrollProblems(page), 'TC-COL-06: the whole table in sight at 1280').toEqual([]);
        expect(await headerProblems(page), 'TC-COL-02').toEqual([]);
        expect(await cellProblems(page), 'TC-COL-03').toEqual([]);
        expect(await dateProblems(page), 'TC-COL-03: every month\'s date fits').toEqual([]);
        await shot(page, `${list.nav}-${locale}-1280-loaded`);
      });
    }
  });
}

// ─── The largest figures ────────────────────────────────────────────────

/**
 * The rows that are as wide as a row gets (see BIG_SHOP), found by search the
 * way a person would, at 1280 and 1440: every cell inside its column and the
 * whole table inside its card — TC-COL-07. On Linux and Windows a classic
 * scrollbar takes width, so CI's run is the one with no room to spare.
 */
type Messages = ReturnType<typeof messages>;
const BIGGEST: { name: string; nav: NavKey; placeholder: (m: Messages) => string; find: () => string; shows: (locale: Locale) => (string | RegExp)[]; widths?: number[] }[] = [
  { name: 'Customers: an 8-digit balance', nav: 'customers', placeholder: (m) => m.customers.search, find: () => BIG_SHOP, shows: () => [BIG_SHOP, /19,847,808\.93/] },
  { name: 'Cycles: an 8-digit profit', nav: 'cycles', placeholder: (m) => m.cycles.search, find: () => bigCycleCode, shows: () => [bigCycleCode, /\d\d,\d{3},\d{3}\.\d\d/] },
  // Its own loss, and nothing of the rents: a cost with no cycle is no cycle's (§8, 2026-12-22).
  { name: 'Cycles: a 7-digit loss', nav: 'cycles', placeholder: (m) => m.cycles.search, find: () => lossCycleCode, shows: () => [lossCycleCode, /-4,\d{3},\d{3}\.\d\d/] },
  { name: 'Cycles: a cycle still in setup', nav: 'cycles', placeholder: (m) => m.cycles.search, find: () => setupCycleCode, shows: (l) => [setupCycleCode, messages(l).cycles.continueSetup] },
  // The search by amount also finds other rows holding those digits; the August one is measured with them.
  { name: 'Ledger: rent paid in August', nav: 'ledger', placeholder: (m) => m.ledger.search, find: () => String(AUGUST_RENT), shows: (l) => [/1,234\.56/, l === 'ar' ? 'أغسطس' : 'Aug'], widths: [1440] },
];

for (const locale of ['en', 'ar'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`The largest figures (${locale}, ${width}px)`, () => {
      test.use({ viewport: { width, height: 900 } });
      for (const [i, row] of BIGGEST.entries()) {
        if (row.widths && !row.widths.includes(width)) continue;
        test(`TC-COL-07.${String(i + 1).padStart(2, '0')} ${row.name}: inside its column, the table in sight (${locale}, ${width})`, async ({ page }) => {
          const m = messages(locale);
          await login(page, locale);
          await openNav(page, m.nav[row.nav] as string);
          await page.getByPlaceholder(row.placeholder(m)).fill(row.find());
          const cardId = cardIds[row.nav];
          const rows = cardId ? page.getByTestId(cardId) : page.locator('main table tbody tr:not([data-testid="skeleton-row"])').filter({ visible: true });
          let match = rows;
          for (const text of row.shows(locale)) match = match.filter({ hasText: text });
          await expect(match).toHaveCount(1);
          if (cardId) await checkCards(page, cardId);
          await expect(page.locator('main tr[data-testid="skeleton-row"]').filter({ visible: true })).toHaveCount(0);
          expect(await headerProblems(page), 'TC-COL-02').toEqual([]);
          expect(await cellProblems(page), 'TC-COL-03').toEqual([]);
          expect(await dateProblems(page), 'TC-COL-03: every month\'s date fits').toEqual([]);
          expect(await scrollProblems(page), `TC-COL-07: the whole table in sight at ${width}`).toEqual([]);
          await shot(page, `biggest-${i + 1}-${locale}-${width}`);
          if (SHOTS) await (cardId ? rows : page.locator('main table')).filter({ visible: true }).first().locator('xpath=..').screenshot({ path: `${SHOT_DIR}/biggest-${i + 1}-${locale}-${width}-table.png` });
        });
      }
    });
  }
}

// ─── The tables that are not lists ──────────────────────────────────────

const DETAILS: {
  name: string;
  open: (page: Page, locale: Locale) => Promise<void>;
  /**
   * The table sizes its columns to what they hold (table-layout auto, no cell
   * wraps), so a longer date widens its column instead of spilling: the
   * every-month check, which is for fixed columns, becomes a check that the
   * table is still built that way.
   */
  contentSized?: true;
  /** Cards rather than a table: the test id of one. */
  cards?: string;
}[] = [
  {
    name: "an order's lines",
    open: async (page, locale) => {
      const m = messages(locale);
      await openNav(page, m.nav.sales);
      await showAllSales(page, locale);
      await page.getByPlaceholder(m.sales.search).fill(orderNo);
      await page.locator(`[data-testid="sale-row"][data-order-no="${orderNo}"]`).press('Enter');
      await expect(page.getByRole('heading', { name: orderNo })).toBeVisible();
    },
  },
  {
    name: 'the invoice',
    open: async (page, locale) => {
      const m = messages(locale);
      await openNav(page, m.nav.sales);
      await showAllSales(page, locale);
      await page.getByPlaceholder(m.sales.search).fill(orderNo);
      await page.locator(`[data-testid="sale-row"][data-order-no="${orderNo}"]`).press('Enter');
      await page.getByTestId('order-invoice').click();
      await expect(page.getByTestId('invoice-line').first()).toBeVisible();
    },
  },
  {
    name: "a shop's statement",
    // A story on screen (owner 2026-12-27); its table is the paper's, TC-COL-05.
    cards: 'statement-row',
    open: async (page, locale) => {
      await openCustomer(page, SHOP, locale);
      await page.getByTestId('customer-tab-statement').click();
      await expect(page.getByTestId('statement-row').first()).toBeVisible();
    },
  },
  {
    name: "a purchase order's lines",
    open: async (page, locale) => {
      const m = messages(locale);
      await openView(page, 'purchases', locale);
      await page.getByPlaceholder(m.purchases.search).fill(cycleCode);
      await page.getByRole('main').getByTestId('purchase-card').filter({ hasText: cycleCode }).first().click();
      await expect(page.getByRole('dialog').locator('table')).toBeVisible();
    },
  },
  {
    name: "a product's batches",
    open: async (page, locale) => {
      const m = messages(locale);
      await openNav(page, m.nav.inventory);
      await page.getByPlaceholder(m.inventory.search).fill(stamp);
      // Only once the search has landed: before it, the first row is another product's.
      await expect(page.getByRole('main').getByTestId('inventory-row').locator(`visible=true`).first()).toHaveAttribute('data-product', new RegExp(stamp));
      await page.getByTestId('inventory-row').first().locator('td').first().click();
      await expect(page.locator('main table table')).toBeVisible();
    },
  },
  {
    name: "a cycle's goods and shipment",
    open: async (page, locale) => {
      const m = messages(locale);
      await openNav(page, m.nav.cycles);
      await page.getByPlaceholder(m.cycles.search).fill(cycleCode);
      await page.getByTestId('cycle-card').filter({ hasText: cycleCode }).getByTestId('cycle-details').click();
      await expect(page.getByTestId('location-products')).toBeVisible();
      await page.locator('#cycle-tab-shipment').click();
      // A finished leg starts folded (2026-10-18): open each, as a person would to see its lines.
      await expect(page.getByTestId('leg-toggle').first()).toBeVisible();
      for (const toggle of await page.locator('[data-testid="leg-toggle"][aria-expanded="false"]').all()) await toggle.click();
      await expect(page.getByTestId('shipment-line').filter({ visible: true }).first()).toBeVisible();
    },
  },
  {
    name: "a settlement's participants",
    cards: 'payout-card',
    open: async (page, locale) => {
      await openView(page, 'settlements', locale);
      await page.locator(`[data-testid="settlement-choice"][data-cycle="${settledCode}"]`).first().click();
      const card = page.locator(`[data-testid="settlement-card"][data-cycle="${settledCode}"]`);
      await expect(card.getByTestId('payout-card').first()).toBeVisible();
    },
  },
  {
    name: 'the running costs',
    open: async (page, locale) => {
      await openNav(page, messages(locale).nav.partners);
      await expect(page.getByTestId('running-costs-partners')).toBeVisible();
    },
  },
  {
    // Rows on the payment they repaid since 2026-12-24, not a table.
    name: "a lender's repayments",
    cards: 'financing-card',
    open: async (page, locale) => {
      const m = messages(locale);
      await page.goto(`${BASE}/${locale}/lenders`);
      await page.getByPlaceholder(m.lenders.search).fill(stamp);
      await page.getByTestId('lender-card').first().getByRole('link').first().click();
      await expect(page.getByTestId('repayment-row').first()).toBeVisible();
    },
  },
  {
    // A 7-figure contract, "4,000,000.00 EGP" (67-assistant-read-tools leaves
    // one, overdue, so it lists first late in a full run), spilled 12px out of
    // Total and Paid at 8.5rem (2026-11-02). Cards since 2026-12-22: nothing may spill out of one.
    name: 'the contracts',
    cards: 'contract-card',
    open: async (page, locale) => {
      // Contracts are the second tab of Payments (2026-10-16; Instalment plans until 2026-10-17).
      await page.goto(`/${locale}/payments`);
      await page.getByTestId('tab-contracts').click();
      await expect(page.getByTestId('contract-card').filter({ hasText: orderNo }).first()).toBeVisible();
    },
  },
  {
    // v2 (owner 2026-12-17, DESIGN.md "A Batch's Movements"): the product's
    // batches are cards, and the table is what opens inside one — the ledger of
    // its movements, every cell on one line. It scrolls sideways in its own
    // frame on a narrow screen; at 1440 every column is in sight.
    name: "a product's page: a batch's movements",
    open: async (page, locale) => {
      await page.goto(`${BASE}/${locale}/products/${productId}`);
      await page.getByTestId('batch-toggle').first().click();
      await expect(page.getByTestId('batch-movement').first()).toBeVisible();
    },
    contentSized: true,
  },
];

for (const locale of ['en', 'ar'] as const) {
  test.describe(`Detail tables (${locale}, 1440px)`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    for (const [i, detail] of DETAILS.entries()) {
      test(`TC-COL-04.${String(i + 1).padStart(2, '0')} ${detail.name}: every title on one line and every cell inside its column (${locale})`, async ({ page }) => {
        await login(page, locale);
        await detail.open(page, locale);
        if (detail.cards) {
          await checkCards(page, detail.cards);
          await shot(page, `detail-${i + 1}-${locale}-1440`);
          return;
        }
        expect(await headerProblems(page), 'TC-COL-02').toEqual([]);
        expect(await cellProblems(page), 'TC-COL-03').toEqual([]);
        if (detail.contentSized) {
          const built = await page.locator('main table').filter({ visible: true }).evaluateAll((tables) =>
            tables.map((t) => ({
              layout: getComputedStyle(t).tableLayout,
              wraps: [...t.querySelectorAll(':scope > tbody > tr > td')].filter((td) => getComputedStyle(td).whiteSpace !== 'nowrap').length,
            })),
          );
          expect(built, 'TC-COL-03: a content-sized table, no cell wrapping').toEqual(built.map(() => ({ layout: 'auto', wraps: 0 })));
        } else {
          expect(await dateProblems(page), 'TC-COL-03: every month\'s date fits').toEqual([]);
        }
        expect(await scrollProblems(page), 'TC-COL-03: the whole table in sight at 1440').toEqual([]);
        await shot(page, `detail-${i + 1}-${locale}-1440`);
      });
    }
  });
}

// ─── On paper ───────────────────────────────────────────────────────────

/**
 * The invoice and the statement print on A4 (globals.css: 12mm margins, so
 * 186mm — 703px — across). A fixed-width table wider than that would be cut
 * at the paper's edge, so on paper every column must be shown and the table
 * must fit: TC-COL-05.
 */
const PAPER = [
  {
    name: 'the invoice',
    table: 'invoice-lines',
    open: (page: Page, locale: Locale) => DETAILS[1].open(page, locale),
  },
  {
    name: "a shop's statement",
    table: 'statement-table',
    open: (page: Page, locale: Locale) => DETAILS[2].open(page, locale),
  },
];

for (const locale of ['en', 'ar'] as const) {
  for (const doc of PAPER) {
    test(`TC-COL-05 ${doc.name} fits A4 with every column, on paper (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await login(page, locale);
      await doc.open(page, locale);
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 703, height: 1000 });
      const fit = await page.getByTestId(doc.table).evaluate((t) => {
        let box = t.parentElement!;
        while (getComputedStyle(box).overflowX === 'visible' && box.parentElement) box = box.parentElement;
        const off = [...t.querySelectorAll('thead th')].filter((th) => getComputedStyle(th).display === 'none');
        return {
          // A screen-only column is meant to stay off paper; every other one prints.
          hidden: off.filter((th) => !th.className.includes('print:hidden')).length,
          screenOnly: off.map((th) => th.textContent?.trim()),
          width: Math.round(t.getBoundingClientRect().width),
          room: box.clientWidth,
          scroll: box.scrollWidth,
        };
      });
      expect(fit.hidden, 'every column printed').toBe(0);
      if (doc.table === 'statement-table') {
        // The shop may get the paper: it has no Profit column to hide.
        expect(fit.screenOnly).toEqual([]);
        await expect(page.getByTestId(doc.table)).not.toContainText(messages(locale).customers.statement.profit);
      }
      expect(fit.scroll, `table ${fit.width}px on ${fit.room}px of paper`).toBeLessThanOrEqual(fit.room + 1);
      expect(await cellProblems(page), 'TC-COL-03 on paper').toEqual([]);
      await shot(page, `print-${doc.table}-${locale}`);
    });
  }
}

// ─── Screenshots at the other widths, for looking at ────────────────────

if (SHOTS) {
  for (const width of [1024, 390]) {
    for (const locale of ['en', 'ar'] as const) {
      test(`TC-COL-90 screenshots at ${width}px (${locale})`, async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize({ width, height: 900 });
        // next dev's badge sits over the phone bar's corner (spec 54).
        await page.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = 'nextjs-portal { display: none !important }';
            document.head.appendChild(style);
          });
        });
        const m = messages(locale);
        const gate = await gateApi(page);
        await login(page, locale);
        for (const list of LISTS) {
          // A fresh load, so no list arrives from another screen's cache.
          await page.goto(`${page.url().replace(/\/[^/]+$/, '')}/dashboard`);
          await expect(page.getByTestId('skeleton')).toHaveCount(0, { timeout: 15000 });
          gate.hold();
          await go(page, m.nav[list.nav] as string, locale);
          await expect(page.getByTestId('skeleton').filter({ visible: true }).first()).toBeVisible();
          await page.waitForTimeout(300);
          await shot(page, `${list.nav}-${locale}-${width}-loading`);
          gate.release();
          await expect(page.getByTestId('skeleton')).toHaveCount(0);
          await shot(page, `${list.nav}-${locale}-${width}-loaded`);
        }
        if (width === 1024) {
          expect(await headerProblems(page), 'TC-COL-02 at 1024').toEqual([]);
        }
      });
    }
  }
}
