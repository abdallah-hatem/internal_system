// The gateway of the practice shop (owner 2026-12-23): real phones, real mail, a database of its own.
// It knows only the practice containers, so nothing here can reach the real books or the real shop.
import http from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';

const { PASS, SHOP_HOST, OFFICE_HOST, GATE_PORT = 8080, UPSTREAM } = process.env;
if (!/^[a-f0-9]{32,}$/.test(PASS || '') || !SHOP_HOST || !OFFICE_HOST) throw Error('Missing practice settings');
const at = (name, port) => (UPSTREAM ? { hostname: '127.0.0.1', port: UPSTREAM } : { hostname: name, port });
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const COOKIE = '__Host-practice=';
const sign = (until) => createHmac('sha256', PASS).update(SHOP_HOST + '|' + until).digest('hex');
const DAYS = 14 * 86400;

// Ten wrong passwords from one address close the login to it for 15 minutes.
const wrong = new Map();
const recent = (ip) => (wrong.get(ip) || []).filter((t) => t > Date.now() - 900_000);

// Said on every page, so nobody takes it for the real shop or the real office.
// On a phone it sits in the bar and not at the top edge: Safari colours the strip behind the clock from what touches that
// edge, and with this there it left it open, so the page showed above the bar (owner 2026-12-26).
const RIBBON = `<style>html::after{content:"PRACTICE - NOT REAL";position:fixed;z-index:2147483647;pointer-events:none;top:calc(env(safe-area-inset-top) + 2px);left:50%;transform:translateX(-50%);background:#ffd400;color:#000;font:700 10px/16px system-ui;padding:0 8px;border-radius:8px}@media(max-width:899.98px){html::after{content:"PRACTICE";top:calc(env(safe-area-inset-top) + 22px);padding:0 6px}}</style>`;

http.createServer((req, res) => {
  const send = (status, body = '', headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...headers });
    res.end(body);
  };
  const host = req.headers.host;
  if (![SHOP_HOST, OFFICE_HOST].includes(host) || !req.url.startsWith('/')) return send(404);
  const url = new URL('https://' + host + req.url);
  const shop = host === SHOP_HOST;
  if (shop) {
    const until = Math.floor(Date.now() / 1000) + DAYS;
    if (url.pathname === '/enter') {
      if (!same(url.searchParams.get('pass') || '', PASS)) return send(403, 'This link is not right.');
      return send(303, '', { Location: '/', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': `${COOKIE}${until}.${sign(until)}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DAYS}` });
    }
    const [end, sig] = ((req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE)) || '').slice(COOKIE.length).split('.');
    // Made-up products' pictures: the shop's own picture resizer and the emails fetch them with no pass.
    const picture = ['GET', 'HEAD'].includes(req.method) && /^\/api\/v1\/(portal\/images|public\/shop\/banners)\//.test(url.pathname);
    // The office asks for a transfer picture here by its full address; the API wants a partner's token for it.
    const proof = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) && /^\/api\/v1\/shop\/orders\/[\w-]+\/proofs\/[\w-]+$/.test(url.pathname);
    // WhatsApp draws the link that confirms an order as a card: it reads the page's title and picture, with no pass. Made-up
    // orders, and the page says nothing of them without the key, which is never in the address.
    const card = ['GET', 'HEAD'].includes(req.method) && (/^\/images\/confirm-(ar|en)\.jpg$/.test(url.pathname) || (/^WhatsApp\//.test(req.headers['user-agent'] || '') && /^\/(ar|en)\/confirm\/[\w-]+$/.test(url.pathname)));
    // The store counts a visit without sending cookies, so the pass is not on it (2026-12-27). It can only add to the statistics.
    const visit = req.method === 'POST' && url.pathname === '/api/v1/public/shop/visits';
    // The practice office tells its shop that something was saved. The shop reads the signature on it itself.
    const refresh = req.method === 'POST' && url.pathname === '/api/refresh';
    if (!refresh && !visit && !picture && !proof && !card && !(Number(end) > Date.now() / 1000 && same(sig, sign(end)))) return send(403, 'S&F practice shop. Open it with the link you were given.');
  }
  // Orders and shop accounts send mail to any address typed in: only somebody holding the pass may.
  if (!shop && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && /^\/api\/v1\/(public|portal|auth\/portal)\//i.test(url.pathname)) return send(403, 'Use the practice shop for this.');
  const backend = url.pathname.startsWith('/api/v1/') || url.pathname.startsWith('/uploads/');
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
  const login = backend && req.method === 'POST' && /\/auth\/(portal\/)?login\/?$/i.test(url.pathname);
  if (login && recent(ip).length >= 10) return send(429, '{"error":{"code":"TOO_MANY_REQUESTS","message":"Too many wrong passwords. Try again in 15 minutes."}}', { 'Content-Type': 'application/json' });

  const headers = { ...req.headers };
  for (const h of Object.keys(headers)) if (/^(forwarded|x-forwarded-.*|x-real-ip|connection|proxy-authorization)$/i.test(h)) delete headers[h];
  headers['x-forwarded-proto'] = 'https';
  headers['x-forwarded-host'] = host;
  headers['x-forwarded-for'] = ip;
  // Asked for unpacked: the ribbon and the app's name are written into the page.
  if (!backend) headers['accept-encoding'] = 'identity';
  const target = backend ? at('practice-api', 3001) : at(shop ? 'practice-shop' : 'practice-office', 3000);
  const proxy = http.request({ ...target, method: req.method, path: url.pathname + url.search, headers }, (up) => {
    if (login && up.statusCode === 401) wrong.set(ip, [...recent(ip), Date.now()]);
    const type = String(up.headers['content-type'] || '');
    const html = !backend && type.includes('text/html');
    const manifest = !backend && url.pathname.endsWith('manifest.webmanifest');
    up.headers['x-robots-tag'] = 'noindex, nofollow';
    if (!html && !manifest) {
      res.writeHead(up.statusCode, up.headers);
      return void up.pipe(res);
    }
    delete up.headers['content-length'];
    delete up.headers.etag;
    res.writeHead(up.statusCode, up.headers);
    if (manifest) {
      let text = '';
      up.setEncoding('utf8').on('data', (d) => (text += d)).on('end', () => res.end(text.replaceAll('S&F System', 'S&F Practice')));
      return;
    }
    let done = false;
    up.setEncoding('utf8').on('data', (d) => {
      if (!done && d.includes('</head>')) { d = d.replace('</head>', RIBBON + '</head>').replaceAll('content="S&amp;F System"', 'content="S&amp;F Practice"'); done = true; }
      res.write(d);
    }).on('end', () => res.end());
  });
  proxy.on('error', () => (res.headersSent ? res.destroy() : send(503, 'The practice shop is not running.')));
  req.pipe(proxy);
}).listen(GATE_PORT);
