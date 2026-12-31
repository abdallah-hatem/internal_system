/**
 * The public shop's pure rules (BUSINESS_LOGIC §24): the status table, the
 * proof sniffing, the buyer's messages, the refusals a body can earn, the rate
 * limit and the email that must never fail an order. The money and the stock
 * are tested end to end in 34-business-invariants (TC-INV-97…115).
 */
import { ExecutionContext, HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { ShopOrderStatus, ShopPaymentMethod } from '@prisma/client';

import {
  SHOP_HOLD_MINUTES,
  shopOrderStatusSchema,
  createShopOrderSchema,
} from '../../shared-contract/shop';
import {
  RateLimitGuard,
  clientIp,
  takeBackAttempt,
} from '../../common/guards/rate-limit.guard';
import { badRequest } from '../../common/api-error';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ShopOfficeController } from './shop-office.controller';
import { ShopPublicController } from './shop-public.controller';
import { ShopEmailService } from './shop-email.service';
import {
  cancelMoney,
  moneyNote,
  readMoneyNote,
  refusedFeePaid,
} from './shop-cancel-money';
import {
  buyerMessage,
  confirmAskText,
  whatsappUrl,
  type MessageOrder,
} from './shop-messages';
import { storeOrigin } from './order-html';
import {
  SHOP_MOVES,
  holdLapsed,
  isLapsed,
  nextStatus,
  paidLate,
  takesProof,
  type ShopAction,
} from './shop-order-status';
import { sniffProof } from './shop-orders.service';
import { parseOrRefuse } from './zod-refusal';

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    const body = (e as HttpException).getResponse() as { code?: string };
    return body.code;
  }
  return undefined;
};

const order = (
  status: ShopOrderStatus,
  paymentMethod: ShopPaymentMethod = 'INSTAPAY',
  over: Partial<{ holdExpiresAt: Date | null; version: number }> = {},
) => ({
  number: 'SF-1234567',
  status,
  paymentMethod,
  holdExpiresAt: new Date(Date.now() + 60_000),
  version: 3,
  ...over,
});

describe('shop order status (§24)', () => {
  it('takes an InstaPay order through proof, payment, shipping and delivery', () => {
    expect(nextStatus(order('PAYMENT_SUBMITTED'), 'payment-received', 3)).toBe(
      'PAID',
    );
    expect(
      nextStatus(order('PAID', 'INSTAPAY', { holdExpiresAt: null }), 'ship', 3),
    ).toBe('SHIPPED');
    expect(
      nextStatus(
        order('SHIPPED', 'INSTAPAY', { holdExpiresAt: null }),
        'deliver',
        3,
      ),
    ).toBe('DELIVERED');
  });

  it('never ships what is unpaid (InstaPay) or unconfirmed (COD)', () => {
    for (const s of ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED'] as const) {
      expect(codeOf(() => nextStatus(order(s), 'ship', 3))).toBe(
        'SHOP_ORDER_WRONG_STATUS',
      );
    }
    expect(
      codeOf(() =>
        nextStatus(order('AWAITING_CONFIRMATION', 'COD'), 'ship', 3),
      ),
    ).toBe('SHOP_ORDER_WRONG_STATUS');
  });

  it('keeps each method to its own road', () => {
    // COD has no InstaPay approval; InstaPay is never "refused at the door".
    expect(
      codeOf(() =>
        nextStatus(
          order('AWAITING_CONFIRMATION', 'COD'),
          'payment-received',
          3,
        ),
      ),
    ).toBe('SHOP_ORDER_WRONG_STATUS');
    expect(
      codeOf(() =>
        nextStatus(
          order('SHIPPED', 'INSTAPAY', { holdExpiresAt: null }),
          'returned',
          3,
        ),
      ),
    ).toBe('SHOP_ORDER_WRONG_STATUS');
    expect(
      codeOf(() => nextStatus(order('PAID', 'INSTAPAY'), 'confirm', 3)),
    ).toBe('SHOP_ORDER_WRONG_STATUS');
  });

  it('nothing moves out of a final status, and nothing is cancelled once shipped', () => {
    const actions = Object.keys(SHOP_MOVES) as ShopAction[];
    for (const s of [
      'DELIVERED',
      'RETURNED',
      'CANCELLED',
      'SHIPPED',
    ] as const) {
      for (const a of actions.filter(
        (x) => x !== 'deliver' && x !== 'returned' && x !== 'return',
      )) {
        expect(
          codeOf(() =>
            nextStatus(order(s, 'COD', { holdExpiresAt: null }), a, 3),
          ),
        ).toBeDefined();
      }
    }
    for (const s of [
      'DELIVERED',
      'RETURNED',
      'CANCELLED',
      'EXPIRED',
    ] as const) {
      for (const a of actions) {
        // Owner 2026-12-27: a return "can happen to any finished order".
        if (s === 'DELIVERED' && a === 'return') continue;
        expect(
          codeOf(() =>
            nextStatus(order(s, 'COD', { holdExpiresAt: null }), a, 3),
          ),
        ).toBeDefined();
      }
    }
  });

  it('Return: a delivered order either way, and an InstaPay one still with the courier; nothing else', () => {
    const can = (['INSTAPAY', 'COD'] as const).flatMap((method) =>
      shopOrderStatusSchema.options
        .filter(
          (s) =>
            codeOf(() =>
              nextStatus(
                order(s, method, { holdExpiresAt: null }),
                'return',
                3,
              ),
            ) === undefined,
        )
        .map((s) => `${method} ${s}`),
    );
    expect(can).toEqual([
      'INSTAPAY SHIPPED',
      'INSTAPAY DELIVERED',
      'COD DELIVERED',
    ]);
  });

  it('refuses a stale version before anything else', () => {
    expect(
      codeOf(() =>
        nextStatus(order('PAYMENT_SUBMITTED'), 'payment-received', 2),
      ),
    ).toBe('STALE_VERSION');
  });

  it('expires an unpaid InstaPay order at its deadline, even before the job marks it', () => {
    const lapsed = order('AWAITING_PAYMENT', 'INSTAPAY', {
      holdExpiresAt: new Date(Date.now() - 1),
    });
    expect(isLapsed(lapsed)).toBe(true);
    expect(codeOf(() => nextStatus(lapsed, 'cancel', 3))).toBe(
      'SHOP_ORDER_EXPIRED',
    );
    expect(codeOf(() => nextStatus(order('EXPIRED', 'COD'), 'cancel', 3))).toBe(
      'SHOP_ORDER_EXPIRED',
    );
    // One millisecond before the deadline it is still alive.
    expect(
      isLapsed(
        order('AWAITING_PAYMENT', 'INSTAPAY', {
          holdExpiresAt: new Date(Date.now() + 1000),
        }),
      ),
    ).toBe(false);
    // A held proof stops the clock: no deadline, never lapsed.
    expect(
      isLapsed(order('PAYMENT_SUBMITTED', 'INSTAPAY', { holdExpiresAt: null })),
    ).toBe(false);
    // A paid order is not on a clock at all, whatever the column still says.
    expect(
      isLapsed(order('PAID', 'INSTAPAY', { holdExpiresAt: new Date(0) })),
    ).toBe(false);
  });

  it('never expires a cash order on the clock: its hold lapses and it can still be confirmed or cancelled (GUESS 2026-12-17)', () => {
    const lapsed = order('AWAITING_CONFIRMATION', 'COD', {
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    expect(isLapsed(lapsed)).toBe(false);
    expect(holdLapsed(lapsed)).toBe(true);
    expect(nextStatus(lapsed, 'confirm', 3)).toBe('CONFIRMED');
    expect(nextStatus(lapsed, 'cancel', 3)).toBe('CANCELLED');
    // Within its 20 minutes the hold stands.
    expect(
      holdLapsed(
        order('AWAITING_CONFIRMATION', 'COD', {
          holdExpiresAt: new Date(Date.now() + 60_000),
        }),
      ),
    ).toBe(false);
    // A confirmed order has no hold on a clock.
    expect(
      holdLapsed(order('CONFIRMED', 'COD', { holdExpiresAt: new Date(0) })),
    ).toBe(false);
  });

  describe('a picture after the time to pay ran out (2026-12-24)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const now = new Date('2026-12-24T12:00:00Z');
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const take = (
      status: Parameters<typeof order>[0],
      method: 'INSTAPAY' | 'COD',
      holdExpiresAt: Date | null,
    ) =>
      codeOf(() => takesProof(order(status, method, { holdExpiresAt }), now));

    it('is taken as late for 7 days, whether or not the clock marked the order', () => {
      expect(
        takesProof(
          order('AWAITING_PAYMENT', 'INSTAPAY', { holdExpiresAt: ago(-1) }),
          now,
        ),
      ).toBe('IN_TIME');
      for (const status of ['AWAITING_PAYMENT', 'EXPIRED'] as const) {
        for (const late of [0, 7 * DAY - 1]) {
          expect(
            takesProof(
              order(status, 'INSTAPAY', { holdExpiresAt: ago(late) }),
              now,
            ),
          ).toBe('LATE');
        }
        expect(take(status, 'INSTAPAY', ago(7 * DAY))).toBe(
          'SHOP_ORDER_EXPIRED',
        );
      }
      // No deadline kept on the row: nothing to count the days from.
      expect(take('EXPIRED', 'INSTAPAY', null)).toBe('SHOP_ORDER_EXPIRED');
    });

    it('is taken for nothing else: cancelled, already sent, paid, or a cash order', () => {
      for (const s of [
        'CANCELLED',
        'PAYMENT_SUBMITTED',
        'PAID',
        'SHIPPED',
        'DELIVERED',
      ] as const) {
        expect(take(s, 'INSTAPAY', ago(DAY))).toBe(
          'ORDER_NOT_AWAITING_PAYMENT',
        );
      }
      for (const s of ['EXPIRED', 'AWAITING_CONFIRMATION'] as const) {
        expect(take(s, 'COD', ago(DAY))).toBe('ORDER_NOT_AWAITING_PAYMENT');
      }
    });

    it('is read from the history: expired, then a picture', () => {
      const h = (...s: ShopOrderStatus[]) =>
        paidLate(s.map((status) => ({ status })));
      expect(h('AWAITING_PAYMENT', 'EXPIRED', 'PAYMENT_SUBMITTED')).toBe(true);
      expect(
        h('AWAITING_PAYMENT', 'EXPIRED', 'PAYMENT_SUBMITTED', 'PAID'),
      ).toBe(true);
      expect(h('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED')).toBe(false);
      // Sent in time, not found, and then the time ran out: never late.
      expect(h('PAYMENT_SUBMITTED', 'AWAITING_PAYMENT', 'EXPIRED')).toBe(false);
      expect(h()).toBe(false);
    });

    it('not found: a late one is expired again, one in time gets its minutes back', () => {
      const sent = order('PAYMENT_SUBMITTED', 'INSTAPAY', {
        holdExpiresAt: null,
      });
      expect(nextStatus(sent, 'payment-not-found', 3)).toBe('AWAITING_PAYMENT');
      const late = { ...sent, paidLate: true };
      expect(nextStatus(late, 'payment-not-found', 3)).toBe('EXPIRED');
      expect(nextStatus(late, 'payment-received', 3)).toBe('PAID');
      expect(nextStatus(late, 'cancel', 3)).toBe('CANCELLED');
    });
  });

  it('holds for 20 minutes (owner 2026-12-17)', () => {
    expect(SHOP_HOLD_MINUTES).toBe(20);
  });
});

describe('sniffProof — the file is what its bytes say, not its name', () => {
  it('knows the formats a phone produces', () => {
    expect(
      sniffProof(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    ).toBe('image/jpeg');
    expect(
      sniffProof(
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
        ]),
      ),
    ).toBe('image/png');
    expect(sniffProof(Buffer.from('RIFF\0\0\0\0WEBP'))).toBe('image/webp');
    expect(sniffProof(Buffer.from('\0\0\0\x18ftypheic'))).toBe('image/heic');
    expect(sniffProof(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
  });
  it('refuses everything else — an executable named .png, text, nothing', () => {
    expect(sniffProof(Buffer.from('MZ\x90\0\x03\0\0\0'))).toBeNull();
    expect(
      sniffProof(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')),
    ).toBeNull();
    expect(sniffProof(Buffer.from('RIFF\0\0\0\0WAVE'))).toBeNull();
    expect(sniffProof(Buffer.alloc(0))).toBeNull();
  });
});

describe('buyer messages', () => {
  const ctx = {
    instapay: { address: 'sf@instapay', accountName: 'S and F' },
    brandEn: 'S&F',
    brandAr: 'S&F',
  };
  const base = {
    number: 'SF-1234567',
    paymentMethod: 'INSTAPAY' as const,
    buyerName: 'Ali',
    buyerPhone: '01012345678',
    total: '1575',
    reason: null,
  };

  it("writes in the order's language and names the order and the total", () => {
    const en = buyerMessage(
      { ...base, locale: 'en', status: 'AWAITING_PAYMENT' },
      ctx,
    );
    expect(en.text).toContain('SF-1234567');
    expect(en.text).toContain('1,575.00 EGP');
    expect(en.text).toContain('sf@instapay');
    const ar = buyerMessage(
      { ...base, locale: 'ar', status: 'AWAITING_PAYMENT' },
      ctx,
    );
    expect(ar.text).toContain('جنيه');
    expect(ar.text).not.toContain('EGP');
  });

  describe('asking a cash order to confirm on WhatsApp', () => {
    const link =
      'https://shop.example/ar/confirm/SF-1234567#' + 'aB3'.repeat(5) + 'x';
    const order = {
      number: 'SF-1234567',
      buyerName: 'Ali',
      total: '2625',
      governorate: 'CAI',
      city: 'Nasr City',
      addressLine: '12 Abbas El Akkad St',
      lines: [
        { name: 'Y30 headset', nameAr: 'سماعة Y30', qty: 1 },
        { name: 'Leg bag', nameAr: null, qty: 2 },
      ],
    };

    it('says what is bought, the cash to pay, where it goes, and the link alone on its line', () => {
      const en = confirmAskText({ ...order, locale: 'en' }, ctx, link);
      expect(en).toContain('• Y30 headset × 1\n• Leg bag × 2');
      expect(en).toContain('*Order SF-1234567*');
      expect(en).toContain('💵 *2,625.00 EGP* in cash on delivery');
      expect(en).toContain('📍 Cairo, Nasr City, 12 Abbas El Akkad St');
      expect(en.split('\n')).toContain(link);
      const ar = confirmAskText({ ...order, locale: 'ar' }, ctx, link);
      // A product with no Arabic name is said by the name it has.
      expect(ar).toContain('\u200f• سماعة Y30 × 1\n\u200f• Leg bag × 2');
      expect(ar).toContain('القاهرة، Nasr City');
      expect(ar.split('\n')).toContain(link);
      expect(ar).toContain('💵 *2,625.00 جنيه* نقدًا عند الاستلام');
      expect(ar).not.toContain('EGP');
    });

    it('is a few short blocks, with every bold and italic closed on its own line', () => {
      for (const locale of ['ar', 'en']) {
        const text = confirmAskText({ ...order, locale }, ctx, link);
        const blocks = text.split('\n\n');
        expect(blocks).toHaveLength(6);
        // What to press and the link are one block, the last but one: nothing between them.
        expect(blocks[4]).toMatch(/^✅ \*[^*\n]+\*\n/);
        expect(blocks[4].endsWith(`\n${link}`)).toBe(true);
        for (const line of text.split('\n').filter((l) => l !== link)) {
          expect(line.split('*').length % 2).toBe(1);
          expect(line.split('_').length % 2).toBe(1);
        }
      }
    });

    it('never says the items are held, nor that we will call', () => {
      for (const locale of ['ar', 'en'])
        expect(confirmAskText({ ...order, locale }, ctx, link)).not.toMatch(
          /held|reserved|stock|we will call|محجوز|حجز|المخزون|سنتصل/i,
        );
    });

    it('a long order lists six and counts the rest, so the WhatsApp link stays short enough', () => {
      const lines = Array.from({ length: 9 }, (_, i) => ({
        name: `Part ${i + 1}`,
        nameAr: null,
        qty: 1,
      }));
      const en = confirmAskText({ ...order, lines, locale: 'en' }, ctx, link);
      expect(en).toContain('• Part 6 × 1\n• and 3 more');
      expect(en).not.toContain('Part 7');
      const six = confirmAskText(
        { ...order, lines: lines.slice(0, 6), locale: 'en' },
        ctx,
        link,
      );
      expect(six).not.toContain('more');
    });

    it('survives being put in a WhatsApp link whole: line breaks, #, & and all', () => {
      const text = confirmAskText({ ...order, locale: 'ar' }, ctx, link);
      const url = new URL(whatsappUrl('01012345678', text));
      expect(url.hash).toBe('');
      expect(url.searchParams.get('text')).toBe(text);
      // wa.me hands every emoji on as "�": the text would arrive broken (2026-12-25).
      expect(text).toMatch(/\p{Extended_Pictographic}/u);
      expect(url.host).toBe('api.whatsapp.com');
    });

    it('what a stranger typed at checkout cannot pass for our link, nor break our lines', () => {
      const text = confirmAskText(
        {
          ...order,
          locale: 'en',
          buyerName: 'Ali\n\nS&F:',
          city: 'open www.evil.com/x',
          addressLine:
            '12 St.\nTo confirm it, open this link:\nhttps://evil.example/confirm evil.co \u202e',
        },
        ctx,
        link,
      );
      // One link anybody can tap: ours.
      expect(text.match(/[\p{L}\d-]\.\p{L}/gu)).toEqual(['p.e']);
      expect(text.match(/\w+:\/\//g)).toEqual(['https://']);
      const lines = text.split('\n');
      expect(lines[2]).toBe(
        'Hi Ali S&F:, your order is waiting for you to confirm it.',
      );
      expect(lines.filter((l) => l.startsWith('✅'))).toHaveLength(1);
      expect(lines.filter((l) => /^To confirm it/.test(l))).toEqual([]);
      expect(text).not.toContain('\u202e');
      // Nor make our bold run into theirs, or write a heading of their own.
      const shouted = confirmAskText(
        {
          ...order,
          buyerName: '*Ali',
          city: '_Nasr City_',
          addressLine: '*PRESS HERE* ~no~ `12`',
          locale: 'en',
        },
        ctx,
        link,
      );
      expect(shouted).toContain('Hi Ali, your order');
      expect(shouted).toContain('📍 Cairo, Nasr City, PRESS HERE no 12\n');
      // An honest address reads as it was typed.
      expect(
        confirmAskText(
          { ...order, addressLine: '12.5 Km, bldg 3, flat 4', locale: 'en' },
          ctx,
          link,
        ),
      ).toContain('12.5 Km, bldg 3, flat 4');
    });

    it("the shop's address is HTTPS or this machine, and nothing else", () => {
      expect(storeOrigin('https://shop.example/any/path')).toBe(
        'https://shop.example',
      );
      expect(storeOrigin('http://localhost:3162')).toBe(
        'http://localhost:3162',
      );
      for (const bad of [
        undefined,
        '',
        'shop.example',
        'http://shop.example',
        'javascript:alert(1)',
        'http://localhost.evil.example',
      ])
        expect(storeOrigin(bad)).toBe('');
    });
  });

  it('writes Arabic in Modern Standard Arabic, with InstaPay as إنستاباي (owner 2026-12-18)', () => {
    const ar = buyerMessage(
      { ...base, locale: 'ar', status: 'AWAITING_PAYMENT' },
      ctx,
    );
    expect(ar.text).toContain('عبر إنستاباي');
    expect(ar.text).not.toContain('InstaPay');
    expect(ar.text.startsWith('مرحبًا Ali،')).toBe(true);
    // The full colloquial scan is apps/site/src/lib/msa-words.test.ts, which reads this file.
  });

  it('an expired order is cancelled — the buyer is never told its items were held and went back', () => {
    for (const locale of ['ar', 'en']) {
      const m = buyerMessage({ ...base, locale, status: 'EXPIRED' }, ctx);
      expect(m.text).not.toMatch(
        /back on sale|held|reserved|stock|المخزون|محجوز|حجز/i,
      );
      expect(m.text).toMatch(/cancelled|أُلغي/);
    }
  });

  it('expired: says not to pay again, where to send the picture, and still how to order again', () => {
    const en = buyerMessage({ ...base, locale: 'en', status: 'EXPIRED' }, ctx);
    expect(en.text).toMatch(/already transferred, do not pay again/);
    expect(en.text).toMatch(/order page.*WhatsApp/);
    expect(en.text).toMatch(/did not pay, you can order again/);
    const ar = buyerMessage({ ...base, locale: 'ar', status: 'EXPIRED' }, ctx);
    expect(ar.text).toContain('فلا تدفع مرة أخرى');
    expect(ar.text).toContain('واتساب');
    // The office looked and did not find it: the reason comes first.
    const looked = buyerMessage(
      { ...base, locale: 'en', status: 'EXPIRED', reason: 'Nothing arrived' },
      ctx,
    );
    expect(looked.text).toContain('could not find your transfer');
    expect(looked.text).toContain('Nothing arrived');
    // A cash order had no transfer.
    const cash = buyerMessage(
      { ...base, locale: 'en', status: 'EXPIRED', paymentMethod: 'COD' },
      ctx,
    );
    expect(cash.text).not.toMatch(/transfer|pay again/);
  });

  it('a late picture: received after the time, being checked, do not pay again', () => {
    const late = {
      ...base,
      status: 'PAYMENT_SUBMITTED',
      paidLate: true,
    } as const;
    const en = buyerMessage({ ...late, locale: 'en' }, ctx).text;
    expect(en).toMatch(
      /after the time to pay ran out.*checking.*Do not pay again/,
    );
    expect(buyerMessage({ ...late, locale: 'ar' }, ctx).text).toMatch(
      /بعد انتهاء مهلة الدفع.*لا تدفع مرة أخرى/,
    );
    const onTime = buyerMessage(
      { ...base, locale: 'en', status: 'PAYMENT_SUBMITTED' },
      ctx,
    ).text;
    expect(onTime).not.toMatch(/ran out|again/);
  });

  it('names the time to pay by, in Cairo, on the payment message and after "not found"', () => {
    // 12:45 UTC in December is 14:45 in Cairo.
    const payBy = new Date('2026-12-24T12:45:00Z');
    for (const reason of [null, 'Nothing arrived']) {
      const at = {
        ...base,
        status: 'AWAITING_PAYMENT',
        reason,
        payBy,
      } as const;
      expect(buyerMessage({ ...at, locale: 'en' }, ctx).text).toMatch(
        /before Thu,? 24 Dec,? 14:45/,
      );
      // Latin digits in Arabic too.
      expect(buyerMessage({ ...at, locale: 'ar' }, ctx).text).toMatch(
        /قبل [^\n]*24[^\n]*2:45/,
      );
    }
  });

  it('gives the reason when the payment was not found or the order cancelled', () => {
    for (const status of ['AWAITING_PAYMENT', 'CANCELLED'] as const) {
      const m = buyerMessage(
        { ...base, locale: 'en', status, reason: 'Nothing arrived' },
        ctx,
      );
      expect(m.text).toContain('Nothing arrived');
      if (status === 'AWAITING_PAYMENT') {
        expect(m.text).toContain('do not pay again');
        expect(m.text).not.toContain('Pay 1,');
      }
    }
  });

  it('cancelled: says what happened to the money, on its own line after the reason, or nothing for cash', () => {
    const told = (
      locale: string,
      cancelMoney: MessageOrder['cancelMoney'],
      reason: string | null = 'Sold out',
    ) =>
      buyerMessage(
        { ...base, locale, status: 'CANCELLED', reason, cancelMoney },
        ctx,
      ).text.split('\n');
    // Hi / what happened / the money / the signature.
    expect(told('en', 'REFUNDED').slice(1, 3)).toEqual([
      'Your order SF-1234567 was cancelled: Sold out',
      'We sent 1,575.00 EGP back to you by InstaPay.',
    ]);
    expect(told('ar', 'REFUNDED')[2]).toContain('1,575.00 جنيه');
    // Nothing was recorded, so no figure is claimed.
    for (const locale of ['en', 'ar']) {
      expect(told(locale, 'SENT_BACK')[2]).not.toMatch(/\d/);
      expect(told(locale, 'IF_SENT')[2]).toContain('SF-1234567');
      expect(told(locale, 'IF_SENT')[2]).toMatch(/WhatsApp|واتساب/);
      expect(told(locale, null)).toHaveLength(3);
      expect(told(locale, 'IF_SENT', null)).toHaveLength(4);
    }
    expect(told('en', 'SENT_BACK')[2]).toMatch(/sent .* back to you/);
  });

  it('refused at the door: says the delivery is all they paid, and only when they did', () => {
    const told = (locale: string, refusedFeeEgp: string | null) =>
      buyerMessage({ ...base, locale, status: 'RETURNED', refusedFeeEgp }, ctx)
        .text;
    expect(told('en', '75.00')).toContain(
      'You paid only the delivery fee: 75.00 EGP.',
    );
    expect(told('ar', '75.00')).toContain('دفعت رسوم التوصيل فقط: 75.00 جنيه.');
    expect(told('en', null)).not.toMatch(/fee|paid/);
    expect(told('ar', null)).not.toContain('رسوم');
  });

  it('has a message for every status the buyer can reach, in both languages', () => {
    for (const status of shopOrderStatusSchema.options) {
      for (const locale of ['ar', 'en']) {
        const m = buyerMessage({ ...base, locale, status }, ctx);
        expect(m.subject).toContain(base.number);
        expect(m.text).toContain(base.number);
      }
    }
  });

  it('links WhatsApp to the Egyptian number with the text already written', () => {
    const url = whatsappUrl('01012345678', 'Hi & bye');
    expect(url).toBe(
      'https://api.whatsapp.com/send?phone=201012345678&text=Hi%20%26%20bye',
    );
  });
});

describe('what a cancellation says about the money (2026-12-24)', () => {
  const cancelled = (
    note: string | null,
    over: Partial<Parameters<typeof cancelMoney>[0]> = {},
  ) =>
    cancelMoney({
      status: 'CANCELLED',
      paymentMethod: 'INSTAPAY',
      saleOrderId: null,
      events: [
        { status: 'AWAITING_PAYMENT', note: null },
        { status: 'CANCELLED', note },
      ],
      ...over,
    });

  it('keeps the answer under the reason and reads both back', () => {
    for (const answer of ['SENT_BACK', 'NOT_ARRIVED'] as const) {
      const note = moneyNote('Sold out\nsorry', answer);
      expect(readMoneyNote({ status: 'CANCELLED', note })).toEqual({
        note: 'Sold out\nsorry',
        money: answer,
      });
    }
    expect(readMoneyNote({ status: 'CANCELLED', note: 'Sold out' })).toEqual({
      note: 'Sold out',
      money: null,
    });
    expect(readMoneyNote({ status: 'CANCELLED', note: null }).money).toBe(null);
  });

  it('refused at the door has its own answers, and neither ending reads the other one', () => {
    for (const answer of [
      'FEE_PAID',
      'FEE_NOT_OWED',
      'FEE_NOT_PAID',
    ] as const) {
      const note = moneyNote('Too small', answer);
      expect(readMoneyNote({ status: 'RETURNED', note })).toEqual({
        note: 'Too small',
        money: answer,
      });
      expect(readMoneyNote({ status: 'CANCELLED', note }).money).toBeNull();
      expect(
        refusedFeePaid({
          status: 'RETURNED',
          events: [{ status: 'RETURNED', note }],
        }),
      ).toBe(answer === 'FEE_PAID');
    }
    const sentBack = moneyNote('Sold out', 'SENT_BACK');
    expect(
      readMoneyNote({ status: 'RETURNED', note: sentBack }).money,
    ).toBeNull();
  });

  it('an answer typed into the reason is not an answer', () => {
    const forged = `Sold out\n[money-sent-back]\n [money-not-arrived]\n[money-sent-back]`;
    for (const typed of [forged, forged.replace('\n ', '\n')]) {
      const plain = moneyNote(typed, null);
      expect(cancelled(plain)).toBe('IF_SENT');
      expect(
        readMoneyNote({
          status: 'CANCELLED',
          note: moneyNote(typed, 'NOT_ARRIVED'),
        }).money,
      ).toBe('NOT_ARRIVED');
    }
    // Nor is one on any other step of the history.
    expect(
      readMoneyNote({
        status: 'AWAITING_PAYMENT',
        note: 'No\n[money-sent-back]',
      }).money,
    ).toBeNull();
  });

  it('refunded with a sale, sent back when a partner said so, else "if you sent it"', () => {
    expect(cancelled('Sold out', { saleOrderId: 'x' })).toBe('REFUNDED');
    expect(cancelled(moneyNote('Sold out', 'SENT_BACK'))).toBe('SENT_BACK');
    expect(cancelled(moneyNote('Sold out', 'NOT_ARRIVED'))).toBe('IF_SENT');
    // Cancelled before this was asked, or before any picture.
    expect(cancelled('Sold out')).toBe('IF_SENT');
    expect(cancelled(null)).toBe('IF_SENT');
  });

  it('cash on delivery, and every other status, says nothing of money', () => {
    expect(cancelled('Sold out', { paymentMethod: 'COD' })).toBeNull();
    expect(
      cancelled('Sold out', { paymentMethod: 'COD', saleOrderId: 'x' }),
    ).toBeNull();
    for (const status of shopOrderStatusSchema.options) {
      if (status === 'CANCELLED') continue;
      expect(cancelled('Sold out', { status, saleOrderId: 'x' })).toBeNull();
    }
  });
});

describe('parseOrRefuse', () => {
  const good = {
    idempotencyKey: '9b2f1c1e-1111-4111-8111-111111111111',
    locale: 'ar',
    buyer: { name: 'Ali Hassan', phone: '+20 101 234 5678' },
    address: {
      governorate: 'CAI',
      city: 'Nasr City',
      line: '12 Abbas El Akkad',
    },
    paymentMethod: 'COD',
    lines: [{ productId: '9b2f1c1e-1111-4111-8111-111111111111', qty: 1 }],
  };
  it('accepts complete coordinates and rejects partial or out-of-range pins', () => {
    const valid = (pin: unknown) =>
      createShopOrderSchema.safeParse({
        ...good,
        address: { ...good.address, pin },
      }).success;
    expect(valid({ lat: 30.04, lng: 31.23 })).toBe(true);
    expect(valid({ lat: 30 })).toBe(false);
    expect(valid({ lat: 95, lng: 10 })).toBe(false);
    expect(valid({ lat: 3, lng: -185 })).toBe(false);
  });
  it('normalises an Egyptian mobile however it was typed', () => {
    expect(parseOrRefuse(createShopOrderSchema, good).buyer.phone).toBe(
      '01012345678',
    );
  });
  it('says PHONE_INVALID for a phone that is not one, not a generic failure', () => {
    for (const phone of ['0201234567', '01312345678', '1234', '']) {
      expect(
        codeOf(() =>
          parseOrRefuse(createShopOrderSchema, {
            ...good,
            buyer: { ...good.buyer, phone },
          }),
        ),
      ).toBe('PHONE_INVALID');
    }
  });
  it('takes a mobile in English digits only (owner 2026-12-24): Arabic and Persian ones are refused, never converted', () => {
    for (const phone of ['٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸', '0101234567٨']) {
      expect(
        codeOf(() =>
          parseOrRefuse(createShopOrderSchema, {
            ...good,
            buyer: { ...good.buyer, phone },
          }),
        ),
      ).toBe('PHONE_INVALID');
    }
  });
  it('refuses zero, negative and fractional quantities, and an empty cart', () => {
    for (const lines of [
      [],
      [{ ...good.lines[0], qty: 0 }],
      [{ ...good.lines[0], qty: -1 }],
      [{ ...good.lines[0], qty: 1.5 }],
    ]) {
      expect(
        codeOf(() => parseOrRefuse(createShopOrderSchema, { ...good, lines })),
      ).toBe('VALIDATION_FAILED');
    }
  });
  it('drops a price the cart sent: it is never read', () => {
    const parsed = parseOrRefuse(createShopOrderSchema, {
      ...good,
      totalEgp: '1.00',
      lines: [{ ...good.lines[0], unitPrice: 1 }],
    }) as Record<string, unknown>;
    expect(parsed.totalEgp).toBeUndefined();
    expect(
      (parsed.lines as Record<string, unknown>[])[0].unitPrice,
    ).toBeUndefined();
  });
});

describe('RateLimitGuard', () => {
  const ctxFor = (ip: string, handler = () => undefined) =>
    ({
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-forwarded-for': ip },
          method: 'POST',
          route: { path: '/x' },
        }),
      }),
    }) as unknown as ExecutionContext;
  const guard = (env: Record<string, string> = {}) => {
    const reflector = new Reflector();
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue({ limit: 3, windowMs: 60_000 });
    return new RateLimitGuard(reflector, {
      get: (k: string) => env[k],
    } as unknown as ConfigService);
  };

  it('lets the limit through and refuses the next, with a code', () => {
    const g = guard();
    for (let i = 0; i < 3; i++)
      expect(g.canActivate(ctxFor('41.1.1.1'))).toBe(true);
    let thrown: HttpException | undefined;
    try {
      g.canActivate(ctxFor('41.1.1.1'));
    } catch (e) {
      thrown = e as HttpException;
    }
    expect(thrown?.getStatus()).toBe(429);
    expect((thrown?.getResponse() as { code: string }).code).toBe(
      'TOO_MANY_REQUESTS',
    );
    // Another address has its own count.
    expect(g.canActivate(ctxFor('41.2.2.2'))).toBe(true);
  });

  it('does not count this machine outside production, and does in production', () => {
    const dev = guard();
    for (let i = 0; i < 10; i++)
      expect(dev.canActivate(ctxFor('127.0.0.1'))).toBe(true);
    const prod = guard({ NODE_ENV: 'production' });
    for (let i = 0; i < 3; i++) prod.canActivate(ctxFor('127.0.0.1'));
    expect(() => prod.canActivate(ctxFor('127.0.0.1'))).toThrow(HttpException);
  });

  describe('an attempt taken back (the price moved, not the buyer)', () => {
    const attempt = (g: RateLimitGuard, ip = '41.1.1.1') => {
      const ctx = ctxFor(ip);
      const req = ctx.switchToHttp().getRequest<object>();
      const same = {
        ...ctx,
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext;
      const allowed = codeOf(() => g.canActivate(same)) === undefined;
      return { allowed, takeBack: () => takeBackAttempt(req) };
    };

    it('does not count towards the limit', () => {
      const g = guard();
      attempt(g).takeBack();
      attempt(g).takeBack();
      for (let i = 0; i < 3; i++) expect(attempt(g).allowed).toBe(true);
      expect(attempt(g).allowed).toBe(false);
    });

    it('is taken back once, and a refused call has nothing to take back', () => {
      const g = guard();
      const first = attempt(g);
      attempt(g);
      attempt(g);
      const over = attempt(g);
      expect(over.allowed).toBe(false);
      over.takeBack();
      expect(attempt(g).allowed).toBe(false);
      first.takeBack();
      first.takeBack();
      expect(attempt(g).allowed).toBe(true);
      expect(attempt(g).allowed).toBe(false);
    });

    it('is capped, so a script sending a wrong total is stopped too', () => {
      const g = guard();
      let through = 0;
      for (let i = 0; i < 50; i++) {
        const a = attempt(g);
        if (a.allowed) through++;
        a.takeBack();
      }
      expect(through).toBe(6); // the limit of 3, and 3 taken back
      expect(attempt(g, '41.2.2.2').allowed).toBe(true);
    });

    it('is what checkout does for PRICE_CHANGED, and for no other refusal', async () => {
      const g = guard();
      const place = async (code: string) => {
        const ctx = ctxFor('41.3.3.3');
        const req = {
          ...ctx.switchToHttp().getRequest<object>(),
          get: () => undefined,
          protocol: 'http',
        };
        g.canActivate({
          ...ctx,
          switchToHttp: () => ({ getRequest: () => req }),
        } as unknown as ExecutionContext);
        const controller = new ShopPublicController(
          { get: () => 'http://api.test' } as unknown as ConfigService,
          {} as never,
          {} as never,
          { place: () => Promise.reject(badRequest(code, code)) } as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
        );
        await expect(
          controller.place({}, req as never, {} as never),
        ).rejects.toMatchObject({ response: { code } });
      };
      await place('PRICE_CHANGED');
      await place('PRICE_CHANGED');
      for (let i = 0; i < 3; i++) await place('NOT_ENOUGH_STOCK');
      await expect(place('NOT_ENOUGH_STOCK')).rejects.toMatchObject({
        response: { code: 'TOO_MANY_REQUESTS' },
      });
    });
  });

  it('reads the first forwarded hop', () => {
    expect(
      clientIp({
        headers: { 'x-forwarded-for': '41.1.1.1, 10.0.0.1' },
        ip: '10.0.0.2',
      }),
    ).toBe('41.1.1.1');
    expect(clientIp({ headers: {}, ip: '10.0.0.2' })).toBe('10.0.0.2');
  });
});

describe('ShopEmailService — an email never fails the order', () => {
  const service = (env: Record<string, string>) =>
    new ShopEmailService({
      get: (k: string) => env[k],
    } as unknown as ConfigService);
  const on = {
    SHOP_EMAIL_API_KEY: 're_test',
    SHOP_EMAIL_FROM: 'S&F <orders@example.com>',
  };
  afterEach(() => jest.restoreAllMocks());

  it('is off without both settings, and sends nothing', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    expect(await service({}).send('a@b.co', 's', 't')).toBe(false);
    expect(
      await service({ SHOP_EMAIL_API_KEY: 'k' }).send('a@b.co', 's', 't'),
    ).toBe(false);
    expect(await service(on).send(null, 's', 't')).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reports a refusal or a network failure as false, never a throw', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('no', { status: 422 }));
    expect(await service(on).send('a@b.co', 's', 't')).toBe(false);
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNRESET'));
    expect(await service(on).send('a@b.co', 's', 't')).toBe(false);
  });

  it('sends through Resend when configured', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    expect(await service(on).send('a@b.co', 'Order SF-1', 'Hello')).toBe(true);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init?.body as string)).toEqual({
      from: 'S&F <orders@example.com>',
      to: ['a@b.co'],
      subject: 'Order SF-1',
      text: 'Hello',
    });
  });
});

describe("GET /shop/orders/summary — today's online sales, core partners only", () => {
  const guard = new RolesGuard(new Reflector());
  const call = (role: string | undefined) => {
    const ctx = {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the handler is only a key the reflector reads metadata from
      getHandler: () => ShopOfficeController.prototype.summary,
      getClass: () => ShopOfficeController,
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { id: 'u', role } : undefined }),
      }),
    } as unknown as ExecutionContext;
    try {
      return guard.canActivate(ctx);
    } catch (e) {
      const err = e as HttpException;
      return {
        status: err.getStatus(),
        code: (err.getResponse() as { code?: string }).code,
      };
    }
  };

  it('lets a core partner in', () => {
    expect(call('CORE_PARTNER')).toBe(true);
  });

  it('refuses every other role, and nobody, with a code', () => {
    for (const role of [
      'TEMP_INVESTOR',
      'ADMIN_SUPPORT',
      'SHOP_OWNER_PORTAL',
      undefined,
    ]) {
      expect(call(role)).toEqual({ status: 403, code: 'ROLE_NOT_ALLOWED' });
    }
  });

  it('is routed before /:id, so "summary" is never read as an order id', () => {
    const methods = Object.getOwnPropertyNames(ShopOfficeController.prototype);
    expect(methods.indexOf('summary')).toBeGreaterThan(-1);
    expect(methods.indexOf('summary')).toBeLessThan(methods.indexOf('detail'));
  });
});
