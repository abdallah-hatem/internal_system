'use client';

import { startTransition, createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Icon } from '@/components/ui/icons';
import { ProductSuggestions } from './product-suggestions';
import { usePathname, useRouter } from '@/i18n/navigation';

function useSearchDraft() {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    // Following a link or pressing Back supersedes a pending keystroke.
    function cancel() {
      clearTimeout(timer.current);
      setDraft(null);
    }
    function onLink(event: MouseEvent) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('a[href]:not([target])')) cancel();
    }
    document.addEventListener('click', onLink, true);
    window.addEventListener('popstate', cancel);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('click', onLink, true);
      window.removeEventListener('popstate', cancel);
    };
  }, []);

  function edit(text: string, submit?: () => void) {
    clearTimeout(timer.current);
    setDraft(text);
    if (submit) timer.current = setTimeout(submit, 300);
  }

  function commit(navigate: () => void) {
    clearTimeout(timer.current);
    // Release the draft with the new server results, never before them.
    startTransition(() => {
      setDraft(null);
      navigate();
    });
  }

  return { draft, edit, commit };
}

const SearchContext = createContext<ReturnType<typeof useSearchDraft> | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  return <SearchContext.Provider value={useSearchDraft()}>{children}</SearchContext.Provider>;
}

export function useCatalogueSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const home = pathname === '/';
  const inline = home || pathname === '/products' || pathname.startsWith('/c/');
  const { draft, edit, commit } = useContext(SearchContext)!;
  const value = draft ?? params.get('search') ?? '';

  function navigate(text: string, sort?: string) {
    const term = text.trim();
    if (!inline) {
      commit(() => router.push(term ? { pathname: '/products', query: { search: term } } : '/products'));
      return;
    }
    const query = new URLSearchParams(params.toString());
    query.delete('page');
    if (term) query.set('search', term);
    else query.delete('search');
    if (sort === 'featured') query.delete('sort');
    else if (sort) query.set('sort', sort);
    if (home) {
      // Keep the query shareable without starting a Next page navigation.
      commit(() => {
        const url = new URL(window.location.href);
        url.search = query.toString();
        window.history.replaceState(null, '', url);
      });
      return;
    }
    const href = query.size ? `${pathname}?${query}` : pathname;
    commit(() => {
      if (sort) router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    });
  }

  return { value, edit, navigate, inline, home, term: params.get('search') ?? '' };
}

export function SearchBox({ variant }: { variant: 'header' | 'hero' | 'catalogue' }) {
  const t = useTranslations('nav');
  const { value, edit, navigate, inline, home, term } = useCatalogueSearch();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const show = home && open && !!term && term === value.trim();

  function schedule(raw: string) {
    setOpen(true);
    edit(raw, () => {
      if (inline || raw.trim()) navigate(raw);
    });
  }

  return (
    <form
      role="search"
      className={variant === 'header' ? 'hd-search' : 'h-srch'}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (!home || e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          input.current?.focus();
          setOpen(false);
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const links = Array.from(e.currentTarget.querySelectorAll('a'));
          if (!links.length) return;
          e.preventDefault();
          const index = links.findIndex(link => link === e.target);
          const next = index + (e.key === 'ArrowDown' ? 1 : -1);
          (links[next] ?? input.current)?.focus();
        }
      }}
      onClick={(e) => {
        // The rim of the box, outside the field and the button.
        if (e.target === e.currentTarget) input.current?.focus();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (home || !value.trim()) input.current?.focus();
        if (home) setOpen(true);
        navigate(value);
      }}
    >
      <button type="submit" className="srch-btn" aria-label={t('search')}>
        <Icon name="search" weight="bold" />
      </button>
      <label className="sr-only" htmlFor={`search-${variant}`}>
        {t('search')}
      </label>
      <input
        ref={input}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        aria-controls={show ? 'home-matches' : undefined}
        id={`search-${variant}`}
        name="search"
        type="search"
        enterKeyHint="search"
        maxLength={80}
        value={value}
        onChange={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) {
            edit(e.currentTarget.value);
          } else schedule(e.currentTarget.value);
        }}
        onCompositionEnd={(e) => schedule(e.currentTarget.value)}
        placeholder={t('searchPlaceholder')}
        autoComplete="off"
      />
      {show && <ProductSuggestions key={term} term={term} />}
    </form>
  );
}
