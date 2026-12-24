import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { KeepOpenButton, KeepOpenDialog } from './keep-open-dialog';

/**
 * Keep the rest open (BUSINESS_LOGIC §8, owner 2026-12-01, spec 4). The dialog
 * reaches the server the way a person does: what is on the shelf and at shops
 * from `/transfers/movable`, what would stay open from `/remainder/preview`,
 * and one POST `/remainder` with exactly what was chosen. The figures are the
 * server's (cycle-remainder.service.spec.ts); this checks the dialog offers
 * everything by default, never overwrites a number typed, says what the main
 * part will still hold, and shows the server's refusals in its own words.
 *
 * Fixture: CYC-2026-0001 at the split (remainder-scenarios F1) — 20 units on
 * the shelf at 13,734.20 (2 of them product H at 595.382) and 4 at shops at
 * 3,170.67 (Zogmar 2 × Y30 at 1,000.00, Shop B 2 at 585.335).
 */

type Refusal = { code: string; message: string; params?: Record<string, string | number> } | null;

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER' as string,
  movable: null as unknown,
  refusal: null as Refusal,
  previewRefusal: null as Refusal,
  writes: [] as Array<{ url: string; body: unknown }>,
  previews: [] as Array<{ lines: { productId: string; qty: number }[]; samples: { orderId: string; productId: string; qty: number }[]; carryCosts: boolean }>,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));

const SHELF = {
  cycle: { id: 'cyc-1', code: 'CYC-2026-0001', status: 'SELLING' },
  refusal: null,
  carryRefusal: null,
  products: [
    {
      productId: 'p-h',
      productName: 'Phone holder H',
      sku: 'H',
      available: '2.000',
      batches: [{ id: 'b-h', available: '2.000', unitCostEgp: '595.3820', arrivedOn: '2026-09-20' }],
    },
    {
      productId: 'p-pad',
      productName: 'Brake pad',
      sku: 'PAD',
      available: '18.000',
      batches: [{ id: 'b-pad', available: '18.000', unitCostEgp: '696.8578', arrivedOn: '2026-09-20' }],
    },
  ],
  samples: [
    {
      orderId: 'o-z',
      orderNo: 'SO-1',
      shop: 'Ahmad Zogmar',
      branch: null,
      productId: 'p-y30',
      productName: 'Y30',
      sku: 'Y30',
      available: '2.000',
      batches: [{ id: 'b-y30', available: '2.000', unitCostEgp: '1000.0000' }],
    },
    {
      orderId: 'o-b',
      orderNo: 'SO-2',
      shop: 'Shop B',
      branch: null,
      productId: 'p-mirror',
      productName: 'Mirror',
      sku: 'MIR',
      available: '2.000',
      batches: [{ id: 'b-mir', available: '2.000', unitCostEgp: '585.3350' }],
    },
  ],
};

/** The server's preview for the defaults (S1). */
const PREVIEW = {
  totalCostEgp: '16904.87',
  lines: [],
  samples: [],
  carry: {
    goodsCostEgp: '193382.30',
    share: '0.087417',
    totalEgp: '1214.88',
    lines: [
      { kind: 'charge', category: 'salaries', totalEgp: '5000.00', carriedEgp: '437.08' },
      { kind: 'charge', category: 'fuel', totalEgp: '2650.00', carriedEgp: '231.65' },
      { kind: 'charge', category: 'other', totalEgp: '835.70', carriedEgp: '73.05' },
      { kind: 'loss', category: null, totalEgp: '1624.17', carriedEgp: '141.98' },
      { kind: 'exchange', category: null, totalEgp: '3787.84', carriedEgp: '331.12' },
    ],
  },
  goodsEgp: '16904.87',
  carriedEgp: '1214.88',
  capitalEgp: '18119.75',
  shares: [
    { participantId: 'pa', userId: 'ua', name: 'Abdallah', type: 'CORE_PARTNER', sharePct: '37.6277', shareEgp: '6818.04' },
    { participantId: 'ps', userId: 'us', name: 'Shady', type: 'CORE_PARTNER', sharePct: '31.1862', shareEgp: '5650.85' },
    { participantId: 'pf', userId: 'uf', name: 'Fares', type: 'CORE_PARTNER', sharePct: '31.1862', shareEgp: '5650.86' },
  ],
};

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/cyc-1/transfers/movable') return Promise.resolve({ data: { data: structuredClone(state.movable) } });
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body?: unknown) => {
      if (url.endsWith('/remainder/preview')) {
        state.previews.push(body as (typeof state.previews)[number]);
        if (state.previewRefusal) return Promise.reject({ response: { status: 400, data: { error: state.previewRefusal } } });
        return Promise.resolve({ data: { data: PREVIEW } });
      }
      state.writes.push({ url, body });
      if (state.refusal) return Promise.reject({ response: { status: 400, data: { error: state.refusal } } });
      return Promise.resolve({ data: { data: { id: 'r-1' } } });
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  state.role = 'CORE_PARTNER';
  state.movable = structuredClone(SHELF);
  state.refusal = null;
  state.previewRefusal = null;
  state.writes = [];
  state.previews = [];
});
afterEach(() => cleanup());

let client: QueryClient;
function wrap(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const dialog = () => document.querySelector('[data-shipment-dialog="keep-open"]') as HTMLElement;
const qty = (product: string) =>
  dialog().querySelector(`[data-testid="move-qty"][data-product="${product}"]`) as HTMLInputElement;
const sampleQty = (shop: string) =>
  dialog().querySelector(`[data-testid="move-sample-qty"][data-shop="${shop}"]`) as HTMLInputElement;
const carrySwitch = () => within(dialog()).getByTestId('move-carry').querySelector('input') ?? within(dialog()).getByTestId('move-carry');
const reason = (text: string) => fireEvent.change(within(dialog()).getByTestId('keep-open-reason'), { target: { value: text } });
const confirm = () => fireEvent.click(within(dialog()).getByRole('button', { name: en.remainder.confirm }));

async function open(locale: 'en' | 'ar' = 'en') {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  wrap(<KeepOpenDialog cycleId="cyc-1" cycleCode="CYC-2026-0001" onSaved={onSaved} onClose={onClose} />, locale);
  await waitFor(() => expect(qty('Phone holder H')).toBeTruthy());
  return { onSaved, onClose };
}

describe('Keep the rest open — the dialog', () => {
  it('S1 — every unit on the shelf and at shops starts chosen, the switch on; the preview shows goods + carried = capital and each partner’s share; one confirm posts exactly that', async () => {
    const { onSaved, onClose } = await open();
    expect(qty('Phone holder H').value).toBe('2');
    expect(qty('Brake pad').value).toBe('18');
    expect(sampleQty('Ahmad Zogmar').value).toBe('2');
    expect(sampleQty('Shop B').value).toBe('2');
    // 13,734.20 on the shelf + 3,170.67 at shops.
    expect(within(dialog()).getByTestId('move-total').textContent).toMatch(/16,904\.87/);
    expect((carrySwitch() as HTMLInputElement).checked).toBe(true);

    // The server was asked about everything, carrying the costs.
    await waitFor(() => expect(state.previews).toHaveLength(1));
    expect(state.previews[0]).toEqual({
      lines: [
        { productId: 'p-h', qty: 2 },
        { productId: 'p-pad', qty: 18 },
      ],
      samples: [
        { orderId: 'o-z', productId: 'p-y30', qty: 2 },
        { orderId: 'o-b', productId: 'p-mirror', qty: 2 },
      ],
      carryCosts: true,
    });
    const capital = await within(dialog()).findByTestId('keep-open-capital');
    // Goods (the large figure) + carried costs = the remainder's capital.
    expect(capital.textContent).toMatch(/1,214\.88.*18,119\.75/);
    expect(within(dialog()).getAllByTestId('carried-line')).toHaveLength(5);
    const shares = within(dialog()).getAllByTestId('keep-open-share');
    expect(shares.map((s) => [s.dataset.name, s.dataset.amount])).toEqual([
      ['Abdallah', '6818.04'],
      ['Shady', '5650.85'],
      ['Fares', '5650.86'],
    ]);
    // Everything goes: nothing is said to stay on the main part.
    expect(within(dialog()).queryByTestId('keep-open-still-held')).toBeNull();

    reason('Settle the main part now');
    confirm();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    expect(state.writes).toEqual([
      {
        url: '/cycles/cyc-1/remainder',
        body: {
          movedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          reason: 'Settle the main part now',
          lines: [
            { productId: 'p-h', qty: 2 },
            { productId: 'p-pad', qty: 18 },
          ],
          samples: [
            { orderId: 'o-z', productId: 'p-y30', qty: 2 },
            { orderId: 'o-b', productId: 'p-mirror', qty: 2 },
          ],
          carryCosts: true,
        },
      },
    ]);
  });

  it('Take none empties every line, shop and shelf; one can then be typed in; Take all brings everything back', async () => {
    await open();
    const units = () => within(dialog()).getByTestId('move-units').textContent;
    expect(units()).toBe('Units24');
    reason('Only the holders');
    // Also over what was typed before.
    fireEvent.change(qty('Phone holder H'), { target: { value: '1' } });
    fireEvent.change(sampleQty('Shop B'), { target: { value: '1' } });
    fireEvent.click(within(dialog()).getByTestId('move-take-none'));
    expect([qty('Phone holder H').value, qty('Brake pad').value, sampleQty('Shop B').value]).toEqual(['0', '0', '0']);
    expect(units()).toBe('Units0');
    // Nothing chosen: nothing is sent, and no share of nothing is shown.
    confirm();
    expect(within(dialog()).getByRole('alert').textContent).toBe(en.transfers.nothingChosen);
    expect(state.writes).toEqual([]);
    expect(within(dialog()).queryByTestId('keep-open-result')).toBeNull();

    // A product that turns up while the form is open starts at none too, not at all of it.
    state.movable = { ...SHELF, products: [...SHELF.products, { ...SHELF.products[0], productId: 'p-new', productName: 'Late arrival' }] };
    await act(() => client.invalidateQueries({ queryKey: ['cycle-transfers'] }));
    await waitFor(() => expect(qty('Late arrival')).toBeTruthy());
    expect(qty('Late arrival').value).toBe('0');

    fireEvent.click(within(dialog()).getByRole('button', { name: 'One more: Phone holder H' }));
    expect(qty('Phone holder H').value).toBe('1');
    confirm();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body).toMatchObject({ lines: [{ productId: 'p-h', qty: 1 }], samples: [], reason: 'Only the holders' });
    cleanup();

    state.movable = SHELF;
    await open();
    fireEvent.click(within(dialog()).getByTestId('move-take-none'));
    fireEvent.change(qty('Phone holder H'), { target: { value: '' } });
    fireEvent.change(sampleQty('Shop B'), { target: { value: '' } });
    fireEvent.click(within(dialog()).getByTestId('move-take-all'));
    expect([qty('Phone holder H').value, qty('Brake pad').value, sampleQty('Shop B').value]).toEqual(['2', '18', '2']);
  });

  it('S3 — a lowered line stays lowered through the switch going off and on; the main part’s leftover is said; Cancel and reopen starts from all of it again', async () => {
    const { onClose } = await open();
    fireEvent.change(qty('Phone holder H'), { target: { value: '1' } });
    fireEvent.change(sampleQty('Shop B'), { target: { value: '0' } });
    // 16,904.87 − one H (595.38) − Shop B’s 1,170.67.
    expect(within(dialog()).getByTestId('move-total').textContent).toMatch(/15,138\.82/);
    expect(within(dialog()).getByTestId('keep-open-still-held').textContent).toBe(
      'The main part will still hold 1 on the shelf and 2 at Shop B; its settlement waits for them.',
    );

    fireEvent.click(carrySwitch());
    fireEvent.click(carrySwitch());
    expect(qty('Phone holder H').value).toBe('1');
    expect(sampleQty('Shop B').value).toBe('0');
    // The preview is asked with what is chosen now, never the defaults.
    await waitFor(() => expect(state.previews.at(-1)?.lines).toEqual([
      { productId: 'p-h', qty: 1 },
      { productId: 'p-pad', qty: 18 },
    ]));
    expect(state.previews.at(-1)?.samples).toEqual([{ orderId: 'o-z', productId: 'p-y30', qty: 2 }]);

    // The shelf read again (another partner's sale): what was typed stays.
    state.movable = { ...SHELF, products: SHELF.products.map((p) => (p.productId === 'p-pad' ? { ...p, available: '17.000' } : p)) };
    await act(() => client.invalidateQueries({ queryKey: ['cycle-transfers'] }));
    await waitFor(() => expect(qty('Brake pad').value).toBe('17'));
    expect(qty('Phone holder H').value).toBe('1');

    // Cancel discards; a second open starts from everything (the second visit).
    fireEvent.click(within(dialog()).getByRole('button', { name: en.common.cancel }));
    expect(onClose).toHaveBeenCalled();
    cleanup();
    state.movable = structuredClone(SHELF);
    await open();
    expect(qty('Phone holder H').value).toBe('2');
    expect(sampleQty('Shop B').value).toBe('2');
  });

  it('S4 — switch off: the server is asked without carrying, and no carried table is shown', async () => {
    await open();
    await waitFor(() => expect(state.previews).toHaveLength(1));
    fireEvent.click(carrySwitch());
    await waitFor(() => expect(state.previews.at(-1)?.carryCosts).toBe(false));
    expect(within(dialog()).queryByTestId('carried-costs')).toBeNull();
    reason('x');
    confirm();
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect((state.writes[0].body as { carryCosts: boolean }).carryCosts).toBe(false);
  });

  it('S26 — every line at zero: nothing is previewed, and confirming says so without asking the server', async () => {
    await open();
    await waitFor(() => expect(state.previews).toHaveLength(1));
    // Each step down to the last line is still a choice the server may price;
    // the rule is about the moment nothing is left.
    for (const p of ['Phone holder H', 'Brake pad']) fireEvent.change(qty(p), { target: { value: '0' } });
    fireEvent.change(sampleQty('Ahmad Zogmar'), { target: { value: '0' } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const before = state.previews.length;
    fireEvent.change(sampleQty('Shop B'), { target: { value: '0' } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(state.previews).toHaveLength(before);
    reason('x');
    confirm();
    expect(within(dialog()).getByRole('alert').textContent).toBe(en.transfers.nothingChosen);
    expect(state.writes).toEqual([]);
  });

  it('no reason, or a quantity that is not a number: said here, nothing sent', async () => {
    await open();
    confirm();
    expect(within(dialog()).getByRole('alert').textContent).toBe(en.transfers.reasonRequired);
    reason('x');
    fireEvent.change(qty('Brake pad'), { target: { value: 'ten' } });
    confirm();
    expect(within(dialog()).getByRole('alert').textContent).toBe(en.transfers.qtyNotNumber.replace('{product}', 'Brake pad'));
    expect(state.writes).toEqual([]);
  });

  it('S26 — a refusal is shown translated by its code, and the dialog stays open (Arabic too)', async () => {
    state.refusal = { code: 'REMAINDER_ALREADY_OPEN', message: 'english fallback', params: { cycle: 'CYC-2026-0001' } };
    const { onSaved, onClose } = await open('ar');
    reason('x');
    fireEvent.click(within(dialog()).getByRole('button', { name: ar.remainder.confirm }));
    const alert = await within(dialog()).findByTestId('shipment-refusal');
    expect(alert.textContent).toBe(ar.errors.REMAINDER_ALREADY_OPEN.replace('{cycle}', 'CYC-2026-0001'));
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a preview the server refuses says why in its words', async () => {
    state.previewRefusal = { code: 'REMAINDER_PARENT_LOCKED', message: 'x', params: { cycle: 'CYC-2026-0001' } };
    await open();
    const why = await within(dialog()).findByTestId('carry-preview-refused');
    expect(why.textContent).toBe(en.errors.REMAINDER_PARENT_LOCKED.replace('{cycle}', 'CYC-2026-0001'));
  });

  it('spec 18 — once kept open, nothing is previewed again, though the shelf is read afterwards', async () => {
    const { onSaved } = await open();
    await waitFor(() => expect(state.previews).toHaveLength(1));
    // What the server reports once the units are in the remainder.
    state.movable = { ...SHELF, products: [], samples: [] };
    reason('x');
    confirm();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(state.previews).toHaveLength(1);
  });

  it('every button in it says its type, so none submits by accident', async () => {
    await open();
    for (const b of dialog().querySelectorAll('button')) {
      expect(b.getAttribute('type'), b.textContent ?? '').toMatch(/^(button|submit)$/);
    }
  });
});

describe('Keep the rest open — the button (spec 4, 14, 17)', () => {
  const base = { id: 'cyc-1', code: 'CYC-2026-0001', status: 'SELLING', kind: 'MAIN', remainder: null, settlements: [] };

  it('shows on a main cycle that is selling, has no remainder and no agreed settlement — to a core partner', () => {
    wrap(<KeepOpenButton cycle={base} />);
    expect(screen.getByTestId('keep-open')).toBeTruthy();
  });

  it.each([
    ['a remainder already open', { remainder: { id: 'r', code: 'CYC-2026-0001 · R', status: 'SELLING', state: 'OPEN' as const } }],
    ['an approved settlement', { settlements: [{ status: 'APPROVED' }] }],
    ['a paid settlement', { settlements: [{ status: 'PAID' }] }],
    ['a cycle being settled', { status: 'SETTLEMENT' }],
    ['a cycle still on its way', { status: 'IN_TRANSIT' }],
    ['a remainder itself', { kind: 'REMAINDER' }],
  ])('is not offered on %s', (_name, over) => {
    wrap(<KeepOpenButton cycle={{ ...base, ...over }} />);
    expect(screen.queryByTestId('keep-open')).toBeNull();
  });

  it('a draft settlement does not hide it (the draft goes stale)', () => {
    wrap(<KeepOpenButton cycle={{ ...base, settlements: [{ status: 'DRAFT' }] }} />);
    expect(screen.getByTestId('keep-open')).toBeTruthy();
  });

  it('an investor is not offered it', () => {
    state.role = 'TEMP_INVESTOR';
    wrap(<KeepOpenButton cycle={base} />);
    expect(screen.queryByTestId('keep-open')).toBeNull();
  });
});
