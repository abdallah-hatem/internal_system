import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { businessToday } from '@/lib/dates';
import { ToastProvider } from '@/components/ui/toast';
import { MarkMissingDialog, MissingCard } from './Missing';
import { missingDays, onlyMissingLeft, undecided, type MissingGoods, type ShipmentLeg } from './shipment-model';

const send = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ answer: (() => Promise.resolve({ data: {} })) as () => Promise<unknown> }));
vi.mock('@/lib/api', () => {
  const via = (method: string) => (url: string, body?: unknown) => {
    send(method, url, body);
    return state.answer();
  };
  return {
    api: {
      post: via('post'),
      put: via('put'),
      delete: via('delete'),
      get: () => Promise.resolve({ data: { data: { AED: 15 } } }),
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
  send.mockReset();
  state.answer = () => Promise.resolve({ data: {} });
});
afterEach(cleanup);

const row = (over: Partial<MissingGoods> = {}): MissingGoods => ({
  id: 'm1',
  legId: 'leg-2',
  purchaseOrderItemId: 'poi-1',
  qty: 1,
  holder: 'SHIPPING_PROVIDER',
  missingSince: '2026-11-24',
  note: 'Asked them',
  remindEveryDays: 14,
  costEgp: '100.00',
  paidEgp: null,
  leftEgp: '100.00',
  ...over,
});
const lot = (id: string, number: number) => ({ id, number, open: true });
const leg = (over: object = {}) =>
  ({ legId: 'leg-2', sequence: 2, isLast: true, usesHandovers: true, handovers: { handovers: [lot('h1', 1)], toPayByCurrency: [] }, ...over }) as unknown as ShipmentLeg;

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <ToastProvider>{node}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
const card = (over: Partial<Parameters<typeof MissingCard>[0]> = {}) =>
  wrap(<MissingCard missing={[row()]} riskEgp={100} legs={[leg()]} productNames={{ 'poi-1': 'Q08' }} canDecide frozen={false} {...over} />);
const save = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const open = (choice?: string) => {
  fireEvent.click(screen.getByTestId('missing-what'));
  if (choice) fireEvent.click(screen.getByRole('radio', { name: new RegExp(choice) }));
  save('Continue');
};

describe('the Missing card', () => {
  it('says what is missing, who had it and what is at risk; nothing at all when nothing is', () => {
    card();
    expect(screen.getByTestId('missing-count').textContent).toBe('1 not sure yet');
    expect(screen.getByTestId('missing-risk').textContent).toContain('100');
    expect(screen.getByTestId('missing-row').textContent).toContain('shipping company, leg 2');
    cleanup();
    card({ missing: [] });
    expect(screen.queryByTestId('missing-card')).toBeNull();
  });

  it('offers nothing to someone who cannot decide, nor on a settled cycle', () => {
    card({ canDecide: false });
    expect(screen.queryByTestId('missing-what')).toBeNull();
    cleanup();
    card({ frozen: true });
    expect(screen.queryByTestId('missing-what')).toBeNull();
  });

  it('a part-paid piece is no longer "not sure", opens on the money, and can be recorded after settling', async () => {
    card({ missing: [row({ paidEgp: '40.00', leftEgp: '60.00' })], riskEgp: 0, frozen: true });
    expect(screen.queryByTestId('missing-count')).toBeNull();
    expect(screen.getByTestId('missing-left').textContent).toContain('60');
    fireEvent.click(screen.getByTestId('missing-what'));
    expect(screen.queryByRole('radio', { name: /It arrived/ })).toBeNull();
    fireEvent.change(document.getElementById('missing-amount')!, { target: { value: '60' } });
    save('Save');
    await waitFor(() => expect(send).toHaveBeenCalled());
    const [, url, body] = send.mock.calls[0];
    expect(url).toBe('/shipping/missing/m1/paid');
    expect(body).toMatchObject({ amount: 60, more: false });
    expect(body).not.toHaveProperty('qty');
  });
});

describe('What happened?', () => {
  it('It arrived: today, for all of them', async () => {
    card();
    open();
    save('Save');
    await waitFor(() => expect(send).toHaveBeenCalledWith('post', '/shipping/missing/m1/arrived', { qty: 1, handoverId: undefined, arrivedOn: businessToday() }));
  });

  it('Paid in part waits for the rest unless told that is all; nothing typed is refused here', async () => {
    card();
    open('They paid us back');
    save('Save');
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById('missing-amount')!, { target: { value: '40' } });
    expect(screen.getByTestId('missing-effect').textContent).toContain('60');
    save('Save');
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][2]).toMatchObject({ amount: 40, currency: 'EGP', fxRateToEgp: 1, payer: 'SHIPPING_PROVIDER', more: true });
  });

  it('That is all: no more is waited for', async () => {
    card();
    open('They paid us back');
    fireEvent.change(document.getElementById('missing-amount')!, { target: { value: '40' } });
    fireEvent.click(screen.getByRole('radio', { name: /That's all/ }));
    save('Save');
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][2]).toMatchObject({ more: false });
  });

  it('Lost for some of several shows their share, and unpaid freight is warned of first', async () => {
    card({
      missing: [row({ qty: 4, costEgp: '400.00', leftEgp: '400.00' })],
      legs: [leg({ handovers: { handovers: [lot('h1', 1)], toPayByCurrency: [{ currency: 'AED', amount: '3000', rateToEgp: '15', amountEgp: '45000' }] } })],
    });
    open("It's lost");
    expect(screen.getByTestId('missing-freight').textContent).toContain('3,000');
    fireEvent.change(screen.getByTestId('missing-qty'), { target: { value: '1' } });
    expect(screen.getByTestId('missing-effect').textContent).toContain('100');
    save('Count it as lost');
    await waitFor(() => expect(send).toHaveBeenCalledWith('post', '/shipping/missing/m1/lost', { qty: 1, handoverId: undefined }));
  });

  it('With two handovers open it asks which; a refusal keeps the pop-up open', async () => {
    card({ legs: [leg({ handovers: { handovers: [lot('h1', 1), lot('h2', 2)], toPayByCurrency: [] } })] });
    open("It's lost");
    save('Count it as lost');
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /Handover 2/ }));
    state.answer = () => Promise.reject({ response: { data: { error: { code: 'MISSING_ALREADY_DECIDED', message: 'x' } } } });
    save('Count it as lost');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('already recorded'));
    expect(send.mock.calls[0][2]).toMatchObject({ handoverId: 'h2' });
  });
});

describe('Mark missing', () => {
  const mark = () =>
    wrap(<MarkMissingDialog leg={leg()} free={[{ purchaseOrderItemId: 'poi-1', qty: 2 }]} productNames={{ 'poi-1': 'Q08' }} onClose={() => {}} />);

  it('sends only what was counted, with a reminder every two weeks', async () => {
    mark();
    save('Mark missing');
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('missing-qty'), { target: { value: '1' } });
    save('Mark missing');
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('post', '/shipping/legs/leg-2/missing', {
        holder: 'SHIPPING_PROVIDER',
        missingSince: businessToday(),
        note: null,
        remindEveryDays: 14,
        lines: [{ purchaseOrderItemId: 'poi-1', qty: 1 }],
      }),
    );
  });

  it('editing keeps what was there', async () => {
    card();
    fireEvent.click(screen.getByTestId('missing-edit'));
    save('Save');
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('put', '/shipping/missing/m1', {
        holder: 'SHIPPING_PROVIDER',
        missingSince: '2026-11-24',
        note: 'Asked them',
        remindEveryDays: 14,
      }),
    );
  });
});

describe('the counts', () => {
  it('days across a clock change, never below zero; paid-for pieces are decided', () => {
    expect(missingDays('2026-10-20', '2026-11-05')).toBe(16);
    expect(missingDays('2026-12-30', '2026-12-29')).toBe(0);
    expect(undecided({ missing: [row({ qty: 2 }), row({ paidEgp: '1.00' })] })).toBe(2);
    expect(undecided(undefined)).toBe(0);
  });

  it('settling is offered only when the missing pieces are all that is left', () => {
    const totals = { ordered: 100, received: 98, lost: 1, onTheWay: 1, waiting: 0 };
    expect(onlyMissingLeft({ missing: [row()], totals })).toBe(true);
    expect(onlyMissingLeft({ missing: [row()], totals: { ...totals, received: 97 } })).toBe(false);
    expect(onlyMissingLeft({ missing: [], totals: { ...totals, received: 99 } })).toBe(false);
  });
});
