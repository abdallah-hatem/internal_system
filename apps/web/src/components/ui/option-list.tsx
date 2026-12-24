'use client';

import { useState, type Ref } from 'react';
import { useTranslations } from 'next-intl';
import { Check } from '@/components/ui/icons';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { EmptyState } from '@/components/ui/empty-state';
import { markOf, PickerEnd, PickerMark, type EndTone, type PickerItem, type PickerKind } from '@/components/ui/picker';
import { searchFinds } from '@/lib/localized-name';
import { isTouchScreen } from '@/lib/use-phone';
import { cn } from '@/lib/utils';

export interface SelectOption extends PickerItem {
  /** Second line, e.g. an SKU or a cycle's status. */
  hint?: string;
  /** A figure at the end of the row, and of the field once chosen: "Owes 38,600". */
  end?: string;
  endTone?: EndTone;
  /**
   * More text the search box matches but nobody sees: a product's name in
   * the other language, so "تيل" finds a row labelled "Brake pads" on /en.
   */
  keywords?: string;
  disabled?: boolean;
}

/** What a shop or a branch owes, at the end of its row: amber while there is any. */
export function owesEnd(owed: number, text: string): Pick<SelectOption, 'end' | 'endTone'> {
  return { end: text, endTone: owed > 0 ? 'warning' : 'muted' };
}

/**
 * The choices themselves, with a search box over a long list. In a `Select`'s
 * panel, and open in its own column in Filters.
 *
 * Labels sit in `<bdi>`: a Latin name inside an Arabic form is isolated, so it
 * truncates at its own end rather than losing its start, and a trailing "." in
 * "Guangzhou Trading Co." stays after the name instead of jumping in front of it.
 */
export function OptionList({
  kind,
  options,
  chosen,
  onPick,
  search,
  searchPlaceholder,
  label,
  emptyText,
  emptyHint,
  compact = false,
  commandRef,
  className,
  listClassName,
}: {
  kind: PickerKind;
  options: SelectOption[];
  chosen: string;
  onPick: (value: string) => void;
  search: boolean;
  searchPlaceholder?: string;
  /** What the list is called to a screen reader. */
  label: string;
  emptyText?: string;
  emptyHint?: string;
  /** Lower rows with no mark, for a narrow column. */
  compact?: boolean;
  commandRef?: Ref<HTMLDivElement>;
  className?: string;
  listClassName?: string;
}) {
  const t = useTranslations('common');
  // On a touch screen the search box is read-only until it is tapped: a
  // read-only box cannot raise the keyboard, so scrolling the list (or any
  // focus cmdk moves around) no longer opens it over the options (owner
  // 2026-10-26: not focusing it on open was not enough). Gone with the panel.
  const [searchArmed, setSearchArmed] = useState(false);

  return (
    <Command
      ref={commandRef}
      label={label}
      // With no search box nothing here takes Tab, and the arrows are heard on
      // this element: an open column would be out of a keyboard's reach.
      tabIndex={search ? -1 : 0}
      defaultValue={options.some((o) => o.value === chosen) ? chosen : undefined}
      className={cn('min-h-0 rounded-lg bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring/40', compact && '[&_[data-slot=command-input-wrapper]]:mx-0', className)}
      // Filter on the hint too, so an SKU or a cycle status finds its row;
      // Arabic spelling differences forgiven (§3, 2026-10-15).
      filter={(value, typed) => {
        const o = options.find((x) => x.value === value);
        return searchFinds(`${o?.label ?? ''} ${o?.hint ?? ''} ${o?.keywords ?? ''}`, typed) ? 1 : 0;
      }}
    >
      {search && (
        <CommandInput
          placeholder={searchPlaceholder ?? t('searchList')}
          readOnly={isTouchScreen() && !searchArmed}
          onPointerDown={() => setSearchArmed(true)}
        />
      )}
      <CommandList label={label} className={cn('max-sm:m-0', compact && 'm-0', listClassName)}>
        {/* Nothing to choose at all: say so, and why. It used to open as a
            blank strip; the empty message lived only behind the search box,
            which a short list does not have (owner, 2026-10-15). */}
        {options.length === 0 ? (
          <div data-testid="select-empty">
            <EmptyState size="compact" icon={null} title={emptyText ?? t('noOptionsYet')} description={emptyHint} />
          </div>
        ) : (
          search && (
            <CommandEmpty className="p-0">
              <EmptyState size="compact" icon={null} title={t('noOptionsMatch')} />
            </CommandEmpty>
          )
        )}
        <CommandGroup className={compact ? 'p-0' : 'max-sm:p-0 sm:px-2 sm:pb-2'}>
          {options.map((o) => {
            const on = o.value === chosen;
            const mark = compact ? null : markOf(kind, o);
            return (
              <CommandItem
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                onSelect={() => onPick(o.value)}
                data-chosen={on || undefined}
                className={cn(
                  'group/row gap-3 rounded-lg px-2.5 max-sm:min-h-12',
                  compact ? 'min-h-9 px-3 py-1 sm:mb-0.5' : 'min-h-10 py-1.5',
                  // Filled whether or not the arrows are on it.
                  on && 'bg-primary text-primary-foreground data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground',
                )}
              >
                {mark && <PickerMark mark={mark} large className={cn(!('image' in mark) && (on ? 'bg-primary-foreground/15' : 'group-data-[selected=true]/row:bg-card'))} />}
                <span className="min-w-0 flex-1">
                  <bdi className={cn('block truncate text-start', on ? 'font-bold' : 'font-medium')}>{o.label}</bdi>
                  {o.hint && (
                    <bdi className={cn('block truncate text-start text-xs', on ? 'text-current' : 'text-muted-foreground')}>{o.hint}</bdi>
                  )}
                </span>
                {o.end && (
                  <PickerEnd tone={o.endTone} chosen={on}>
                    {o.end}
                  </PickerEnd>
                )}
                {on && <Check className="size-4 shrink-0 text-current" />}
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}
