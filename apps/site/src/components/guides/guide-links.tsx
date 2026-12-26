import type { Guide } from '@/content/guides';
import type { Locale } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import './guides.css';

/** Guides to go on to, each with what it answers. `as`: the heading that fits under the page's own. */
export function GuideLinks({ guides, locale, as: Heading }: { guides: readonly Guide[]; locale: Locale; as: 'h2' | 'h3' }) {
  return (
    <ul className="guide-list">
      {guides.map((g) => (
        <li key={g.slug} className="card">
          <Heading><Link href={`/guides/${g.slug}`}>{g.title[locale]}</Link></Heading>
          <p>{g.description[locale]}</p>
        </li>
      ))}
    </ul>
  );
}
