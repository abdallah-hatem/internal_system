import { Link } from '@/i18n/navigation';
import { pageBlocks } from '@/lib/page-blocks';

/** The phrase the office writes for the returns page, in either language: an English text also stands in for a missing Arabic one. */
const RETURNS_PAGE = /(\bdelivery\s+(?:&|and)\s+returns\s+page\b|صفحة\s+التوصيل\s+والإرجاع(?!\p{L}))/iu;

/** Splitting on a group keeps what it matched, at the odd places. The rest stays text: React writes it, never as markup. */
function Words({ text, link }: { text: string; link: boolean }) {
  if (!link) return text;
  return text.split(new RegExp(RETURNS_PAGE, 'giu')).map((part, i) => (i % 2 ? <Link key={i} href="/delivery-returns">{part}</Link> : part));
}

/** A static page's text as typed in the office. `linkReturns`: there is a returns page to go to, and this is not it. */
export function PageText({ body, linkReturns }: { body: string; linkReturns: boolean }) {
  return (
    <div className="prose mt-5">
      {pageBlocks(body).map((b, i) => (
        <section key={i}>
          {b.heading && <h2>{b.heading}</h2>}
          {b.parts.map((part, n) =>
            'text' in part ? (
              <p key={n}><Words text={part.text} link={linkReturns} /></p>
            ) : (
              <ul key={n}>{part.items.map((item, m) => <li key={m}><Words text={item} link={linkReturns} /></li>)}</ul>
            ),
          )}
        </section>
      ))}
    </div>
  );
}
