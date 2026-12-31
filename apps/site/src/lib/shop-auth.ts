import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, EncryptJWT, importPKCS8, jwtDecrypt, jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { cookies } from 'next/headers';
import type { DeliveryPin } from '@sf/shared';
import type { Locale } from '@/i18n/routing';
import { requestBase } from './api';
import type { CheckoutInput } from './checkout';

export type Provider = 'apple' | 'google';
export type Shopper = { provider: Provider; sub: string; email: string; name: string; sid: string };
export type Flow = { provider: Provider; locale: Locale; checkout: boolean; state: string; nonce: string; verifier: string };
/** Where their orders go: what they keep in their account (`kept`), else what their last order said. */
export type SavedDelivery = {
  delivery: (Partial<CheckoutInput> & { pin?: DeliveryPin | null }) | null;
  kept: boolean;
};
export type History = SavedDelivery & {
  orders: { number: string; phone: string; status: string; total: string; createdAt: string }[];
};

export const origin = (process.env.SHOP_ORIGIN || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3002').replace(/\/$/, '');
export const secure = origin.startsWith('https://');
export const sessionName = (secure ? '__Host-' : '') + 'sf-shopper';
export const flowName = (secure ? '__Host-' : '') + 'sf-login';
const random = () => randomBytes(32).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest();
const callback = (provider: Provider) => origin + '/api/account/' + provider;
const keys = {
  google: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  apple: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
};

export function available(provider: Provider): boolean {
  const e = process.env;
  const localDev = e.NODE_ENV !== 'production' && /^http:\/\/localhost:(3002|3142)$/.test(origin);
  if (!secure && !localDev) return false;
  if ((e.SHOP_SESSION_SECRET?.length ?? 0) < 32 || (e.SHOP_TICKET_SECRET?.length ?? 0) < 32 ||
      e.SHOP_SESSION_SECRET === e.SHOP_TICKET_SECRET) return false;
  return provider === 'google'
    ? !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET)
    : secure && !!(e.APPLE_SERVICE_ID && e.APPLE_TEAM_ID && e.APPLE_KEY_ID && e.APPLE_PRIVATE_KEY);
}

function cookieKey() {
  const secret = process.env.SHOP_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('Missing session secret');
  return hash(secret);
}

export function seal(payload: JWTPayload, purpose: 'login' | 'session', seconds: number) {
  return new EncryptJWT(payload).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt().setAudience(purpose).setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .encrypt(cookieKey());
}

export async function unseal<T extends Flow | Shopper>(value: string | undefined, purpose: 'login' | 'session') {
  if (!value) return null;
  try {
    const { payload } = await jwtDecrypt(value, cookieKey(), {
      audience: purpose, keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
      requiredClaims: ['exp'],
    });
    return payload as T;
  } catch {
    return null;
  }
}

export async function currentShopper() {
  return unseal<Shopper>((await cookies()).get(sessionName)?.value, 'session');
}

export function begin(provider: Provider, locale: Locale, checkout: boolean) {
  if (!available(provider)) throw new Error('Provider unavailable');
  const flow: Flow = { provider, locale, checkout, state: random(), nonce: random(), verifier: random() };
  const google = provider === 'google';
  const url = new URL(google ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://appleid.apple.com/auth/authorize');
  url.search = new URLSearchParams({
    response_type: 'code', redirect_uri: callback(provider), state: flow.state, nonce: flow.nonce,
    ...(google ? {
      client_id: process.env.GOOGLE_CLIENT_ID!, scope: 'openid email profile',
      code_challenge: hash(flow.verifier).toString('base64url'), code_challenge_method: 'S256',
    } : {
      client_id: process.env.APPLE_SERVICE_ID!, scope: 'email', response_mode: 'form_post',
    }),
  }).toString();
  return { flow, url };
}

async function appleSecret(client: string) {
  const key = await importPKCS8(process.env.APPLE_PRIVATE_KEY!.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: process.env.APPLE_KEY_ID! })
    .setIssuer(process.env.APPLE_TEAM_ID!).setSubject(client).setAudience('https://appleid.apple.com')
    .setIssuedAt().setExpirationTime('5m').sign(key);
}

export async function finish(flow: Flow, provider: Provider, state: string, code: string): Promise<Shopper> {
  if (flow.provider !== provider || state !== flow.state || !code || !available(provider)) throw new Error('Invalid login');
  const google = provider === 'google';
  const client = google ? process.env.GOOGLE_CLIENT_ID! : process.env.APPLE_SERVICE_ID!;
  const res = await fetch(google ? 'https://oauth2.googleapis.com/token' : 'https://appleid.apple.com/auth/token', {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: callback(provider), client_id: client,
      client_secret: google ? process.env.GOOGLE_CLIENT_SECRET! : await appleSecret(client),
      ...(google ? { code_verifier: flow.verifier } : {}),
    }),
  });
  if (!res.ok) throw new Error('Sign-in failed');
  const { id_token } = await res.json();
  const { payload } = await jwtVerify(id_token, keys[provider], {
    issuer: google ? ['https://accounts.google.com', 'accounts.google.com'] : 'https://appleid.apple.com',
    algorithms: ['RS256'], audience: client, requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
  });
  if (!payload.sub || payload.nonce !== flow.nonce || (payload.azp && payload.azp !== client)) throw new Error('Invalid identity');
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  return {
    provider, sub: hash(provider + ':' + payload.sub).toString('hex'), sid: random(),
    email: verified && typeof payload.email === 'string' ? payload.email.slice(0, 254) : '',
    name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : '',
  };
}

/** Who they are and what they signed in with, for one use. The office keeps it (§24), so it goes with every ticket. */
export async function ticket(shopper: Shopper, audience: string) {
  const secret = process.env.SHOP_TICKET_SECRET;
  if (!secret || secret.length < 32) throw new Error('Missing ticket secret');
  const { provider, email, name } = shopper;
  return new SignJWT({ provider, email, name }).setProtectedHeader({ alg: 'HS256' }).setSubject(shopper.sub)
    .setIssuer('sf-store').setAudience(audience).setIssuedAt().setExpirationTime('60s')
    .sign(new TextEncoder().encode(secret));
}

export async function historyFor(shopper: Shopper): Promise<History | null> {
  try {
    const response = await fetch(requestBase() + '/public/shop/account', {
      headers: { 'x-shop-ticket': await ticket(shopper, 'history') },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    return response.ok ? { kept: false, ...(await response.json()).data } : null;
  } catch {
    return null;
  }
}
