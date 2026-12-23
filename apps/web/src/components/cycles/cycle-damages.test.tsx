import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { CycleDamagesSection, MarkDamagedButton, damageableOf, type CycleDamages, type DamageBatch } from './cycle-damages';

/**
 * "Mark damaged" is offered exactly where the server would accept (§3,
 * 2026-11-29). The button used to read the batch's shelf on the client and
 * ignored whether it was checked in and what shops held, so it showed on an
 * unverified batch and on one fully held for a request, and the server
 * refused. Now the number is the server's `damageable` (the rule `mark`
 * checks), and the dialog's limit is that same number.
 */

const state = vi.hoisted(() => ({
  role: 'CORE_PARTNER' as string,
  writes: [] as Array<{ url: string; body: unknown }>,
  damages: null as unknown,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: state.role }, isLoading: false }),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: () => Promise.resolve({ data: { data: state.damages ?? [] } }),
    post: (url: string, body?: unknown) => {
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
  state.role = 'CORE_PARTNER';
  state.writes = [];
  state.damages = null;
});
afterEach(() => cleanup());

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{node}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** A batch with 10 sellable on its row — what the old client-side count read. */
const batch = (over: Partial<DamageBatch> = {}): DamageBatch => ({
  id: 'b1',
  productId: 'p1',
  product: { name: 'Brake pad' },
  remainingQty: 10,
  saleableQty: 10,
  landedUnitCostEgp: 100,
  verificationStatus: 'VERIFIED',
  createdAt: '2026-11-01T10:00:00Z',
  ...over,
});

const answer = (damageable: Record<string, string>): CycleDamages => ({
  cycleId: 'c1',
  locked: null,
  damageable,
  damages: [],
});

const button = () => screen.queryByTestId('mark-damaged');
const dialog = () => document.querySelector('[data-shipment-dialog="mark-damaged"]') as HTMLElement;

describe('damageableOf — the server’s number, never the client’s', () => {
  it('reads the batch’s entry', () => {
    expect(damageableOf(answer({ b1: '7' }), 'b1')).toBe(7);
  });
  it('nothing known is nothing to mark: loading, a batch it does not name, an older answer without the field', () => {
    expect(damageableOf(undefined, 'b1')).toBe(0);
    expect(damageableOf(answer({ b2: '4' }), 'b1')).toBe(0);
    expect(damageableOf({ cycleId: 'c1', locked: null, damages: [] }, 'b1')).toBe(0);
  });
  it('never negative, never a fraction, never NaN', () => {
    expect(damageableOf(answer({ b1: '-3' }), 'b1')).toBe(0);
    expect(damageableOf(answer({ b1: '2.7' }), 'b1')).toBe(2);
    expect(damageableOf(answer({ b1: 'abc' }), 'b1')).toBe(0);
  });
});

describe('the Mark damaged button', () => {
  const show = (b: DamageBatch, damages: CycleDamages, locked = false) =>
    wrap(<MarkDamagedButton batch={b} cycleCode="CYC-1" locked={locked} damageable={damageableOf(damages, b.id)} />);

  it('a verified batch with free units: shown', () => {
    show(batch(), answer({ b1: '10' }));
    expect(button()).toBeTruthy();
  });

  it('an unverified batch (10 on its row, the server says 0): not shown', () => {
    show(batch({ verificationStatus: 'PENDING' }), answer({ b1: '0' }));
    expect(button()).toBeNull();
  });

  it('a batch with no status on its row and nothing the server would take: not shown', () => {
    show(batch({ verificationStatus: undefined }), answer({ b1: '0' }));
    expect(button()).toBeNull();
  });

  it('a batch fully held for a shop’s request (10 sellable, 10 held): not shown', () => {
    show(batch(), answer({ b1: '0' }));
    expect(button()).toBeNull();
  });

  it('a locked cycle or someone who may not mark: not shown', () => {
    show(batch(), answer({ b1: '10' }), true);
    expect(button()).toBeNull();
    cleanup();
    state.role = 'TEMP_INVESTOR';
    show(batch(), answer({ b1: '10' }));
    expect(button()).toBeNull();
  });

  it('the dialog’s limit is the server’s number, not the row’s: 10 sellable, 6 held, 4 is the most', async () => {
    show(batch(), answer({ b1: '4' }));
    fireEvent.click(button()!);
    await waitFor(() => expect(dialog()).toBeTruthy());
    expect(within(dialog()).getByText(en.damages.onShelf.replace('{count}', '4'), { exact: false })).toBeTruthy();

    const qty = within(dialog()).getByTestId('damage-qty');
    fireEvent.change(qty, { target: { value: '5' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: en.damages.save }));
    expect(await within(dialog()).findByText(en.damages.qtyTooMany.replace('{count}', '4'))).toBeTruthy();
    expect(state.writes).toHaveLength(0);

    // Going back and asking for exactly what is free goes through.
    fireEvent.change(qty, { target: { value: '4' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: en.damages.save }));
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0]).toMatchObject({ url: '/inventory/batches/b1/damages', body: { qty: 4 } });
  });
});

describe('Mark damaged — the loss beside the count (mockup 14-0)', () => {
  const open = async (over: Partial<DamageBatch> = {}, free = '4') => {
    const b = batch(over);
    wrap(<MarkDamagedButton batch={b} cycleCode="CYC-1" locked={false} damageable={damageableOf(answer({ b1: free }), b.id)} />);
    fireEvent.click(button()!);
    await waitFor(() => expect(dialog()).toBeTruthy());
    return within(dialog()).getByTestId<HTMLInputElement>('damage-qty');
  };
  const loss = () => within(dialog()).getByTestId('damage-cost').textContent;
  const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: en.damages.save }));

  it('is units × the landed unit cost, rounded as it is booked, and names the cycle that takes it', async () => {
    const qty = await open({ landedUnitCostEgp: 706.0533 });
    expect(document.activeElement).toBe(qty);
    expect(loss()).toBe('Loss for CYC-10.00 EGP');
    fireEvent.change(qty, { target: { value: '3' } });
    expect(loss()).toBe('Loss for CYC-12,118.16 EGP');
  });

  it('none, less than none, a part of one, not a number: no loss is shown and nothing is sent', async () => {
    const qty = await open();
    for (const [typed, said] of [
      ['', en.damages.qtyRequired],
      ['0', en.damages.qtyRequired],
      ['-2', en.damages.qtyNotWhole],
      ['1.5', en.damages.qtyNotWhole],
      ['abc', en.damages.qtyNotWhole],
    ]) {
      fireEvent.change(qty, { target: { value: typed } });
      expect(loss()).toBe('Loss for CYC-10.00 EGP');
      save();
      expect((await within(dialog()).findByTestId('shipment-refusal')).textContent).toBe(said);
      expect(qty.value).toBe(typed);
    }
    expect(state.writes).toEqual([]);
  });

  it('+ stops at what the server would take, and a double press marks once', async () => {
    const qty = await open({}, '2');
    const more = within(dialog()).getByRole<HTMLButtonElement>('button', { name: 'One more: Brake pad' });
    for (let i = 0; i < 4; i++) fireEvent.click(more);
    expect([qty.value, more.disabled]).toEqual(['2', true]);
    save();
    // Enter in the field again while it is being sent.
    fireEvent.submit(dialog().closest('form') ?? dialog().querySelector('form')!);
    await waitFor(() => expect(dialog()).toBeNull());
    expect(state.writes).toHaveLength(1);
    // Opened again, nothing is left over from the last one.
    fireEvent.click(button()!);
    await waitFor(() => expect(dialog()).toBeTruthy());
    expect(within(dialog()).getByTestId<HTMLInputElement>('damage-qty').value).toBe('');
  });
});

describe('Undo a damage — what goes back, what comes off, what stays', () => {
  it('says the units and the loss of that very damage, asks why, and sends it once', async () => {
    state.damages = {
      cycleId: 'c1',
      locked: null,
      damages: [
        {
          id: 'd-1',
          batchId: 'b1',
          productId: 'p1',
          productName: 'Brake pad',
          qty: '3.000',
          unitCostEgp: '706.0533',
          costEgp: '2118.16',
          damagedOn: '2026-12-01',
          note: null,
          createdBy: null,
          undoneAt: null,
          undoneBy: null,
          undoReason: null,
          undo: { allowed: true },
        },
      ],
    };
    wrap(<CycleDamagesSection cycleId="c1" />);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${en.damages.undo}`) }));
    const d = document.querySelector('[data-shipment-dialog="undo-damage"]') as HTMLElement;
    expect([...d.querySelectorAll('[data-slot="confirm-effects"] li')].map((li) => li.textContent)).toEqual([
      `${en.common.effect.goesBack}3 units, to the shelf of the same batch`,
      `${en.common.effect.comesOff}the loss of 2,118.16 EGP on this cycle`,
      `${en.common.effect.stays}${en.damages.undoStays}`,
    ]);
    const undo = within(d).getByRole('button', { name: en.damages.undo });
    fireEvent.change(within(d).getByTestId('damage-undo-reason'), { target: { value: '   ' } });
    fireEvent.click(undo);
    expect(within(d).getByRole('alert').textContent).toBe(en.common.sayWhy);
    expect(state.writes).toEqual([]);
    fireEvent.change(within(d).getByTestId('damage-undo-reason'), { target: { value: ' Counted again ' } });
    fireEvent.click(undo);
    fireEvent.click(undo);
    await waitFor(() => expect(document.querySelector('[data-shipment-dialog="undo-damage"]')).toBeNull());
    expect(state.writes).toEqual([{ url: '/inventory/damages/d-1/undo', body: { reason: 'Counted again' } }]);
  });
});
