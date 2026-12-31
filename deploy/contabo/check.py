"""Read-only checks against the review deployment. Never print keys or records."""
import os
import json
import re
from pathlib import Path
import urllib.request
import urllib.error

keys = dict(line.split('=', 1) for line in
            Path(os.getenv('SF_CHECK_KEYS', Path.home() / '.config/sf-store/preview.env')).read_text().splitlines())
store = 'sfmotostore.com'
staff = 'admin.' + store
api = 'api.' + store
catalog = '/api/v1/public/shop/products'
config = '/api/v1/public/shop/config'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


opener = urllib.request.build_opener(NoRedirect)


def check(host, path, expected, key=None, page=False, kept=False, seen=None):
    req = urllib.request.Request('https://' + host + path)
    # Cloudflare, in front of the store, turns away Python's own name (error 1010).
    req.add_header('User-Agent', 'sf-check')
    if page:
        req.add_header('Accept', 'text/html')
    if key:
        req.add_header('X-SF-Preview', keys.get(key, key))
    try:
        response = opener.open(req, timeout=20)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        print(host, path, response.status)
        assert response.status in expected
        cache = response.headers.get('Cache-Control', '')
        if kept:
            assert 'immutable' in cache
        elif host == store and is_open:
            # Asked for again each time: an old page would show an old price.
            # robots.txt apart: Cloudflare itself lets browsers keep that one for four hours.
            assert 'no-' in cache or 'max-age=0' in cache or path == '/robots.txt'
        else:
            assert 'no-store' in cache
        if seen is not None:
            seen.update((name.lower(), value) for name, value in response.headers.items())
        return response.read()


# The store is open to everybody when this file is on the server (docs/deployment.md, "Opening the store").
# From anywhere else, the store's first page tells.
is_open = Path('/opt/sf/preview/open').exists()
if not Path('/opt/sf').is_dir():
    is_open = True
    is_open = b'COMING<br>' not in check(store, '/', [200, 307, 308])
print('The store is', 'OPEN to everybody' if is_open else 'behind Coming Soon')
if is_open:
    # What a visitor and a search engine get, with no key.
    for path in ('/en', '/ar', '/en/products'):
        head = {}
        page = check(store, path, [200], seen=head)
        assert b'COMING<br>' not in page
        assert 'noindex' not in head.get('x-robots-tag', '') and b'noindex' not in page.split(b'</head>')[0]
        assert 'admin.' + store in head['content-security-policy']
    robots = check(store, '/robots.txt', [200]).decode()
    assert not re.search(r'(?m)^Disallow: /$', robots) and 'Sitemap: https://' + store + '/sitemap.xml' in robots
    assert check(store, '/sitemap.xml', [200]).count(b'<loc>') > 10
    check(store, '/en/p/no-such-product', [404])
    # The list as the server sends it, which is the one a search engine reads: a page that broke there is drawn again by the
    # browser and looks right to everybody else (2026-12-31).
    if b'"slug"' in check(store, catalog, [200]):
        assert b'href="/en/p/' in check(store, '/en/products', [200]), 'the shop list was sent with no product in it'
    for path in ('/api/v1/customers', '/api/v1/auth/login', '/api/v1/shop/orders', '/uploads/x.png'):
        check(store, path, [403])
    # Nothing else of ours may be found.
    head = {}
    check(staff, '/en/login', [200], seen=head)
    assert 'noindex' in head['x-robots-tag']
else:
    assert b'COMING' in check(store, '/', [200])
    assert b'COMING' in check(store, '/en/products', [200], 'invalid')
    check(store, catalog, [403])
# What UptimeRobot asks (docs/deployment.md, "Told when it is down").
assert check(store, '/up', [200]).split() == b'store ok office ok api ok'.split()
# The office is open to its own login (owner 2026-12-22); its data still needs one, and nothing indexes it.
check(staff, '/', [200, 302, 307, 308])
login = check(staff, '/en/login', [200]).decode()
# Built code may be kept by a browser; a page or an answer from the API never.
check(staff, re.search(r'/_next/static/[^"\\\\]+\.js', login)[0], [200], kept=True)
check(staff, '/_next/static/chunks/missing.js', [404])
check(staff, '/api/v1/customers', [401])
check(staff, '/api/v1/analytics/dashboard', [401])
check(staff, catalog, [403])
# The product editor's store preview: an office login buys the ticket, and without one a closed store stays shut.
check(staff, '/__store-ticket', [405])
check(store, '/__office?ticket=1.a&to=/en/product-preview', [303])
assert is_open or b'COMING' in check(store, '/en/product-preview', [200])
# … and with a pass it answers: it was a 500 in the live build only (2026-12-23).
assert b'COMING' not in check(store, '/en/product-preview', [200], 'STORE_KEY')
check(api, config, [403])
# Claude's connection: its sign-in addresses answer without a preview key, and nothing in it does without a login.
assert b'https://api.sfmotostore.com/oauth/token' in check(api, '/.well-known/oauth-authorization-server', [200])
check(api, '/mcp', [401])
check(api, '/oauth/authorize', [400])
check(api, '/oauth/token', [405])
check(api, '/mcp/', [403])
check(api, '/api/v1/customers', [403])
check(staff, '/api/v1/jobs/backup-missed', [401])
if not is_open:
    check(store, catalog, [403], 'STAFF_KEY')
assert b'COMING<br>' not in check(store, '/en', [200], 'STORE_KEY')
products = json.loads(check(store, catalog, [200], 'STORE_KEY'))['data']
assert isinstance(products, list)
print('Products in first page:', len(products))
taking = json.loads(check(api, config, [200], 'STAFF_KEY'))['data']['ordersOpen']
print('Taking orders:', taking)
# Behind Coming Soon nobody should be able to order.
assert is_open or taking is False
