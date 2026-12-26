import type { Thing } from '@/lib/structured-data';

/** What a page says to a search engine in its own words. A name with `</script>` in it must not end the script. */
export function JsonLd({ things }: { things: Thing[] }) {
  if (!things.length) return null;
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': things }).replace(/</g, '\\u003c');
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
