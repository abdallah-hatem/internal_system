import {
  browserOf,
  cleanHost,
  cleanSource,
  cleanTag,
  cleanWords,
  deviceOf,
  isRobot,
  placeOf,
} from './visit-words';

/** What a visit may keep of its free texts, and what a browser's name says (BUSINESS_LOGIC §25). */
const PHONE = '01012345678';

describe('the words of a search', () => {
  it.each([
    ['  Rear   RACK ', 'rear rack'],
    ['سماعة خوذة', 'سماعة خوذة'],
    // Tyres, oils and years are what riders search for.
    ['180/55-17', '180/55-17'],
    ['10w40 2023', '10w40 2023'],
    ['gt 1200 2023', 'gt 1200 2023'],
  ])('%j is kept', (raw, kept) => {
    expect(cleanWords(raw)).toBe(kept);
  });

  it.each([
    ['a phone', PHONE, null],
    ['a phone among words', `helmet ${PHONE} black`, 'helmet black'],
    ['a phone with spaces', 'helmet 010 1234 5678', 'helmet'],
    ['a phone with dashes', '010-1234-5678', null],
    ['a phone from abroad', '+20 (10) 1234-5678', null],
    ['a phone in Arabic digits', 'خوذة ٠١٠١٢٣٤٥٦٧٨', 'خوذة'],
    ['a phone in Persian digits', '۰۱۰۱۲۳۴۵۶۷۸', null],
    ['a phone in full-width digits', '０１０１２３４５６７８', null],
    ['an order number', 'SF-1234567', 'sf-'],
    ['six digits', '123456', null],
    ['an e-mail address', 'rider@example.com helmet', null],
    ['one with the wide sign', 'rider＠example.com', null],
    ['one as an address writes it', 'rider%40example.com', null],
    ['nothing', '   ', null],
    ['not a text', { words: 'x' }, null],
  ])('%s is not', (_what, raw, kept) => {
    expect(cleanWords(raw)).toBe(kept);
  });

  it('holds no character a database refuses, and no more than 60', () => {
    expect(cleanWords('hel\u0000met\u200b\u202e x')).toBe('hel met x');
    expect(cleanWords('ا'.repeat(500))).toHaveLength(60);
    expect([...cleanWords('🏍'.repeat(500))!]).toHaveLength(60);
  });
});

describe('where they came from', () => {
  it.each([
    ['https://www.example.com/a/b?phone=' + PHONE, 'example.com'],
    ['blog.example.com', 'blog.example.com'],
    ['l.facebook.com', 'facebook.com'],
    ['lm.facebook.com', 'facebook.com'],
    ['www.google.com.eg', 'google.com'],
    ['www.google.co.uk', 'google.com'],
    ['android-app://com.google.android.googlequicksearchbox/', 'google.com'],
    ['t.co', 'x.com'],
  ])('%s is %s', (raw, host) => {
    expect(cleanHost(raw)).toBe(host);
  });

  it.each([
    `https://${PHONE}.example.com/`,
    'https://rider:secret@example.com/',
    'rider@example.com',
    '196.218.10.20',
    'http://196.218.10.20/x',
    'localhost',
    'not a host',
    '',
    `${'a'.repeat(90)}.com`,
    null,
    42,
  ])('%s is nobody', (raw) => {
    expect(cleanHost(raw)).toBeNull();
  });

  it('names a campaign without what does not belong in one', () => {
    expect(cleanTag('Winter Sale <b>')).toBe('winter sale b');
    expect(cleanTag(`promo-${PHONE}`)).toBe('promo-');
    expect(cleanTag('rider@example.com')).toBeNull();
    expect(cleanTag(['x'])).toBeNull();
  });

  it('one place is one line, however a link names it', () => {
    expect(cleanSource('FB')).toBe('facebook.com');
    expect(cleanSource('ig')).toBe('instagram.com');
    expect(cleanSource('newsletter')).toBe('newsletter');
    // A word every object answers to is still only a word.
    expect(cleanSource('constructor')).toBe('constructor');
    expect(cleanSource(undefined)).toBeNull();
  });
});

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
  cubot:
    'Mozilla/5.0 (Linux; Android 11; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  tab: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  facebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.0;FBDV/iPhone15,2]',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

describe('the browser', () => {
  it.each([
    ['iphone', 'phone', 'Safari'],
    ['android', 'phone', 'Chrome'],
    ['samsung', 'phone', 'Samsung Internet'],
    ['cubot', 'phone', 'Chrome'],
    ['tab', 'tablet', 'Chrome'],
    ['mac', 'computer', 'Safari'],
    ['facebook', 'phone', 'Facebook'],
    ['edge', 'computer', 'Edge'],
  ] as const)('%s is a %s with %s', (who, device, browser) => {
    expect(deviceOf(UA[who])).toBe(device);
    expect(browserOf(UA[who])).toBe(browser);
    expect(isRobot(UA[who])).toBe(false);
  });

  it('an iPad says it is a Mac: the screen tells', () => {
    expect(deviceOf(UA.mac, true)).toBe('tablet');
    expect(deviceOf(UA.edge, true)).toBe('computer');
  });

  it.each([
    undefined,
    '',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.23.20.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)',
    'curl/8.7.1',
    'node',
    'python-requests/2.32',
  ])('%s is not a person', (ua) => {
    expect(isRobot(ua)).toBe(true);
  });
});

/** A header as Node hands it over: UTF-8 read one byte a letter. */
const sent = (text: string) => Buffer.from(text, 'utf8').toString('latin1');

describe('where a visit was, from what Cloudflare adds (§25, 2027-01-02)', () => {
  it.each([
    ['EG', 'Cairo', 'EG', 'Cairo'],
    ['eg', 'Al Mansurah', 'EG', 'Mansoura'],
    ['EG', sent('Al Manşūrah'), 'EG', 'Mansoura'],
    ['EG', 'Madinat Sittah Uktubar', 'EG', '6th of October'],
    ['EG', 'Bilbeis', 'EG', 'Bilbeis'],
    ['SA', sent('Jiddah'), 'SA', 'Jiddah'],
    ['BR', sent('São Paulo'), 'BR', 'São Paulo'],
    // Egypt's names are Egypt's: a Cairo in another country is not ours.
    ['US', 'Al Mansurah', 'US', 'Al Mansurah'],
    ['EG', undefined, 'EG', null],
  ])('%s %s is %s %s', (country, city, c, n) => {
    expect(placeOf(country, city)).toEqual({ country: c, city: n });
  });

  it.each([
    [undefined, 'Cairo'],
    ['', 'Cairo'],
    ['XX', 'Cairo'],
    ['T1', 'Cairo'],
    ['EGY', 'Cairo'],
    ['<b', 'Cairo'],
  ])('no country, no place: %s', (country, city) => {
    expect(placeOf(country, city)).toEqual({ country: null, city: null });
  });

  it.each([
    PHONE,
    '30.0444, 31.2357',
    'a@b.co',
    '<script>x</script>',
    'x'.repeat(61),
    '   ',
    '11511',
  ])('%s is not the name of a city', (city) => {
    expect(placeOf('EG', city)).toEqual({ country: 'EG', city: null });
  });
});
