import { getTranslations } from 'next-intl/server';
import { allProducts } from '@/lib/all-products';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { llmsText } from '@/lib/llms';

/** Made when it is asked for, like the site map: a build has no API to ask. */
export const dynamic = 'force-dynamic';

/** For an assistant to read, not a page for a search engine to show beside the shop's own. */
const HEADERS = { 'X-Robots-Tag': 'noindex' };
/** Better no file for ten minutes than one that says the shop sells nothing. */
const later = () => new Response(null, { status: 503, headers: { ...HEADERS, 'Retry-After': '600', 'Cache-Control': 'no-store' } });

export async function GET() {
  try {
    const [en, ar, config, categories, products] = await Promise.all([
      getTranslations({ locale: 'en', namespace: 'search' }),
      getTranslations({ locale: 'ar', namespace: 'search' }),
      api.config({ revalidate: 60 }),
      api.categories({ revalidate: CATALOGUE_REVALIDATE }),
      allProducts(),
    ]);
    if (config.maintenanceMode) return later();
    return new Response(llmsText({ en, ar }, { config, categories, products }), {
      headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  } catch (err) {
    console.error('llms.txt', err);
    return later();
  }
}
