"""Exercise preview login redirects and cancellation without a provider account."""
import http.client
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import os
import sys

host = 'sfmotostore.com'
keys = dict(line.split('=', 1) for line in
            Path(os.getenv('SF_CHECK_KEYS', Path.home() / '.config/sf-store/preview.env')).read_text().splitlines())


def request(method, path, expected, cookie='', preview=False, form=None):
    conn = http.client.HTTPSConnection(host, timeout=20)
    headers = {'Cookie': cookie}
    if preview:
        headers.update({'X-SF-Preview': keys['STORE_KEY'], 'Origin': 'https://' + host})
    if form is not None:
        headers.update({'Origin': 'https://appleid.apple.com',
                        'Content-Type': 'application/x-www-form-urlencoded'})
    conn.request(method, path, body=form, headers=headers)
    res = conn.getresponse()
    body = res.read()
    assert res.status == expected, (path.split('?')[0], res.status)
    cookies = SimpleCookie()
    for name, value in res.getheaders():
        if name.lower() == 'set-cookie':
            cookies.load(value)
    conn.close()
    return res, cookies, body


for provider in sys.argv[1:] or ['google']:
    google = provider == 'google'
    assert provider in ('google', 'apple')
    path = '/api/account/' + provider
    method = 'GET' if google else 'POST'
    request(method, path, 403)
    for locale, destination in [('en', 'account'), ('ar', 'checkout')]:
        landing = '/' + locale + '/' + destination
        res, _, _ = request('GET', landing, 200, preview=True)
        assert res.getheader('Referrer-Policy') == 'same-origin'
        start = '/api/account/start?provider=' + provider + '&locale=' + locale + '&next=' + destination
        request('POST', start, 403)
        res, jar, _ = request('POST', start, 303, preview=True)
        loc = urlsplit(res.getheader('Location'))
        assert loc.hostname == ('accounts.google.com' if google else 'appleid.apple.com')
        params = parse_qs(loc.query)
        assert params['redirect_uri'] == ['https://' + host + path]
        if not google:
            assert params['client_id'] == ['com.abdallahhatem.sfstore.web']
            assert params['response_mode'] == ['form_post']
            assert jar['__Host-sf-login']['samesite'].lower() == 'none'
        bridge = jar['__Host-sf_return']
        assert bridge['secure'] and bridge['httponly'] and bridge['samesite'].lower() == 'none'
        # Simulate the provider return without the Strict preview cookie.
        cookie = '; '.join(k + '=' + v.value for k, v in jar.items())
        res, after, _ = request(method, path + ('?error=access_denied' if google else ''),
                                303, cookie, form=None if google else 'error=user_cancelled_authorize')
        assert '__Host-sf-shopper' not in after
        target = res.getheader('Location').removeprefix('https://' + host)
        assert target == '/' + locale + '/account?error=login' + ('&next=checkout' if destination == 'checkout' else '')
        cookie = '__Host-sf_return=' + after['__Host-sf_return'].value
        request('GET', '/api/v1/public/shop/products', 403, cookie)
        _, final, body = request('GET', target, 200, cookie)
        assert final['__Host-sf_return']['max-age'] == '0' and b'COMING<br>' not in body
        print(provider, locale, destination, 'preview and cancellation passed')
