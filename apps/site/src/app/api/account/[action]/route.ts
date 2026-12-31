import { NextRequest, NextResponse } from 'next/server';
import {
  begin, finish, flowName, origin, seal, secure, sessionName, ticket, unseal,
  type Flow, type Shopper,
} from '@/lib/shop-auth';

type Context = { params: Promise<{ action: string }> };
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const cookie = { httpOnly: true, secure, path: '/', sameSite: 'lax' as const };
const redirect = (to: string | URL) => NextResponse.redirect(new URL(to, origin), { status: 303, headers });
const refusal = () => NextResponse.json({ error: 'SHOP_SESSION_EXPIRED' }, { status: 403, headers });

async function handle(req: NextRequest, context: Context) {
  const { action } = await context.params;
  const params = req.nextUrl.searchParams;
  const locale = params.get('locale') === 'en' ? 'en' : 'ar';
  const checkout = params.get('next') === 'checkout';
  const back = (failed: boolean) => {
    const query = [failed && 'error=login', failed && checkout && 'next=checkout'].filter(Boolean).join('&');
    return redirect('/' + locale + '/account' + (query && '?' + query));
  };
  if (action === 'google' || action === 'apple') {
    if (req.method !== (action === 'apple' ? 'POST' : 'GET')) return back(true);
    const flow = await unseal<Flow>(req.cookies.get(flowName)?.value, 'login');
    const failed = redirect('/' + (flow?.locale ?? locale) + '/account?error=login' + (flow?.checkout ? '&next=checkout' : ''));
    if (!flow) return failed;
    try {
      const values = action === 'apple' ? await req.formData() : params;
      const shopper = await finish(flow, action, String(values.get('state') ?? ''), String(values.get('code') ?? ''));
      const response = redirect('/' + flow.locale + (flow.checkout ? '/checkout' : '/account'));
      const lifetime = 7 * 86400;
      response.cookies.set(sessionName, await seal(shopper, 'session', lifetime), { ...cookie, maxAge: lifetime });
      response.cookies.set(flowName, '', { ...cookie, maxAge: 0 });
      return response;
    } catch {
      return failed;
    }
  }

  const ours = req.method === 'POST' && req.headers.get('origin') === origin;
  // A person is looking at the answer to these two: they get the account page, never a line of code.
  if (!ours && (action === 'logout' || action === 'start')) return back(action === 'start');
  if (!ours) return refusal();
  if (action === 'logout') {
    const response = redirect('/' + locale + (checkout ? '/checkout' : '/account'));
    for (const name of [sessionName, flowName]) response.cookies.set(name, '', { ...cookie, maxAge: 0 });
    return response;
  }
  if (action === 'ticket') {
    const shopper = await unseal<Shopper>(req.cookies.get(sessionName)?.value, 'session');
    const key = req.headers.get('x-checkout-key') ?? '';
    const details = req.headers.get('x-ticket-for') === 'details';
    if (!shopper || shopper.sid !== req.headers.get('x-shop-session') || (!details && !/^[a-f0-9-]{36}$/i.test(key))) return refusal();
    return NextResponse.json({ ticket: await ticket(shopper, details ? 'details' : 'checkout:' + key) }, { headers });
  }
  const provider = params.get('provider');
  if (action !== 'start' || (provider !== 'google' && provider !== 'apple')) return refusal();
  try {
    const { flow, url } = begin(provider, locale, checkout);
    const response = redirect(url);
    response.cookies.set(flowName, await seal(flow, 'login', 600), {
      ...cookie, sameSite: provider === 'apple' ? 'none' : 'lax', maxAge: 600,
    });
    return response;
  } catch {
    return back(true);
  }
}

export { handle as GET, handle as POST };
