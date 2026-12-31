import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { isLocale, routing } from './i18n/routing';

const inLanguage = createMiddleware(routing);
/** Where next-intl's own middleware puts the language for the page to read. */
const HEADER_LOCALE_NAME = 'x-next-intl-locale';

/**
 * The one spelling of an address: small letters, but for an order's number, which is written in capitals. Letters inside an
 * escape (%D8) are left as they are. Two slashes are one: an address that begins with two names another site.
 */
export function oneSpelling(pathname: string): string {
  return pathname
    .replace(/\/{2,}/g, '/')
    .split('/')
    .map((part, i, all) => (/^(order|confirm)$/i.test(all[i - 1] ?? '') ? part : part.replace(/%[0-9a-f]{2}|[A-Z]+/gi, (s) => (s[0] === '%' ? s : s.toLowerCase()))))
    .join('/');
}

/**
 * Sends an address to its one spelling and its language, for good (308): with a "for now" a search engine keeps both
 * addresses. A browser asks again after an hour, in case one is ever put to another use.
 */
function forGood(to: string | URL, headers?: Headers) {
  const res = NextResponse.redirect(to, 308);
  headers?.getSetCookie().forEach((c) => res.headers.append('set-cookie', c));
  res.headers.set('cache-control', 'private, max-age=3600');
  return res;
}

/** Broken escapes (/ar/p/%E0%A4%A): no page can have such an address, and Next answers 500 when it tries to read one. */
function unreadable(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

/**
 * A file's name where no file of ours is (/ads.txt, /wp-login.php, /.git/config): robots ask for them all day. Left to
 * Next it is read as a language, and the answer is a 500 that tells a search engine the shop is broken. Every file that
 * does exist is left out by `matcher`.
 */
function noSuchFile(pathname: string): boolean {
  return pathname.includes('.') && !isLocale(pathname.split('/')[1]);
}

export default function proxy(req: NextRequest) {
  if (unreadable(req.nextUrl.pathname) || noSuchFile(req.nextUrl.pathname)) {
    const asked = req.nextUrl.pathname.split('/')[1]?.toLowerCase();
    const locale = isLocale(asked) ? asked : routing.defaultLocale;
    const nowhere = req.nextUrl.clone();
    nowhere.pathname = `/${locale}/not-found`;
    const headers = new Headers(req.headers);
    headers.set(HEADER_LOCALE_NAME, locale);
    return NextResponse.rewrite(nowhere, { request: { headers } });
  }
  const pathname = oneSpelling(req.nextUrl.pathname);
  if (pathname !== req.nextUrl.pathname) {
    const to = req.nextUrl.clone();
    to.pathname = pathname;
    return forGood(to);
  }
  const res = inLanguage(req);
  const to = res.headers.get('location');
  return to ? forGood(to, res.headers) : res;
}

export const config = {
  // Everything except API routes, Next internals and files with an extension (sitemap.xml, robots.txt, images).
  matcher: [
    '/((?!api|_next|_vercel|.*\\..*).*)',
    // And a file's name that is none of ours. A new file in public/ or app/ is named here too: proxy.test.ts says so.
    '/((?!(?:ar|en|api|_next|_vercel|images|feeds)/|(?:robots\\.txt|llms\\.txt|sitemap\\.xml|sf-moto\\.svg|favicon\\.ico)$).*\\..*)',
  ],
};
