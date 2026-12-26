import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/localise';

/**
 * Everything may be read. The pages of one buyer (cart, checkout, account, an order) say `noindex` themselves, and a
 * search engine that is not let in never sees it: it then lists the bare address when somebody links to it. What is closed
 * is the sign-in's own addresses, where there is nothing to read; not the rest of /api, which the pages draw themselves from.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/api/account/'] }], sitemap: `${siteUrl()}/sitemap.xml` };
}
