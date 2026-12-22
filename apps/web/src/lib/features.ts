/**
 * Parts of the office app that exist but are switched off somewhere — defined
 * once here, read by the menu, the notifications and the pages themselves.
 *
 * REQUESTS — the Requests page (order requests and import requests from the
 * shops, two tabs of one page). Nothing in the menu leads there since the
 * shops' own store was retired; old alerts still open it.
 *
 *   NEXT_PUBLIC_FEATURE_REQUESTS=off  hides it
 *
 * Fixed into the bundle at build time: changing it needs a rebuild.
 */

/** The rule, apart from the environment so it can be tested on any input. */
export function requestsEnabled(flag?: string): boolean {
  return !['off', 'false', '0'].includes(flag?.trim().toLowerCase() ?? '');
}

// Spelled out in full: Next only inlines `process.env.NEXT_PUBLIC_…` written
// literally, so this cannot be read through a variable.
export const REQUESTS_ENABLED = requestsEnabled(process.env.NEXT_PUBLIC_FEATURE_REQUESTS);

/** The features this build has on, in the form the navigation model takes. */
export const ENABLED_FEATURES: readonly 'requests'[] = REQUESTS_ENABLED ? ['requests'] : [];
