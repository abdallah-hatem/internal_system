import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepOrderPhone, recentOrders, rememberOrder } from './recent-orders';
import { forgetDetails, rememberDetails, savedDetails } from './saved-details';
import { clearShopSession } from './session';

const KEY = 'sf-details';
const DAY = 24 * 60 * 60e3;
const now = Date.parse('2026-12-27T10:00:00Z');
const buyer = { name: 'Ahmed Mostafa', phone: '01012345678', email: 'a@b.co' };
const address = { governorate: 'CAI' as const, city: 'Nasr City', line: '12 Abbas Street', notes: 'Call first', pin: { lat: 30.05, lng: 31.3 } };

afterEach(() => {
  vi.restoreAllMocks();
  clearShopSession();
});

describe('a guest’s details on this device', () => {
  it('come back whole for the next order', () => {
    rememberDetails(buyer, address, now);
    expect(savedDetails(now)).toEqual({
      input: { name: 'Ahmed Mostafa', phone: '01012345678', email: 'a@b.co', governorate: 'CAI', city: 'Nasr City', line: '12 Abbas Street', notes: 'Call first' },
      pin: { lat: 30.05, lng: 31.3 },
    });
  });

  it('what was left empty comes back empty, never "undefined"', () => {
    rememberDetails({ name: 'Ahmed', phone: '01012345678' }, { governorate: 'CAI', city: 'Giza', line: '12 Main' }, now);
    expect(savedDetails(now)).toMatchObject({ input: { email: '', notes: '' }, pin: null });
  });

  it('the last order’s, not a mix of two', () => {
    rememberDetails(buyer, address, now);
    rememberDetails({ name: 'Mona', phone: '01112345678' }, { governorate: 'GIZ', city: 'Dokki', line: '9 Tahrir' }, now);
    expect(savedDetails(now)).toEqual({ input: { name: 'Mona', phone: '01112345678', email: '', governorate: 'GIZ', city: 'Dokki', line: '9 Tahrir', notes: '' }, pin: null });
  });

  it.each([['179 days', 179, true], ['180 days', 180, false], ['a date two days ahead of the clock', -2, false]])('after %s', (_what, days, there) => {
    rememberDetails(buyer, address, now - days * DAY);
    expect(savedDetails(now) !== null).toBe(there);
    // Too old is taken off the device, not only left out.
    expect(localStorage.getItem(KEY) !== null).toBe(there);
  });

  it.each([
    ['rubbish', '{oops'],
    ['a list', '[]'],
    ['a word', '"x"'],
    ['no address', JSON.stringify({ at: new Date(now).toISOString(), buyer })],
    ['no date', JSON.stringify({ buyer, address })],
    ['a governorate that is none', JSON.stringify({ at: new Date(now).toISOString(), buyer, address: { ...address, governorate: 'XXX' } })],
    ['a name longer than its field', JSON.stringify({ at: new Date(now).toISOString(), buyer: { ...buyer, name: 'x'.repeat(5000) }, address })],
    ['a pin that is nowhere', JSON.stringify({ at: new Date(now).toISOString(), buyer, address: { ...address, pin: { lat: 900, lng: 31 } } })],
  ])('stored %s fills in nothing', (_what, stored) => {
    localStorage.setItem(KEY, stored);
    expect(savedDetails(now)).toBeNull();
  });

  it('Forget takes them and the orders’ phones off the device; the order numbers stay', () => {
    rememberDetails(buyer, address);
    rememberOrder('SF-1234567');
    keepOrderPhone('SF-1234567', buyer.phone);
    forgetDetails();
    expect(savedDetails()).toBeNull();
    expect(recentOrders().map((o) => o.number)).toEqual(['SF-1234567']);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Ahmed|01012345678|Abbas|Nasr|a@b\.co/);
  });

  it('signing out takes everything', () => {
    rememberDetails(buyer, address);
    rememberOrder('SF-1234567');
    keepOrderPhone('SF-1234567', buyer.phone);
    clearShopSession();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Ahmed|01012345678|SF-1234567/);
  });

  it('storage that is blocked or full is as if nothing was kept', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(() => rememberDetails(buyer, address)).not.toThrow();
    expect(() => forgetDetails()).not.toThrow();
  });
});
