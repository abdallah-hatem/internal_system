'use client';

import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from '@/components/ui/icons';

export const PAGE_SIZE = 10;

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

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4">
      <p className="text-sm text-gray-500">
        {t.rich('showing', {
          start: String(start),
          end: String(end),
          total: String(totalItems),
          n: (chunks) => <span className="font-medium text-gray-700 tabular-nums">{chunks}</span>,
        })}
      </p>

      <div className="flex items-center gap-1">
        {/* Previous */}
        <button
          type="button"
          onClick={(event) => changePage(page - 1, event.currentTarget)}
          disabled={page <= 1}
          aria-label={t('previous')}
          className="cursor-pointer p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft data-testid="pagination-prev-icon" className="h-4 w-4 rtl:rotate-180" />
        </button>

        {/* Page numbers */}
        {pages.map((p, i) =>
          p === '...' ? (
            <span key={`dots-${i}`} className="px-2 text-gray-400 text-sm">
              &hellip;
            </span>
          ) : (
            <button
              type="button"
              key={p}
              onClick={(event) => changePage(p, event.currentTarget)}
              aria-current={p === page ? 'page' : undefined}
              className={`cursor-pointer min-w-[32px] tabular-nums h-8 px-2 rounded-lg text-sm font-medium transition-colors ${
                p === page
                  ? 'bg-primary-600 text-white'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {p}
            </button>
          )
        )}

        {/* Next */}
        <button
          type="button"
          onClick={(event) => changePage(page + 1, event.currentTarget)}
          disabled={page >= totalPages}
          aria-label={t('next')}
          className="cursor-pointer p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronRight data-testid="pagination-next-icon" className="h-4 w-4 rtl:rotate-180" />
        </button>
      </div>
    </div>
  );
}
