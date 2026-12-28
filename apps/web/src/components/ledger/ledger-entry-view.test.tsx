import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ar from '@/i18n/locales/ar.json';
import { movesNoCash, NO_CASH } from './entry-touches';
import en from '@/i18n/locales/en.json';
import { entryTouches } from './entry-touches';
import { LedgerEntryView, type ViewedEntry } from './ledger-entry-view';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

/** One entry's window (owner 2026-12-27, "With what it changed"): it says only what the entry itself proves. */

const RENT: ViewedEntry = {
  id: '11111111-2222-4333-8444-555555555555',
  type: 'EXPENSE',
  category: 'rent',
  direction: 'OUTFLOW',
  amount: '12500.00',
  currency: 'EGP',
  occurredOn: '2026-09-30T00:00:00.000Z',
  createdAt: '2026-10-04T10:00:00Z',
  reason: 'Warehouse rent',
};
const CYCLE = { id: 'c1', code: 'CYC-2026-0002' };

function show(entry: Partial<ViewedEntry> = {}, props: Partial<Parameters<typeof LedgerEntryView>[0]> = {}, locale: 'en' | 'ar' = 'en') {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <LedgerEntryView entry={{ ...RENT, ...entry }} typeLabel="Expense" categoryLabel="Rent" addedBy="Shady" onClose={() => {}} {...props} />
    </NextIntlClientProvider>,
  );
  return screen.getByTestId('ledger-entry-view');
}
const text = (view: HTMLElement, id: string) => within(view).getByTestId(id).textContent;
const touches = (view: HTMLElement) => text(view, 'ledger-view-touches');

afterEach(cleanup);

describe('one ledger entry', () => {
  it('a running cost: money out, the month it falls in, shared by the core partners', () => {
    const view = show();
    expect(text(view, 'ledger-view-amount')).toBe('-12,500.00 EGP');
    expect(text(view, 'ledger-view-direction')).toBe(en.ledger.moneyOut);
    expect(text(view, 'ledger-view-is')).toContain('Expense, running cost');
    expect(touches(view)).toContain('Net profit, September 2026');
    expect(touches(view)).toContain(en.ledger.touch.runningCost);
    expect(view.textContent).toContain('added by Shady');
  });

  it('charged to a cycle: that cycle’s profit, linked, and not the partners’ running cost', () => {
    const view = show({ cycle: CYCLE });
    expect(touches(view)).toContain('Profit of cycle CYC-2026-0002');
    expect(within(view).getByRole('link').getAttribute('href')).toBe('/cycles/c1/details');
    expect(touches(view)).not.toContain(en.ledger.touch.runningCost);
    expect(text(view, 'ledger-view-is')).not.toContain('running cost');
  });

  it('an undo reads as one: it raises profit back and is not a second running cost', () => {
    const view = show({ direction: 'INFLOW', reversalOfId: 'x', reason: 'Typed twice' });
    expect(text(view, 'ledger-view-amount')).toBe('+12,500.00 EGP');
    expect(text(view, 'ledger-view-is')).toContain(en.ledger.viewUndo);
    expect(touches(view)).toContain(en.ledger.touch.raises);
    expect(touches(view)).toContain(en.ledger.touch.undo);
    expect(touches(view)).not.toContain(en.ledger.touch.runningCost);
  });

  it('a move between cycles is not money in, and not profit', () => {
    const view = show({ type: 'STOCK_TRANSFER', category: 'cycle_transfer', direction: 'INFLOW', cycle: CYCLE, relatedType: 'STOCK_TRANSFER', relatedId: 'r1' });
    expect(text(view, 'ledger-view-direction')).toBe(en.ledger.inflow);
    expect(touches(view)).toContain(en.ledger.touch.transfer);
    expect(touches(view)).not.toContain('profit');
    expect(touches(view)).toContain(en.codes.referenceType.STOCK_TRANSFER);
  });

  it('goods received: a cost of goods, said not to be a payment on that day (owner 2026-12-28)', () => {
    const view = show({ type: 'PURCHASE_COST', category: 'purchase', cycle: CYCLE });
    expect(touches(view)).toContain('Cost of goods that arrived, including shipping. Not a payment made on this day.');
    expect(movesNoCash({ type: 'PURCHASE_COST', category: 'purchase', direction: 'OUTFLOW' })).toBe(true);
    expect(en.ledger.purchaseCost).toBe('Stock received');
    expect(en.codes.ledgerCategory.purchase).toBe('Stock received');
  });

  it('the supplier paid: money out that day, and not a second cost', () => {
    const view = show({ type: 'SUPPLIER_PAYMENT', category: 'supplier_payment', cycle: CYCLE });
    expect(touches(view)).toContain(en.ledger.touch.costPaid);
    expect(movesNoCash({ type: 'SUPPLIER_PAYMENT', category: 'supplier_payment', direction: 'OUTFLOW' })).toBe(false);
  });

  it('the office and the API agree on what is not cash', () => {
    const src = readFileSync(resolve(process.cwd(), '../api/src/common/ledger-categories.ts'), 'utf8');
    const list = src.split('export const NOT_CASH_CATEGORIES = [')[1].split(']')[0];
    const values = list.split(',').map((v) => v.trim()).filter(Boolean).map((v) =>
      v.startsWith("'") ? v.slice(1, -1) : src.match(new RegExp(`${v} = '([a-z_]+)'`))![1]);
    expect(new Set(NO_CASH)).toEqual(new Set(values));
  });

  it('paid by a partner: no business money went out, and he is named', () => {
    const view = show({ paidBy: { partner: { displayName: 'Fares' } } });
    expect(text(view, 'ledger-view-direction')).toBe(en.ledger.outflow);
    expect(touches(view)).toContain('Fares’s account is credited');
  });

  it('paid in dollars: the pounds, what was paid and the rate', () => {
    const view = show({ amount: 4980, originalAmount: '100.00', originalCurrency: 'USD', fxRateToEgp: '49.8000' });
    expect(text(view, 'ledger-view-amount')).toBe('-4,980.00 EGP');
    expect(text(view, 'ledger-view-original')).toBe('Paid as100.00 USDat a rate of 49.8');
  });

  it('nothing written, nobody recorded, an old free-text category: says so and guesses no profit', () => {
    const view = show({ category: 'Misc 2024', reason: null, relatedType: null }, { addedBy: null });
    expect(view.textContent).not.toContain('added by');
    expect(text(view, 'ledger-view-is')).toContain(en.ledger.viewNoNote);
    expect(touches(view)).toBe(en.ledger.viewWhatItTouches + en.ledger.touch.none);
    expect(entryTouches({ type: 'EXPENSE', category: 'rent', direction: 'INFLOW' }).profit).toBe(false);
  });

  it('the ids, the type and the rate are one tap away', () => {
    const view = show({ relatedType: 'PAYMENT', relatedId: 'pay-9' });
    expect(view.textContent).not.toContain(RENT.id);
    fireEvent.click(within(view).getByTestId('ledger-view-details'));
    for (const v of [RENT.id, 'pay-9', en.ledger.fxRate, en.ledger.createdBy]) expect(view.textContent).toContain(v);
  });

  it('Reverse and Edit only when the page offers them', () => {
    const onEdit = vi.fn();
    const view = show({}, { onEdit });
    fireEvent.click(within(view).getByRole('button', { name: en.ledger.edit }));
    expect(onEdit).toHaveBeenCalledOnce();
    expect(within(view).queryByRole('button', { name: en.ledger.reverse })).toBeNull();
  });

  it('in Arabic the minus stays with the digits', () => {
    const view = show({}, {}, 'ar');
    const amount = within(view).getByTestId('ledger-view-amount').querySelector('[data-slot="money"]')!;
    expect(amount.getAttribute('dir')).toBe('ltr');
    expect(amount.textContent).toMatch(/^-12,500\.00/);
    expect(touches(view)).toContain('سبتمبر 2026');
  });
});
