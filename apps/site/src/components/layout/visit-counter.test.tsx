import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { shopVisitEventSchema, SHOP_STAT_BUTTONS } from '@sf/shared/shop-stats';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { StrictMode, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { config, y30 } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { CheckoutForm } from '@/components/shop/checkout-form';
import { ProofUpload } from '@/components/shop/proof-upload';
import { VisitCounter } from './visit-counter';

/** The checkout as a buyer fills it in, with counting on: what leaves the page about them (BUSINESS_LOGIC §25). */
const where = { path: '/ar/checkout', query: '', asleep: false };
vi.mock('next/navigation', () => ({ usePathname: () => where.path, useSearchParams: () => {
  // A ready-made page, before React has reached the part that reads the address's search.
  if (where.asleep) throw new Promise(() => {});
  return new URLSearchParams(where.query);
} }));
vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, product: vi.fn(), placeOrder: vi.fn(), sendProof: vi.fn(), order: vi.fn() } };
});

type Ev = { name: string; fields?: string[]; code?: string; button?: string; lines?: unknown[] };
let bodies: string[] = [];
const leave = () => act(() => void window.dispatchEvent(new Event('pagehide')));
const events = () => bodies.flatMap((b) => JSON.parse(b).events as Ev[]);
const ar = messages.ar;

beforeEach(() => {
  bodies = [];
  where.path = '/ar/checkout';
  where.asleep = false;
  Object.defineProperty(navigator, 'webdriver', { configurable: true, value: false });
  vi.stubGlobal('fetch', vi.fn((_: string, init: { body: string }) => {
    bodies.push(init.body);
    return Promise.resolve({ ok: true });
  }));
  vi.mocked(api.product).mockReset().mockResolvedValue(y30);
  vi.mocked(api.placeOrder).mockReset();
  vi.mocked(api.sendProof).mockReset();
  useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 1 }] });
});
afterEach(() => vi.unstubAllGlobals());

describe('counting at checkout', () => {
  it('says how far they got and what stopped them, and nothing of what they typed', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(new ApiError('COD_LIMIT', 'Too much for 01012345678', 400, { max: '5000' }));
    renderIntl(<StrictMode><VisitCounter /><CheckoutForm config={config} /></StrictMode>);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const place = () => screen.getByRole('button', { name: ar.checkout.place });
    await user.click(place());
    leave();
    expect(events().find((e) => e.name === 'wrong')!.fields!.sort()).toEqual(['city', 'governorate', 'line', 'name', 'phone']);
    expect(events().some((e) => e.name === 'details')).toBe(false);

    await user.type(screen.getByLabelText(ar.checkout.name, { exact: false }), 'أحمد مصطفى');
    await user.type(screen.getByLabelText(ar.checkout.phone, { exact: false }), '01012345678');
    await user.click(screen.getByRole('combobox', { name: ar.checkout.governorate }));
    await user.click(await screen.findByRole('option', { name: 'القاهرة' }));
    await user.type(screen.getByLabelText(ar.checkout.city, { exact: false }), 'مدينة نصر');
    await user.type(screen.getByLabelText(ar.checkout.address, { exact: false }), '12 شارع عباس العقاد');
    await user.type(screen.getByRole('textbox', { name: new RegExp(ar.checkout.email) }), 'rider@example.com');
    await user.click(place());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    leave();
    // Drawn twice by React, opened once; the details are said once.
    const count = (name: string) => events().filter((e) => e.name === name).length;
    expect([count('page'), count('checkout'), count('details'), count('wrong')]).toEqual([1, 1, 1, 1]);
    expect(events().filter((e) => e.name === 'refused').map((e) => e.code)).toEqual(['COD_LIMIT']);
    expect(events().filter((e) => e.name === 'button').map((e) => e.button)).toEqual(['place_order', 'place_order']);

    vi.mocked(api.placeOrder).mockResolvedValueOnce({ number: 'SF-1234567', status: 'AWAITING_PAYMENT', lines: [] } as never);
    await user.click(place());
    await waitFor(() => expect(useCart.getState().lines).toEqual([]));
    leave();
    // Bought, not taken out.
    expect(events().some((e) => e.name === 'remove')).toBe(false);
    for (const e of events()) expect(shopVisitEventSchema.safeParse(e).error).toBeUndefined();
    expect(bodies.join()).not.toMatch(/أحمد|0101|مدينة|شارع|rider|1234567|القاهرة|CAI/);
  });

  it('a picture of the wrong kind, one refused, and one that went', async () => {
    const user = userEvent.setup({ applyAccept: false });
    where.path = '/ar/order/SF-1234567';
    vi.mocked(api.sendProof).mockRejectedValueOnce(new ApiError('NETWORK', '', 0)).mockResolvedValueOnce({} as never);
    renderIntl(<><VisitCounter /><ProofUpload number="SF-1234567" phone="01012345678" onSent={() => undefined} /></>);
    const pick = (name: string, type: string) => user.upload(document.getElementById('proof-file') as HTMLInputElement, new File(['x'], name, { type }));
    await pick('ahmed.gif', 'image/gif');
    await pick('ahmed.png', 'image/png');
    const send = () => user.click(screen.getByRole('button', { name: ar.order.send }));
    await send();
    await send();
    leave();
    expect(events().filter((e) => e.name === 'refused').map((e) => e.code)).toEqual(['PROOF_TYPE', 'NETWORK']);
    expect(events().filter((e) => e.name === 'transfer')).toHaveLength(1);
    expect(bodies.join()).not.toMatch(/ahmed|0101|1234567/);
  });
});

it('every name on a button is one the office knows', () => {
  const src = path.resolve(__dirname, '../..');
  const used = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
    .flatMap((f) => [...readFileSync(path.join(src, f), 'utf8').matchAll(/(?:data-stat|\bstat)="([a-z_]+)"/g)].map((m) => m[1]!));
  expect(used.length).toBeGreaterThan(12);
  expect(used.filter((name) => !(SHOP_STAT_BUTTONS as readonly string[]).includes(name))).toEqual([]);
});

it('a product pressed at once is counted, before the part that reads the search is awake', async () => {
  where.path = '/en';
  where.asleep = true;
  renderIntl(<Suspense fallback={null}><VisitCounter /></Suspense>, 'en');
  const link = document.createElement('a');
  link.href = '/en/p/y30-headset';
  link.addEventListener('click', (e) => e.preventDefault());
  document.body.append(link);
  await userEvent.click(link);
  leave();
  link.remove();
  expect(events().filter((e) => e.name === 'page' || e.name === 'button').map((e) => e.button ?? e.name)).toEqual(['page', 'open_product']);
});
