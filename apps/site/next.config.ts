import path from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

/**
 * Hosts product photos may come from: the API's own host (uploads served by
 * the API) plus any listed in IMAGE_HOSTS (comma-separated, e.g. an R2 bucket's
 * public domain). Anything else is refused by next/image.
 */
function imageHosts(): { protocol: 'http' | 'https'; hostname: string }[] {
  const hosts = new Set<string>();
  const out: { protocol: 'http' | 'https'; hostname: string }[] = [];
  const add = (raw: string) => {
    try {
      const u = new URL(raw.includes('://') ? raw : `https://${raw}`);
      const key = `${u.protocol}${u.hostname}`;
      if (hosts.has(key)) return;
      hosts.add(key);
      out.push({ protocol: u.protocol === 'http:' ? 'http' : 'https', hostname: u.hostname });
    } catch {
      /* a malformed entry is skipped, not fatal */
    }
  };
  add(API_URL);
  if (process.env.NEXT_PUBLIC_MEDIA_URL) add(process.env.NEXT_PUBLIC_MEDIA_URL);
  for (const h of (process.env.IMAGE_HOSTS ?? '').split(',').map((s) => s.trim()).filter(Boolean)) add(h);
  return out;
}

const hosts = imageHosts();
const allowsLocal = hosts.some(
  (h) => h.hostname === 'localhost' || h.hostname === '127.0.0.1' || h.hostname === '::1',
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @sf/shared lives two folders up (packages/shared), linked by npm.
  turbopack: {
    root: path.join(__dirname, '../..'),
    // lib/fonts.ts imports a font as `x.woff2?url` for its address, to ask for it ahead. Only those: a rule for every
    // .woff2 leaves the addresses in styles/fonts.css as they were written, and they lead nowhere.
    rules: { '*.woff2': { condition: { query: /url/ }, type: 'asset' } },
  },
  outputFileTracingRoot: path.join(__dirname, '../..'),
  // The server image runs only the files Next.js traces. Local runs keep the default output.
  ...(process.env.BUILD_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
  images: {
    remotePatterns: hosts,
    ...(allowsLocal ? { dangerouslyAllowLocalIP: true } : {}),
  },
  poweredByHeader: false,
  // Whoever reads a page for a search engine or a chat waits for its title, its address and whether it exists at all, and
  // finds them in <head>. Without this, when the API is slow, a page has begun (200) before it knows, and says the rest at
  // the end of the body, where Google does not take a page's address from. Next has its own list; it leaves out Googlebot.
  htmlLimitedBots: /bot|crawl|spider|slurp|google|bing|yandex|baidu|facebook|whatsapp|telegram|twitter|linkedin|slack|discord|skype|pinterest|preview|embed|archive|lighthouse|yeti|sogou|vkshare|tumblr/i,
  devIndicators: false,
};

export default withNextIntl(nextConfig);
