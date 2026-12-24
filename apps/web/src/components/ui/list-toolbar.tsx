'use client';

import { cloneElement, useState, type ReactElement, type ReactNode } from 'react';
import { ArrowUpDown, Check, Funnel, Search } from '@/components/ui/icons';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { useIsPhone } from '@/lib/use-phone';
import { useNumberFormat } from '@/lib/numbers';
import { Dialog } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/**
 * The search box every office list puts above its rows.
 *
 * One definition, because there were sixteen: Products wrapped its search in a
 * white card with the filters under it, Suppliers had a bare box, Ledger a row
 * of pickers beside it, Sales stacked a date range and pills underneath — the
 * same action drawn four ways (owner, 2026-10-18: "why products tab is the only
 * tab with different search bar and filters ui?").
 *
 * A plain `type="text"` input on the field background from globals.css, the
 * glass at the start edge (logical `start-3` / `ps-10`, so it moves to the right
 * in Arabic). The placeholder names it for a screen reader too.
 *
 * `phonePlaceholder` is a shorter one for a phone, where the full one is cut off
 * mid-word (the ledger's at 390px, owner 2026-10-28); the label keeps the full one.
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  phonePlaceholder,
  label,
  id,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Shown instead of `placeholder` on a phone. */
  phonePlaceholder?: string;
  /** For a screen reader; the placeholder when not given. */
  label?: string;
  id?: string;
  className?: string;
}) {
  const isPhone = useIsPhone();
  return (
    <div data-slot="search-field" className={cn('relative w-full', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id={id}
        type="text"
        aria-label={label ?? placeholder}
        placeholder={isPhone && phonePlaceholder ? phonePlaceholder : placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full rounded-lg border border-input pe-4 ps-10 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 sm:h-10"
      />
    </div>
  );
}

export interface ListSort {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

/**
 * A server list's orders for the Sort button, the first being the one it opens
 * in: that one leaves the address, so it is not something to clear.
 */
export function listSort(
  list: { sort: string; setSort: (value: string | null) => void },
  labels: Record<string, string>,
): ListSort {
  const options = Object.entries(labels).map(([value, label]) => ({ value, label }));
  return {
    value: list.sort || options[0].value,
    options,
    onChange: (value) => list.setSort(value === options[0].value ? null : value),
  };
}

/**
 * The line above a list (owner 2026-12-24, option B): the search, one Filters
 * button with how many are on, one Sort button. Under it, how many rows match
 * and Clear all.
 *
 *   <ListToolbar
 *     {...list.toolbar}
 *     search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
 *     filters={<FilterGroup label={t('status')}><FilterChoices … /></FilterGroup>}
 *     sort={listSort(list, { newest: tc('sorts.newest'), oldest: tc('sorts.oldest') })}
 *   />
 *
 * The filters open together: a box under the button, and on a phone the
 * floating sheet every pop-up is. A choice applies at once, so "Show 12" only
 * closes it, and its number is the list's own. A list with nothing to filter or
 * sort by has no such button rather than an empty one.
 */
export function ListToolbar({
  search,
  filters,
  activeFilters = 0,
  sort,
  total,
  busy = false,
  note,
  onClear,
  onClearFilters,
  children,
  after,
  className,
}: {
  search: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    phonePlaceholder?: string;
    label?: string;
    id?: string;
  };
  /** `FilterGroup`s. */
  filters?: ReactNode;
  /** How many of them are narrowing the list now. */
  activeFilters?: number;
  sort?: ListSort;
  /** Rows matching, over every page. */
  total?: number;
  /** The rows (and `total`) are still the previous choice's. */
  busy?: boolean;
  /** After the count: what the list opens on, when that hides rows ("Partially paid"). */
  note?: string;
  /** Given while anything is on, the search included: shows Clear all. */
  onClear?: () => void;
  /** Given while a filter is on: Clear, inside the filters. The search stays. */
  onClearFilters?: () => void;
  /** Beside the buttons: something that acts on the list. */
  children?: ReactNode;
  /** Under the row: a refusal from the server about the range just picked, say. */
  after?: ReactNode;
  className?: string;
}) {
  const buttons = filters || sort || children;
  return (
    <div className={cn('space-y-2', className)}>
      <div data-slot="list-toolbar" className="flex flex-wrap items-center gap-2.5">
        <SearchField {...search} className="min-w-0 flex-[1_1_100%] sm:flex-[1_1_15rem]" />
        {buttons && (
          <div className="flex w-full items-center gap-2.5 sm:w-auto">
            {filters && (
              <FiltersButton active={activeFilters} total={total} busy={busy} onClear={onClearFilters}>
                {filters}
              </FiltersButton>
            )}
            {sort && <SortButton {...sort} />}
            {children}
          </div>
        )}
      </div>
      {/* Its place is held while the first answer is on its way: added with the
          rows, it pushed the whole list down as they landed. */}
      {(total !== undefined || busy || onClear) && (
        <ResultsLine total={total} busy={busy} note={note} onClear={onClear} />
      )}
      {after}
    </div>
  );
}

function ResultsLine({
  total,
  busy,
  note,
  onClear,
}: {
  total?: number;
  busy: boolean;
  note?: string;
  onClear?: () => void;
}) {
  const t = useTranslations('common');
  const { formatNumber } = useNumberFormat();
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 text-sm text-muted-foreground">
      <span role="status" data-testid="list-count" data-busy={busy} className={cn('transition-opacity', busy && 'opacity-50')}>
        {total !== undefined && [t('resultsCount', { count: total, n: formatNumber(total) }), note].filter(Boolean).join(' · ')}
      </span>
      {onClear && (
        <button
          type="button"
          data-testid="clear-all-filters"
          onClick={onClear}
          className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-sm font-bold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
        >
          {t('clearAll')}
        </button>
      )}
    </div>
  );
}

const TOOL =
  'inline-flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3.5 text-sm font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-10 sm:flex-initial';

/** Something that opens from a toolbar button: a box under it, the sheet on a phone. */
function ToolPanel({
  trigger,
  title,
  open,
  setOpen,
  footer,
  width,
  children,
}: {
  trigger: ReactElement<Record<string, unknown>>;
  title: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  footer?: ReactNode;
  width: string;
  children: ReactNode;
}) {
  const isPhone = useIsPhone();
  if (isPhone) {
    return (
      <>
        {cloneElement(trigger, { onClick: () => setOpen(true), 'aria-haspopup': 'dialog', 'aria-expanded': open })}
        {open && (
          <Dialog title={title} onClose={() => setOpen(false)} footer={footer} data-list-panel="">
            {children}
          </Dialog>
        )}
      </>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label={title}
        data-list-panel=""
        className={cn(
          'flex max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] flex-col rounded-xl border-border bg-card p-0 shadow-xl',
          width,
        )}
      >
        <div className="scrollbar-clean min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {footer && <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">{footer}</div>}
      </PopoverContent>
    </Popover>
  );
}

function FiltersButton({
  active,
  total,
  busy,
  onClear,
  children,
}: {
  active: number;
  total?: number;
  busy: boolean;
  onClear?: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('common');
  const { formatNumber } = useNumberFormat();
  const [open, setOpen] = useState(false);
  return (
    <ToolPanel
      title={t('filters')}
      open={open}
      setOpen={setOpen}
      width="w-[32rem]"
      trigger={
        <button
          type="button"
          data-testid="list-filters"
          data-active={active}
          className={cn(
            TOOL,
            active > 0
              ? 'border-primary bg-primary/5 text-primary hover:bg-primary/10'
              : 'border-border bg-card text-foreground hover:bg-muted',
          )}
        >
          <Funnel className="size-4.5 shrink-0" />
          {t('filters')}
          {active > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground tabular-nums">
              {active}
            </span>
          )}
        </button>
      }
      footer={
        <>
          {onClear && (
            <button
              type="button"
              data-testid="filters-clear"
              onClick={onClear}
              className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted sm:min-h-10"
            >
              {t('clear')}
            </button>
          )}
          <button
            type="button"
            data-testid="filters-show"
            onClick={() => setOpen(false)}
            className="main-button ms-auto inline-flex cursor-pointer items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {/* Never the last choice's number while the new one is counted. */}
            {total === undefined || busy ? t('showResultsPlain') : t('showResults', { count: total, n: formatNumber(total) })}
          </button>
        </>
      }
    >
      <div className="space-y-5">{children}</div>
    </ToolPanel>
  );
}

function SortButton({ value, options, onChange }: ListSort) {
  const t = useTranslations('common');
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <ToolPanel
      title={t('sortBy')}
      open={open}
      setOpen={setOpen}
      width="w-64"
      trigger={
        <button
          type="button"
          data-testid="list-sort"
          data-value={current?.value}
          aria-label={`${t('sortBy')}: ${current?.label ?? ''}`}
          className={cn(TOOL, 'border-border bg-card text-foreground hover:bg-muted')}
        >
          <ArrowUpDown className="size-4 shrink-0" />
          <span className="truncate">{current?.label}</span>
        </button>
      }
    >
      <div role="group" aria-label={t('sortBy')} className="-m-2 flex flex-col">
        {options.map((o) => {
          const on = o.value === current?.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              data-testid={`sort-${o.value}`}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
              className={cn(
                'flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-start text-sm text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-10',
                on && 'font-bold',
              )}
            >
              {o.label}
              {on && <Check className="size-4 text-primary" />}
            </button>
          );
        })}
      </div>
    </ToolPanel>
  );
}

/** One question in the filters: its name, then its choices or a picker. */
export function FilterGroup({ label, children, testId }: { label: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId}>
      <p className="mb-2 text-sm font-semibold text-foreground">{label}</p>
      {children}
    </div>
  );
}

/**
 * A filter's few choices, all in view, one chosen. A list too long to read at
 * a glance (every customer, every category) is a `Select` instead.
 */
export function FilterChoices<V extends string>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
  testId?: string;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testId} data-slot="filter-choices" className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-11 cursor-pointer rounded-lg border px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9 sm:px-3',
              on ? 'border-primary bg-primary/5 text-primary' : 'border-border bg-card text-foreground hover:bg-muted',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
