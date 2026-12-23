import type { PublicShopOrder, ShopOrderStatus } from '@sf/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { rememberOrderPhone } from '@/lib/session';
import { config } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { OrderView } from './order-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, order: vi.fn(), sendProof: vi.fn() } };
});

const en = messages.en;
const NUMBER = 'SF-1234567';
const PHONE = '01012345678';
const orderConfig = { instapay: config.instapay, whatsappNumber: '201000000000', deliveryFees: config.deliveryFees };

function order(paymentMethod: 'INSTAPAY' | 'COD', status: ShopOrderStatus, past: ShopOrderStatus[] = []): PublicShopOrder {
  const at = '2026-12-17T10:00:00.000Z';
  return {
    number: NUMBER,
    status,
    paymentMethod,
    createdAt: at,
    holdExpiresAt: status === 'AWAITING_PAYMENT' ? new Date(Date.now() + 15 * 60e3).toISOString() : null,
    buyerName: 'Karim',
    governorate: 'CAI',
    city: 'Nasr City',
    lines: [{ productId: 'p-1', name: 'Y30 Headset', nameAr: 'سماعة Y30', qty: 1, unitPriceEgp: '1500.00', lineTotalEgp: '1500.00' }] as PublicShopOrder['lines'],
    subtotalEgp: '1500.00',
    deliveryFeeEgp: '75.00',
    totalEgp: '1575.00',
    reason: null,
    proofsSent: past.includes('PAYMENT_SUBMITTED') || status === 'PAYMENT_SUBMITTED' ? 1 : 0,
    timeline: [...past, status].map((s) => ({ status: s, at })),
  };
}

async function open(o: PublicShopOrder, locale: 'en' | 'ar' = 'en') {
  vi.mocked(api.order).mockResolvedValue(o);
  rememberOrderPhone(NUMBER, PHONE);
  renderIntl(<OrderView number={NUMBER} config={orderConfig} />, locale);
  await screen.findByRole('heading', { level: 1 });
}

const refresh = () => screen.queryByRole('button', { name: en.order.refresh });
const statusCard = () => screen.getByTestId('order-status');
const tripSteps = () => within(screen.getByRole('list', { name: en.order.trip })).getAllByRole('listitem').map((li) => li.textContent);

beforeEach(() => {
  vi.mocked(api.order).mockReset();
});

describe('order page: cash on delivery never talks about a transfer', () => {
  it.each(['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED'] as const)('%s', async (status) => {
    await open(order('COD', status, ['AWAITING_CONFIRMATION'].filter((s) => s !== status) as ShopOrderStatus[]));
    expect(document.body.textContent).not.toMatch(/transfer|InstaPay app|own app/i);
    expect(screen.getByText(en.order.helpTitleOrder)).toBeVisible();
    expect(screen.getByText(en.order.safeBodyCod)).toBeVisible();
  });

  it('Arabic too: no التحويل on a cash order', async () => {
    await open(order('COD', 'CONFIRMED', ['AWAITING_CONFIRMATION']), 'ar');
    expect(document.body.textContent).not.toMatch(/تحويل|التحويل|تطبيقك/);
  });

  it('shipped: says to have the total ready in cash', async () => {
    await open(order('COD', 'SHIPPED', ['AWAITING_CONFIRMATION', 'CONFIRMED']));
    expect(statusCard()).toHaveTextContent('1,575.00');
    expect(statusCard()).toHaveTextContent(/cash/i);
  });
});

describe('order page: InstaPay copy follows where the money is', () => {
  it('awaiting payment: the transfer help, the safe-transfer note and "After you send the proof"', async () => {
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    expect(screen.getByText(en.order.helpTitle)).toBeVisible();
    expect(screen.getByText(en.order.safeBody)).toBeVisible();
    expect(screen.getByText(en.order.nextTitle)).toBeVisible();
  });

  it('paid: no "After you send the proof", no transfer help, no transfer instructions', async () => {
    await open(order('INSTAPAY', 'PAID', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED']));
    expect(screen.queryByText(en.order.nextTitle)).toBeNull();
    expect(screen.queryByText(en.order.helpTitle)).toBeNull();
    expect(screen.queryByText(en.order.safeBody)).toBeNull();
    expect(statusCard()).toHaveTextContent(en.status.PAIDBody);
  });

  it('shipped: says there is nothing to pay at the door', async () => {
    await open(order('INSTAPAY', 'SHIPPED', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID']));
    expect(statusCard()).toHaveTextContent(en.status.SHIPPEDBodyInstapay);
    expect(statusCard()).not.toHaveTextContent(/cash/i);
  });

  it('the trip meter ends at Delivered, as the cash one does', async () => {
    await open(order('INSTAPAY', 'PAID', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED']));
    expect(tripSteps().at(-1)).toBe(en.trip.DELIVERED);
  });
});

describe('order page: the status card', () => {
  it.each([
    ['COD', 'AWAITING_CONFIRMATION'],
    ['COD', 'CONFIRMED'],
    ['INSTAPAY', 'PAID'],
    ['INSTAPAY', 'SHIPPED'],
  ] as const)('%s %s says what is happening, and offers Refresh', async (method, status) => {
    await open(order(method, status));
    expect(within(statusCard()).getAllByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').length > 30).length).toBeGreaterThan(0);
    expect(refresh()).toBeVisible();
  });

  it.each(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED'] as const)('%s is final: no Refresh status', async (status) => {
    await open(order('COD', status, ['AWAITING_CONFIRMATION']));
    expect(statusCard()).toHaveTextContent(en.status[`${status}Body`]);
    expect(refresh()).toBeNull();
  });
});

describe('after the transfer picture is sent', () => {
  const send = () => {
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const form = input.closest('form')!;
    fireEvent.change(input, { target: { files: [new File(['x'], 'transfer.jpg', { type: 'image/jpeg' })] } });
    fireEvent.submit(form);
  };

  // The form sits low on the page and the next page is shorter: a buyer was left at the footer, never told it arrived (2026-12-23).
  it('the page goes back to its top, where it says the picture arrived', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    top.mockClear();
    vi.mocked(api.sendProof).mockResolvedValue(order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT']));
    send();
    await screen.findByTestId('order-status');
    await waitFor(() => expect(top).toHaveBeenCalledWith(0, 0));
    top.mockRestore();
  });

  it('a refused picture leaves the buyer at the form, where the reason is', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    top.mockClear();
    vi.mocked(api.sendProof).mockRejectedValue(new Error('offline'));
    send();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(top).not.toHaveBeenCalled();
    top.mockRestore();
  });
});
