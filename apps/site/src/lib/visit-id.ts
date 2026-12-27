import { deviceStorage, readJson } from './storage';

/** Where the store's own statistics keep the visit going on (lib/visit-stats.ts). */
export const VISIT_KEY = 'sf-visit';

/** Which visit an order is placed in, so the API that places it can count it (BUSINESS_LOGIC §25). */
export function visitHeader(): Record<string, string> {
  const id = (readJson(deviceStorage, VISIT_KEY) as { id?: unknown } | null)?.id;
  // Anything else could make the order itself fail.
  return typeof id === 'string' && /^[\w-]{36}$/.test(id) ? { 'x-shop-visit': id } : {};
}
