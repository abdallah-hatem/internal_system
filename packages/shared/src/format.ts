/**
 * Pure formatting and input-normalisation helpers shared across apps/api,
 * apps/web (Office Dashboard), and apps/site (B2B Public Website).
 */

export function formatMoney(amount: number | string, decimals = 2): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

export function formatQty(qty: number | string): string {
  const n = typeof qty === 'string' ? Number(qty) : qty;
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
}

/**
 * Normalises Egyptian mobile input (e.g. "+20 101 234 5678" -> "01012345678").
 * Returns null if the result is not a valid 11-digit 01x Egyptian mobile.
 */
export function normalizeEgyptianMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('20') && digits.length === 12
    ? `0${digits.slice(2)}`
    : digits.startsWith('0020') && digits.length === 14
      ? `0${digits.slice(4)}`
      : digits;
  return /^01[0125]\d{8}$/.test(local) ? local : null;
}

export function buildWhatsAppUrl(phoneE164Digits: string, message: string): string {
  const clean = phoneE164Digits.replace(/\D/g, '');
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}
