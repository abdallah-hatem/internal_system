'use client';

import { useRef, type KeyboardEvent } from 'react';
import { ChevronRight, type IconComponent } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

export interface TabBarTab<K extends string> {
  key: K;
  label: string;
}

/**
 * Arrow keys between tabs, in reading order for a row; up and down as well,
 * for a menu down the side.
 */
function useTabKeys<K extends string>(tabs: readonly { key: K }[], onChange: (key: K) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const step =
      e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowUp'
          ? -1
          : e.key === 'ArrowRight'
            ? rtl ? -1 : 1
            : e.key === 'ArrowLeft'
              ? rtl ? 1 : -1
              : 0;
    let next = index + step;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else if (!step) return;
    e.preventDefault();
    next = (next + tabs.length) % tabs.length;
    refs.current[next]?.focus();
    onChange(tabs[next].key);
  };

  return { refs, onKeyDown };
}

/**
 * A horizontal row of tabs over a page's views (Payments | Instalment plans,
 * owner 2026-10-16). It only draws and reports: which tab is open is the
 * page's to keep — in the URL, so a refresh or the back button returns to it.
 *
 * Arrow keys move between tabs in reading order, so in Arabic the left arrow
 * goes forward; Home and End jump to the ends.
 */
export function TabBar<K extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: readonly TabBarTab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** What the views are, for a screen reader. */
  label: string;
  className?: string;
}) {
  const { refs, onKeyDown } = useTabKeys(tabs, onChange);

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        'scrollbar-clean inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden rounded-[8px] border border-border bg-card p-1',
        className,
      )}
    >
      {tabs.map((tab, i) => {
        const selected = tab.key === value;
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            data-testid={`tab-${tab.key}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'shrink-0 cursor-pointer whitespace-nowrap rounded-[6px] px-4 py-2 text-sm font-bold',
              selected
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SideTab<K extends string> extends TabBarTab<K> {
  icon: IconComponent;
  /** Something waiting in that view: edits not saved, or a field to fix. The label is read out after the tab's name. */
  mark?: { icon: IconComponent; label: string; className: string };
}

/**
 * The same tabs as a menu down the side of the page, like a phone's settings
 * (owner 2026-12-22, Settings design B). Below lg there is no side to stand
 * on, so it is a row above the page that scrolls when it does not fit.
 */
export function SideTabs<K extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly SideTab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** What the views are, for a screen reader. */
  label: string;
}) {
  const { refs, onKeyDown } = useTabKeys(tabs, onChange);
  return (
    <div
      role="tablist"
      aria-label={label}
      className="scrollbar-clean flex gap-1 overflow-x-auto overflow-y-hidden rounded-xl border border-border bg-card p-1.5 lg:flex-col lg:p-2"
    >
      {tabs.map((tab, i) => {
        const selected = tab.key === value;
        const Icon = tab.icon;
        const Mark = tab.mark?.icon;
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            data-testid={`tab-${tab.key}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'flex min-h-11 shrink-0 grow cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-semibold sm:px-3 lg:grow-0 lg:justify-start lg:gap-3',
              selected ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'hidden size-8 shrink-0 items-center justify-center rounded-full sm:flex',
                selected ? 'bg-primary/10' : 'bg-muted text-muted-foreground',
              )}
            >
              <Icon className="size-4" />
            </span>
            {tab.label}
            {tab.mark && Mark ? (
              // In the arrow's place: a long name beside both would push one out of the box.
              <span title={tab.mark.label} className={cn('shrink-0 lg:ms-auto', tab.mark.className)}>
                <Mark aria-hidden="true" className="size-4" />
                <span className="sr-only">{tab.mark.label}</span>
              </span>
            ) : (
              <ChevronRight aria-hidden="true" className="ms-auto hidden size-4 text-muted-foreground lg:block rtl:rotate-180" />
            )}
          </button>
        );
      })}
    </div>
  );
}
