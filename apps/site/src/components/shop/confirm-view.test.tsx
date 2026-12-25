import type { ShopConfirmView } from '@sf/shared';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { recentOrders } from '@/lib/recent-orders';
import { clearShopSession, orderPhone } from '@/lib/session';
import { config } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { ConfirmView } from './confirm-view';

/** The page behind our WhatsApp message (§24, owner 2026-12-25). */
vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, openConfirmation: vi.fn(), answerConfirmation: vi.fn() } };
});

const en = messages.en;
const NUMBER = 'SF-1234567';
const KEY = 'a1'.repeat(16);
const pageConfig = { instapay: null, whatsappNumber: '201000000000', phoneNumber: '', contactEmail: '', deliveryFees: config.deliveryFees };

function view(status: ShopConfirmView['order']['status'] = 'AWAITING_CONFIRMATION', delivery: Partial<NonNullable<ShopConfirmView['delivery']>> = {}): ShopConfirmView {
  const at = new Date().toISOString();
  return {
    order: {
      number: NUMBER, status, paymentMethod: 'COD', createdAt: at, holdExpiresAt: null, readAt: at, paidLate: false, lateProofUntil: null, cancelMoney: null,
      buyerName: 'Karim', governorate: 'CAI', city: 'Nasr City',
      lines: [{ productId: 'p-1', name: 'Y30 Headset', nameAr: 'سماعة Y30', qty: 2, unitPriceEgp: '1500.00', lineTotalEgp: '3000.00' }] as ShopConfirmView['order']['lines'],
      subtotalEgp: '3000.00', deliveryFeeEgp: '75.00', totalEgp: '3075.00', reason: null, proofsSent: 0, timeline: [{ status, at }],
    },
    missed: null,
    delivery: status === 'AWAITING_CONFIRMATION' ? { phone: '01012345678', line: '12 Abbas El Akkad', notes: null, ...delivery } : null,
  };
}

const refused = (code: string, params: Record<string, string> = {}) => new ApiError(code, 'English from the API', 400, params);

async function open(hash = `#${KEY}`, first: ShopConfirmView | Error = view(), locale: 'en' | 'ar' = 'en') {
  window.location.hash = hash;
  if (first instanceof Error) vi.mocked(api.openConfirmation).mockRejectedValue(first);
  else vi.mocked(api.openConfirmation).mockResolvedValue(first);
  renderIntl(<ConfirmView number={NUMBER} config={pageConfig} />, locale);
  await screen.findByRole('heading', { level: 1 });
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  clearShopSession();
  vi.mocked(api.openConfirmation).mockReset();
  vi.mocked(api.answerConfirmation).mockReset();
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

describe('opening it', () => {
  it('shows what they ordered, what they pay, and where it goes, and answers nothing', async () => {
    await open();
    expect(api.openConfirmation).toHaveBeenCalledWith(NUMBER, KEY);
    expect(title()).toBe(en.confirm.title);
    for (const said of ['Y30 Headset', '×2', '12 Abbas El Akkad', 'Nasr City', '01012345678']) expect(document.body.textContent).toContain(said);
    expect(api.answerConfirmation).not.toHaveBeenCalled();
  });

  it('without a key, or with something that is not one, asks nothing of the shop and offers WhatsApp', async () => {
    for (const hash of ['', '#', '#hello', `#${KEY}x`]) {
      await open(hash);
      expect(screen.getByRole('alert').textContent).toContain(en.confirm.badLink);
      expect(screen.queryByRole('button', { name: en.confirm.tryAgain })).toBeNull();
      expect(screen.getByRole('link', { name: en.confirm.writeToUs }).getAttribute('href')).toContain('wa.me/201000000000');
      cleanup();
    }
    expect(api.openConfirmation).not.toHaveBeenCalled();
  });

  it('a key that opens nothing is a broken link; a lost connection can be tried again', async () => {
    await open(`#${KEY}`, new ApiError('NOT_FOUND', 'Shop order not found', 404));
    expect(screen.getByRole('alert').textContent).toContain(en.confirm.badLink);
    cleanup();
    await open(`#${KEY}`, new ApiError('NETWORK', 'offline', 0));
    expect(screen.getByRole('alert').textContent).toContain(en.errors.NETWORK);
    vi.mocked(api.openConfirmation).mockResolvedValue(view());
    await press(en.confirm.tryAgain);
    await waitFor(() => expect(title()).toBe(en.confirm.title));
  });

  it('keeps the key for the tab, so changing the language, which drops it from the address, still opens it', async () => {
    await open();
    cleanup();
    await open('', view(), 'ar');
    expect(title()).toBe(messages.ar.confirm.title);
    expect(api.openConfirmation).toHaveBeenLastCalledWith(NUMBER, KEY);
    // The next person on this device does not.
    clearShopSession();
    cleanup();
    await open('');
    expect(screen.getByRole('alert').textContent).toContain(en.confirm.badLink);
  });

  it('remembers the order here, with its phone for this tab only', async () => {
    await open();
    expect(orderPhone(NUMBER)).toBe('01012345678');
    expect(recentOrders().map((o) => o.number)).toEqual([NUMBER]);
    expect(JSON.stringify(window.localStorage)).not.toMatch(/01012345678|Abbas|a1a1/);
  });
});

describe('Confirm', () => {
  it('sends their word alone, then says it is confirmed and what to have ready', async () => {
    await open();
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CONFIRMED'));
    await press(en.confirm.confirm);
    expect(api.answerConfirmation).toHaveBeenCalledWith(NUMBER, { key: KEY, answer: 'CONFIRM', address: undefined });
    await waitFor(() => expect(title()).toBe(en.confirm.confirmed));
    expect(screen.getByRole('status').textContent).toContain('3,075.00 EGP');
    expect(screen.getByRole('link', { name: en.confirm.seeOrder }).getAttribute('href')).toContain(`/order/${NUMBER}`);
    expect(screen.queryByRole('button', { name: en.confirm.confirm })).toBeNull();
  });

  it('a double tap sends one answer', async () => {
    await open();
    vi.mocked(api.answerConfirmation).mockReturnValue(new Promise(() => {}));
    const button = screen.getByRole('button', { name: en.confirm.confirm });
    await userEvent.dblClick(button);
    expect(api.answerConfirmation).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: en.confirm.cancel }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sold out meanwhile: said by the name they see, with no count, and it can still be cancelled', async () => {
    await open(`#${KEY}`, view(), 'ar');
    vi.mocked(api.answerConfirmation).mockRejectedValue(refused('SHOP_CONFIRM_SOLD_OUT', { product: 'Y30 Headset' }));
    await press(messages.ar.confirm.confirm);
    const said = (await screen.findByRole('alert')).textContent;
    expect(said).toContain('سماعة Y30');
    expect(said).not.toContain('Headset');
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CANCELLED'));
    await press(messages.ar.confirm.cancel);
    await press(messages.ar.confirm.cancelYes);
    await waitFor(() => expect(title()).toBe(messages.ar.confirm.cancelled));
  });

  it('a partner was quicker: shows how it stands, not an error', async () => {
    await open();
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CANCELLED'));
    await press(en.confirm.confirm);
    await waitFor(() => expect(title()).toBe(en.confirm.cancelled));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the address', () => {
  const change = async (label: RegExp, text: string) => {
    const field = screen.getByLabelText(label);
    await userEvent.clear(field);
    if (text) await userEvent.type(field, text);
  };

  it('is corrected in the same governorate and sent with the answer', async () => {
    await open();
    await press(en.confirm.changeAddress);
    expect(document.activeElement?.id).toBe('cf-city');
    expect(document.body.textContent).toContain('This order goes to Cairo.');
    await change(/City/, ' Maadi ');
    await change(/Full address/, '9 Road 9, floor 3');
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CONFIRMED'));
    await press(en.confirm.confirm);
    expect(api.answerConfirmation).toHaveBeenCalledWith(NUMBER, { key: KEY, answer: 'CONFIRM', address: { city: 'Maadi', line: '9 Road 9, floor 3', notes: undefined } });
  });

  it('emptied or too short is said beside its field, and nothing is sent', async () => {
    await open();
    await press(en.confirm.changeAddress);
    await change(/City/, '');
    await change(/Full address/, '9');
    await press(en.confirm.confirm);
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([en.field.required, en.field.addressShort]);
    expect(document.activeElement?.id).toBe('cf-city');
    expect(api.answerConfirmation).not.toHaveBeenCalled();
  });

  it('left as it was, the first one stands', async () => {
    await open(`#${KEY}`, view('AWAITING_CONFIRMATION', { notes: 'Blue door' }));
    await press(en.confirm.changeAddress);
    await change(/City/, 'Nowhere');
    await press(en.confirm.keepAddress);
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CONFIRMED'));
    await press(en.confirm.confirm);
    expect(api.answerConfirmation).toHaveBeenCalledWith(NUMBER, { key: KEY, answer: 'CONFIRM', address: undefined });
  });
});

describe('Enter in a field', () => {
  it('goes on to the street and confirms nothing: the address is half written', async () => {
    await open();
    await press(en.confirm.changeAddress);
    const city = screen.getByLabelText(/City/);
    await userEvent.clear(city);
    await userEvent.type(city, 'Maadi{Enter}');
    expect(api.answerConfirmation).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.getElementById('cf-line'));
  });
});

describe('we were quicker than they were', () => {
  it('a cancel that came too late says so, and gives them the way to stop it', async () => {
    await open();
    vi.mocked(api.answerConfirmation).mockResolvedValue({ ...view('CONFIRMED'), missed: 'CANCEL' });
    await press(en.confirm.cancel);
    await press(en.confirm.cancelYes);
    expect((await screen.findByRole('alert')).textContent).toBe(en.confirm.missedCancel);
    // "Thank you, we are preparing it" is the last thing they want to read.
    expect(screen.queryByTestId('confirm-done')).toBeNull();
    const wa = new URL(screen.getByRole('link', { name: en.confirm.writeToUs }).getAttribute('href')!);
    expect(wa.searchParams.get('text')).toBe(`Hello S&F, please cancel my order ${NUMBER}`);
  });

  it('an address that came too late is handed to them to send', async () => {
    await open();
    vi.mocked(api.answerConfirmation).mockResolvedValue({ ...view('CONFIRMED'), missed: 'ADDRESS' });
    await press(en.confirm.changeAddress);
    const line = screen.getByLabelText(/Full address/);
    await userEvent.clear(line);
    await userEvent.type(line, '9 Road 9');
    await press(en.confirm.confirm);
    expect((await screen.findByRole('alert')).textContent).toBe(en.confirm.missedAddress);
    const wa = new URL(screen.getByRole('link', { name: en.confirm.writeToUs }).getAttribute('href')!);
    expect(wa.searchParams.get('text')).toContain('Nasr City, 9 Road 9');
  });
});

describe('the keyboard', () => {
  it('goes back to the button that opened what they closed', async () => {
    await open();
    expect(document.activeElement).toBe(document.body);
    await press(en.confirm.changeAddress);
    expect(document.activeElement).toBe(document.getElementById('cf-city'));
    await press(en.confirm.keepAddress);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: en.confirm.changeAddress }));
    await press(en.confirm.cancel);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: en.confirm.cancelNo }));
    await press(en.confirm.cancelNo);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: en.confirm.cancel }));
  });
});

describe('Cancel', () => {
  it('is asked twice, and Keep it changes nothing', async () => {
    await open();
    await press(en.confirm.cancel);
    expect(api.answerConfirmation).not.toHaveBeenCalled();
    await press(en.confirm.cancelNo);
    expect(screen.queryByRole('button', { name: en.confirm.cancelYes })).toBeNull();
    expect(api.answerConfirmation).not.toHaveBeenCalled();
    await press(en.confirm.cancel);
    vi.mocked(api.answerConfirmation).mockResolvedValue(view('CANCELLED'));
    await press(en.confirm.cancelYes);
    expect(api.answerConfirmation).toHaveBeenCalledWith(NUMBER, { key: KEY, answer: 'CANCEL', address: undefined });
    await waitFor(() => expect(title()).toBe(en.confirm.cancelled));
  });
});

describe('opened again after it was answered', () => {
  it.each([['CONFIRMED', en.confirm.confirmed], ['SHIPPED', en.status.SHIPPED], ['DELIVERED', en.status.DELIVERED], ['CANCELLED', en.confirm.cancelled]] as const)('%s: says so, with nothing to press', async (status, said) => {
    await open(`#${KEY}`, view(status));
    expect(title()).toBe(said);
    for (const name of [en.confirm.confirm, en.confirm.cancel, en.confirm.changeAddress]) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(orderPhone(NUMBER)).toBeNull();
  });
});
