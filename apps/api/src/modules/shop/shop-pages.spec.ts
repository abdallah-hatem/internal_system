import { PAGES_EARLIER, SHOP_PAGES } from '../../../prisma/seeds/shop-settings';
import {
  SHOP_VISIT_EVENT_DAYS,
  SHOP_VISIT_MONTHS,
} from '../../shared-contract/shop-stats';

/**
 * What the Delivery & returns page promises (§24, owner 2026-12-26): the buyer tries the item at the door, and it has a
 * one-month warranty against manufacturing defects. Until then an item could be sent back for 14 days.
 */
const RETURNS = {
  en: SHOP_PAGES.deliveryReturnsEn,
  ar: SHOP_PAGES.deliveryReturnsAr,
};

describe('the Delivery & returns page', () => {
  it.each([
    ['en', 'One-month warranty', 'against manufacturing defects'],
    ['ar', 'ضمان لمدة شهر', 'ضد عيوب الصناعة'],
  ] as const)(
    '%s: a month of warranty against manufacturing defects',
    (lang, title, against) => {
      const block = RETURNS[lang]
        .split('\n\n')
        .find((b) => b.startsWith(`${title}\n`));
      expect(block).toContain(against);
      // What it covers and what it does not, both said.
      expect(block!.match(/^- /gm)).toHaveLength(3);
    },
  );

  it.each([
    ['en', 'try the item while you are with the courier'],
    ['ar', 'جرّب المنتج قبل مغادرة مندوب التوصيل'],
  ] as const)('%s: the item is tried at the door', (lang, words) => {
    expect(RETURNS[lang]).toContain(words);
  });

  it.each([
    ['en', 'at checkout', 'product page'],
    ['ar', 'عند إتمام الطلب', 'صفحة المنتج'],
  ] as const)(
    '%s: the fee is seen at checkout, not on a product (owner 2026-12-26)',
    (lang, where, not) => {
      expect(RETURNS[lang]).toContain(where);
      expect(RETURNS[lang]).not.toContain(not);
    },
  );

  it.each([
    [
      'en',
      'You pay nothing, not even the delivery.',
      'nothing is wrong with it and you refuse it, you still pay the delivery fee',
    ],
    [
      'ar',
      'لا تدفع شيئًا، ولا حتى رسوم التوصيل',
      'رفضت الاستلام دون عيب أو خطأ، فتدفع رسوم التوصيل',
    ],
  ] as const)(
    '%s: refused at the door, the buyer pays the delivery unless something is wrong (owner 2026-12-26)',
    (lang, faulty, refused) => {
      expect(RETURNS[lang]).toContain(faulty);
      expect(RETURNS[lang]).toContain(refused);
    },
  );

  it('no page gives 14 days to send an item back, nor a second length for the warranty', () => {
    for (const [page, text] of Object.entries(SHOP_PAGES)) {
      expect([page, /\b14\b|٣٠|١٤|\b30\b/.test(text)]).toEqual([page, false]);
    }
  });

  it('nowhere says that an item cannot come back, and the Terms keep what the law gives', () => {
    for (const text of Object.values(SHOP_PAGES)) {
      expect(text).not.toMatch(
        /no returns|cannot be returned|not returnable|لا يُ?رد ولا يُ?ستبدل|لا يمكن إرجاع/i,
      );
    }
    expect(SHOP_PAGES.termsEn).toContain('rights that Egyptian law gives you');
    expect(SHOP_PAGES.termsAr).toContain('حقوقك كمشترٍ في القانون المصري');
  });
});

/** Visits are counted since 2026-12-27 (§25): the Privacy page says so, and says no less than what is done. */
describe('the Privacy page', () => {
  it.each([
    [
      'privacyEn',
      'How we count visits',
      ['pages', 'buttons', 'searched', 'cart', 'random number'],
      ['name', 'mobile number', 'address', 'order number'],
      [`${SHOP_VISIT_EVENT_DAYS} days`, `${SHOP_VISIT_MONTHS} months`],
    ],
    [
      'privacyAr',
      'كيف نحصي الزيارات',
      ['الصفحات', 'الأزرار', 'البحث', 'السلة', 'رقم عشوائي'],
      ['اسمك', 'رقم هاتفك', 'عنوانك', 'رقم طلبك'],
      [`${SHOP_VISIT_EVENT_DAYS} يومًا`, `${SHOP_VISIT_MONTHS} شهرًا`],
    ],
  ] as const)(
    '%s: what is counted, what it is never kept with, and for as long as the daily job keeps it',
    (page, title, counted, never, kept) => {
      const block = SHOP_PAGES[page]
        .split('\n\n')
        .find((b) => b.startsWith(`${title}\n`));
      for (const words of [...counted, ...never, ...kept])
        expect(block).toContain(words);
    },
  );

  it('no longer says that nothing of the kind is kept, and the seed knows the page that did', () => {
    const said = { privacyEn: /tracking cookies/, privacyAr: /ملفات تتبع/ };
    for (const page of ['privacyEn', 'privacyAr'] as const) {
      expect(SHOP_PAGES[page]).not.toMatch(said[page]);
      // The two newest counted visits already; they lacked the country and city, and what an account keeps (below).
      const [, , ...full] = PAGES_EARLIER[page]!.filter((t) =>
        t.includes('\n'),
      );
      for (const text of full) expect(text).toMatch(said[page]);
      // As it was the day before the details of a guest were kept on the device (180 days), and the day after.
      expect(full.map((t) => t.includes('180'))).toEqual([true, false]);
    }
  });
});

/** Owner 2027-01-02: where a visit seems to come from is kept, and the page says what of it is not. */
describe('the Privacy page on where a visit comes from', () => {
  it.each([
    [
      'privacyEn',
      'We also keep the country and city your connection appears to come from, never your exact location or your internet address.',
    ],
    [
      'privacyAr',
      'ونحفظ أيضًا الدولة والمدينة اللتين يبدو أن اتصالك منهما، ولا نحفظ موقعك الدقيق أو عنوان اتصالك بالإنترنت أبدًا.',
    ],
  ] as const)('%s', (page, sentence) => {
    expect(SHOP_PAGES[page].split(sentence)).toHaveLength(2);
    // The seed knows the page without it, and only that is different.
    expect(PAGES_EARLIER[page]).toContain(
      SHOP_PAGES[page].replace(` ${sentence}`, ''),
    );
    for (const text of PAGES_EARLIER[page]!)
      expect(text).not.toContain(sentence);
  });
});

/** Owner 2026-12-31: delivery details are kept in an account, and the page says so, without how long. */
describe('the Privacy page on what an account keeps', () => {
  it.each([
    [
      'privacyEn',
      'How long we keep it',
      [
        'If you sign in',
        'delivery details',
        'change or remove',
        'account page',
      ],
      /never order|13 months/,
    ],
    [
      'privacyAr',
      'مدة الاحتفاظ بالبيانات',
      ['إذا سجّلت الدخول', 'بيانات التوصيل', 'تعديل', 'حذفها', 'صفحة حسابك'],
      /لم تطلب|13 شهر/,
    ],
  ] as const)(
    '%s: that it is kept and where to change it; the page before is known to the seed',
    (page, title, says, never) => {
      const block = SHOP_PAGES[page]
        .split('\n\n')
        .find((b) => b.startsWith(`${title}\n`));
      for (const words of says) expect(block).toContain(words);
      expect(block).not.toMatch(never);
      // The newest lacks only where a visit comes from (above).
      const [, before] = PAGES_EARLIER[page]!.filter((t) => t.includes('\n'));
      expect(before).not.toContain(
        says[0] === 'If you sign in'
          ? 'save in your account'
          : 'تحفظها في حسابك',
      );
      expect(before.length).toBeGreaterThan(1500);
    },
  );
});

describe('the wordings the seed may replace', () => {
  it.each(Object.keys(PAGES_EARLIER) as (keyof typeof PAGES_EARLIER)[])(
    '%s: none is what the page says now, and none is there twice',
    (page) => {
      const texts = PAGES_EARLIER[page]!;
      expect(texts).not.toContain(SHOP_PAGES[page]);
      expect(new Set(texts).size).toBe(texts.length);
    },
  );

  it.each(['deliveryReturnsEn', 'deliveryReturnsAr'] as const)(
    '%s: the 14 days, both when we called and when the buyer confirms on WhatsApp',
    (page) => {
      const full = PAGES_EARLIER[page]!.filter(
        (t) => t.includes('\n') && /\b14\b/.test(t),
      );
      expect(full.map((t) => /WhatsApp|واتساب/.test(t))).toEqual([true, false]);
      // And the warranty, as it first went live, and before it said who pays for a refused parcel.
      expect(PAGES_EARLIER[page]).toHaveLength(
        PAGES_EARLIER[page]!.filter((t) => !t.includes('\n')).length + 4,
      );
    },
  );
});
