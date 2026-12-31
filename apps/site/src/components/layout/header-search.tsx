'use client';

import { startTransition, createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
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

type Variant = 'header' | 'hero' | 'catalogue';
const fieldId = (variant: Variant) => `search-${variant}`;

/** The button and the field: the same ones before the page is awake and after, so nothing moves or changes when it wakes. */
function SearchFields({ variant, ...field }: { variant: Variant } & ComponentProps<'input'>) {
  const t = useTranslations('nav');
  return (
    <>
      <button type="submit" className="srch-btn" aria-label={t('search')}>
        <Icon name="search" weight="bold" />
      </button>
      <label className="sr-only" htmlFor={fieldId(variant)}>
        {t('search')}
      </label>
      <input
        {...field}
        id={fieldId(variant)}
        name="search"
        type="search"
        enterKeyHint="search"
        maxLength={80}
        placeholder={t('searchPlaceholder')}
        autoComplete="off"
      />
    </>
  );
}

const boxClass = (variant: Variant) => (variant === 'header' ? 'hd-search' : 'h-srch');

/**
 * The box as a ready-made page carries it: such a page is the same for everyone, so it cannot say what this address
 * searches for. It is a plain form, and works before anything is awake; SearchBox then takes its place.
 */
export function SearchBoxAhead({ variant }: { variant: Variant }) {
  const locale = useLocale();
  return (
    <form role="search" className={boxClass(variant)} action={`/${locale}/products`}>
      <SearchFields variant={variant} />
    </form>
  );
}

/** What somebody was already typing in the box this one takes the place of. */
function typedAhead(variant: Variant) {
  // The server draws this too, and has neither a page nor the names of its parts.
  if (typeof document === 'undefined') return null;
  const box = document.getElementById(fieldId(variant));
  return box instanceof HTMLInputElement ? { text: box.value, held: box === document.activeElement } : null;
}

export function SearchBox({ variant }: { variant: Variant }) {
  const { value, edit, navigate, inline, home, term } = useCatalogueSearch();
  const [ahead] = useState(() => typedAhead(variant));
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const show = home && open && !!term && term === value.trim();

  function schedule(raw: string) {
    setOpen(true);
    edit(raw, () => {
      if (inline || raw.trim()) navigate(raw);
    });
  }

  const takeOver = useEffectEvent(() => {
    if (!ahead) return;
    if (ahead.held) input.current?.focus({ preventScroll: true });
    if (ahead.text.trim() && ahead.text !== value) schedule(ahead.text);
  });
  // Before the next paint: the letters are never seen to go.
  useEffect(() => queueMicrotask(() => takeOver()), []);

  return (
    <form
      role="search"
      className={boxClass(variant)}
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
      <SearchFields
        variant={variant}
        ref={input}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        aria-controls={show ? 'home-matches' : undefined}
        value={value}
        onChange={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) {
            edit(e.currentTarget.value);
          } else schedule(e.currentTarget.value);
        }}
        onCompositionEnd={(e) => schedule(e.currentTarget.value)}
      />
      {show && <ProductSuggestions key={term} term={term} />}
    </form>
  );
}
