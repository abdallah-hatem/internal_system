import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { routing } from './i18n/routing';

const intl = createMiddleware(routing);

/**
 * `/`, `/en` and `/ar` hold nothing of their own: they go straight to the
 * dashboard, in one step, before any page is rendered.
 *
 * It was two steps (`/` to `/en`, then the `/en` page to `/en/dashboard`), the
 * second one after rendering the whole layout: about 3 seconds of black each
 * time the installed app was opened, and `/ar` landed on the English dashboard.
 */
export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const bare = routing.locales.find((l) => pathname === `/${l}` || pathname === `/${l}/`);
  if (!bare && pathname !== '/') return intl(request);

  // For `/`, next-intl picks the language: the one last chosen, else the browser's.
  const picked = bare ?? localeIn(intl(request).headers.get('location'), request.url);
  const url = request.nextUrl.clone();
  url.pathname = `/${picked}/dashboard`;
  // Behind the server's proxy the app sees its own port, not the address the reader typed.
  const host = request.headers.get('x-forwarded-host');
  if (host) {
    url.protocol = request.headers.get('x-forwarded-proto')?.split(',')[0] ?? url.protocol;
    url.host = host;
    if (!host.includes(':')) url.port = '';
  }
  return NextResponse.redirect(url);
}

function localeIn(location: string | null, base: string) {
  const first = location ? new URL(location, base).pathname.split('/')[1] : '';
  return routing.locales.find((l) => l === first) ?? routing.defaultLocale;
}

export const config = {
  matcher: ['/', '/(en|ar)/:path*'],
};
