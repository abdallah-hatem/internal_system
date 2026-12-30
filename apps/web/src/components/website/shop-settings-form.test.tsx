import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import { EGYPT_GOVERNORATES, type ShopSettings } from '@/shared-contract/shop';
import type { ShopSettingsDraft } from '@/lib/shop-settings-form';
import { SHOP_SECTIONS, ShopSettingsForm } from './shop-settings-form';

const put = vi.fn();
let answer: (body: ShopSettings) => Promise<unknown> = (body) => Promise.resolve({ data: { data: body } });
vi.mock('@/lib/api', () => ({
  api: {
    defaults: {},
    get: () => Promise.resolve({ data: { data: [] } }),
    put: (url: string, body: ShopSettings) => {
      put(url, body);
      return answer(body);
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  put.mockReset();
  answer = (body) => Promise.resolve({ data: { data: body } });
});
afterEach(cleanup);

const SAVED: ShopSettings = {
  ordersOpen: true,
  instapayAddress: 'sfmoto@instapay',
  instapayAccountName: 'S&F MOTO',
  instapayPhone: '01012345678',
  instapayLink: null,
  instapayQrUrl: null,
  codEnabled: true,
  codMaxTotalEgp: '5000.00',
  freeDeliveryFromEgp: null,
  deliveryFees: [
    { governorate: 'CAI', feeEgp: '50.00', enabled: true },
    { governorate: 'GIZ', feeEgp: '50.00', enabled: true },
  ],
  pages: {
    aboutEn: '',
    aboutAr: '',
    deliveryReturnsEn: '',
    deliveryReturnsAr: '',
    privacyEn: '',
    privacyAr: '',
    termsEn: '',
    termsAr: '',
  },
};

/** The page's part: it holds the draft, and can take the form away and bring it back (another tab). */
function Page() {
  const [draft, setDraft] = useState<ShopSettingsDraft | null>(null);
  const [shown, setShown] = useState(true);
  const [section, setSection] = useState<string | undefined>();
  return (
    <>
      <button type="button" onClick={() => setShown((s) => !s)}>
        toggle-tab
      </button>
      {shown && <ShopSettingsForm saved={SAVED} draft={draft} onDraft={setDraft} section={section} onSection={setSection} />}
    </>
  );
}

function renderForm(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ToastBridge />
          <Page />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

/** Let a mutation that was started reach the API mock: `mutate` calls it a tick later. */
const flush = () => new Promise((r) => setTimeout(r, 10));
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: en.shopSettings.save }));
const feeRow = (code: string) => screen.getAllByTestId('fee-row').find((r) => r.getAttribute('data-governorate') === code)!;
const feeInput = (code: string) => within(feeRow(code)).getByRole('textbox', { hidden: true }) as HTMLInputElement;
/** The section on screen, and what the list says about each. */
const shown = () => SHOP_SECTIONS.filter((k) => !screen.getByTestId(`section-${k}`).hidden);
const go = (k: (typeof SHOP_SECTIONS)[number]) => fireEvent.click(screen.getByTestId(`tab-${k}`));
const marked = (word: string) => SHOP_SECTIONS.filter((k) => screen.getByTestId(`tab-${k}`).textContent?.includes(word));
const { edited: UNSAVED, fix: FIX } = en.website.sections;
const errorOf = (label: string) => {
  const input = field(label);
  const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
  return ids.map((i) => document.getElementById(i)?.textContent).find((t) => t && t !== '') ?? null;
};

describe('the shop settings form', () => {
  // Owner 2026-12-31: the store counts down to a day, and only the switch opens it.
  it('the opening day is asked for only while the shop is closed, and goes with opening it', async () => {
    renderForm();
    const { ordersOpen, opensOn, opensOnHint, ph } = en.shopSettings;
    const closed = () => screen.getByRole('checkbox', { name: new RegExp(ordersOpen) });
    expect(screen.queryByText(opensOn)).toBeNull();
    fireEvent.click(closed());
    expect(screen.getByText(opensOnHint)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(opensOn));
    const days = await screen.findAllByRole('gridcell');
    fireEvent.click(days.find((d) => !(d as HTMLButtonElement).disabled)!);
    expect(screen.queryByText(ph.opensOn)).toBeNull();
    // Open after all: nothing to count down to. Closed again before saving: the day chosen is still there.
    fireEvent.click(closed());
    expect(screen.queryByText(opensOnHint)).toBeNull();
    fireEvent.click(closed());
    expect(screen.queryByText(ph.opensOn)).toBeNull();
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1]).toMatchObject({ ordersOpen: false, opensOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
  });

  it('lists all 27 governorates, a stored one with its fee, the rest off', () => {
    renderForm();
    expect(screen.getAllByTestId('fee-row')).toHaveLength(27);
    expect(feeInput('CAI').value).toBe('50');
    expect(within(feeRow('CAI')).getByRole('switch', { hidden: true }).getAttribute('aria-checked')).toBe('true');
    expect(within(feeRow('ASN')).getByRole('switch', { hidden: true }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('served-count').textContent).toBe('2 of 27 governorates served');
  });

  it('Save stays off until something changes', () => {
    renderForm();
    expect((screen.getByRole('button', { name: en.shopSettings.save }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a governorate delivered to needs a fee; nothing is sent until it has one', async () => {
    renderForm();
    fireEvent.click(within(feeRow('ALX')).getByRole('switch', { hidden: true }));
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(feeRow('ALX').className).toContain('border-destructive');
    expect(screen.getByTestId('shop-settings-error').textContent).toBe(en.shopSettings.invalid);
  });

  it('a cash-on-delivery limit of zero is refused here, as the API refuses it', async () => {
    renderForm();
    type(field(en.shopSettings.codMax), '0');
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(errorOf(en.shopSettings.codMax)).toBe(en.shopSettings.err.positive);
  });

  it('a link must be a full web address', async () => {
    renderForm();
    type(field(en.shopSettings.instapayLink), 'ipn.eg/sfmoto');
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(errorOf(en.shopSettings.instapayLink)).toBe(en.shopSettings.err.url);
    // A URL, but not one a rider's phone should open from the shop.
    type(field(en.shopSettings.instapayQrUrl), 'javascript:alert(1)');
    type(field(en.shopSettings.instapayLink), 'https://ipn.eg/S/sfmoto');
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(errorOf(en.shopSettings.instapayQrUrl)).toBe(en.shopSettings.err.url);
    type(field(en.shopSettings.instapayQrUrl), '');
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  });

  it('"Set all" puts one fee on every governorate, and leaves which are delivered to alone', async () => {
    renderForm();
    type(screen.getByLabelText(en.shopSettings.setAllFee), '75');
    fireEvent.click(screen.getByTestId('set-all-fees'));
    expect(EGYPT_GOVERNORATES.every((g) => feeInput(g.code).value === '75')).toBe(true);
    expect(screen.getByTestId('served-count').textContent).toBe('2 of 27 governorates served');
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const sent = put.mock.calls[0][1] as ShopSettings;
    expect(sent.deliveryFees).toHaveLength(27);
    expect(sent.deliveryFees.every((f) => f.feeEgp === '75')).toBe(true);
    expect(sent.deliveryFees.filter((f) => f.enabled).map((f) => f.governorate)).toEqual(['CAI', 'GIZ']);
  });

  it('sends what the contract says: empty amounts as null, cents kept', async () => {
    renderForm();
    type(field(en.shopSettings.freeFrom), '1500.50');
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const sent = put.mock.calls[0][1] as ShopSettings;
    expect(put.mock.calls[0][0]).toBe('/website/shop-settings');
    expect(sent.freeDeliveryFromEgp).toBe('1500.50');
    expect(sent.codMaxTotalEgp).toBe('5000');
    expect(sent.instapayLink).toBeNull();
  });

  it('a refused save keeps every edit, and says why in the reader’s language', async () => {
    answer = () =>
      Promise.reject({ response: { data: { error: { code: 'DELIVERY_FEE_TWICE', message: 'x', params: { governorate: 'CAI' } } } } });
    renderForm();
    type(field(en.shopSettings.instapayAddress), 'newname@instapay');
    type(feeInput('CAI'), '65');
    save();
    expect(await screen.findByTestId('shop-settings-error')).toBeTruthy();
    expect(screen.getByTestId('shop-settings-error').textContent).toBe('CAI has two delivery fees; keep one.');
    expect(field(en.shopSettings.instapayAddress).value).toBe('newname@instapay');
    expect(feeInput('CAI').value).toBe('65');
    // And it can be sent again as it stands.
    answer = (body) => Promise.resolve({ data: { data: body } });
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect((put.mock.calls[1][1] as ShopSettings).instapayAddress).toBe('newname@instapay');
  });

  it('leaving for another tab and coming back finds the edits where they were', () => {
    renderForm();
    type(field(en.shopSettings.instapayAccountName), 'S&F MOTO TRADING');
    fireEvent.click(within(feeRow('ASN')).getByRole('switch', { hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'toggle-tab' }));
    expect(screen.queryByTestId('shop-settings-form')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'toggle-tab' }));
    expect(field(en.shopSettings.instapayAccountName).value).toBe('S&F MOTO TRADING');
    expect(within(feeRow('ASN')).getByRole('switch', { hidden: true }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(en.shopSettings.unsaved)).toBeTruthy();
  });

  // In Arabic "177 / 8000" read "8000 / 177": digits and a slash have no
  // direction of their own (UI audit 2026-12-17, 23).
  it('a page\'s character count reads count / limit in Arabic too, held left-to-right', () => {
    renderForm('ar');
    const label = ar.shopSettings.pageAr.replace('{page}', ar.shopSettings.page.about);
    type(screen.getByLabelText(label), 'أ'.repeat(177));
    const count = screen.getByText('177 / 8000');
    expect(count.closest('[dir="ltr"]')).not.toBeNull();
  });

  it('renders in Arabic with Arabic governorate names', () => {
    renderForm('ar');
    expect(within(feeRow('CAI')).getByText('القاهرة')).toBeTruthy();
    expect(screen.getByRole('button', { name: ar.shopSettings.save })).toBeTruthy();
  });
});

describe('its sections, one at a time', () => {
  it('opens on the first, moves by the list, and an edit survives every move and is marked', () => {
    renderForm();
    expect(shown()).toEqual(['orders']);
    go('instapay');
    type(field(en.shopSettings.instapayAddress), 'half-typed');
    for (const k of SHOP_SECTIONS) {
      go(k);
      expect(shown()).toEqual([k]);
    }
    go('instapay');
    expect(field(en.shopSettings.instapayAddress).value).toBe('half-typed');
    expect(marked(UNSAVED)).toEqual(['instapay']);
    // Typed back to what is saved: nothing is unsaved.
    type(field(en.shopSettings.instapayAddress), SAVED.instapayAddress);
    expect(marked(UNSAVED)).toEqual([]);
  });

  it('a save from one section sends the edits of all of them, and clears the marks', async () => {
    renderForm();
    type(feeInput('CAI'), '80');
    type(field(en.shopSettings.pageEn.replace('{page}', en.shopSettings.page.about)), 'Who we are');
    go('orders');
    expect(marked(UNSAVED)).toEqual(['delivery', 'pages']);
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const sent = put.mock.calls[0][1] as ShopSettings;
    expect(sent.deliveryFees.find((f) => f.governorate === 'CAI')?.feeEgp).toBe('80');
    expect(sent.pages.aboutEn).toBe('Who we are');
    expect(sent.instapayAddress).toBe(SAVED.instapayAddress);
    await waitFor(() => expect(marked(UNSAVED)).toEqual([]));
  });

  it('an error in a hidden section brings it forward, marks it and takes the cursor there', async () => {
    renderForm();
    go('delivery');
    fireEvent.click(within(feeRow('ALX')).getByRole('switch'));
    go('pages');
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(shown()).toEqual(['delivery']);
    expect(marked(FIX)).toEqual(['delivery']);
    expect(document.activeElement).toBe(feeInput('ALX'));
  });

  it('with two sections at fault it stays on the open one, and marks both', async () => {
    renderForm();
    type(field(en.shopSettings.instapayLink), 'nope');
    fireEvent.click(within(feeRow('ALX')).getByRole('switch', { hidden: true }));
    go('delivery');
    save();
    await flush();
    expect(shown()).toEqual(['delivery']);
    expect(marked(FIX)).toEqual(['instapay', 'delivery']);
  });

  it('a banner with no picture opens Banners', async () => {
    renderForm();
    go('banners');
    fireEvent.click(screen.getByRole('button', { name: /Add banner/ }));
    go('orders');
    save();
    await flush();
    expect(put).not.toHaveBeenCalled();
    expect(shown()).toEqual(['banners']);
    expect(screen.getByText(en.bannerEditor.missing)).toBeTruthy();
  });

  it('what the API refuses about a fee opens Delivery too; Discard clears edits, mark and message', async () => {
    answer = () => Promise.reject({ response: { data: { error: { code: 'DELIVERY_FEE_TWICE', message: 'x', params: { governorate: 'CAI' } } } } });
    renderForm();
    go('instapay');
    type(field(en.shopSettings.instapayPhone), '01000000001');
    save();
    await screen.findByTestId('shop-settings-error');
    expect(shown()).toEqual(['delivery']);
    expect(marked(FIX)).toEqual(['delivery']);
    fireEvent.click(screen.getByRole('button', { name: en.shopSettings.discard }));
    expect(marked(FIX)).toEqual([]);
    expect(marked(UNSAVED)).toEqual([]);
    expect(field(en.shopSettings.instapayPhone).value).toBe(SAVED.instapayPhone);
  });
});
