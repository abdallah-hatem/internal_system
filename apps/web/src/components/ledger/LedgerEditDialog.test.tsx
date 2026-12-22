import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { MANUAL_EXPENSE_CATEGORIES } from '@/lib/ledger-categories';
import { LedgerEditDialog } from './LedgerEditDialog';

/** Correcting an entry from Other to Server (§9, owner 2026-12-22). */
const patch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { patch } }));

const ENTRY = { id: 'e1', category: 'other_expense', amount: 900, currency: 'EGP', reason: 'hosting', cycle: null as unknown };
const onClose = vi.fn();
const show = (over = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <LedgerEditDialog entry={{ ...ENTRY, ...over }} onClose={onClose} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: en.common.save });
const tile = (name: string) => screen.getByRole('radio', { name });

beforeEach(() => {
  patch.mockReset().mockResolvedValue({ data: {} });
  onClose.mockReset();
});
afterEach(cleanup);

it('opens on what it is, with nothing to save until something changes', () => {
  show();
  expect(tile(en.codes.ledgerCategory.other_expense).getAttribute('aria-checked')).toBe('true');
  expect(save().disabled).toBe(true);
  fireEvent.click(tile(en.codes.ledgerCategory.server));
  expect(save().disabled).toBe(false);
  fireEvent.click(tile(en.codes.ledgerCategory.other_expense));
  expect(save().disabled).toBe(true);
});

it('Other to Server sends the words only, never the money', async () => {
  show();
  fireEvent.click(tile(en.codes.ledgerCategory.server));
  fireEvent.click(save());
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(patch).toHaveBeenCalledWith('/ledger/e1', { category: 'server', note: 'hosting' });
  expect(document.querySelector('#ledger-amount')).toBeNull();
});

it('offers its own kind only, and extra freight only where there is a cycle', () => {
  show();
  expect(screen.getAllByRole('radio')).toHaveLength(MANUAL_EXPENSE_CATEGORIES.length - 1);
  cleanup();
  show({ cycle: { id: 'c1' } });
  expect(screen.getAllByRole('radio')).toHaveLength(MANUAL_EXPENSE_CATEGORIES.length);
  cleanup();
  show({ category: 'interest' });
  expect(screen.getAllByRole('radio')).toHaveLength(3);
});

it('a refusal keeps the form and what was chosen, in words', async () => {
  patch.mockRejectedValue({ response: { data: { error: { code: 'LEDGER_EDIT_UNDONE', message: 'x' } } } });
  show();
  fireEvent.click(tile(en.codes.ledgerCategory.server));
  fireEvent.click(save());
  expect((await screen.findByTestId('ledger-refusal')).textContent).toBe(en.errors.LEDGER_EDIT_UNDONE);
  expect(onClose).not.toHaveBeenCalled();
  expect(tile(en.codes.ledgerCategory.server).getAttribute('aria-checked')).toBe('true');
});
