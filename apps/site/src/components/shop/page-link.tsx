'use client';

import { createContext, useContext, useEffect, useState, useTransition, type ComponentProps, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ProductGridSkeleton } from './shop-skeletons';

type LinkProps = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: string | { pathname: string; query: Record<string, string> };
};
const PagingContext = createContext<((href: LinkProps['href']) => void) | null>(null);

/** Start fetching and scrolling together. Keep the outgoing grid's dimensions until both finish. */
export function PagedResults({ count, children }: { count: number; children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [outgoing, setOutgoing] = useState<{ count: number; children: ReactNode } | null>(null);
  const loading = pending || outgoing !== null;

  useEffect(() => {
    if (!outgoing) return;
    const release = () => setOutgoing(null);
    window.addEventListener('scrollend', release, { once: true });
    // Fallback for browsers that omit scrollend or interrupt the animation.
    const fallback = window.setTimeout(release, 1000);
    return () => {
      window.removeEventListener('scrollend', release);
      window.clearTimeout(fallback);
    };
  }, [outgoing]);

  function goToPage(href: LinkProps['href']) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && window.scrollY > 0) setOutgoing({ count, children });
    startTransition(() => router.push(href, { scroll: false }));
    window.scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
  }

  return (
    <PagingContext.Provider value={goToPage}>
      <div aria-busy={loading} className="relative">
        <div inert={loading} className={loading ? 'invisible' : undefined}>{outgoing?.children ?? children}</div>
        {loading && <div className="absolute inset-0"><ProductGridSkeleton count={outgoing?.count ?? count} /></div>}
      </div>
    </PagingContext.Provider>
  );
}

export function PageLink(props: LinkProps) {
  const goToPage = useContext(PagingContext);
  return (
    <Link
      {...props}
      scroll={false}
      onNavigate={event => {
        if (!goToPage) return;
        event.preventDefault();
        if (props['aria-current'] !== 'page') goToPage(props.href);
      }}
    />
  );
}
