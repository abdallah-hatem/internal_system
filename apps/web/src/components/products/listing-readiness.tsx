'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, ChevronRight } from '../ui/icons';

export type ListingField =
  'names' | 'summaries' | 'full' | 'features' | 'specs' | 'compatibility' | 'box' | 'photo';

export function ListingReadiness({
  checks,
  onSelect,
}: {
  checks: Record<ListingField, boolean>;
  onSelect: (field: ListingField) => void;
}) {
  const t = useTranslations('productEditor');
  const [expanded, setExpanded] = useState(false);
  const items = Object.keys(checks) as ListingField[];
  const missing = items.filter((id) => !checks[id]);
  const count = items.length - missing.length;
  const percent = Math.round((100 * count) / items.length);
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={t(expanded ? 'collapse' : 'expand')}
        className="flex w-full items-center gap-3 p-4 text-start hover:bg-muted/40"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="relative grid size-14 shrink-0 place-items-center">
          <svg viewBox="0 0 48 48" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
            <circle
              cx="24"
              cy="24"
              r="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              className="text-muted"
            />
            {count > 0 && (
              <circle
                cx="24"
                cy="24"
                r="21"
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
                pathLength="100"
                strokeLinecap="round"
                strokeDasharray={`${percent} 100`}
                className="text-success"
              />
            )}
          </svg>
          <bdi className="text-sm font-extrabold tabular-nums">{`${percent}%`}</bdi>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-extrabold">{t('ready')}</span>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {missing.length ? t('progress', { count, total: items.length }) : t('complete')}
          </span>
        </span>
        <ChevronDown className={expanded ? 'size-4 rotate-180' : 'size-4'} />
      </button>
      {expanded ? (
        <div className="border-t border-border px-4 pb-3">
          {items.map((id) => (
            <button
              type="button"
              key={id}
              aria-label={`${t(checks[id] ? 'done' : 'missing')} ${t(id)}`}
              onClick={() => onSelect(id)}
              className="flex w-full items-center gap-2.5 rounded-lg py-2 text-start text-sm font-medium hover:text-primary"
            >
              <span
                className={
                  checks[id]
                    ? 'grid size-5 shrink-0 place-items-center rounded-full bg-success/10 text-success'
                    : 'size-5 shrink-0 rounded-full border-2 border-border'
                }
              >
                {checks[id] && <Check className="size-3.5" />}
              </span>
              {t(id)}
              <ChevronRight className="ms-auto size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
            </button>
          ))}
          <p className="mt-2 text-xs text-muted-foreground">{t('both')}</p>
        </div>
      ) : (
        missing.length > 0 && (
          <button
            type="button"
            onClick={() => onSelect(missing[0])}
            className="flex w-full items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-3 text-start text-sm font-bold text-foreground hover:text-primary"
          >
            {t('fix', { field: t(missing[0]) })}
            <ChevronRight className="size-4 shrink-0 text-primary rtl:rotate-180" />
          </button>
        )
      )}
    </section>
  );
}
