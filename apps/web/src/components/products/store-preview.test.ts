import { beforeEach, describe, expect, it, vi } from 'vitest';
import { previewAddress } from './store-preview';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { post } }));

const STORE = 'https://sfmotostore.com';
const PAGE = '/ar/product-preview?slug=b35-headset';

describe('previewAddress — where the product editor’s store frame opens', () => {
  beforeEach(() => post.mockReset());

  it('on the live office: through the gateway with a ticket, asked for on the office’s own address', async () => {
    post.mockResolvedValue({ data: { ticket: '123.abc' } });
    const url = new URL(await previewAddress(STORE, PAGE));
    expect([url.origin, url.pathname]).toEqual([STORE, '/__office']);
    expect([url.searchParams.get('ticket'), url.searchParams.get('to')]).toEqual(['123.abc', PAGE]);
    expect(post.mock.calls).toEqual([[`${window.location.origin}/__store-ticket`]]);
  });

  it('refused, no gateway, or an answer that is not a ticket: the page itself', async () => {
    post.mockRejectedValueOnce(new Error('404'));
    expect(await previewAddress(STORE, PAGE)).toBe(STORE + PAGE);
    for (const data of ['<html>', {}, null, { ticket: 5 }]) {
      post.mockResolvedValueOnce({ data });
      expect(await previewAddress(STORE, PAGE)).toBe(STORE + PAGE);
    }
  });

  it('on this computer there is no gateway, so nothing is asked', async () => {
    expect(await previewAddress('http://localhost:3002', PAGE)).toBe('http://localhost:3002' + PAGE);
    expect(post).not.toHaveBeenCalled();
  });
});
