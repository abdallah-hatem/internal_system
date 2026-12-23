/**
 * Turning what was typed into a contact field into something a phone can open.
 * Free text on the server, so anything may be in it.
 */

/** `tel:` for a number, spaces and dashes dropped. Null when there is no number in it. */
export function telHref(value: string | null | undefined): string | null {
  const v = (value ?? '').replace(/[^\d+]/g, '');
  return /^\+?\d{3,}$/.test(v) ? `tel:${v}` : null;
}

/**
 * WhatsApp's own link for a number, which it only takes with the country code.
 * An Egyptian mobile written the local way (010…) is given its code, and twelve
 * digits or more can only have one already. Any other number with no code in it
 * could be anybody's, so there is no link.
 */
export function whatsappHref(value: string | null | undefined): string | null {
  const v = (value ?? '').replace(/[^\d+]/g, '');
  const digits = v.replace(/\D/g, '');
  if (/^01[0125]\d{8}$/.test(digits)) return `https://wa.me/2${digits}`;
  if (v.startsWith('+') && digits.length >= 8) return `https://wa.me/${digits}`;
  if (!digits.startsWith('0') && digits.length >= 12) return `https://wa.me/${digits}`;
  if (digits.startsWith('00') && digits.length >= 10) return `https://wa.me/${digits.slice(2)}`;
  return null;
}

/** `mailto:` for an address. Null when it is not one. */
export function mailHref(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  return /^[^\s@]+@[^\s@]+$/.test(v) ? `mailto:${v}` : null;
}
