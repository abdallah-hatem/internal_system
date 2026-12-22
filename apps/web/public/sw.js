/**
 * The service worker for the office app.
 *
 * Push, and the splash an installed app opens on. The storefront's worker caches
 * its shell so the catalogue opens offline; this one caches nothing at all, and
 * that is the point — every
 * screen here is a balance, a landed cost or a settlement figure. A cached
 * page showing yesterday's numbers is worse than a page that will not load,
 * because nothing on screen would say which it was.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/**
 * The splash: what the installed app shows while the dashboard is on its way
 * (owner, 2026-12-22 — the phone showed 3 to 4 seconds of black).
 *
 * Only the start address, `/`, is answered here, and only with this page: the
 * mark of the app icon and no figure at all. It asks for the dashboard at once,
 * and the browser keeps it on screen until the dashboard has something to paint.
 * The language is the one the reader last chose, as `src/middleware.ts` reads it.
 */
const SPLASH = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>S&amp;F Office</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a0d12">
<style>
html,body{height:100%;margin:0;background:#0a0d12}
body{display:grid;place-items:center}
svg{width:132px;height:auto}
path{animation:rev 1.2s ease-in-out infinite}
path:nth-of-type(2){animation-delay:.12s}
path:nth-of-type(3){animation-delay:.24s}
@keyframes rev{0%,60%,100%{opacity:1}30%{opacity:.35}}
@media (prefers-reduced-motion:reduce){path{animation:none}}
</style></head><body>
<svg viewBox="2 8 28 16" role="img" aria-label="S&amp;F"><path fill="#ff3345" d="M8 8h5L7 24H2z"/><path fill="#ff3345" d="M16 8h5l-6 16h-5z"/><path fill="#fff" d="M24 8h6l-6 16h-6z"/></svg>
<script>
var c=document.cookie.match(/(?:^|; )NEXT_LOCALE=(en|ar)(?:;|$)/);
var l=c?c[1]:(/^ar/i.test(navigator.language||'')?'ar':'en');
location.replace('/'+l+'/dashboard');
</script></body></html>`;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith(
    new Response(SPLASH, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    }),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'S&F System', body: event.data.text() };
  }

  event.waitUntil(
    self.registration.showNotification(payload.title ?? 'S&F System', {
      body: payload.body ?? '',
      icon: '/icons/sf-icon-192.png',
      badge: '/icons/badge.png',
      // Same tag replaces rather than stacks, so five updates about one order
      // request leave one notification and not five.
      tag: payload.tag ?? 'motoparts-office',
      data: { url: payload.url ?? '/', locale: payload.locale },
    }),
  );
});

/**
 * The page a tap opens, under a language.
 *
 * Every page of this app lives under `/en/` or `/ar/`, and the API sends paths
 * without one (`/notifications/open?…`, `/settings`) — it cannot know which
 * language the reader has open. A bare path here was a 404. So: the language
 * of a window this app already has open, else the language the push is worded
 * in, else Arabic, the business's own (BUSINESS_LOGIC §10).
 */
const LOCALES = ['en', 'ar'];

function localeOf(href) {
  try {
    const first = new URL(href, self.location.origin).pathname.split('/')[1];
    return LOCALES.includes(first) ? first : null;
  } catch {
    return null;
  }
}

function underLocale(path, locale) {
  if (!path.startsWith('/') || path.startsWith('//')) return `/${locale}`;
  if (localeOf(path)) return path;
  return path === '/' ? `/${locale}` : `/${locale}${path}`;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data ?? {};
  const path = typeof data.url === 'string' ? data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const open = clients.find((c) => localeOf(c.url));
      const locale =
        (open && localeOf(open.url)) || (LOCALES.includes(data.locale) ? data.locale : 'ar');
      const target = underLocale(path, locale);

      for (const client of clients) {
        if ('focus' in client) {
          try {
            // `navigate` refuses a window this worker does not control; the
            // page then opens in a new window instead.
            await client.navigate(target);
            return client.focus();
          } catch {
            break;
          }
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
