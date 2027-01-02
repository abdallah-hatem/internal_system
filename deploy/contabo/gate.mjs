import http from 'node:http';
import { timingSafeEqual, createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';

const store = 'sfmotostore.com';
const admin = 'admin.' + store;
const api = 'api.' + store;
// Only a test sets the last three.
const {STORE_KEY, STAFF_KEY, PREVIEW_DIR = '/preview', UPSTREAM, GATE_PORT = 8080} = process.env;
if (![STORE_KEY, STAFF_KEY].every(k => /^[a-f0-9]{64}$/.test(k))) throw Error('Missing preview keys');
const soon = readFileSync(PREVIEW_DIR+'/soon.html');
const icon = readFileSync(PREVIEW_DIR+'/sf-moto.svg');
const apple = readFileSync(PREVIEW_DIR+'/sf-email-avatar.png');
const hero = readFileSync(PREVIEW_DIR+'/hero.png');
// Is the store open to everybody? (owner 2026-12-31) A file on the server says so: making it takes Coming Soon away at once, and
// taking it away brings Coming Soon back (docs/deployment.md, "Opening the store"). Taking orders is another switch, in the office.
const isPublic = () => existsSync(PREVIEW_DIR+'/open');
const equal = (a,b) => typeof a === 'string' && Buffer.byteLength(a) === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The office is open without a preview pass, so its login is the only lock. The API does not limit guesses:
// ten wrong passwords from one address close the login to it for 15 minutes.
const TRIES = 10, WINDOW = 15*60_000;
const wrong = new Map();
const recent = ip => (wrong.get(ip) || []).filter(at => at > Date.now()-WINDOW);
setInterval(() => { for (const ip of wrong.keys()) recent(ip).length || wrong.delete(ip); }, WINDOW).unref();

// The store is behind Cloudflare (owner 2026-12-28), so the address our proxy sees there is Cloudflare's and the visitor's is
// in CF-Connecting-IP: believed only when it is Cloudflare that brings it, since anybody can write the header himself.
// The ranges are https://www.cloudflare.com/ips, read 2026-12-28. The office and the API are not behind it.
const cloudflare = new BlockList();
for (const range of ('173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 ' +
  '188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 ' +
  '2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32').split(' ')) {
  const [net,bits] = range.split('/');
  cloudflare.addSubnet(net,Number(bits),isIP(net) === 6 ? 'ipv6' : 'ipv4');
}
const byCloudflare = peer => isIP(peer) && cloudflare.check(peer,isIP(peer) === 6 ? 'ipv6' : 'ipv4');
const visitor = (peer,said) => isIP(said || '') && byCloudflare(peer) ? said : peer;
// Where Cloudflare thinks the visitor is (owner 2027-01-02). Store stats keeps the country and the city; the rest it could say
// (a point on the map, a postcode) goes no further than here.
const PLACE = /^cf-(ip(city|country|continent|latitude|longitude)|region|region-code|metro-code|postal-code|timezone)$/i;

// The API, the store or the office, by the name each has beside this gateway.
const at = (name,port) => UPSTREAM ? {hostname:'127.0.0.1',port:UPSTREAM} : {hostname:name,port};

// Is it all up? (owner 2026-12-27: UptimeRobot asks every five minutes, from outside, since a server that is off tells nobody.)
// The store's own page, the office's login, and an answer of the API that is read from the database. Kept 20 seconds.
const PARTS = {store:['sf-site',3000,'/en'],office:['sf-web',3000,'/en/login'],api:['sf-api',3001,'/api/v1/public/shop/config']};
const answers = ([name,port,path]) => new Promise(done => {
  const ask = http.get({...at(name,port),path,headers:{host:store,'x-forwarded-proto':'https','x-forwarded-host':store},timeout:8_000},up => {
    up.resume();
    done(up.statusCode === 200);
  });
  ask.on('timeout',()=>ask.destroy());
  ask.on('error',()=>done(false));
});
let up = {at:0};
const isUp = () => {
  if (up.at < Date.now()-20_000) up = {at:Date.now(),parts:Promise.all(Object.entries(PARTS).map(async ([part,where]) => [part,await answers(where)]))};
  return up.parts;
};

// Who may see the store before it opens: the office staff who edit its products.
const STAFF = ['CORE_PARTNER','ADMIN_SUPPORT'];
const staffLogin = authorization => new Promise(done => {
  const ask = http.get({...at('sf-api',3001),path:'/api/v1/auth/profile',headers:{authorization,'x-forwarded-proto':'https'},timeout:10_000},async up => {
    try {
      let body = '';
      for await (const part of up) body += part;
      // 401 goes back as it is: the office then renews its login and asks again.
      done(up.statusCode === 401 ? 401 : up.statusCode === 200 && STAFF.includes(JSON.parse(body).data?.role) ? 200 : 403);
    } catch { done(403); }
  });
  ask.on('timeout',()=>ask.destroy());
  ask.on('error',()=>done(503));
});
// An office login becomes a ticket good for a minute; the store swaps it for its own day pass.
const ticket = until => createHmac('sha256',STORE_KEY).update('office|'+until).digest('hex');
const PREVIEW_PAGE = /^\/(en|ar)\/product-preview(\?slug=[\w.~%!'()*-]*)?$/;

// Claude's connection to the office (owner 2026-12-23): it signs in with a partner's own office login and holds
// no preview pass. Only these addresses, only on the API's own name; the API asks for the login or its token itself.
const CLAUDE = {
  '/mcp': ['GET','POST','DELETE'],
  '/.well-known/oauth-protected-resource': ['GET'],
  '/.well-known/oauth-protected-resource/mcp': ['GET'],
  '/.well-known/oauth-authorization-server': ['GET'],
  '/oauth/register': ['POST'],
  '/oauth/authorize': ['GET','POST'],
  '/oauth/token': ['POST'],
  '/oauth/revoke': ['POST'],
};
// Anyone may ask to register a connection, and each one is a stored row: 30 in 15 minutes from everybody together.
let registered = [];

http.createServer(async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Referrer-Policy','no-referrer');
  function send(status, body='', type='text/plain') {
    res.writeHead(status, {'Content-Type':type});
    res.end(body);
  }
  const host = req.headers.host;
  const open = host === store && isPublic();
  if (open) {
    // The store says itself what a search engine may keep. Only the office shows it in a frame.
    res.removeHeader('X-Robots-Tag');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Strict-Transport-Security','max-age=31536000');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'self' https://"+admin);
  }
  if (![store,admin,api].includes(host) || !req.url.startsWith('/')) return send(404);
  const logo = {'/sf-moto.svg': [icon,'image/svg+xml'], '/favicon.ico': [icon,'image/svg+xml'], '/images/sf-email-avatar.png': [apple,'image/png']}[req.url];
  if (logo && (host === store || (host === admin && logo[0] === icon))) {
    // Every page shows it, so an open store lets Cloudflare and the browser keep it for a day (owner 2026-12-31).
    if (open) res.setHeader('Cache-Control','public, max-age=86400');
    return send(200, ...logo);
  }
  if (host === store && req.url === '/up') {
    if (!['GET','HEAD'].includes(req.method)) return send(405);
    const parts = await isUp();
    return send(parts.every(([,ok]) => ok) ? 200 : 503, parts.map(([part,ok]) => part+(ok ? ' ok' : ' DOWN')).join('\n'));
  }
  const key = host === store ? STORE_KEY : STAFF_KEY;
  const sign = exp => createHmac('sha256',key).update(host+'|'+exp).digest('hex');
  const cookies = (req.headers.cookie || '').split(/;\s*/);
  const name = '__Host-sf_preview=';
  const [exp,sig] = (cookies.find(c=>c.startsWith(name)) || '').slice(name.length).split('.');
  const now = Math.floor(Date.now()/1000);
  const valid = equal(req.headers['x-sf-preview'],key);
  if ((host === admin || open) && req.url === '/__preview') {
    res.setHeader('Location','/');
    return send(302);
  }
  // The product editor shows the store in a frame, also while the store answers visitors with Coming Soon.
  if (host === admin && req.url === '/__store-ticket') {
    if (req.method !== 'POST') return send(405);
    if (!/^Bearer \S+$/.test(req.headers.authorization || '')) return send(401);
    const answer = await staffLogin(req.headers.authorization);
    if (answer !== 200) return send(answer);
    const until = now+60;
    return send(200,JSON.stringify({ticket:until+'.'+ticket(until)}),'application/json');
  }
  if (host === store && req.url.startsWith('/__office?')) {
    const asked = new URLSearchParams(req.url.slice('/__office?'.length));
    const [until,proof] = (asked.get('ticket') || '').split('.');
    const to = asked.get('to') || '';
    if (req.method !== 'GET' || !PREVIEW_PAGE.test(to)) return send(400);
    if (Number(until) > now && equal(proof,ticket(until))) {
      const expiry = now+86400;
      res.setHeader('Set-Cookie', name+expiry+'.'+sign(expiry)+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400');
    }
    // Without a good ticket the page itself answers: Coming Soon, or the preview for somebody already let in.
    res.setHeader('Location',to);
    return send(303);
  }
  if (req.url === '/__preview') {
    // Preserve Origin for the same-site form POST while keeping external referrals private.
    res.setHeader('Referrer-Policy','same-origin');
    if (req.method === 'GET') return send(200,'<!doctype html><meta name="viewport" content="width=device-width"><title>S&amp;F private preview</title><link rel="icon" type="image/svg+xml" href="/sf-moto.svg"><style>body{background:#101218;color:white;font:18px system-ui;margin:12% auto;max-width:360px;padding:20px}input,button{box-sizing:border-box;width:100%;padding:14px;border-radius:8px;border:0;font:inherit;margin-top:12px}button{background:#ed2637;color:white;font-weight:bold}</style><h1>S&amp;F Moto</h1><form method="post"><label>Private preview key<input required type="password" name="key" autocomplete="off"></label><button>Open preview →</button></form>','text/html; charset=utf-8');
    if (req.method !== 'POST' || req.headers.origin !== 'https://'+host) return send(403);
    let body = '';
    try { for await (const part of req) {body += part; if (body.length > 256) return send(413);} }
    catch {return send(400);}
    if (!valid && !equal(new URLSearchParams(body).get('key'),key)) return send(403,'Invalid key');
    const expiry = now+86400;
    res.setHeader('Set-Cookie', name+expiry+'.'+sign(expiry)+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400');
    res.setHeader('Location','/');
    return send(303);
  }
  // Strict preview cookies are absent on provider returns and the first redirect
  // back to the store. Authorize only the next route in a preview sign-in.
  const path = req.url.split('?')[0];
  const account = host === store && /^\/(en|ar)\/(account|checkout)$/.test(path);
  if (account) res.setHeader('Referrer-Policy','same-origin');
  const bridge = '__Host-sf_return=';
  const [until,proof] = (cookies.find(c=>c.startsWith(bridge)) || '').slice(bridge.length).split('.');
  const callback = host === store && ((path === '/api/account/google' && req.method === 'GET') ||
    (path === '/api/account/apple' && req.method === 'POST'));
  const returning = (callback || (account && req.method === 'GET')) &&
    Number(until)>now && equal(proof,sign('return|'+path+'|'+until));
  const claude = host === api && Object.hasOwn(CLAUDE,path);
  if (claude && !CLAUDE[path].includes(req.method)) return send(405);
  if (claude && path === '/oauth/register') {
    registered = registered.filter(at => at > Date.now()-WINDOW);
    if (registered.length >= 30) return send(429);
    registered.push(Date.now());
  }
  if (host !== admin && !open && !claude && !valid && !returning && !(Number(exp)>now && equal(sig,sign(exp)))) {
    if (host !== store || !['GET','HEAD'].includes(req.method) || req.url.startsWith('/api/')) return send(403);
    if (req.url === '/coming-soon.png') return send(200,hero,'image/png');
    return send(200,soon,'text/html; charset=utf-8');
  }
  const backend = host===api || req.url.startsWith('/api/v1/') || req.url.startsWith('/uploads/');
  // Of the API the store's own address leads to the shop's part, and until it is open only to what a page reads.
  const shop = open ? /^\/api\/v1\/public\/shop\/[^/]/ : /^\/api\/v1\/public\/shop\/(config|categories|products)([/?]|$)/;
  if (backend && host===store && (!shop.test(req.url) || /\.\.|\/\/|\\|%2e|%2f|%5c/i.test(path))) return send(403);
  // The catalogue is not public yet. The office reads only its banner pictures from here.
  if (backend && host===admin && !valid && /^\/api\/v1\/+public(\/|$)/i.test(path) &&
      !(['GET','HEAD'].includes(req.method) && /^\/api\/v1\/public\/shop\/banners\/[^/]+(\/[^/.]+)*$/.test(path))) return send(403);
  if (backend && !['GET','HEAD','OPTIONS',...(open ? ['POST'] : [])].includes(req.method) &&
      (host===store || /\/public\/shop/i.test(req.url))) return send(403);
  const login = backend && req.method === 'POST' && (/\/auth\/(portal\/)?login\/?$/i.test(path) || path === '/oauth/authorize');
  // The proxy in front adds the caller's own address last; anything before it is the caller's claim.
  const peer = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
  const ip = host === store ? visitor(peer,req.headers['cf-connecting-ip']) : peer;
  if (login && recent(ip).length >= TRIES) {
    res.setHeader('Retry-After','900');
    return send(429, JSON.stringify({error:{code:'TOO_MANY_REQUESTS',message:'Too many wrong passwords. Try again in 15 minutes.'}}),'application/json');
  }
  // Counted before the answer, so guesses sent all at once count too; taken back unless the password was wrong.
  const tried = Date.now();
  if (login) wrong.set(ip,[...recent(ip),tried]);
  const headers = {...req.headers};
  for (const h of Object.keys(headers)) if (/^(x-sf-preview|forwarded|x-forwarded-.*|x-real-ip|connection|proxy-authorization)$/i.test(h)) delete headers[h];
  const placed = host === store && byCloudflare(peer);
  for (const h of Object.keys(headers)) if (PLACE.test(h) && !(placed && /^cf-ip(city|country)$/i.test(h))) delete headers[h];
  headers.cookie = cookies.filter(c=>!c.startsWith(name) && !c.startsWith(bridge)).join('; ');
  headers['x-forwarded-proto']='https';
  headers['x-forwarded-host']=host;
  // One value, the visitor's own: the API's limits count each visitor, and without it all of them as one.
  headers['x-forwarded-for']=ip;
  const proxy = http.request({...(backend?at('sf-api',3001):at(host===store?'sf-site':'sf-web',3000)),
    method:req.method,path:req.url,headers},up=>{
    if (login && up.statusCode !== 401) {
      const left = recent(ip); left.splice(left.indexOf(tried),1); wrong.set(ip,left);
    }
    const keep = up.headers['cache-control'] || '';
    delete up.headers['cache-control'];
    // Built code carries its contents in its name, so a browser may keep it for good. Without
    // this the office fetched all of itself again on every opening (owner 2026-12-23).
    if (!backend && up.statusCode === 200 && path.startsWith('/_next/static/')) res.setHeader('Cache-Control',(open ? 'public' : 'private')+', max-age=31536000, immutable');
    // The rest of an open store as the app says. What it allows a cache of its own (s-maxage) is asked for again each time: there
    // is none here, and a browser would show an old price, or "closed" after the shop has opened.
    else if (open && !backend && up.statusCode < 400 && keep) res.setHeader('Cache-Control',/s-maxage/.test(keep) ? 'private, no-cache' : keep);
    if (!open) delete up.headers['x-robots-tag'];
    const next = (target, seconds) => {
      const end = now + seconds;
      const value = end+'.'+sign('return|'+target+'|'+end);
      const cookie = bridge+value+'; Secure; HttpOnly; SameSite=None; Path=/; Max-Age='+seconds;
      up.headers['set-cookie'] = [...(up.headers['set-cookie'] || []), cookie];
    };
    const location = up.headers.location || '';
    if (open) ; // No pass to carry over a sign-in.
    else if (host === store && path === '/api/account/start' && req.method === 'POST' && up.statusCode === 303) {
      if (location.startsWith('https://accounts.google.com/')) next('/api/account/google',600);
      if (location.startsWith('https://appleid.apple.com/')) next('/api/account/apple',600);
    } else if (callback && up.statusCode === 303 && location.startsWith('https://'+store+'/')) {
      const target = location.slice(('https://'+store).length).split('?')[0];
      if (/^\/(en|ar)\/(account|checkout)$/.test(target)) next(target,30);
    } else if (returning && account) next('',0);
    res.writeHead(up.statusCode,up.headers);
    up.pipe(res);
  });
  proxy.on('error',()=>res.headersSent?res.destroy():send(503,'Preview temporarily unavailable'));
  req.pipe(proxy);
}).listen(GATE_PORT);
