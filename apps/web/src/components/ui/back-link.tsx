'use client';

import { useTranslations } from 'next-intl';
import { ArrowLeft } from '@/components/ui/icons';

/**
 * Motorsport back button at the top of detail pages.
 * Solid `bg-card` bordered pill with a left-facing sportbike badge (mirrored
 * in RTL so it always rides "back") and subtle S&F racing slashes.
 */
export function BackLink({ onClick, label }: { onClick: () => void; label?: string }) {
  const tc = useTranslations('common');
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="back-link"
      className="group inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-card pe-3.5 ps-2 py-1.5 text-xs font-bold uppercase tracking-wider text-foreground shadow-xs transition-all duration-150 hover:border-primary/50 hover:shadow-sm active:scale-[0.98] touch-manipulation sm:min-h-9 rtl:normal-case rtl:tracking-normal"
    >
      <span
        aria-hidden="true"
        className="inline-flex h-6 items-center justify-center gap-1 rounded-md bg-primary/10 px-2 text-primary transition-colors duration-150 group-hover:bg-primary group-hover:text-primary-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5" />
        {/* Crisp left-facing sportbike silhouette with speed lines; mirrored in RTL. */}
        <svg
          viewBox="0 0 28 18"
          fill="none"
          aria-hidden="true"
          className="h-4 w-6 transition-transform duration-200 ease-out group-hover:-translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:translate-x-0.5"
        >
          {/* Rear & front wheels */}
          <circle cx="20.5" cy="13" r="3.2" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="7.5" cy="13" r="3.2" stroke="currentColor" strokeWidth="1.6" />
          {/* Frame, tank, seat & fairing */}
          <path
            d="M20.5 13L17.5 8.5H13L9.5 10.2L7.5 13M13 8.5L11.2 5.2H9.2M17.5 8.5L19.8 6.8H22.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9.5 7.4L7.2 8.4L8.2 10.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Trailing speed lines */}
          <path
            d="M24.2 6.8H26.5M24.8 9.4H27"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            className="opacity-70 transition-opacity duration-150 group-hover:opacity-100"
          />
        </svg>
      </span>
      <span>{label ?? tc('back')}</span>
      <span aria-hidden="true" className="ms-0.5 flex items-center gap-0.5">
        <span className="h-3 w-1 -skew-x-[18deg] rounded-[1px] bg-primary/25 transition-colors duration-150 group-hover:bg-primary rtl:skew-x-[18deg]" />
        <span className="h-3 w-1 -skew-x-[18deg] rounded-[1px] bg-primary/15 transition-colors duration-150 group-hover:bg-primary/60 rtl:skew-x-[18deg]" />
      </span>
    </button>
  );
}
