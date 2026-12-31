import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const again = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath: again }));
import { POST } from './route';

const SECRET = 't'.repeat(40);
const sign = (at: number | string, secret = SECRET) => `${at}.${createHmac('sha256', secret).update(`refresh|${at}`).digest('hex')}`;
const now = () => Math.floor(Date.now() / 1000);
const call = (proof?: string) =>
  POST(new Request('https://shop.test/api/refresh', { method: 'POST', headers: proof === undefined ? {} : { 'x-sf-refresh': proof } }));

describe('the office tells the store that something was saved', () => {
  beforeEach(() => {
    again.mockClear();
    vi.stubEnv('SHOP_TICKET_SECRET', SECRET);
  });

  it('makes every kept page again at its next opening', async () => {
    expect((await call(sign(now()))).status).toBe(204);
    expect(again.mock.calls).toEqual([['/', 'layout']]);
  });

  it.each([
    ['nothing', undefined],
    ['an empty proof', ''],
    ['no signature', String(now())],
    ['another secret', sign(now(), 'x'.repeat(40))],
    ['a time that was changed after signing', `${now()}.${sign(now() - 5).split('.')[1]}`],
    ['an old one, sent again', sign(now() - 120)],
    ['one from the future', sign(now() + 120)],
    ['a time that is no number', sign('soon')],
    ['a signature cut short', sign(now()).slice(0, -2)],
    ['letters outside the alphabet', `${now()}.${'é'.repeat(32)}`],
  ])('refuses %s, and makes nothing again', async (_what, proof) => {
    expect((await call(proof)).status).toBe(403);
    expect(again).not.toHaveBeenCalled();
  });

  it.each(['', 'short'])('refuses everybody when the store has no real secret (%j)', async (secret) => {
    vi.stubEnv('SHOP_TICKET_SECRET', secret);
    expect((await call(sign(now(), secret || 'x'))).status).toBe(403);
    expect(again).not.toHaveBeenCalled();
  });
});
