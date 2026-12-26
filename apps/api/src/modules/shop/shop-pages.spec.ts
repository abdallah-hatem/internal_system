import { PAGES_EARLIER, SHOP_PAGES } from '../../../prisma/seeds/shop-settings';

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
