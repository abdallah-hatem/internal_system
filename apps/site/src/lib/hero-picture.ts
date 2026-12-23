/**
 * The homepage's headset. Live, it is on the media domain at the same three
 * widths as every product photo, so Cloudflare and the browser both keep it
 * (`photoLoader`); resized by our own server, every visit fetched it again. The
 * media copy never changes: a new picture is a new `-v2` name. Without a media
 * domain (local, practice) it is the file in `public/`.
 */
export function heroPicture(media = process.env.NEXT_PUBLIC_MEDIA_URL): { src: string; onMedia: boolean } {
  return media
    ? { src: `${media.replace(/\/$/, '')}/site/hero-headset-v1-card.webp`, onMedia: true }
    : { src: '/images/hero-headset.png', onMedia: false };
}

/** 20 px wide, shown blurred in its place until the picture arrives. */
export const HERO_BLUR = 'data:image/webp;base64,UklGRl4AAABXRUJQVlA4IFIAAABQBACdASoUABQAPu1irFAppSQisBgIATAdiWcAz6AQ8AgQhXKC/aE1Z8MAAP70Iuufuj7/c9c1A5JFlqKk6VHn/kvkIqo2nSBIcUjZrmCSgAAA';
