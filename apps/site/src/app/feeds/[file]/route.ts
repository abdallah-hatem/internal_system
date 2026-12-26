import { getTranslations } from 'next-intl/server';
import { isLocale } from '@/i18n/routing';
import { allProducts } from '@/lib/all-products';
import { api } from '@/lib/api';
import { productFeed } from '@/lib/product-feed';

/** Made when it is asked for, like the site map: a build has no API to ask. */
export const dynamic = 'force-dynamic';

/** Read by Merchant Center and by nobody else: no page leads here, and it is not a page to find. */
const HEADERS = { 'X-Robots-Tag': 'noindex' };
/** Google keeps the products it has when the file does not answer, and drops those a file leaves out. */
const later = () => new Response(null, { status: 503, headers: { ...HEADERS, 'Retry-After': '600', 'Cache-Control': 'no-store' } });

/** /feeds/products-ar.xml and /feeds/products-en.xml (§24, "Being found on Google"). */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const locale = (await params).file.match(/^products-([a-z]+)\.xml$/)?.[1];
  if (!locale || !isLocale(locale)) return new Response(null, { status: 404, headers: HEADERS });
  try {
    const [t, config, products] = await Promise.all([getTranslations({ locale, namespace: 'search' }), api.config({ revalidate: 60 }), allProducts()]);
    // While the shop is closed for maintenance its pages show no product to compare with.
    const file = config.maintenanceMode ? null : productFeed(t, locale, config, products);
    return file ? new Response(file, { headers: { ...HEADERS, 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }) : later();
  } catch (err) {
    console.error('product feed', err);
    return later();
  }
}
