/**
 * One key per opened form, sent as `Idempotency-Key`, so a retry of the same
 * save never makes a second one. `crypto.randomUUID` only exists in a secure
 * context, and the office opens the dev server over the LAN by IP, so it has a
 * fallback — uniqueness per person and per minute is all the server needs.
 */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
