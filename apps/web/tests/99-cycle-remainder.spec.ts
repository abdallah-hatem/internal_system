/* eslint-disable @typescript-eslint/no-explicit-any -- API responses are parsed JSON; each assertion names the field it checks */
/**
 * ═══════════════════════════════════════════════════════════════════════
 *  TEST SUITE: a cycle's remainder — settle the main part, keep the slow
 *  tail open (BUSINESS_LOGIC §8, owner 2026-12-01, option A)
 * ═══════════════════════════════════════════════════════════════════════
 *  Cycle A finished most of its selling; its 30 slow units are kept open in
 *  its remainder so the main part can settle now. The parent links to the new
 *  remainder cycle. The main part settles and
 *  leaves each partner's capital share in the remainder, and an expense can be
 *  charged to "<code> · Remainder" from New Entry.
 *
 *  Every screen is reached through the menu and by clicking (CLAUDE.md §2);
 *  the cycle is built through the API the way the business builds one — an
 *  order, a leg, a receipt, a confirmed sale (§4, support/leftovers.ts). The
 *  rules' own tests: apps/api/src/modules/stock-transfers/cycle-remainder*,
 *  and the Vitest beside keep-open-dialog, remainder-panel and the breakdown.
 */
import { test, expect } from '@playwright/test';
import { API } from './support/fixtures';
import { leftoverWorld } from './support/leftovers';
import { login, messages, openCycleByCode, openNav } from './support/ui';

const en = messages('en');

test.describe('Keep the rest open, settle the main part, spend on the remainder', () => {
  test('TC-REM-01: keep the 30 leftovers open → linked cycles → the main part settles leaving the capital in → an expense charged to “<code> · Remainder” shows on its page', async ({ page, request }) => {
    // A: 40 pads at 100, 10 sold at 200, 30 on the shelf; one partner put in 4,000.
    const { headers, a } = await leftoverWorld(request, 'REM Keep');
    const remainderLabel = en.remainder.of.replace('{code}', a.code);

    await login(page);
    await openCycleByCode(page, a.code);
    const main = page.getByRole('main');
    // Before: no child link, the button in the header.
    await expect(main.getByTestId('open-remainder')).toHaveCount(0);

    // ── Keep the rest open ────────────────────────────────────────────
    await main.getByTestId('keep-open').click();
    const d = page.locator('[data-shipment-dialog="keep-open"]');
    await expect(d.getByTestId('move-qty').first()).toHaveValue('30');
    await expect(d.getByTestId('move-carry')).toBeChecked();
    await d.getByTestId('keep-open-reason').fill('Settle the main part now');
    // What stays open before confirming: 30 at 100 = 3,000.00, all his.
    await expect(d.getByTestId('keep-open-capital')).toHaveAttribute('data-capital', '3000.00');
    await expect(d.getByTestId('keep-open-share')).toHaveCount(1);
    await expect(d.getByTestId('keep-open-share')).toHaveAttribute('data-amount', '3000.00');
    await d.getByRole('button', { name: en.remainder.confirm, exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(en.remainder.kept)).toBeVisible();

    // Overview selected, the address unchanged; the pill says it is open.
    await expect(main.getByTestId('tab-overview')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`/cycles/${a.id}/details$`));
    await expect(main.getByTestId('remainder-pill')).toHaveText(en.remainder.pillOpen);
    await expect(main.getByTestId('main-settled-pill')).toHaveCount(0);
    // The main part: the 30 are "kept open in the remainder", not "to another cycle".
    const moved = main.locator('[data-testid="location-card"][data-place="moved"]');
    await expect(moved).toContainText(en.goodsLocation.keptOpen);
    await expect(moved.getByTestId('location-value')).toHaveText('30');
    const row = main.getByTestId('cycle-transfers').getByTestId('transfer-row');
    await expect(row).toHaveAttribute('data-kept-open', 'true');
    await expect(row).toContainText(en.transfers.keptOpenInRemainder);
    await expect(main.getByTestId('keep-open')).toHaveCount(0);

    // ── The linked remainder page; it survives a reload ───────
    const child = main.getByTestId('open-remainder');
    await expect(child).toHaveAttribute('href', /cycles\/[0-9a-f-]{36}\/details$/);
    const childUrl = new URL((await child.getAttribute('href'))!, page.url());
    expect(childUrl.href).not.toBe(page.url());
    await child.click();
    await expect(page).toHaveURL(childUrl.href);
    const shelf = main.locator('[data-testid="remainder-tile"][data-place="shelf"]');
    await expect(shelf.getByTestId('remainder-tile-value')).toHaveText('30');
    await main.getByTestId('tab-money').click();
    await expect(main.getByTestId('remainder-capital')).toHaveAttribute('data-capital', '3000.00');
    const funding = main.getByTestId('remainder-partner-funding');
    await expect(funding).toHaveText(en.remainder.toCome.replace('{cycle}', a.code));
    await page.reload();
    await expect(main.getByTestId('open-parent')).toHaveAttribute('href', `/en/cycles/${a.id}/details`);
    await expect(main.getByTestId('remainder-panel')).toBeVisible();

    // ── Settle the main part: Calculate → Approve → Mark paid ─────────
    await main.getByTestId('open-parent').click();
    await expect(page).toHaveURL(new RegExp(`/cycles/${a.id}/details$`));
    await main.getByRole('button', { name: en.cycles.settlement, exact: true }).click();
    await expect(page).toHaveURL(/view=settlements/, { timeout: 15000 });
    await page.getByRole('button', { name: en.settlementsPage.calculate, exact: true }).click();
    const card = page.locator(`[data-testid="settlement-card"][data-cycle="${a.code}"]`);
    await expect(card).toBeVisible({ timeout: 15000 });
    await card.getByTestId('settlement-how').click();
    // Before it is paid, what paying would leave in the remainder: "If paid today".
    const leftIn = card.locator('[data-testid^="breakdown-remainder-"]');
    await expect(leftIn).toContainText(en.settlementsPage.leftInRemainder.replace('{code}', `${a.code} · R`));
    await expect(leftIn).toContainText(en.settlementsPage.ifPaidToday);
    await card.getByRole('button', { name: en.settlementsPage.approve, exact: true }).click();
    await expect(card.getByRole('button', { name: en.settlementsPage.markPaid })).toBeVisible({ timeout: 15000 });
    await card.getByRole('button', { name: en.settlementsPage.markPaid }).click();
    await expect(page.getByText(en.settlementsPage.paid)).toBeVisible({ timeout: 15000 });
    await expect(leftIn).not.toContainText(en.settlementsPage.ifPaidToday);

    // The capital arrived from the payout, and no cash moved for it.
    const r = (await (await request.get(`${API}/cycles/${a.id}/remainder`, { headers })).json()).data;
    expect(r.funded).toBe(true);
    expect(r.participants.map((p: any) => [p.putInEgp, p.toComeEgp, p.owedEgp])).toEqual([['3000.00', '0.00', '0.00']]);

    // The cycle's page: "Main part settled" · "Remainder open".
    await openCycleByCode(page, a.code);
    await expect(main.getByTestId('main-settled-pill')).toHaveText(en.remainder.pillMainSettled);
    await expect(main.getByTestId('remainder-pill')).toHaveText(en.remainder.pillOpen);

    // ── An expense on the remainder, from New Entry ───────────────────
    const note = `REM-01 ${Date.now()}`;
    await openNav(page, en.nav.ledger);
    await page.getByRole('button', { name: en.ledger.create }).first().click();
    const entry = page.locator('[data-ledger-entry-dialog]');
    await expect(entry).toBeVisible();
    await entry.locator('[data-kind="EXPENSE"]').click();
    await entry.getByRole('radio', { name: en.codes.ledgerCategory.salaries, exact: true }).click();
    await entry.getByTestId('ledger-change').click();
    await entry.locator('#ledger-amount').fill('250');
    await entry.locator('#ledger-note').fill(note);
    await entry.locator('#ledger-cycle').click();
    // The closed main part is not offered; its open remainder is.
    await expect(page.getByRole('option', { name: new RegExp(`^${a.code} · ${en.codes.cycleStatus.CLOSED}$`) })).toHaveCount(0);
    await page.getByRole('option', { name: new RegExp(`^${remainderLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
    await entry.getByRole('button', { name: new RegExp(`^${en.common.save}`) }).click();
    await expect(entry).toHaveCount(0);

    // It shows under Money on the remainder page — the cycle reached through the menu again.
    await openCycleByCode(page, a.code);
    await main.getByTestId('open-remainder').click();
    await main.getByTestId('tab-money').click();
    const expense = main.getByTestId('remainder-expense').filter({ hasText: note });
    await expect(expense).toHaveCount(1, { timeout: 15000 });
    await expect(expense).toContainText(en.codes.ledgerCategory.salaries);
    await expect(expense).toContainText('250.00');

    // And it landed on the remainder alone, from the server's side.
    const ledger: any[] = (await (await request.get(`${API}/ledger?cycleId=${r.id}&type=EXPENSE&limit=50`, { headers })).json()).data;
    expect(ledger.filter((l) => l.reason === note).map((l) => Number(l.amount))).toEqual([250]);
    // Something has happened on it: Undo keep open is no longer offered.
    await expect(main.getByTestId('remainder-undo')).toHaveCount(0);
  });
});
