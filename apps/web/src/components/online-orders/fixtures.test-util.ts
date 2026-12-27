import type { OfficeShopOrder } from '@/shared-contract/shop';

/**
 * A rider's order as the office API returns it, for component tests. A real
 * shape: 2 helmets at 1,100 plus 25 delivery = 2,225.00 EGP, its history from
 * placing, a proof sent (so no hold on a clock).
 */
export function makeOrder(over: Partial<OfficeShopOrder> = {}): OfficeShopOrder {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    number: 'SHOP-2026-00042',
    status: 'PAYMENT_SUBMITTED',
    paymentMethod: 'INSTAPAY',
    createdAt: '2026-12-17T09:00:00.000Z',
    holdExpiresAt: null,
    readAt: '2026-12-17T09:35:00.000Z',
    paidLate: false,
    lateProofUntil: null,
    buyerName: 'Mostafa Adel',
    governorate: 'GIZ',
    city: 'Dokki',
    lines: [
      {
        productId: '22222222-2222-4222-8222-222222222222',
        slug: 'ls2-ff353-helmet',
        name: 'LS2 FF353 helmet',
        nameAr: 'خوذة LS2 FF353',
        image: null,
        qty: 2,
        unitPriceEgp: '1100.00',
        lineTotalEgp: '2200.00',
      },
    ],
    subtotalEgp: '2200.00',
    deliveryFeeEgp: '25.00',
    totalEgp: '2225.00',
    reason: null,
    cancelMoney: null,
    proofsSent: 1,
    timeline: [{ status: 'AWAITING_PAYMENT', at: '2026-12-17T09:00:00.000Z' }],
    version: 7,
    buyerPhone: '01012345678',
    buyerEmail: null,
    addressLine: '12 Tahrir St, flat 4',
    addressNotes: null,
    customerId: null,
    saleOrderId: null,
    saleOrderNo: null,
    unitsHeld: true,
    cashDueEgp: null,
    cashRefusal: null,
    confirmAskedAt: null,
    confirmAskedBy: null,
    confirmAsk: null,
    proofs: [],
    history: [
      { status: 'AWAITING_PAYMENT', at: '2026-12-17T09:00:00.000Z', by: null, note: null, money: null },
      { status: 'PAYMENT_SUBMITTED', at: '2026-12-17T09:30:00.000Z', by: null, note: null, money: null },
    ],
    ...over,
  };
}

export const HELMET = '44444444-4444-4444-8444-444444444444';
export const GLOVES = '55555555-5555-4555-8555-555555555555';

/** What Return and Refused at the door ask about: two helmets and a pair of gloves still out, the fee with us. */
export const stillOut = (over: Partial<NonNullable<OfficeShopOrder['returnable']>> = {}): NonNullable<OfficeShopOrder['returnable']> => ({
  whole: false,
  lines: [
    { saleItemId: HELMET, name: 'LS2 FF353 helmet', nameAr: 'خوذة LS2 FF353', out: 2 },
    { saleItemId: GLOVES, name: 'Gloves', nameAr: 'قفازات', out: 1 },
  ],
  feeEgp: '25.00',
  ...over,
});

export const refusal = (code: string, params: Record<string, string> = {}) =>
  Promise.reject({ response: { status: 400, data: { error: { code, message: 'English fallback', params } } } });
