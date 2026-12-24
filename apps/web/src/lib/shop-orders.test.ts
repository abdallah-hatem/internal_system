import { describe, expect, it } from 'vitest';
import ar from '@/i18n/locales/ar.json';
import { notificationHref } from './notification-href';
import { resolveApiError } from './api-error';
import { holdMinutesLeft, holdState, moneyEffect } from './shop-orders';
import { setAllFees, toDraft, toPayload, validateDraft } from './shop-settings-form';
import type { ShopSettings } from '@/shared-contract/shop';

describe("a shop notification's link", () => {
  it('opens the order itself on Online orders', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    for (const eventType of ['SHOP_ORDER_PLACED', 'SHOP_PAYMENT_PROOF_SENT', 'SHOP_PAYMENT_PROOF_LATE']) {
      expect(notificationHref({ eventType, payloadJson: { shopOrderId: id } })).toBe(`/online-orders?order=${id}`);
      expect(notificationHref({ eventType, payloadJson: {} })).toBe('/online-orders');
    }
  });
});

describe('the hold left on an order', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  it('counts down only while the units are held on a clock', () => {
    const at = '2026-12-17T15:20:00Z';
    expect(holdMinutesLeft({ status: 'AWAITING_PAYMENT', holdExpiresAt: at }, now)).toBe(320);
    expect(holdMinutesLeft({ status: 'AWAITING_CONFIRMATION', holdExpiresAt: at }, now)).toBe(320);
    // Proof sent: the clock no longer runs (plan §3 step 3).
    expect(holdMinutesLeft({ status: 'PAYMENT_SUBMITTED', holdExpiresAt: at }, now)).toBeNull();
    expect(holdMinutesLeft({ status: 'PAID', holdExpiresAt: null }, now)).toBeNull();
  });
  it('is zero once past, never negative', () => {
    expect(holdMinutesLeft({ status: 'AWAITING_PAYMENT', holdExpiresAt: '2026-12-17T09:00:00Z' }, now)).toBe(0);
  });
});

describe('the 20-minute hold, as the office reads it (owner 2026-12-17)', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  it('counts minutes while it runs, for either method', () => {
    expect(holdState({ status: 'AWAITING_PAYMENT', paymentMethod: 'INSTAPAY', holdExpiresAt: at(12.5) }, now)).toEqual({ kind: 'left', minutes: 12 });
    expect(holdState({ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', holdExpiresAt: at(20) }, now)).toEqual({ kind: 'left', minutes: 20 });
  });
  it('an InstaPay order past it has run out; a cash order past it is released, not expired', () => {
    expect(holdState({ status: 'AWAITING_PAYMENT', paymentMethod: 'INSTAPAY', holdExpiresAt: at(-1) }, now)).toEqual({ kind: 'expired' });
    expect(holdState({ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', holdExpiresAt: at(-1) }, now)).toEqual({ kind: 'released' });
    // Under a minute left is still held, not released.
    expect(holdState({ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', holdExpiresAt: at(0.5) }, now)).toEqual({ kind: 'left', minutes: 0 });
  });
  it('nothing on a clock reads none', () => {
    expect(holdState({ status: 'CONFIRMED', paymentMethod: 'COD', holdExpiresAt: null }, now)).toEqual({ kind: 'none' });
    expect(holdState({ status: 'PAYMENT_SUBMITTED', paymentMethod: 'INSTAPAY', holdExpiresAt: null }, now)).toEqual({ kind: 'none' });
  });
  it('confirming a cash order past its hold says the stock is taken again and may be gone', () => {
    const order = { status: 'AWAITING_CONFIRMATION' as const, paymentMethod: 'COD' as const, saleOrderId: null };
    expect(moneyEffect('confirm', { ...order, holdExpiresAt: at(5) }, now)).toBe('confirm');
    expect(moneyEffect('confirm', { ...order, holdExpiresAt: at(-5) }, now)).toBe('confirmLapsed');
  });
});

describe('what cancelling does with money', () => {
  it('depends on how far the order got', () => {
    expect(moneyEffect('cancel', { status: 'AWAITING_PAYMENT', paymentMethod: 'INSTAPAY', saleOrderId: null })).toBe('cancelHold');
    expect(moneyEffect('cancel', { status: 'CONFIRMED', paymentMethod: 'COD', saleOrderId: 'x' })).toBe('cancelSale');
    expect(moneyEffect('cancel', { status: 'PAID', paymentMethod: 'INSTAPAY', saleOrderId: 'x' })).toBe('cancelRefund');
  });
});

describe('SHOP_ORDER_WRONG_STATUS', () => {
  it('names the status in words, not its code', () => {
    const t = (key: string, values?: Record<string, string | number>) =>
      ((ar.errors as unknown as Record<string, string>)[key] ?? `errors.${key}`).replace(/\{(\w+)\}/g, (w, k) => String(values?.[k] ?? w));
    const codeLabel = (kind: string, code: string) =>
      (ar.codes as unknown as Record<string, Record<string, string>>)[kind]?.[code] ?? code;
    const said = resolveApiError(
      { response: { data: { error: { code: 'SHOP_ORDER_WRONG_STATUS', message: 'x', params: { order: 'SHOP-1', status: 'PAID' } } } } },
      t,
      'fb',
      codeLabel as never,
    );
    expect(said).toContain(ar.codes.shopOrderStatus.PAID);
    expect(said).not.toContain('PAID');
  });
});

const SAVED: ShopSettings = {
  ordersOpen: false,
  instapayAddress: '',
  instapayAccountName: '',
  instapayPhone: '',
  instapayLink: null,
  instapayQrUrl: null,
  codEnabled: false,
  codMaxTotalEgp: null,
  freeDeliveryFromEgp: '1500.50',
  deliveryFees: [{ governorate: 'ALX', feeEgp: '60.00', enabled: true }],
  pages: { aboutEn: 'a', aboutAr: 'ب', deliveryReturnsEn: '', deliveryReturnsAr: '', privacyEn: '', privacyAr: '', termsEn: '', termsAr: '' },
};

describe('the shop settings draft', () => {
  it('reads back what was saved: the same settings, every governorate listed', () => {
    const payload = toPayload(toDraft(SAVED));
    expect(payload.deliveryFees).toHaveLength(27);
    expect(payload.deliveryFees.find((f) => f.governorate === 'ALX')).toEqual({ governorate: 'ALX', feeEgp: '60', enabled: true });
    expect(payload.freeDeliveryFromEgp).toBe('1500.50');
    expect(payload.codMaxTotalEgp).toBeNull();
    expect(validateDraft(toDraft(SAVED))).toEqual({});
  });
  it('refuses a page longer than the contract allows', () => {
    const d = toDraft(SAVED);
    d.pages.termsAr = 'x'.repeat(8001);
    expect(validateDraft(d)).toEqual({ 'pages.termsAr': 'tooLong' });
  });
  it('refuses a fee that is not an amount, even when set for all', () => {
    expect(Object.keys(validateDraft(setAllFees(toDraft(SAVED), '60.555')))).toContain('fees.ALX');
  });
  it('a governorate that is off with no fee is sent at 0, never as a blank the API refuses', () => {
    const off = toPayload(toDraft(SAVED)).deliveryFees.find((f) => f.governorate === 'CAI');
    expect(off).toEqual({ governorate: 'CAI', feeEgp: '0', enabled: false });
  });
});
