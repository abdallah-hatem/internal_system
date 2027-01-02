import {
  shopStatCity,
  type ShopDevice,
} from '../../shared-contract/shop-stats';

/**
 * What may be kept of the few free texts a visit carries, and what a browser's name tells before it is let go
 * (BUSINESS_LOGIC §25). Whatever the page sends, this decides: no phone, no order number, no e-mail address.
 */

/** Six digits or more in a row: a phone, an order's number. */
const LONG_NUMBER = /\p{Nd}{6,}/gu;
/** The same written with spaces or dashes. From nine, so a tyre (180/55-17) and a year are still words. */
const SPACED_NUMBER = /\+?\(?\p{Nd}(?:[\s\-.()/_+]*\p{Nd}){8,}/gu;

/** The words as they are kept, or null when nothing of them may be. */
export function cleanWords(raw: unknown, max = 60): string | null {
  if (typeof raw !== 'string') return null;
  // NFKC first: "＠" and full-width digits are the plain ones.
  const text = raw
    .normalize('NFKC')
    .replace(/[\p{C}\p{Z}\s]+/gu, ' ')
    .toLowerCase();
  if (/@|%40/.test(text)) return null;
  const kept = text
    .replace(SPACED_NUMBER, ' ')
    .replace(LONG_NUMBER, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...kept].slice(0, max).join('').trim() || null;
}

/** A campaign's name from the address: words, digits and the marks links use. */
export function cleanTag(raw: unknown): string | null {
  return cleanWords(cleanWords(raw)?.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ''));
}

/** What links call a site for short. */
const SHORT_NAMES: Record<string, string> = {
  google: 'google.com',
  facebook: 'facebook.com',
  fb: 'facebook.com',
  instagram: 'instagram.com',
  ig: 'instagram.com',
  tiktok: 'tiktok.com',
  youtube: 'youtube.com',
  whatsapp: 'whatsapp.com',
  wa: 'whatsapp.com',
};
/** `utm_source`, under the same name as the site itself, so one place is one line. */
export function cleanSource(raw: unknown): string | null {
  const tag = cleanTag(raw);
  return tag && ((Object.hasOwn(SHORT_NAMES, tag) && SHORT_NAMES[tag]) || tag);
}

/** The names one site goes by. */
const SAME_SITE: [RegExp, string][] = [
  [/(^|\.)google(\.[a-z]{2,3}){1,2}$/, 'google.com'],
  [/^com\.google\./, 'google.com'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$|^com\.facebook\./, 'facebook.com'],
  [/(^|\.)instagram\.com$|^com\.instagram\./, 'instagram.com'],
  [/(^|\.)tiktok\.com$|^com\.zhiliaoapp\./, 'tiktok.com'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube.com'],
  [/(^|\.)(whatsapp\.com|wa\.me)$|^com\.whatsapp$/, 'whatsapp.com'],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, 'x.com'],
];

/** The host of the site they came from, and nothing after it. */
export function cleanHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const host =
    /^\s*(?:[a-z][a-z0-9+.-]*:\/\/)?((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+)(?::\d+)?(?:[/?#]|\s*$)/i
      .exec(raw)?.[1]
      ?.toLowerCase();
  if (!host || host.length > 80 || /\d{6,}/.test(host)) return null;
  const known = SAME_SITE.find(([name]) => name.test(host));
  return known ? known[1] : host.replace(/^(www|m|mobile)\./, '');
}

/** Not a person: a crawler, a link's preview, a monitor, a script. A browser always has a name. */
const ROBOT =
  /(?<!cu)bot(\b|[/_-])|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|gtmetrix|monitor|uptime|pingdom|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|curl|wget|python|java\/|okhttp|axios|undici|node|go-http|libwww|scrapy|phantom|puppeteer|playwright|selenium/i;
export function isRobot(userAgent: string | undefined): boolean {
  return !userAgent || !/mozilla\//i.test(userAgent) || ROBOT.test(userAgent);
}

/** The first that fits: an app's own browser and those built on Chrome also call themselves Chrome or Safari. */
const BROWSERS: [RegExp, string][] = [
  [/instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/musical_ly|bytedance|tiktok/i, 'TikTok'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/HuaweiBrowser/, 'Huawei Browser'],
  [/MiuiBrowser/, 'Mi Browser'],
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|OPT\/|Opera/, 'Opera'],
  [/UCBrowser/, 'UC Browser'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
export const browserOf = (userAgent = ''): string =>
  BROWSERS.find(([name]) => name.test(userAgent))?.[1] ?? 'Other';

/** An app that opens our link in its own browser says nothing of where it came from, but its name does. */
const IN_APP: Record<string, string> = {
  Instagram: 'instagram.com',
  Facebook: 'facebook.com',
  TikTok: 'tiktok.com',
};
export const appOf = (browser: string): string | null =>
  IN_APP[browser] ?? null;

export function deviceOf(userAgent = '', touch = false): ShopDevice {
  if (/iPad|Tablet|PlayBook|Silk/i.test(userAgent)) return 'tablet';
  if (/Android/i.test(userAgent)) {
    return /Mobile/i.test(userAgent) ? 'phone' : 'tablet';
  }
  if (/iPhone|iPod|Mobile|Windows Phone/i.test(userAgent)) return 'phone';
  // An iPad asks for the desktop site by default and says it is a Mac; no Mac has a touch screen.
  return touch && /Macintosh/.test(userAgent) ? 'tablet' : 'computer';
}

export interface VisitPlace {
  country: string | null;
  city: string | null;
}
export const NOWHERE: VisitPlace = { country: null, city: null };

/**
 * Where Cloudflare thinks the connection is (§25, owner 2027-01-02), from the two headers it adds. The gateway lets them
 * through only when Cloudflare brought them. XX is "not known" and T1 is Tor, which is nowhere. A city of Egypt is kept
 * under one name, however it is spelled; no city is kept without its country.
 */
export function placeOf(
  country: string | undefined,
  city: string | undefined,
): VisitPlace {
  const code = country?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code) || code === 'XX') return NOWHERE;
  // The name comes as UTF-8, and Node reads a header one byte a letter.
  const bytes = Buffer.from(city ?? '', 'latin1').toString('utf8');
  const name = (bytes.includes('\uFFFD') ? (city ?? '') : bytes)
    .normalize('NFC')
    .trim();
  const fine =
    /^[\p{L}\p{M}\p{N} .,'’()-]{2,60}$/u.test(name) &&
    /\p{L}/u.test(name) &&
    !/\d{3}/.test(name);
  return {
    country: code,
    city: !fine
      ? null
      : code === 'EG'
        ? (shopStatCity(name)?.name ?? name)
        : name,
  };
}
