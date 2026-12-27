'use client';

import { Fragment } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';

export const PAGE_SIZE = 10;

/** One square of the strip: a finger's width, and on a phone an equal share of the row. The ring is inside, or the strip cuts it. */
const CELL =
  'flex h-[46px] min-w-0 flex-1 items-center justify-center px-1 sm:min-w-[46px] sm:flex-none sm:px-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const PRESSABLE = 'cursor-pointer transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';
const DOTS = 'flex h-[46px] min-w-0 flex-1 items-center justify-center text-sm text-muted-foreground sm:w-[46px] sm:flex-none';

interface PaginationProps {
  /** Current 1-based page number */
  page: number;
  /** Total number of pages */
  totalPages: number;
  /** Callback when page changes */
  onPageChange: (page: number, transition: PageTransition) => void;
  /** Total items count (shown in summary) */
  totalItems: number;
  /** Rows on a page (the list's own when it asked the server for another size). */
  pageSize?: number;
}

export interface PageTransition {
  scrolled: Promise<void>;
  release: () => void;
}

/** Keep the scroll range intact while real cards are replaced by skeletons. */
function startPageTransition(button: HTMLButtonElement): PageTransition {
  const main = button.closest('main');
  const section = button.closest<HTMLElement>('[data-pagination-section]');
  const panel = section ?? button.closest<HTMLElement>('main > *');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const behavior = reduced ? 'instant' : 'smooth';
  if (panel) {
    panel.style.setProperty('--paging-height', panel.getBoundingClientRect().height + 'px');
    panel.dataset.paging = '';
  }

  let frame: number;
  let timer: number;
  let finish: () => void;
  const scrolled = new Promise<void>(resolve => {
    finish = resolve;
    // Commit the URL and skeletons first so the update cannot cancel the scroll.
    frame = requestAnimationFrame(() => {
      const moving = main && !reduced && (section || main.scrollTop > 0);
      if (moving) {
        main.addEventListener('scrollend', finish, { once: true });
        timer = window.setTimeout(finish, 1200);
      }
      if (section) section.scrollIntoView({ block: 'start', behavior });
      else main?.scrollTo?.({ top: 0, behavior });
      if (!moving) finish();
    });
  });
  return {
    scrolled,
    release() {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      main?.removeEventListener('scrollend', finish);
      panel?.style.removeProperty('--paging-height');
      if (panel) delete panel.dataset.paging;
    },
  };
}

export function Pagination({ page, totalPages, onPageChange, totalItems, pageSize = PAGE_SIZE }: PaginationProps) {
  const t = useTranslations('pagination');
  if (totalPages <= 1) return null;

  // Only explicit paging moves the viewport. Filter resets and refetches leave it alone.
  function changePage(next: number, button: HTMLButtonElement) {
    if (next === page || next < 1 || next > totalPages) return;
    onPageChange(next, startPageTransition(button));
  }

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  // Build page numbers to display (always show first, last, and nearby pages)
  const pages: (number | '...')[] = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 1 && i <= page + 1)) {
      pages.push(i);
    } else if (pages[pages.length - 1] !== '...') {
      pages.push('...');
    }
  }

  // Five numbers fit a phone. Past that the pages beside this one are left out there, and dots stand where they were.
  const crowded = pages.length > 5;
  const beside = (p: number | '...') => crowded && p !== '...' && p !== page && p !== 1 && p !== totalPages;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4">
      <p className="text-center text-sm text-gray-500">
        {t.rich('showing', {
          start: String(start),
          end: String(end),
          total: String(totalItems),
          n: (chunks) => <span className="font-medium text-gray-700 tabular-nums">{chunks}</span>,
        })}
      </p>

      <div
        data-testid="pagination-strip"
        className="flex overflow-hidden rounded-xl border border-border bg-card divide-x divide-border rtl:divide-x-reverse"
      >
        <button
          type="button"
          onClick={(event) => changePage(page - 1, event.currentTarget)}
          disabled={page <= 1}
          aria-label={t('previous')}
          className={`${CELL} ${PRESSABLE} text-muted-foreground`}
        >
          <ChevronLeft data-testid="pagination-prev-icon" className="h-5 w-5 rtl:rotate-180" />
        </button>

        {pages.map((p, i) => {
          if (p === '...') {
            return <span key={`dots-${i}`} aria-hidden="true" className={DOTS}>&hellip;</span>;
          }
          const hidden = beside(p);
          const dotted = hidden && pages[i - 1] !== '...' && pages[i + 1] !== '...';
          return (
            <Fragment key={p}>
              {dotted && <span aria-hidden="true" className={`${DOTS} sm:hidden`}>&hellip;</span>}
              <button
                type="button"
                onClick={(event) => changePage(p, event.currentTarget)}
                aria-current={p === page ? 'page' : undefined}
                className={`${CELL} ${hidden ? 'max-sm:hidden' : ''} text-[15px] font-semibold tabular-nums ${
                  p === page ? 'bg-primary text-primary-foreground' : `${PRESSABLE} text-foreground`
                }`}
              >
                {p}
              </button>
            </Fragment>
          );
        })}

        <button
          type="button"
          onClick={(event) => changePage(page + 1, event.currentTarget)}
          disabled={page >= totalPages}
          aria-label={t('next')}
          className={`${CELL} ${PRESSABLE} text-muted-foreground`}
        >
          <ChevronRight data-testid="pagination-next-icon" className="h-5 w-5 rtl:rotate-180" />
        </button>
      </div>
    </div>
  );
}
