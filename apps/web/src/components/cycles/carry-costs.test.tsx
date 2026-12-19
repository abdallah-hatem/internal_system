import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { MoveLeftoversDialog } from './move-leftovers-dialog';
import { CycleTransfersSection } from './cycle-transfers';

/**
 * Moving leftovers carries their share of the giving cycle's costs, and units
 * out at shops can move too (BUSINESS_LOGIC §8, owner 2026-12-01). The
 * arithmetic is the server's (carried-costs.spec.ts, transfer-carried-costs
 * .db.spec.ts); this checks the form asks for it the way a person would —
 * typing, switching — shows it before confirming, posts exactly what was
 * chosen, and that both cycles' rows open the same table.
 *
 * Figures: CYC-2026-0001's, exact share (decision 2026-12-01) —
 * 13,734.20 of 193,382.30 of goods: 355.10, 188.21, 59.35, 115.35, 269.02.
 */

type Refusal = { code: string; message: string; params?: Record<string, string | number> } | null;

const state = vi.hoisted(() => ({
  movable: null as unknown,
  transfers: { out: [] as unknown[], in: [] as unknown[] },
  preview: null as unknown,
  previewRefusal: null as Refusal,
  previews: [] as unknown[],
  writes: [] as Array<{ url: string; body: unknown }>,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const CYCLES = [
  { id: 'cyc-a', code: 'CYC-2026-0001', status: 'SELLING' },
  { id: 'cyc-b', code: 'CYC-2026-0003', status: 'PREPARING' },
];

const SHELF = {
  cycle: { id: 'cyc-a', code: 'CYC-2026-0001', status: 'SELLING' },
  refusal: null,
  products: [
    {
      productId: 'p-pad',
      productName: 'Brake pad',
      sku: 'PAD',
      available: '20.000',
      batches: [{ id: 'b1', available: '20.000', unitCostEgp: '686.7100', arrivedOn: '2026-09-20' }],
    },
  ],
  samples: [
    {
      orderId: 'so-1',
      orderNo: 'SO-0042',
      shop: 'Moto Center',
      branch: null,
      productId: 'p-helmet',
      productName: 'Helmet',
      sku: 'HLM',
      available: '4.000',
      batches: [{ id: 'b2', available: '4.000', unitCostEgp: '792.6675' }],
    },
  ],
};

const CARRY = {
  goodsCostEgp: '193382.30',
  share: '0.071021',
  totalEgp: '987.03',
  lines: [
    { kind: 'charge', category: 'salaries', totalEgp: '5000.00', carriedEgp: '355.10' },
    { kind: 'charge', category: 'fuel', totalEgp: '2650.00', carriedEgp: '188.21' },
    { kind: 'charge', category: 'other', totalEgp: '835.70', carriedEgp: '59.35' },
    { kind: 'loss', category: 'damaged_in_storage', totalEgp: '1624.17', carriedEgp: '115.35' },
    { kind: 'exchange', category: null, totalEgp: '3787.84', carriedEgp: '269.02' },
  ],
};

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/cycles/cyc-a/transfers/movable') return Promise.resolve({ data: { data: state.movable } });
      if (url.endsWith('/transfers')) return Promise.resolve({ data: { data: state.transfers } });
      if (url === '/cycles') return Promise.resolve({ data: { data: CYCLES, meta: { nextCursor: null } } });
      return Promise.resolve({ data: { data: [] } });
    },
    post: (url: string, body?: unknown) => {
      if (url.endsWith('/transfers/preview')) {
        state.previews.push(body);
        if (state.previewRefusal) {
          return Promise.reject({ response: { status: 400, data: { error: state.previewRefusal } } });
        }
        return Promise.resolve({ data: { data: state.preview } });
      }
      state.writes.push({ url, body });
      return Promise.resolve({ data: { data: {} } });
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
  state.movable = structuredClone(SHELF);
  state.transfers = { out: [], in: [] };
  state.preview = { totalCostEgp: '13734.20', lines: [], samples: [], carry: structuredClone(CARRY) };
  state.previewRefusal = null;
  state.previews = [];
  state.writes = [];
});
afterEach(() => cleanup());

function wrap(node: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const dialog = () => document.querySelector('[data-shipment-dialog="move-leftovers"]') as HTMLElement;
const shelfQty = (product: string) =>
  dialog().querySelector(`[data-testid="move-qty"][data-product="${product}"]`) as HTMLInputElement;
const sampleQty = (product: string) =>
  dialog().querySelector(`[data-testid="move-sample-qty"][data-product="${product}"]`) as HTMLInputElement;
const carrySwitch = () => within(dialog()).getByTestId('move-carry').querySelector('input') ?? within(dialog()).getByTestId('move-carry');

async function open() {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  wrap(<MoveLeftoversDialog cycleId="cyc-a" cycleCode="CYC-2026-0001" onSaved={onSaved} onClose={onClose} />);
  await waitFor(() => expect(shelfQty('Brake pad')).toBeTruthy());
  return { onSaved, onClose };
}
async function pickTarget(code: string) {
  fireEvent.click(within(dialog()).getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(code) }));
}
const reason = (text: string) => fireEvent.change(within(dialog()).getByTestId('move-reason'), { target: { value: text } });
const submit = () => fireEvent.click(within(dialog()).getByRole('button', { name: en.transfers.move }));
const carried = () =>
  within(dialog())
    .getAllByTestId('carried-line')
    .map((r) => r.dataset.amount);

describe('the Move form: carrying costs', () => {
  it('S1 — the switch starts on; before confirming the table shows every line, the exact share and the total', async () => {
    await open();
    expect((carrySwitch() as HTMLInputElement).checked).toBe(true);
    await waitFor(() => expect(within(dialog()).getByTestId('carry-preview')).toBeTruthy());
    expect(carried()).toEqual(['355.10', '188.21', '59.35', '115.35', '269.02']);
    expect(within(dialog()).getByTestId('carried-total').dataset.total).toBe('987.03');
    expect(within(dialog()).getByTestId('carried-costs').textContent).toContain('7.102%');
    // The preview was asked with what the form shows: everything, and the switch.
    expect(state.previews.at(-1)).toEqual({
      lines: [{ productId: 'p-pad', qty: 20 }],
      samples: [{ orderId: 'so-1', productId: 'p-helmet', qty: 4 }],
      carryCosts: true,
    });
  });

  it('S9 — a number typed changes what the preview is asked, and is never overwritten by the answer', async () => {
    await open();
    await waitFor(() => expect(state.previews.length).toBeGreaterThan(0));
    fireEvent.change(shelfQty('Brake pad'), { target: { value: '7' } });
    await waitFor(() =>
      expect(state.previews.at(-1)).toMatchObject({ lines: [{ productId: 'p-pad', qty: 7 }] }),
    );
    expect(shelfQty('Brake pad').value).toBe('7');
  });

  it('confirming posts the lines, the samples and the switch — never the carried figures (S10: the server works them out)', async () => {
    const { onSaved } = await open();
    await pickTarget('CYC-2026-0003');
    reason('Cycle 1 closing');
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(state.writes).toEqual([
      {
        url: '/cycles/cyc-a/transfers',
        body: {
          toCycleId: 'cyc-b',
          movedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          reason: 'Cycle 1 closing',
          lines: [{ productId: 'p-pad', qty: 20 }],
          samples: [{ orderId: 'so-1', productId: 'p-helmet', qty: 4 }],
          carryCosts: true,
        },
      },
    ]);
  });

  it('S2 — switched off: no table, the hint says they move at landed cost only, and the post says so', async () => {
    const { onSaved } = await open();
    fireEvent.click(carrySwitch());
    expect((carrySwitch() as HTMLInputElement).checked).toBe(false);
    expect(within(dialog()).queryByTestId('carry-preview')).toBeNull();
    expect(dialog().textContent).toContain(en.transfers.carryOffHint);
    await pickTarget('CYC-2026-0003');
    reason('Landed cost only');
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((state.writes[0].body as { carryCosts: boolean }).carryCosts).toBe(false);
  });

  it('S24 — no costs at all: no table, "No costs to carry"', async () => {
    state.preview = {
      totalCostEgp: '13734.20',
      lines: [],
      samples: [],
      carry: { goodsCostEgp: '193382.30', share: '0.071021', totalEgp: '0.00', lines: [] },
    };
    await open();
    await waitFor(() => expect(within(dialog()).getByTestId('carry-none').textContent).toBe(en.transfers.carryNothing));
    expect(within(dialog()).queryByTestId('carried-costs')).toBeNull();
  });

  it('S4 — a gain carried: said as a gain, its line negative', async () => {
    state.preview = {
      totalCostEgp: '10000.00',
      lines: [],
      samples: [],
      carry: {
        goodsCostEgp: '100000.00',
        share: '0.100000',
        totalEgp: '-100.00',
        lines: [{ kind: 'exchange', category: null, totalEgp: '-1000.00', carriedEgp: '-100.00' }],
      },
    };
    await open();
    await waitFor(() => expect(within(dialog()).getByTestId('carry-preview')).toBeTruthy());
    expect(carried()).toEqual(['-100.00']);
    expect(within(dialog()).getByTestId('carry-preview').textContent).toMatch(/a gain of 100\.00/);
    expect(dialog().textContent).toContain(en.transfers.carriedTotalGain);
  });

  it('S24 — the server cannot work the share out: its refusal is said, and the move still goes without the costs', async () => {
    state.previewRefusal = {
      code: 'TRANSFER_NO_GOODS_COST',
      message: 'x',
      params: { cycle: 'CYC-2026-0001' },
    };
    const { onSaved } = await open();
    await waitFor(() =>
      expect(within(dialog()).getByTestId('carry-preview-refused').textContent).toBe(
        en.errors.TRANSFER_NO_GOODS_COST.replace('{cycle}', 'CYC-2026-0001'),
      ),
    );
    fireEvent.click(carrySwitch());
    await pickTarget('CYC-2026-0003');
    reason('No goods cost');
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((state.writes[0].body as { carryCosts: boolean }).carryCosts).toBe(false);
  });

  it('S22 — an approved giving settlement: the switch is off and cannot be turned on, says why, and the move posts without the costs', async () => {
    state.movable = {
      ...structuredClone(SHELF),
      carryRefusal: { code: 'TRANSFER_CARRY_LOCKED', message: 'x', params: { cycle: 'CYC-2026-0001' } },
    };
    const { onSaved } = await open();
    const box = carrySwitch() as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(within(dialog()).getByTestId('carry-blocked').textContent).toBe(
      en.errors.TRANSFER_CARRY_LOCKED.replace('{cycle}', 'CYC-2026-0001'),
    );
    expect(within(dialog()).queryByTestId('carry-preview')).toBeNull();
    await pickTarget('CYC-2026-0003');
    reason('Approved, moving at cost');
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect((state.writes[0].body as { carryCosts: boolean }).carryCosts).toBe(false);
    expect(state.previews).toEqual([]);
  });
});

describe('the Move form: units out at shops (owner 2026-12-01)', () => {
  it('lists each shop’s samples with how many, starts at all of them, and moves samples alone when the shelf is 0', async () => {
    const { onSaved } = await open();
    const row = within(dialog()).getByTestId('move-sample-row');
    expect(row.dataset.shop).toBe('Moto Center');
    expect(row.textContent).toContain('4 at Moto Center');
    expect(sampleQty('Helmet').value).toBe('4');
    fireEvent.change(shelfQty('Brake pad'), { target: { value: '0' } });
    fireEvent.change(sampleQty('Helmet'), { target: { value: '3' } });
    expect(sampleQty('Helmet').value).toBe('3');
    await pickTarget('CYC-2026-0003');
    reason('Samples to cycle 3');
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(state.writes[0].body).toMatchObject({
      lines: [],
      samples: [{ orderId: 'so-1', productId: 'p-helmet', qty: 3 }],
    });
  });

  it('a cycle with only samples out still offers the form', async () => {
    state.movable = { ...structuredClone(SHELF), products: [] };
    wrap(<MoveLeftoversDialog cycleId="cyc-a" cycleCode="CYC-2026-0001" onClose={() => {}} />);
    await waitFor(() => expect(sampleQty('Helmet')).toBeTruthy());
    expect(within(dialog()).queryByTestId('move-nothing')).toBeNull();
  });
});

const row = (over: Record<string, unknown>) => ({
  id: 't-1',
  status: 'ACTIVE',
  movedOn: '2026-12-01',
  reason: 'Cycle 1 closing',
  createdAt: '2026-12-01T09:00:00Z',
  createdBy: { id: 'u-1', name: 'Abdallah' },
  reversedAt: null,
  reversalReason: null,
  reversedBy: null,
  fromCycle: { id: 'cyc-a', code: 'CYC-2026-0001' },
  toCycle: { id: 'cyc-b', code: 'CYC-2026-0003' },
  totalCostEgp: '16904.87',
  goodsCostEgp: '193382.30',
  carriesCosts: true,
  carriedTotalEgp: CARRY.totalEgp,
  carriedCosts: CARRY.lines,
  lines: [
    { id: 'l1', productId: 'p-pad', productName: 'Brake pad', sku: 'PAD', sourceBatchId: 'b1', destBatchId: 'b9', qty: '20.000', unitCostEgp: '686.7100', costEgp: '13734.20', samples: null },
    {
      id: 'l2', productId: 'p-helmet', productName: 'Helmet', sku: 'HLM', sourceBatchId: 'b2', destBatchId: 'b10', qty: '4.000', unitCostEgp: '792.6675', costEgp: '3170.67',
      samples: { orderId: 'so-1', shop: 'Moto Center', orderNo: 'SO-0042' },
    },
  ],
  undo: { allowed: true },
  ...over,
});

describe('both cycles’ transfer rows', () => {
  it('expands a long transfer independently of its costs and other transfers, keeping samples visible', async () => {
    const [line, sample] = row({}).lines;
    const lines = [...Array.from({ length: 4 }, (_, i) => ({ ...line, qty: '5', costEgp: '3433.55', id: 'pad-' + i })), sample];
    state.transfers = { out: [row({ lines }), row({ id: 't-2', lines })], in: [] };
    wrap(<CycleTransfersSection cycleId="cyc-a" />);
    const [first, second] = (await screen.findAllByTestId('transfer-row')).map((el) => within(el));
    const toggle = first.getByRole('button', { name: 'Show all 5 lines' });
    expect(first.getByTestId('transfer-line-samples').textContent).toContain('Moto Center');
    fireEvent.click(first.getByTestId('transfer-carried-toggle'));
    fireEvent.click(toggle);
    expect(first.getAllByTestId('transfer-line')).toHaveLength(5);
    expect(second.getAllByTestId('transfer-line').length).toBeLessThan(5);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(first.getAllByTestId('transfer-line').length).toBeLessThan(5);
    expect(first.getByTestId('carried-total').dataset.total).toBe('987.03');
  });

  it('the giving cycle: "24 units to CYC-2026-0003 at cost …, with 987.03 of costs", the samples named, and the table opens', async () => {
    state.transfers = { out: [row({})], in: [] };
    wrap(<CycleTransfersSection cycleId="cyc-a" />);
    const r = await screen.findByTestId('transfer-row');
    expect(within(r).getByTestId('transfer-summary').textContent).toBe(
      '24 units to CYC-2026-0003 at cost 16,904.87 EGP, with 987.03 EGP of costs',
    );
    expect(within(r).getByTestId('transfer-line-samples').textContent).toBe('4 at Moto Center as samples');
    expect(within(r).queryByTestId('carried-costs')).toBeNull();
    fireEvent.click(within(r).getByTestId('transfer-carried-toggle'));
    expect(within(r).getAllByTestId('carried-line').map((l) => l.dataset.amount)).toEqual([
      '355.10', '188.21', '59.35', '115.35', '269.02',
    ]);
    expect(within(r).getByTestId('carried-total').dataset.total).toBe('987.03');
    // Second click closes it again.
    fireEvent.click(within(r).getByTestId('transfer-carried-toggle'));
    expect(within(r).queryByTestId('carried-costs')).toBeNull();
  });

  it('the taking cycle: "from CYC-2026-0001: … + 987.03 of CYC-2026-0001’s costs", opening the same table', async () => {
    state.transfers = { out: [], in: [row({})] };
    wrap(<CycleTransfersSection cycleId="cyc-b" />);
    const r = await screen.findByTestId('transfer-row');
    expect(within(r).getByTestId('transfer-summary').textContent).toBe(
      'from CYC-2026-0001: 24 units at cost 16,904.87 EGP + 987.03 EGP of CYC-2026-0001’s costs',
    );
    fireEvent.click(within(r).getByTestId('transfer-carried-toggle'));
    expect(within(r).getAllByTestId('carried-line')).toHaveLength(5);
  });

  it('S2 — a move that carried nothing reads as before: no "of costs", no table to open', async () => {
    state.transfers = {
      out: [row({ carriesCosts: false, carriedTotalEgp: '0.00', carriedCosts: [], goodsCostEgp: null })],
      in: [],
    };
    wrap(<CycleTransfersSection cycleId="cyc-a" />);
    const r = await screen.findByTestId('transfer-row');
    expect(within(r).getByTestId('transfer-summary').textContent).toBe(
      '24 units to CYC-2026-0003 at cost 16,904.87 EGP',
    );
    expect(within(r).queryByTestId('transfer-carried-toggle')).toBeNull();
  });

  it('an investor who does not see the giving cycle: its line totals and goods cost are not sent — shown as a dash', async () => {
    state.transfers = {
      out: [],
      in: [
        row({
          goodsCostEgp: null,
          carriedCosts: CARRY.lines.map((l) => ({ ...l, totalEgp: null })),
        }),
      ],
    };
    wrap(<CycleTransfersSection cycleId="cyc-b" />);
    const r = await screen.findByTestId('transfer-row');
    fireEvent.click(within(r).getByTestId('transfer-carried-toggle'));
    const first = within(r).getAllByTestId('carried-line')[0];
    expect(first.dataset.amount).toBe('355.10');
    expect(first.textContent).toContain('—');
    expect(first.textContent).not.toContain('5,000.00');
  });

  it('Arabic, right to left: the row and its table render with Arabic words', async () => {
    state.transfers = { out: [row({})], in: [] };
    const { container } = wrap(
      <div dir="rtl">
        <CycleTransfersSection cycleId="cyc-a" />
      </div>,
      'ar',
    );
    const r = await screen.findByTestId('transfer-row');
    fireEvent.click(within(r).getByTestId('transfer-carried-toggle'));
    expect(within(r).getByTestId('carried-costs').textContent).toContain(ar.transfers.carriedAmount);
    expect(container.querySelector('[dir="rtl"]')).toBeTruthy();
  });
});
