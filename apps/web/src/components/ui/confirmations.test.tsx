import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { ProductStatusAction } from '@/components/products/product-status-action';
import { BranchesCard, type BranchFilter } from '@/components/customers/customer-branches';
import { AssistantConnections } from '@/components/settings/assistant-connections';
import type { CustomerBranches } from '@/lib/customer-branches';

/**
 * The small "are you sure?" pop-ups in the one design (owner 2026-12-24,
 * picture 20-0): deactivate a product, archive a branch, disconnect every
 * Claude app. Each says what stops and what stays, asks before acting, sends
 * once, and says a refusal in the pop-up it came from.
 */

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER',
  calls: [] as { method: string; url: string; body?: unknown }[],
  answer: null as null | (() => Promise<unknown>),
  connections: [] as unknown[],
}));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('@/lib/api', () => {
  const send = (method: string) => (url: string, body?: unknown) => {
    state.calls.push({ method, url, ...(body === undefined ? {} : { body }) });
    return state.answer ? state.answer() : Promise.resolve({ data: { data: {} } });
  };
  return {
    MCP_SERVER_URL: 'https://example.test/mcp',
    api: { get: () => Promise.resolve({ data: { data: state.connections } }), put: send('put'), post: send('post'), delete: send('delete') },
  };
});

beforeEach(() => {
  state.role = 'CORE_PARTNER';
  state.calls = [];
  state.answer = null;
  state.connections = [];
});
afterEach(cleanup);

function wrap(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const dialog = () => screen.getByRole('dialog');
const effects = () => [...dialog().querySelectorAll('[data-slot="outcome-list"] li')].map((li) => [li.getAttribute('data-ends'), li.textContent]);
const press = (name: string) => fireEvent.click(within(dialog()).getByRole('button', { name }));
const refuse = (code: string) => () =>
  Promise.reject({ response: { status: 400, data: { error: { code, message: 'English fallback', params: {} } } } });
/** Said once on the whole screen, so not in the pop-up and in a toast over it. */
const saidOnce = (words: string) => expect(document.body.textContent!.split(words)).toHaveLength(2);

const ACTIVE = { id: 'p-1', name: 'Helmet', nameAr: 'خوذة', status: 'ACTIVE' };

describe('Deactivate and Reactivate a product', () => {
  it('says what stops and what stays; Cancel sends nothing', () => {
    wrap(<ProductStatusAction product={ACTIVE} look="button" />);
    fireEvent.click(screen.getByTestId('status-action'));
    expect(effects()).toEqual([
      ['true', `Stops${en.products.deactivateStops}`],
      ['false', `Stays${en.products.deactivateShelf}`],
      ['false', `Stays${en.products.deactivateHistory}`],
    ]);
    press(en.common.cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state.calls).toEqual([]);
  });

  it('sends the status once, however often it is pressed, and closes', async () => {
    wrap(<ProductStatusAction product={ACTIVE} look="icon" />);
    fireEvent.click(screen.getByTestId('status-action'));
    const form = dialog().querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.calls).toEqual([{ method: 'put', url: '/products/p-1/status', body: { status: 'INACTIVE' } }]);
  });

  it('an inactive one is brought back: nothing stops, and the button is not red', async () => {
    wrap(<ProductStatusAction product={{ ...ACTIVE, status: 'INACTIVE' }} look="text" />);
    fireEvent.click(screen.getByTestId('status-action'));
    expect(effects()).toEqual([['false', `Goes back${en.products.reactivateBack}`]]);
    expect(within(dialog()).getByRole('button', { name: en.products.reactivate }).className).not.toContain('bg-destructive');
    press(en.products.reactivate);
    await waitFor(() => expect(state.calls[0]?.body).toEqual({ status: 'ACTIVE' }));
  });

  it('a refusal stays in the pop-up, and it can be pressed again', async () => {
    state.answer = refuse('SOMETHING_UNKNOWN');
    wrap(<ProductStatusAction product={ACTIVE} look="button" />);
    fireEvent.click(screen.getByTestId('status-action'));
    press(en.products.deactivate);
    const said = await screen.findByTestId('status-refusal');
    saidOnce(said.textContent!);
    state.answer = null;
    press(en.products.deactivate);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.calls).toHaveLength(2);
  });

  it('nobody but a core partner is offered it', () => {
    state.role = 'TEMP_INVESTOR';
    wrap(<ProductStatusAction product={ACTIVE} look="button" />);
    expect(screen.queryByTestId('status-action')).toBeNull();
  });
});

const BRANCHES = {
  branches: [
    { id: 'b-1', name: 'Mokattam', address: '', phone: null, isDefault: true, archivedAt: null, orderCount: 2, owed: '100.00' },
    { id: 'b-2', name: 'Master', address: '', phone: null, isDefault: false, archivedAt: null, orderCount: 0, owed: '0.00' },
  ],
  noBranchOwed: '0.00',
  totalOwed: '100.00',
} as unknown as CustomerBranches;

function Branches() {
  const [selected, setSelected] = useState<BranchFilter>(null);
  return <BranchesCard customerId="c-1" data={BRANCHES} selected={selected} onSelect={setSelected} />;
}
const branchRow = (name: string) => screen.getAllByTestId('branch-row').find((r) => r.textContent!.includes(name))!;

describe('a customer’s branches', () => {
  it('archiving asks first — no new orders, what it has stays — and sends once', async () => {
    wrap(<Branches />);
    fireEvent.click(within(branchRow('Master')).getByRole('button', { name: en.branches.archive }));
    expect(effects()).toEqual([
      ['true', `Stops${en.branches.archiveStops}`],
      ['false', `Stays${en.branches.archiveStays}`],
    ]);
    expect(state.calls).toEqual([]);
    const form = dialog().querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.calls).toEqual([{ method: 'post', url: '/customers/c-1/branches/b-2/archive' }]);
  });

  it('archive refused: said in the pop-up', async () => {
    state.answer = refuse('SOMETHING_UNKNOWN');
    wrap(<Branches />);
    fireEvent.click(within(branchRow('Master')).getByRole('button', { name: en.branches.archive }));
    press(en.branches.archive);
    saidOnce((await screen.findByTestId('branch-archive-refusal')).textContent!);
  });

  it('the default switch: on when it is the default; off is sent only for the one that was', async () => {
    wrap(<Branches />);
    fireEvent.click(within(branchRow('Mokattam')).getByRole('button', { name: en.common.edit }));
    const toggle = () => within(dialog()).getByRole('switch', { name: en.branches.isDefault }) as HTMLInputElement;
    expect(toggle().checked).toBe(true);
    fireEvent.click(toggle());
    press(en.common.save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.calls[0]).toMatchObject({ url: '/customers/c-1/branches/b-1', body: { name: 'Mokattam', isDefault: false } });

    fireEvent.click(within(branchRow('Master')).getByRole('button', { name: en.common.edit }));
    expect(toggle().checked).toBe(false);
    press(en.common.save);
    await waitFor(() => expect(state.calls).toHaveLength(2));
    expect(state.calls[1].body).not.toHaveProperty('isDefault');
  });

  it('adding: Enter twice adds one; a refusal keeps what was typed', async () => {
    state.answer = refuse('SOMETHING_UNKNOWN');
    wrap(<Branches />);
    fireEvent.click(screen.getByTestId('branch-add'));
    const name = dialog().querySelector<HTMLInputElement>('[name="name"]')!;
    fireEvent.change(name, { target: { value: 'New one' } });
    const form = name.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByTestId('branch-refusal');
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0]).toMatchObject({ method: 'post', url: '/customers/c-1/branches', body: { name: 'New one' } });
    expect(name.value).toBe('New one');
  });
});

describe('Disconnect every Claude app', () => {
  const open = async () => {
    state.connections = [{ id: 'k-1', clientName: 'Claude phone', connectedAt: '2026-10-01T10:00:00Z', lastRefreshedAt: null }];
    wrap(<AssistantConnections />);
    // The apps and Disconnect all sit under the row's own button (owner 2026-12-27).
    fireEvent.click(await screen.findByRole('button', { name: en.claudeConnections.manage }));
    fireEvent.click(await screen.findByRole('button', { name: en.claudeConnections.disconnectAll }));
  };

  it('asks first: every app stops, the password stays; Cancel sends nothing', async () => {
    await open();
    expect(effects()).toEqual([
      ['true', `Stops${en.claudeConnections.confirmAllStops}`],
      ['false', `Stays${en.claudeConnections.confirmAllStays}`],
    ]);
    press(en.common.cancel);
    expect(state.calls).toEqual([]);
  });

  it('refused: said in the pop-up, which stays; then it works and closes', async () => {
    state.answer = refuse('SOMETHING_UNKNOWN');
    await open();
    press(en.claudeConnections.disconnectAll);
    saidOnce((await screen.findByTestId('disconnect-refusal')).textContent!);
    state.answer = null;
    press(en.claudeConnections.disconnectAll);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.calls.map((c) => c.url)).toEqual(['/auth/assistant-connections', '/auth/assistant-connections']);
  });
});
