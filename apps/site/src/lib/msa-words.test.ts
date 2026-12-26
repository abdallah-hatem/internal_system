import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { literals, readMessages, SITE_ROOT, sourceFiles, type Text } from '@/test/buyer-text';

/**
 * The owner's rule (2026-12-18): "I want normal arabic not egyptian arabic in
 * the store". Every Arabic word a buyer reads — the site's messages, the
 * Arabic in its source, the dev mock's catalogue, and the WhatsApp texts and
 * emails the API writes — is plain Modern Standard Arabic, not Egyptian
 * colloquial.
 *
 * Colloquial Arabic has no fixed spelling, so this cannot be a dictionary. It
 * is a list of forms that are unmistakably colloquial and are not words in
 * MSA: the هـ future and بـ present prefixes on the verbs a shop uses, the
 * اتـ passive, the مـ…ش negative, and the everyday words (دلوقتي، عشان، اللي،
 * مش، مفيش، احنا، موتوسيكل…). Each is matched as a whole word: Arabic letters
 * on neither side, apart from the conjunctions و and ف. A generic "هـ/بـ +
 * anything" rule is not used on purpose — بتوصيل، بيانات، هنا، هيئة are MSA.
 *
 * One exception, the owner's (2026-12-27): riders search for "موتوسيكل" and "موتسيكل", so the titles and descriptions a
 * search engine shows may say those two, and only there: the `search` part of the messages, and a guide's `searchAr`. Every
 * other word is refused there as well.
 */

const AR = '\\u0600-\\u06FF';
/** A whole word, allowing a leading و or ف (وهنكلّمك، فمفيش). Shadda and other marks are stripped before matching. */
const word = (alternatives: string[]) => new RegExp(`(?<![${AR}])[وف]?(?:${alternatives.join('|')})(?![${AR}])`, 'u');

/** Verbs a shop says, as Egyptian conjugates them with the هـ future or بـ present: هنكلمك، بنجهز، بيتباع، هتدفع. */
const STEMS = [
  'كلم', 'بعت', 'دفع', 'جهز', 'راجع', 'رد', 'ستورد', 'كتب', 'رص', 'اخد', 'سجل', 'شوف', 'وصل', 'دور', 'تباع', 'تحسب',
  'بدأ', 'بدا', 'تعمل', 'حمي', 'شغل', 'تركب', 'حول', 'ظهر', 'طلب', 'حصل', 'شحن', 'أكد', 'اكد', 'تأكد', 'نزل', 'قول', 'عمل',
  'خلص', 'جيب', 'روح', 'فتح', 'تشحن', 'تدفع', 'تحول', 'تسجل', 'وصلك', 'فتحلك',
];
const PREFIXED_VERB = new RegExp(`(?<![${AR}])[وف]?[هب][نتي](?:${STEMS.join('|')})(?:ك|كم|ه|ها|لك|لكم|لنا|وا|ي)?(?![${AR}])`, 'u');

const COLLOQUIAL = [
  // The everyday words.
  word([
    'دلوقتي', 'دلوقت', 'عشان', 'علشان', 'اللي', 'ده', 'دي', 'إزاي', 'ازاي', 'فين', 'مش', 'مفيش', 'خلي', 'خليك', 'كده', 'كدا', 'بقى',
    'تاني', 'تانية', 'تانيين', 'لسه', 'لسة', 'احنا', 'إحنا', 'بتاع', 'بتاعة', 'بتاعك', 'بتاعتك', 'إيه', 'ايه', 'ليه', 'مين',
    'كمان', 'بس', 'كتير', 'لحد', 'بالظبط', 'مظبوط', 'مظبوطة', 'الاتنين', 'اتنين', 'عايز', 'عاوز', 'محتاجين', 'مستنيين', 'مستني',
    'فاضي', 'فاضية', 'شيل', 'شيله', 'شيلها', 'وريني', 'أوي', 'اوي', 'جوه', 'بره', 'محدش', 'مافيش', 'شوية', 'دوس',
    'أوردر', 'اوردر', 'الأوردر', 'الاوردر', 'شوف', 'تشوف', 'يشوف', 'ابعت', 'نبعت', 'تبعت', 'يبعت', 'نبعتلك', 'يفتحلك', 'نأكدلك',
    'إنت', 'اقفل', 'خلص', 'نتايج', 'فاضل', 'راجعين', 'يوصلك', 'فلوس', 'فلوسك', 'المية', 'مية', 'زراير', 'الزراير', 'جوانتي', 'بالجوانتي',
  ]),
  // Anything with the motorcycle borrowed from English: موتوسيكل، موتوسيكلك، الموتوسيكلات.
  /موتوسيكل|موتسيكل|موتور سيكل/u,
  // The اتـ passive: اتلغى، اتسجّل، اتشحن، اتدفع.
  word([
    'اتلغى', 'اتلغت', 'اتلغي', 'اتسجل', 'اتسجلت', 'اتضاف', 'اتضافت', 'اتنسخ', 'اتشحن', 'اتدفع', 'اتأكد', 'اتاكد', 'اتحدث', 'اتحدثت',
    'اتشال', 'اتشالت', 'اتشالوا', 'اتنقل', 'اتنقلت', 'اتحسب', 'اتعمل', 'اتبعت', 'اتغير', 'اتغيرت', 'اتسلم', 'اترفض',
  ]),
  // The مـ…ش negative: مدفعش، متأكدش، معرفناش، ملقيناش، مبقاش.
  word(['مدفعش', 'متأكدش', 'متاكدش', 'تحولش', 'معرفناش', 'ملقيناش', 'مردش', 'مبقاش', 'مبقوش', 'ماعندناش', 'متقلقش', 'متنساش']),
  /[؀-ۿ]{2,}ناش(?![؀-ۿ])/u,
  PREFIXED_VERB,
];

/** Shadda, tanween and the short vowels vary with the writer; the words do not. */
const bare = (s: string) => s.replace(/[ً-ْٰ]/g, '');
const colloquial = (s: string) => COLLOQUIAL.find((re) => re.test(bare(s)));
const arabic = (t: Text) => /[؀-ۿ]/.test(t.text);
/** The two spellings, with ال or لل before them and no letter after: not موتوسيكلك, nor موتوسيكلات. A comma may follow. */
const AS_RIDERS_SEARCH = /(?<![\u0621-\u064A])(?:ال|لل)?(?:موتوسيكل|موتسيكل)(?![\u0621-\u064A])/gu;
/** Read by a search engine and never drawn on a page. */
const forSearch = (t: Text) =>
  t.where.startsWith('ar.search.') || (/^src\/content\/guides\.ts:/.test(t.where) && /^searchAr\.(title|description)$/.test(t.field ?? ''));
const offending = (texts: Text[]) =>
  texts.filter(arabic).flatMap((t) => (colloquial(forSearch(t) ? bare(t.text).replace(AS_RIDERS_SEARCH, '') : t.text) ? [`${t.where}: ${t.text}`] : []));

describe("the store's Arabic is Modern Standard Arabic, not Egyptian colloquial", () => {
  it('messages/ar.json', () => {
    const found = readMessages('ar');
    expect(found.length).toBeGreaterThan(100);
    expect(offending(found)).toEqual([]);
  });

  it('the two words riders search with are let through for search engines, and nowhere else', () => {
    const at = (where: string, text: string, field?: string) => offending([{ where, text, ...(field && { field }) }]);
    for (const text of ['إكسسوارات الموتوسيكل في مصر', '{name} للموتسيكل', 'خوذة موتوسيكل', 'خوذة الموتوسيكل، وكيف تختارها']) {
      for (const field of ['searchAr.title', 'searchAr.description']) expect(at('src/content/guides.ts:12', text, field), `${field}: ${text}`).toEqual([]);
      for (const field of ['title.ar', 'body.ar', 'description.ar', 'searchAr', 'x.searchAr.title']) expect(at('src/content/guides.ts:12', text, field), `${field}: ${text}`).toHaveLength(1);
      expect(at('src/components/guides/guide-hint.tsx:9', text, 'searchAr.title'), text).toHaveLength(1);
      expect(at('ar.search.homeTitle', text), text).toEqual([]);
      for (const seen of ['ar.home.h1', 'ar.products.title', 'ar.footer.line', 'ar.searching.x', 'src/content/guides.ts:12']) expect(at(seen, text), `${seen}: ${text}`).toHaveLength(1);
    }
    for (const bad of ['موتوسيكلك', 'الموتوسيكلات', 'موتور سيكل', 'إكسسوارات الموتوسيكل دلوقتي', 'عشان الموتسيكل', 'هنوصّل الموتوسيكل'])
      expect(at('ar.search.homeTitle', bad), bad).toHaveLength(1);
  });

  it('no text for search engines says both spellings', () => {
    const texts = [...readMessages('ar'), ...literals(join(SITE_ROOT, 'src', 'content', 'guides.ts'))].filter(forSearch);
    expect(texts.filter((t) => t.field).length).toBeGreaterThan(3);
    expect(texts.filter((t) => t.text.includes('موتوسيكل')).length).toBeGreaterThan(2);
    expect(texts.filter((t) => t.text.includes('موتوسيكل') && t.text.includes('موتسيكل'))).toEqual([]);
  });

  it('Arabic strings and JSX text in apps/site/src', () => {
    const files = sourceFiles(join(SITE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(50);
    expect(offending(files.flatMap(literals))).toEqual([]);
  });

  it("the dev mock's catalogue and pages", () => {
    const texts = literals(join(SITE_ROOT, 'mock', 'data.ts')).filter(arabic);
    expect(texts.length).toBeGreaterThan(10);
    expect(offending(texts)).toEqual([]);
  });

  it("the API's WhatsApp texts and emails to the buyer (shop-messages.ts)", () => {
    const texts = literals(join(SITE_ROOT, '..', 'api', 'src', 'modules', 'shop', 'shop-messages.ts')).filter(arabic);
    expect(texts.length).toBeGreaterThan(15);
    expect(offending(texts)).toEqual([]);
  });

  it('recognises colloquial forms, with or without shadda', () => {
    for (const bad of [
      'هنكلّمك نأكد الطلب', 'بنجهّز ونشحن', 'الطلب ده اتلغى', 'مدفعش في الوقت', 'خلّي موبايلك جنبك', 'احنا اللي بنستورده',
      'جهّز موتوسيكلك للطريق.', 'مفيش منتجات', 'جرّب تاني', 'دلوقتي', 'عشان تكمّل', 'هتدفع إزاي؟', 'فين طلبي', 'مش متاح',
      'ملقيناش التحويل', 'اتسجّل', 'وهنبعتلك على واتساب', 'لسه مش بنوصّل', 'الأوردر', 'سلتك فاضية', 'بيتباع', 'بتاعك',
    ]) expect(colloquial(bad), bad).toBeDefined();
  });

  it('leaves Modern Standard Arabic alone', () => {
    for (const ok of [
      'التوصيل إلى جميع المحافظات', 'بتوصيل سريع', 'بيانات حسابك', 'هنا', 'هي', 'هيئة', 'بنك', 'بتاريخ اليوم', 'بتأكيد الطلب',
      'بنجاح', 'بنفسها', 'بتحويل المبلغ', 'بتحميل الصورة', 'سنتصل بك', 'نجهّز طلبك', 'تم إلغاء الطلب', 'الدراجات النارية',
      'لم ندفع', 'هذه الصفحة', 'الذي', 'ابحث', 'حتى', 'متابعتك', 'تبعات', 'اتصل بنا', 'اتفاق', 'نقاش', 'إنعاش', 'الحد الأقصى',
      'بحدّ أقصى', 'بدأنا', 'حدّث الصفحة', 'يمكنك', 'الآن', 'مستلم', 'بيتك', 'بيت', 'بين', 'بينما', 'هنالك', 'دين', 'ديسمبر',
    ]) expect(colloquial(ok), ok).toBeUndefined();
  });
});
