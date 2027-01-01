import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SavedAddress } from './saved-address';
import { api, ApiError } from '@/lib/api';
import { keepInDraft, readDraft } from '@/lib/checkout-draft';
import { useNotice } from '@/lib/notice';
import { messages, refresh, renderIntl } from '@/test/render';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, saveDetails: vi.fn(), removeDetails: vi.fn() } };
});

const ar = messages.ar;
const words = ar.account.address;
const fees = [
  { governorate: 'CAI', nameEn: 'Cairo', nameAr: 'القاهرة', feeEgp: '100.00' },
  { governorate: 'GIZ', nameEn: 'Giza', nameAr: 'الجيزة', feeEgp: '100.00' },
] as never;
const mine = { name: 'أحمد', phone: '01012345678', email: '', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد', notes: 'اتصل أولًا', pin: { lat: 30.05, lng: 31.33 } };
const nothing = { delivery: null, kept: false };
const card = (saved: object = nothing, more: object = {}) =>
  renderIntl(<SavedAddress saved={saved as never} fees={fees} sid="one" name="Karim" updates="k@b.test" {...more} />);
const field = (label: string) => screen.getByLabelText(label, { exact: false });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(api.saveDetails).mockReset();
  vi.mocked(api.removeDetails).mockReset();
  refresh.mockReset();
  useNotice.setState({ notice: null });
});

async function fill(over: Partial<Record<'phone' | 'city' | 'line', string>> = {}) {
  const user = userEvent.setup();
  const values = { phone: '01012345678', city: 'مدينة نصر', line: '12 شارع عباس العقاد', ...over };
  for (const [k, label] of [['phone', ar.checkout.phone], ['city', ar.checkout.city], ['line', ar.checkout.address]] as const) {
    await user.clear(field(label));
    if (values[k]) await user.type(field(label), values[k]);
  }
  await user.click(screen.getByRole('combobox', { name: new RegExp(ar.checkout.governorate) }));
  await user.click(await screen.findByRole('option', { name: 'القاهرة' }));
}

describe('an address before any order', () => {
  it('is typed once, saved, and shown; the pages kept from before are read again', async () => {
    vi.mocked(api.saveDetails).mockResolvedValue({ delivery: { ...mine, notes: '', pin: null }, kept: true });
    card();
    expect(screen.getByText(words.lead)).toBeVisible();
    await press(words.add);
    // Google's own name to start from.
    expect(field(ar.checkout.name)).toHaveValue('Karim');
    await fill();
    await press(words.save);
    expect(api.saveDetails).toHaveBeenCalledExactlyOnceWith({
      buyer: { name: 'Karim', phone: '01012345678' },
      address: { governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' },
    }, 'one');
    expect(await screen.findByText(/12 شارع عباس العقاد، مدينة نصر، القاهرة/)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(useNotice.getState().notice?.key).toBe('account.address.saved');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says what is wrong beside each field, goes to the first, and sends nothing', async () => {
    card(nothing, { name: '' });
    await press(words.add);
    await press(words.save);
    for (const label of [ar.checkout.name, ar.checkout.phone, ar.checkout.city, ar.checkout.address]) expect(field(label)).toBeInvalid();
    expect(field(ar.checkout.name)).toHaveFocus();
    await fill({ phone: '0225551234', line: '12' });
    await press(words.save);
    expect(field(ar.checkout.phone)).toHaveAccessibleDescription(ar.field.phone);
    expect(api.saveDetails).not.toHaveBeenCalled();
  });

  it('takes no Arabic digits in the phone, as at the checkout', async () => {
    card();
    await press(words.add);
    await userEvent.type(field(ar.checkout.phone), '٠١٠');
    expect(field(ar.checkout.phone)).toHaveValue('');
    expect(field(ar.checkout.phone)).toHaveAccessibleDescription(ar.field.englishDigits);
  });
});

describe('an address already kept', () => {
  const kept = { delivery: mine, kept: true };

  it('is shown whole, and Cancel leaves it as it was', async () => {
    card(kept);
    for (const text of ['أحمد', '01012345678', 'اتصل أولًا', words.pin, 'k@b.test']) expect(screen.getByText(text)).toBeVisible();
    await press(ar.performance.edit);
    await userEvent.type(field(ar.checkout.city), ' الجديدة');
    await press(words.cancel);
    expect(screen.getByText(/مدينة نصر، القاهرة/)).toBeVisible();
    await press(ar.performance.edit);
    expect(field(ar.checkout.city)).toHaveValue('مدينة نصر');
    expect(api.saveDetails).not.toHaveBeenCalled();
  });

  it('keeps its place on the map; another governorate takes it off', async () => {
    vi.mocked(api.saveDetails).mockResolvedValue(kept);
    card(kept);
    await press(ar.performance.edit);
    await press(words.save);
    expect(vi.mocked(api.saveDetails).mock.calls[0]![0].address.pin).toEqual(mine.pin);
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    await press(ar.performance.edit);
    await userEvent.click(screen.getByRole('combobox', { name: new RegExp(ar.checkout.governorate) }));
    await userEvent.click(await screen.findByRole('option', { name: 'الجيزة' }));
    await press(words.save);
    expect(vi.mocked(api.saveDetails).mock.calls[1]![0].address).not.toHaveProperty('pin');
  });

  it.each([ar.checkout.city, ar.checkout.address])('%s changed, the pin that came with it is asked about once more', async (label) => {
    vi.mocked(api.saveDetails).mockResolvedValue(kept);
    card(kept);
    await press(ar.performance.edit);
    await userEvent.type(field(label), ' 9');
    await press(words.save);
    expect(api.saveDetails).not.toHaveBeenCalled();
    // Said, not only looked for: the button may be on screen already (owner 2027-01-01).
    expect(screen.getByRole('alert')).toHaveTextContent(ar.deliveryMap.pending);
    await press(ar.deliveryMap.confirm);
    expect(screen.queryByRole('alert')).toBeNull();
    // Looked at: a letter more does not ask again.
    await userEvent.type(field(label), '1');
    await press(words.save);
    expect(vi.mocked(api.saveDetails).mock.calls[0]![0].address.pin).toEqual(mine.pin);
  });

  it('a second press while it is being saved sends nothing more', async () => {
    let answer: (v: never) => void = () => undefined;
    vi.mocked(api.saveDetails).mockImplementation(() => new Promise((r) => (answer = r as never)));
    card(kept);
    await press(ar.performance.edit);
    const save = screen.getByRole('button', { name: words.save });
    await userEvent.dblClick(save);
    expect(api.saveDetails).toHaveBeenCalledOnce();
    await act(async () => answer(kept as never));
  });

  it('refused, what was typed stays, with the reason; the next try can go through', async () => {
    vi.mocked(api.saveDetails).mockRejectedValueOnce(new ApiError('NETWORK', 'offline', 0)).mockResolvedValueOnce(kept);
    card({ ...kept, delivery: { ...mine, pin: null } });
    await press(ar.performance.edit);
    await userEvent.type(field(ar.checkout.city), ' 2');
    await press(words.save);
    expect(await screen.findByText(ar.errors.NETWORK)).toBeVisible();
    expect(field(ar.checkout.city)).toHaveValue('مدينة نصر 2');
    expect(refresh).not.toHaveBeenCalled();
    await press(words.save);
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('is removed only after a yes, and what the last order said comes back', async () => {
    vi.mocked(api.removeDetails).mockResolvedValue({ delivery: { ...mine, city: 'الهرم', governorate: 'GIZ', pin: null }, kept: false });
    card(kept);
    await press(words.remove);
    expect(api.removeDetails).not.toHaveBeenCalled();
    await press(words.keep);
    await press(words.remove);
    await press(words.yes);
    expect(api.removeDetails).toHaveBeenCalledExactlyOnceWith('one');
    expect(await screen.findByText(/الهرم، الجيزة/)).toBeVisible();
    expect(screen.getByText(words.lastOrder)).toBeVisible();
    expect(screen.queryByRole('button', { name: words.remove })).toBeNull();
  });

  it.each(['saveDetails', 'removeDetails'] as const)('%s: words typed at the checkout before are not mixed into it', async (action) => {
    keepInDraft('one', { input: { governorate: 'GIZ', city: 'Dokki' } });
    vi.mocked(api[action]).mockResolvedValue(kept);
    card(kept);
    if (action === 'saveDetails') {
      await press(ar.performance.edit);
      await press(words.save);
    } else {
      await press(words.remove);
      await press(words.yes);
    }
    await waitFor(() => expect(readDraft('one')).toBeNull());
  });
});

describe('what cannot be used as it is', () => {
  it('a place on the map from an order is looked at before it is kept', async () => {
    card({ delivery: mine, kept: false });
    expect(screen.getByText(words.lastOrder)).toBeVisible();
    await press(ar.performance.edit);
    await press(words.save);
    expect(api.saveDetails).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: ar.deliveryMap.confirm })).toHaveFocus();
  });

  it('a governorate we no longer deliver to is shown, and must be changed to save', async () => {
    card({ delivery: { ...mine, governorate: 'ASN' }, kept: true });
    await press(ar.performance.edit);
    await press(words.save);
    expect(api.saveDetails).not.toHaveBeenCalled();
    expect(screen.getByText(ar.field.governorate)).toBeVisible();
  });

  it('with no list of governorates it can be read, not changed', () => {
    const { unmount } = card({ delivery: mine, kept: true }, { fees: [] });
    expect(screen.getByText(/مدينة نصر/)).toBeVisible();
    expect(screen.queryByRole('button', { name: ar.performance.edit })).toBeNull();
    unmount();
    card(nothing, { fees: [] });
    expect(screen.queryByRole('button', { name: words.add })).toBeNull();
  });
});
