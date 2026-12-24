import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDraft, keepInDraft, readDraft } from './checkout-draft';
import { clearShopSession } from './session';

const KEY = 'sf-checkout-draft';
const pin = { point: { lat: 30.04, lng: 31.23 }, confirmed: true };

/** Owner 2026-12-24, the phone audit: Back, another page, a change of language and a refresh all emptied the checkout. */
describe('what was typed at checkout', () => {
  beforeEach(() => clearDraft());

  it('comes back field by field, only what was typed, for the one who typed it', () => {
    keepInDraft('guest', { input: { name: 'Ahmed' } });
    keepInDraft('guest', { input: { city: 'Nasr City', paymentMethod: 'COD' }, pin });
    keepInDraft('guest', { input: { name: 'Ahmed Ali' } });
    expect(readDraft('guest')).toEqual({ input: { name: 'Ahmed Ali', city: 'Nasr City', paymentMethod: 'COD' }, pin });
  });

  it('a pin that was removed is remembered as removed, and one never touched as nothing', () => {
    keepInDraft('guest', { input: { name: 'Ahmed' } });
    expect(readDraft('guest')).not.toHaveProperty('pin');
    keepInDraft('guest', { pin: null });
    expect(readDraft('guest')).toHaveProperty('pin', null);
  });

  it.each([['a guest', 'guest', 'sid-1'], ['a shopper', 'sid-1', 'guest'], ['another shopper', 'sid-1', 'sid-2']])('of %s is never shown to anyone else, and is gone once somebody else looked', (_who, mine, theirs) => {
    keepInDraft(mine, { input: { name: 'Ahmed', phone: '01012345678' }, pin });
    expect(readDraft(theirs)).toBeNull();
    expect(readDraft(mine)).toBeNull();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('Ahmed');
    keepInDraft(mine, { input: { name: 'Ahmed' } });
    keepInDraft(theirs, { input: { city: 'Giza' } });
    expect(readDraft(theirs)).toEqual({ input: { city: 'Giza' } });
  });

  it('is in this tab only, never on the device, and never holds the hidden field that catches robots', () => {
    keepInDraft('guest', { input: { name: 'Ahmed', website: 'http://spam' } as never });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.getItem(KEY)).not.toContain('spam');
    expect(readDraft('guest')!.input).toEqual({ name: 'Ahmed' });
  });

  it('goes when a shopper signs out', () => {
    keepInDraft('sid-1', { input: { name: 'Ahmed' } });
    clearShopSession();
    expect(readDraft('sid-1')).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['not JSON', '{'],
    ['nothing', 'null'],
    ['a list', '[]'],
    ['no owner', '{"input":{"name":"x"}}'],
    ['no fields', '{"who":"guest"}'],
  ])('rubbish in storage (%s) reads as nothing kept', (_what, raw) => {
    sessionStorage.setItem(KEY, raw);
    expect(readDraft('guest')).toBeNull();
  });

  it('takes back only what the form could have written', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ who: 'guest', input: { name: 7, city: 'Giza', line: null, website: 'x', extra: 'y', paymentMethod: 'CARD' }, pin: { point: { lat: 999, lng: 1 }, confirmed: true } }));
    expect(readDraft('guest')).toEqual({ input: { city: 'Giza' } });
    sessionStorage.setItem(KEY, JSON.stringify({ who: 'guest', input: {}, pin: { point: { lat: 30, lng: 31 }, confirmed: 'yes' } }));
    // Anything but a plain yes is asked again.
    expect(readDraft('guest')!.pin).toEqual({ point: { lat: 30, lng: 31 }, confirmed: false });
  });

  it('storage that is blocked or full never throws, and holds until the page is closed', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    try {
      expect(() => keepInDraft('guest', { input: { name: 'Ahmed' } })).not.toThrow();
      expect(readDraft('guest')?.input.name).toBe('Ahmed');
      expect(() => clearDraft()).not.toThrow();
      expect(readDraft('guest')).toBeNull();
    } finally {
      full.mockRestore();
      blocked.mockRestore();
    }
  });
});
