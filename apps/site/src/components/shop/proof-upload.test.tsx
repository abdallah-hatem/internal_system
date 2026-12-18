import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SHOP_PROOF_MAX_BYTES } from '@sf/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { messages, renderIntl } from '@/test/render';
import { ProofUpload } from './proof-upload';

vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, sendProof: vi.fn(), order: vi.fn() } };
});

const ar = messages.ar;
const file = (name: string, type: string, size: number) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

beforeEach(() => {
  vi.mocked(api.sendProof).mockReset();
  vi.mocked(api.order).mockReset();
});

describe('payment proof upload', () => {
  it('refuses a file that is not an image or PDF, and sends nothing', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const onSent = vi.fn();
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={onSent} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('a.gif', 'image/gif', 1000));
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.PROOF_TYPE);
    await user.click(screen.getByRole('button', { name: ar.order.send }));
    expect(api.sendProof).not.toHaveBeenCalled();
  });

  it('refuses a file over 5 MB', async () => {
    const user = userEvent.setup();
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={vi.fn()} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('big.png', 'image/png', SHOP_PROOF_MAX_BYTES + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent('حجم الملف أكبر من 5 ميجابايت');
    expect(api.sendProof).not.toHaveBeenCalled();
  });

  it('asks for the file before sending', async () => {
    const user = userEvent.setup();
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: ar.order.send }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.order.needFile);
    expect(api.sendProof).not.toHaveBeenCalled();
  });

  it('sends a good screenshot once, with the phone and reference, even when tapped twice', async () => {
    const user = userEvent.setup();
    const onSent = vi.fn();
    let release: (v: unknown) => void = () => undefined;
    vi.mocked(api.sendProof).mockImplementation(() => new Promise((r) => (release = r as never)));
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={onSent} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('shot.png', 'image/png', 1000));
    await user.type(screen.getByLabelText(ar.order.reference, { exact: false }), '774512309');
    await user.dblClick(screen.getByRole('button', { name: ar.order.send }));
    expect(api.sendProof).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.sendProof).mock.calls[0]![1]).toMatchObject({ phone: '01012345678', reference: '774512309' });
    release({ status: 'PAYMENT_SUBMITTED' });
    await waitFor(() => expect(onSent).toHaveBeenCalled());
  });

  it('two taps landing before the screen updates still send one proof', async () => {
    const user = userEvent.setup();
    vi.mocked(api.sendProof).mockImplementation(() => new Promise(() => undefined));
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={vi.fn()} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('shot.png', 'image/png', 1000));
    const form = screen.getByRole('button', { name: ar.order.send }).closest('form')!;
    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(api.sendProof).toHaveBeenCalledTimes(1);
  });

  it('a refusal from the API is told by its code, whatever its status', async () => {
    const user = userEvent.setup();
    // The real API sends this as 400 (the old mock said 409); only the code matters.
    vi.mocked(api.sendProof).mockRejectedValue(new ApiError('ORDER_NOT_AWAITING_PAYMENT', 'nope', 400));
    vi.mocked(api.order).mockResolvedValue({ status: 'AWAITING_PAYMENT' } as never);
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={vi.fn()} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('shot.pdf', 'application/pdf', 1000));
    await user.click(screen.getByRole('button', { name: ar.order.send }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.ORDER_NOT_AWAITING_PAYMENT);
  });

  it('an order the office or the clock already moved on is shown as it is now, not as an error', async () => {
    const user = userEvent.setup();
    const onSent = vi.fn();
    vi.mocked(api.sendProof).mockRejectedValue(new ApiError('SHOP_ORDER_EXPIRED', 'expired', 400));
    vi.mocked(api.order).mockResolvedValue({ number: 'SF-1', status: 'EXPIRED' } as never);
    renderIntl(<ProofUpload number="SF-1" phone="01012345678" onSent={onSent} />);
    await user.upload(document.getElementById('proof-file') as HTMLInputElement, file('shot.png', 'image/png', 1000));
    await user.click(screen.getByRole('button', { name: ar.order.send }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(expect.objectContaining({ status: 'EXPIRED' })));
    expect(api.order).toHaveBeenCalledWith('SF-1', '01012345678');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
