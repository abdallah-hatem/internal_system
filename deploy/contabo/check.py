"""Read-only checks against the review deployment. Never print keys or records."""
import os
import json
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


def check(host, path, expected, key=None, page=False):
    req = urllib.request.Request('https://' + host + path)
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
        assert 'no-store' in response.headers.get('Cache-Control', '')
        return response.read()


assert b'COMING' in check(store, '/', [200])
assert b'COMING' in check(store, '/en/products', [200], 'invalid')
check(store, catalog, [403])
check(staff, '/', [302])
assert b'Private preview key' in check(staff, '/__preview', [200])
check(staff, '/en/login', [403])
# A person opening an office page is sent to the key form; its data stays refused.
check(staff, '/en/dashboard', [302], page=True)
check(staff, '/api/v1/customers', [403], page=True)
check(api, config, [403])
check(staff, '/en/login', [403], 'STORE_KEY')
check(store, catalog, [403], 'STAFF_KEY')
assert b'COMING<br>' not in check(store, '/en', [200], 'STORE_KEY')
products = json.loads(check(store, catalog, [200], 'STORE_KEY'))['data']
assert isinstance(products, list)
print('Products in first page:', len(products))
assert json.loads(check(api, config, [200], 'STAFF_KEY'))['data']['ordersOpen'] is False
check(staff, '/', [200, 302, 307, 308], 'STAFF_KEY')
