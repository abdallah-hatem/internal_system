/** The width and height a WebP file says it has, from its first 30 bytes; null when it is not one. */
export function webpSize(b: Uint8Array): { width: number; height: number } | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b.length < 30 || !at(0, 'RIFF') || !at(8, 'WEBP')) return null;
  const u16 = (i: number) => b[i]! | (b[i + 1]! << 8);
  const u24 = (i: number) => u16(i) | (b[i + 2]! << 16);
  if (at(12, 'VP8X')) return { width: u24(24) + 1, height: u24(27) + 1 };
  if (at(12, 'VP8 ')) return { width: u16(26) & 0x3fff, height: u16(28) & 0x3fff };
  if (at(12, 'VP8L')) return { width: (u16(21) & 0x3fff) + 1, height: ((u24(22) >> 6) & 0x3fff) + 1 };
  return null;
}
