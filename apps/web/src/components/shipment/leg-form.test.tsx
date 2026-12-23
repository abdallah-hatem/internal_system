import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { LegCreateForm, LegEditForm, type LegRow } from './LegForm';
import { mostUsed } from './CarrierField';

/**
 * The leg pop-ups' questions (owner 2026-12-24, mockup 05-2): which way, who
 * carries it, how it is charged, has it left — and the cost in the footer. What
 * is posted is what it always was; these try to make a card say one thing and
 * the save another.
 */

const state = vi.hoisted(() => ({
  providers: [] as Array<{ id: string; name: string; _count?: { shippingLegs: number } }>,
  recorded: [] as number[],
  ordered: 200,
  writes: [] as Array<{ method: string; url: string; body: Record<string, unknown> }>,
  answer: null as null | (() => Promise<unknown>),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const shipment = () => ({
  cycleId: 'c-1', code: 'CYC-1', status: 'PURCHASING', accounted: false,
  totals: { ordered: state.ordered, received: 0, lost: 0, atOrigin: state.ordered, onTheWay: 0, waiting: 0 },
  lines: [{ purchaseOrderItemId: 'poi-1', productId: 'p1', productName: 'Brake pad', ordered: state.ordered, received: 0, lost: 0, atOrigin: state.ordered, onTheWay: 0, waiting: 0, accounted: false }],
  legs: state.recorded.map((sequence) => ({
    legId: `leg-${sequence}`, sequence, isLast: true, status: 'PENDING', entered: state.ordered, departed: 0, atOrigin: state.ordered,
    delivered: 0, lost: 0, onTheWay: 0, received: 0, waiting: 0, departures: [], deliveries: [],
    lines: [{ purchaseOrderItemId: 'poi-1', entered: state.ordered, departed: 0, atOrigin: state.ordered, delivered: 0, lost: 0, onTheWay: 0, received: 0, waiting: 0 }],
  })),
  nextLeg: [{ purchaseOrderItemId: 'poi-1', waiting: state.ordered }],
  costEditable: true,
});

vi.mock('@/lib/api', () => {
  const write = (method: string) => (url: string, body: Record<string, unknown>) => {
    state.writes.push({ method, url, body });
    if (url === '/providers') {
      const made = { id: 'prov-new', name: String(body.name) };
      state.providers = [...state.providers, made];
      return Promise.resolve({ data: { data: made } });
    }
    return state.answer ? state.answer() : Promise.resolve({ data: { data: {}, cycleStatus: null } });
  };
  return {
    api: {
      get: (url: string) => {
        if (url === '/providers') return Promise.resolve({ data: { data: state.providers } });
        if (url.endsWith('/shipment')) return Promise.resolve({ data: { data: shipment() } });
        if (url === '/currency-rates/map') return Promise.resolve({ data: { data: { USD: 50.86 } } });
        return Promise.resolve({ data: { data: [] } });
      },
      post: write('post'),
      put: write('put'),
    },
  };
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  state.providers = [
    { id: 'prov-1', name: 'Alpha Cargo', _count: { shippingLegs: 1 } },
    { id: 'prov-2', name: 'Canton Freight', _count: { shippingLegs: 4 } },
    { id: 'prov-3', name: 'Gulf Air', _count: { shippingLegs: 2 } },
    { id: 'prov-4', name: 'Never Used', _count: { shippingLegs: 0 } },
  ];
  state.recorded = [];
  state.ordered = 200;
  state.writes = [];
  state.answer = null;
});
afterEach(() => cleanup());

function show(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const GZ_DUBAI = { sequence: 1, origin: 'Guangzhou, CN', destination: 'Dubai, UAE' };
const addLeg = async (props: Partial<Parameters<typeof LegCreateForm>[0]> = {}, locale: 'en' | 'ar' = 'en') => {
  show(<LegCreateForm title="Add leg 1" fixedCycleId="c-1" defaults={GZ_DUBAI} onDone={() => {}} {...props} />, locale);
  await screen.findByTestId('choice-carrier');
};
const onShipmentsPage = async () => {
  show(
    <LegCreateForm
      title="New"
      cycles={[
        { id: 'c-1', code: 'CYC-1', originType: 'CHINA', status: 'PURCHASING' },
        { id: 'c-2', code: 'CYC-2', originType: 'CHINA', status: 'PURCHASING' },
      ]}
      onDone={() => {}}
    />,
  );
  await screen.findByTestId('choice-carrier');
};
const editLeg = async (leg: Partial<LegRow>) => {
  show(
    <LegEditForm
      title="Edit leg 1"
      leg={{ id: 'leg-1', cycleId: 'c-1', sequence: 1, origin: 'Guangzhou, CN', destination: 'Dubai, UAE', status: 'PENDING', costBasis: 'FLAT', amount: 100, currency: 'EGP', ...leg }}
      onDone={() => {}}
    />,
  );
  await screen.findByTestId('choice-carrier');
};

const cards = (name: string) =>
  within(screen.getByTestId(`choice-${name}`)).getAllByTestId('choice-card').map((c) => ({ value: c.dataset.value, picked: c.dataset.checked === 'true', text: c.textContent }));
const tap = (name: string, value: string) =>
  fireEvent.click(screen.getByTestId(`choice-${name}`).querySelector(`input[value="${value}"]`)!);
const input = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked, input[name="${name}"]:not([type="radio"])`);
const type = (selector: string, value: string) => fireEvent.change(document.querySelector(selector)!, { target: { value } });
const footer = () => screen.getByTestId('leg-cost-preview').textContent;
const save = (label = en.shipments.addLeg) => fireEvent.click(screen.getByRole('button', { name: label }));
const flat = (amount = '100') => {
  tap('costBasis', 'FLAT');
  type('input[data-field="amount"]', amount);
};

describe('Who carries it?', () => {
  it('the two that carried the most legs, most first, then Someone else; one never used is no card', async () => {
    await addLeg();
    expect(cards('carrier').map((c) => c.value)).toEqual(['prov-2', 'prov-3', 'else']);
    expect(cards('carrier')[0].text).toContain('4 legs');
    expect(cards('carrier').some((c) => c.picked)).toBe(false);
    expect(mostUsed([{ id: 'x', name: 'X' }, { id: 'y', name: 'Y', _count: { shippingLegs: 0 } }], 2)).toEqual([]);
  });

  it('a card is posted as the id and the name; nobody picked is refused and posts nothing', async () => {
    await addLeg();
    flat();
    save();
    expect(state.writes).toEqual([]);
    expect(within(screen.getByTestId('choice-carrier')).getByRole('alert').textContent).toBe(en.common.required);
    tap('carrier', 'prov-3');
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ providerId: 'prov-3', provider: 'Gulf Air' });
  });

  it('Someone else opens the whole list with its +, empty: it does not keep whoever was picked before', async () => {
    await addLeg();
    flat();
    tap('carrier', 'prov-2');
    expect(document.querySelector('[data-quick-create="provider"]')).toBeNull();
    tap('carrier', 'else');
    expect(document.querySelector('[data-quick-create="provider"]')).toBeTruthy();
    expect(input('providerId')?.value).toBe('');
    save();
    expect(state.writes).toEqual([]);

    fireEvent.click(within(screen.getByTestId('leg-create-form')).getAllByRole('combobox')[0]);
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Never Used')]),
    );
    fireEvent.click(screen.getByRole('option', { name: /Never Used/ }));
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ providerId: 'prov-4', provider: 'Never Used' });
  });

  it('one made on the spot is the one picked, and the cards stay where they were', async () => {
    await addLeg();
    flat();
    tap('carrier', 'else');
    fireEvent.click(document.querySelector('[data-quick-create="provider"]')!);
    const dialog = document.querySelector<HTMLElement>('[data-quick-create-dialog="provider"]')!;
    fireEvent.change(dialog.querySelector('input[name="name"]')!, { target: { value: 'Brand New' } });
    // It is now the most used of all: the cards on screen must not move for it.
    state.providers = state.providers.map((p) => (p.id === 'prov-1' ? { ...p, _count: { shippingLegs: 99 } } : p));
    fireEvent.click(dialog.querySelector('button[type="submit"]')!);
    await waitFor(() => expect(input('providerId')?.value).toBe('prov-new'));
    expect(cards('carrier').map((c) => c.value)).toEqual(['prov-2', 'prov-3', 'else']);
    save();
    await waitFor(() => expect(state.writes.filter((w) => w.url !== '/providers')).toHaveLength(1));
    expect(state.writes.at(-1)!.body).toMatchObject({ providerId: 'prov-new', provider: 'Brand New' });
  });

  it('nobody has carried a leg yet: the list is there at once, no cards', async () => {
    state.providers = [{ id: 'prov-4', name: 'Never Used', _count: { shippingLegs: 0 } }];
    show(<LegCreateForm title="Add leg 1" fixedCycleId="c-1" defaults={GZ_DUBAI} onDone={() => {}} />);
    await waitFor(() => expect(document.querySelector('[data-quick-create="provider"]')).toBeTruthy());
    expect(screen.queryByTestId('choice-carrier')).toBeNull();
  });

  it('editing shows the leg’s own provider first and picked, however little it is used', async () => {
    await editLeg({ providerId: 'prov-1', provider: 'Alpha Cargo' });
    expect(cards('carrier').map((c) => [c.value, c.picked])).toEqual([['prov-1', true], ['prov-2', false], ['else', false]]);
    save(en.common.save);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ providerId: 'prov-1', provider: 'Alpha Cargo' });
  });

  it('an older leg that only has a name keeps the name, with no id made up for it', async () => {
    await editLeg({ providerId: null, provider: 'Old Hand Written' });
    expect(cards('carrier')[0]).toMatchObject({ value: 'name:Old Hand Written', picked: true, text: 'Old Hand Written' });
    save(en.common.save);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body.provider).toBe('Old Hand Written');
    expect(state.writes[0].body.providerId).toBeUndefined();
  });

  it('a leg with no provider is saved without one, and nothing is picked for it', async () => {
    await editLeg({ providerId: null, provider: null });
    expect(cards('carrier').some((c) => c.picked)).toBe(false);
    save(en.common.save);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body.provider).toBeUndefined();
  });
});

describe('Which way?', () => {
  it('the route’s next leg is the answer already given, and is what is posted', async () => {
    await addLeg();
    expect(cards('way').map((c) => c.picked)).toEqual([true, false]);
    expect(cards('way')[0].text).toContain('Guangzhou → Dubai');
    flat();
    tap('carrier', 'prov-2');
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    // The whole place names, not the cities the card shows.
    expect(state.writes[0].body).toMatchObject(GZ_DUBAI);
  });

  it('in Arabic the arrow points the way the line is read', async () => {
    await addLeg({}, 'ar');
    expect(cards('way')[0].text?.replace(/[\u2068\u2069]/g, '')).toContain('Guangzhou ← Dubai');
  });

  it('another way asks for both places and refuses one; looking back at the first card loses nothing typed', async () => {
    await addLeg();
    flat();
    tap('carrier', 'prov-2');
    tap('way', 'other');
    expect([input('origin')!.value, input('destination')!.value, input('sequence')!.value]).toEqual(['', '', '1']);
    type('input[name="origin"]', 'Yiwu, CN');
    save();
    expect(state.writes).toEqual([]);
    tap('way', 'next');
    expect(input('origin')!.value).toBe('Guangzhou, CN');
    tap('way', 'other');
    expect(input('origin')!.value).toBe('Yiwu, CN');
    type('input[name="destination"]', 'Jebel Ali, UAE');
    type('input[name="sequence"]', '2');
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ sequence: 2, origin: 'Yiwu, CN', destination: 'Jebel Ali, UAE' });
  });

  const pickCycle = async (code: string) => {
    fireEvent.click(within(screen.getByTestId('leg-create-form')).getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(code) }));
  };

  it('on the Shipments page the cycle’s own recorded legs decide what is offered', async () => {
    state.recorded = [1];
    await onShipmentsPage();
    // No cycle: there is no next leg to offer, so the places are typed.
    expect(screen.queryByTestId('choice-way')).toBeNull();
    expect(input('origin')).toBeTruthy();
    await pickCycle('CYC-1');
    await screen.findByTestId('choice-way');
    expect(cards('way')[0]).toMatchObject({ picked: true });
    expect(cards('way')[0].text).toContain('Dubai → Cairo');
    expect(input('sequence')!.value).toBe('2');
    expect(screen.getByTestId('dialog-subtitle').textContent).toBe('CYC-1 · Leg 2');
  });

  it('a place typed before the cycle was picked is not replaced by the route', async () => {
    await onShipmentsPage();
    type('input[name="origin"]', 'Shenzhen, CN');
    await pickCycle('CYC-1');
    await screen.findByTestId('choice-way');
    expect(cards('way').map((c) => c.picked)).toEqual([false, true]);
    expect(input('origin')!.value).toBe('Shenzhen, CN');
  });

  it('a cycle with every leg of its route recorded offers none, never a third', async () => {
    state.recorded = [1, 2];
    await onShipmentsPage();
    await pickCycle('CYC-1');
    await waitFor(() => expect(screen.getByTestId('dialog-subtitle').textContent).toBe('CYC-1'));
    expect(screen.queryByTestId('choice-way')).toBeNull();
    expect(input('sequence')!.value).toBe('');
  });
});

describe('the cost in the footer', () => {
  it('is a dash until everything is typed, then the leg’s total, in pounds, and for each piece ordered', async () => {
    await addLeg({ costStart: { currency: 'USD', costBasis: 'FLAT' } });
    await waitFor(() => expect(input('fxRateToEgp')!.value).toBe('50.86'));
    expect(footer()).toBe(`—${en.shippingCost.legTotal}`);
    tap('costBasis', 'PER_WEIGHT');
    type('input[name="chargeableWeightKg"]', '180');
    expect(footer()).toBe(`—${en.shippingCost.legTotal}`);
    type('input[data-field="ratePerUnit"]', '8.5');
    // 1,530 USD at 50.86, over the 200 ordered. By weight a piece's share is only an average.
    await waitFor(() => expect(footer()).toBe('1,530.00 USD77,815.80 EGP·389.08 a piece on average'));
    tap('costBasis', 'FLAT');
    expect(footer()).toBe(`—${en.shippingCost.legTotal}`);
    type('input[data-field="amount"]', '1000');
    expect(footer()).toBe('1,000.00 USD50,860.00 EGP·254.30 a piece');
  });

  it('a currency with no rate says so, and is never counted one to one', async () => {
    await addLeg({ costStart: { currency: 'CNY', costBasis: 'FLAT' } });
    type('input[data-field="amount"]', '1000');
    expect(footer()).toBe(`1,000.00 CNY${en.shippingCost.noRateYet}`);
  });

  it('a cycle that ordered nothing has no figure for a piece — not infinity', async () => {
    state.ordered = 0;
    await addLeg();
    flat('500');
    expect(footer()).toBe('500.00 EGP');
  });

  it('is what is posted: the basis picked and only what it asks for', async () => {
    await addLeg();
    tap('carrier', 'prov-2');
    tap('costBasis', 'PER_WEIGHT');
    type('input[name="chargeableWeightKg"]', '10');
    type('input[data-field="ratePerUnit"]', '20');
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ costBasis: 'PER_WEIGHT', ratePerUnit: 20, chargeableWeightKg: 10, currency: 'EGP', fxRateToEgp: 1 });
    expect(state.writes[0].body.amount).toBeUndefined();
    expect(state.writes[0].body.chargeablePieces).toBeUndefined();
  });
});

describe('Has it left?', () => {
  it('Yes with no day is refused; back to Not yet takes the day away and posts no departure', async () => {
    await addLeg();
    flat();
    tap('carrier', 'prov-2');
    tap('hasLeft', 'yes');
    save();
    expect(state.writes).toEqual([]);

    const fields = screen.getByTestId('leg-departure-fields');
    fireEvent.click(within(fields).getByRole('button', { name: en.common.pickDate }));
    fireEvent.click(screen.getByTestId('date-picker-today'));
    await waitFor(() => expect(document.querySelector('[data-testid="departure-qty"]')).toBeTruthy());
    tap('hasLeft', 'no');
    expect(document.querySelector('[data-testid="departure-qty"]')).toBeNull();
    save();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).not.toHaveProperty('departedOn');
    expect(state.writes[0].body).not.toHaveProperty('departureLines');
  });
});

describe('saving', () => {
  it('two clicks before the first is answered save once; a refusal keeps every answer and can be tried again', async () => {
    let refuse!: (e: unknown) => void;
    state.answer = () => new Promise((_, reject) => { refuse = reject; });
    await addLeg();
    flat('750');
    tap('carrier', 'prov-3');
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    await act(async () => refuse({ response: { data: { error: { code: 'LEG_SEQUENCE_TAKEN', message: 'taken', params: { sequence: 1 } } } } }));
    expect(cards('carrier').find((c) => c.picked)?.value).toBe('prov-3');
    expect(footer()).toContain('750.00 EGP');
    state.answer = null;
    save();
    await waitFor(() => expect(state.writes).toHaveLength(2));
  });
});
