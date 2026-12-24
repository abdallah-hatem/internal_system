import type { PublicShopOrder } from '@sf/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { rememberOrder } from '@/lib/recent-orders';
import { orderPhone } from '@/lib/session';
import { messages, push, renderIntl } from '@/test/render';
import { RecentOrders } from './recent-orders';
import { TrackForm } from './track-form';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, order: vi.fn() } };
});

const en = messages.en;
const PHONE = '01012345678';
const number = () => screen.getByLabelText(en.order.number, { exact: false });
const phone = () => screen.getByLabelText(en.checkout.phone, { exact: false });
const submit = () => screen.getByRole('button', { name: en.track.submit });

beforeEach(() => {
  push.mockReset();
  vi.mocked(api.order).mockReset().mockResolvedValue({ number: 'SF-3432333' } as PublicShopOrder);
});

describe('tracking an order by its number', () => {
  it.each(['3432333', 'SF3432333', 'sf-3432333', ' sf 3432333 ', 'SF-3432333'])('%s is SF-3432333', async (typed) => {
    const user = userEvent.setup();
    renderIntl(<TrackForm />, 'en');
    await user.type(number(), typed);
    await user.type(phone(), PHONE);
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-3432333'));
    expect(api.order).toHaveBeenCalledWith('SF-3432333', PHONE);
  });

  it('a number that is not seven digits is asked as it was typed, never guessed at', async () => {
    const user = userEvent.setup();
    vi.mocked(api.order).mockRejectedValue(new ApiError('NOT_FOUND', 'x', 404));
    renderIntl(<TrackForm />, 'en');
    await user.type(number(), '343233');
    await user.type(phone(), PHONE);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(en.order.notFound);
    expect(api.order).toHaveBeenCalledWith('343233', PHONE);
    expect(orderPhone('343233')).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('the example has as many digits as a real number', () => {
    for (const m of [messages.en, messages.ar]) expect(m.order.numberPlaceholder).toMatch(/SF-\d{7}$/);
  });
});

describe('the orders placed on this device', () => {
  it('offers the last one first, and links by the number alone', () => {
    rememberOrder('SF-1000001');
    rememberOrder('SF-1000002');
    renderIntl(<RecentOrders most={3} />, 'en');
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/order/SF-1000002', '/order/SF-1000001']);
    expect(links[0]).toHaveTextContent(/^Your last order SF-1000002.*Continue$/);
    expect(links[1]).toHaveTextContent(/^Order SF-1000001/);
  });

  it('says it in Arabic too, and shows no more than asked for', () => {
    rememberOrder('SF-1000001');
    rememberOrder('SF-1000002');
    renderIntl(<RecentOrders most={1} />);
    expect(screen.getByRole('link')).toHaveTextContent(/^طلبك الأخير SF-1000002.*متابعة$/);
  });

  it('with none, or with rubbish stored, it is not there at all', () => {
    localStorage.setItem('sf-recent-orders', '{oops');
    renderIntl(<RecentOrders most={3} />);
    expect(screen.queryByTestId('recent-orders')).toBeNull();
  });
});
