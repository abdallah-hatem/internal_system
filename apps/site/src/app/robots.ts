import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/localise';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/ar/cart', '/en/cart', '/ar/checkout', '/en/checkout', '/ar/order/', '/en/order/', '/ar/confirm/', '/en/confirm/'] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
