import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { QuickCreate } from '@/components/ui/quick-create';
import { CustomerCard } from '@/components/customers/customer-card';
import { ENTITY_FORMS } from './entity-forms';

/** The customer form with its live card (owner 2026-12-22, design B), on the tab and behind the `+`. */

const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { post, get: vi.fn(() => Promise.resolve({ data: { data: [] } })) } }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

function show(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const { Fields, toPayload } = ENTITY_FORMS.customer;
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const type = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });
const choose = (value: string) => fireEvent.click(document.querySelector<HTMLInputElement>(`input[name="type"][value="${value}"]`)!);
const card = () => screen.getByTestId('customer-preview');
const payload = () => toPayload(new FormData(document.querySelector('form')!));

const RECORD = {
  id: 'c-1', displayName: 'Nile Motors', type: 'B2C', phone: '0100', email: null,
  outstandingBalance: '1500', currency: 'EGP', _count: { saleOrders: 3, payments: 2, branches: 2 },
};

beforeEach(() => post.mockReset());
afterEach(cleanup);

describe('the customer form', () => {
  it('starts as a shop, and the card follows what is typed and chosen; the form sends the same', () => {
    show(<form><Fields /></form>);
    expect(card().textContent).toContain(en.customers.previewName);
    type('displayName', 'Lotus Moto');
    type('phone', '01055501234');
    expect(card().textContent).toContain('Lotus Moto');
    expect(card().textContent).toContain('LM');
    expect(card().textContent).toContain('01055501234');
    expect(card().textContent).toContain(en.customers.noEmail);
    expect(within(card()).getByText('B2B')).toBeTruthy();

    choose('B2C');
    expect(within(card()).getByText('B2C')).toBeTruthy();
    // Changing the type keeps what was typed.
    expect(payload()).toEqual({ displayName: 'Lotus Moto', type: 'B2C', phone: '01055501234', email: undefined });

    type('displayName', '   ');
    expect(card().textContent).toContain(en.customers.previewName);
  });

  it('editing: the card is the customer’s own, balance and history kept, and an emptied phone leaves it', () => {
    show(<form><Fields record={RECORD} /></form>);
    expect(card().textContent).toContain('1,500.00');
    expect(card().textContent).toContain('3 orders');
    expect(field('type').form && payload().type).toBe('B2C');
    type('phone', '');
    expect(card().textContent).not.toContain('0100');
  });

  it('is the list’s own card: the same figures, word for word', () => {
    const { unmount } = show(<CustomerCard customer={RECORD} onPay={() => {}} onEdit={() => {}} />);
    const list = screen.getByTestId('customer-card').firstElementChild!.outerHTML;
    unmount();
    show(<form><Fields record={RECORD} /></form>);
    const preview = card().lastElementChild!.firstElementChild!;
    // The name is a link in the list and words here; everything else is one component.
    const strip = (html: string) => html.replace(/<(a|p)[^>]*line-clamp-2[^>]*>(.*?)<\/\1>/, '$2');
    expect(strip(preview.outerHTML)).toBe(strip(list));
  });

  it('behind the +, inside another form: it saves the customer and never submits the form around it', async () => {
    post.mockResolvedValue({ data: { data: { id: 'c-9' } } });
    const outer = vi.fn((e: React.FormEvent) => e.preventDefault());
    const onCreated = vi.fn();
    show(<form onSubmit={outer}><QuickCreate entity="customer" onCreated={onCreated} /></form>);
    fireEvent.click(document.querySelector('[data-quick-create="customer"]')!);
    type('displayName', 'Rider Ramy');
    choose('B2C');
    expect(card().textContent).toContain('Rider Ramy');
    fireEvent.submit(document.querySelector('[data-quick-create-form="customer"]')!);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'c-9' }));
    expect(post).toHaveBeenCalledWith('/customers', { displayName: 'Rider Ramy', type: 'B2C', phone: undefined, email: undefined });
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('his balance on the card (§7c, owner 2026-12-30)', () => {
  const card = (creditBalance: string | null | undefined) =>
    show(<CustomerCard customer={{ ...RECORD, creditBalance }} onPay={() => {}} onEdit={() => {}} />);

  it('money he has with us is said beside what he owes, never taken off it', () => {
    card('100000.00');
    expect(screen.getByTestId('customer-credit').textContent).toContain(en.customerBalance.withUsShort);
    expect(screen.getByTestId('customer-credit').textContent).toContain('100,000.00');
    // On the line that is there without it, so his card is no taller than the
    // rest (e2e TC-SKEL-06, 2026-12-30).
    expect(screen.getByTestId('customer-credit').parentElement!.textContent).toContain(en.customers.balance);
  });

  it.each(['0.00', null, undefined])('none (%s): nothing is said', (none) => {
    card(none);
    expect(screen.queryByTestId('customer-credit')).toBeNull();
  });
});
