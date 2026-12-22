/**
 * A product photo straight from Cloudflare, at the size it is shown (owner
 * 2026-12-23). Every upload is stored at three widths — thumb 200, card 800,
 * original 1600 (the API's `modules/files/image.ts`) — and the media domain
 * keeps them at Cloudflare's edge and in the browser. Resizing them again on
 * our own server meant every tap waited for it, and nothing kept the answer.
 *
 * Any other address is used as it is.
 */
export function photoLoader({ src, width }: { src: string; width: number }): string {
  const size = width <= 256 ? 'thumb' : width <= 828 ? 'card' : 'original';
  return src.replace(/-(thumb|card|original)\.webp$/, `-${size}.webp`);
}
