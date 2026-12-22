'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronsUpDown, X } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { searchFinds } from '@/lib/localized-name';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { isTouchScreen } from '@/lib/use-phone';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { EmptyState } from '@/components/ui/empty-state';

/** Lists shorter than this are faster to scan than to search. */
const SEARCH_THRESHOLD = 4;

export interface SelectOption {
  value: string;
  label: string;
  /** Second line, e.g. an SKU or a cycle's status. */
  hint?: string;
  /**
   * More text the search box matches but nobody sees — a product's name in
   * the other language, so "تيل" finds a row labelled "Brake pads" on /en.
   */
  keywords?: string;
  disabled?: boolean;
}

/**
 * A searchable select, built on Radix Popover and cmdk.
 *
 * A native <select> is right for a handful of options and we keep it there. It
 * stops being right once the list is long: it cannot be filtered, so picking
 * one cycle out of thirty means scrolling a system popup reading codes that
 * differ by two digits.
 *
 * Radix handles the parts that are easy to get subtly wrong — focus trapping,
 * dismissal, scroll locking, aria wiring, and collision-aware positioning so
 * the panel flips above the trigger near the bottom of a modal instead of
 * overflowing it.
 *
 * A hidden input carries `name`, so forms reading values through FormData work
 * unchanged.
 *
 * The search box only appears once the list is long enough to need it
 * (SEARCH_THRESHOLD). On three currencies a search field is noise, and it also
 * steals the first keystroke from someone who just wants to arrow down.
 *
 * Labels sit in `<bdi>`: a Latin name inside an Arabic form is isolated, so it
 * truncates at its own end rather than losing its start, and a trailing "." in
 * "Guangzhou Trading Co." stays after the name instead of jumping in front of it.
 */
export function Select({
  name,
  options,
  value,
  defaultValue,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyText,
  emptyHint,
  required,
  disabled,
  clearable = false,
  className,
  id,
  listMinWidth,
  searchable,
}: {
  /** Whether the list has a search box; by its length when not given. */
  searchable?: boolean;
  name?: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  /** What to say when the list has nothing to choose at all. */
  emptyText?: string;
  /** Under it: why it is empty, or where the first one is made. */
  emptyHint?: string;
  required?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  id?: string;
  /**
   * The narrowest the list may be, wider than a narrow trigger when its rows
   * need the room (the sale line's product picker, UI audit M2). Never wider
   * than the screen less an 8px gutter each side.
   */
  listMinWidth?: string;
}) {
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(defaultValue ?? '');
  const selected = controlled ? value! : internal;

  const t = useTranslations('common');
  const [open, setOpen] = useState(false);
  // On a touch screen the search box is read-only until it is tapped: a
  // read-only box cannot raise the keyboard, so scrolling the list (or any
  // focus cmdk moves around) no longer opens it over the options (owner
  // 2026-10-26 — not focusing it on open was not enough). Re-armed on close.
  const [searchArmed, setSearchArmed] = useState(false);
  /** Open or close, and disarm the search box whenever it closes. */
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setSearchArmed(false);
  };
  const [invalid, setInvalid] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const commandRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();

  const showSearch = searchable ?? options.length >= SEARCH_THRESHOLD;

  const selectedOption = useMemo(
    () => options.find((o) => o.value === selected),
    [options, selected],
  );

  // Match the panel to the trigger so the control reads as one element rather
  // than a button with an unrelated menu hanging off it.
  useEffect(() => {
    if (open) setWidth(triggerRef.current?.offsetWidth);
  }, [open]);

  const commit = (v: string) => {
    if (!controlled) setInternal(v);
    onChange?.(v);
    setInvalid(false);
    changeOpen(false);
  };

  return (
    <div className={cn('relative', className)}>
      <input type="hidden" name={name} value={selected} readOnly />

      {/* Mirrors required-ness for forms that call reportValidity(); a hidden
          input cannot be focused, so it cannot carry `required` itself.

          It has to fill the control rather than measure 0x0: on a zero-sized box
          the browser blocks the submit, fails to focus the offending field, and
          gives up silently — the form just stops responding with nothing shown.
          Sized and overlaid, the native bubble lands on the control, and the
          `invalid` event lets us show a message that outlives it. */}
      {required && !selected && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value=""
          onChange={() => {}}
          onInvalid={() => setInvalid(true)}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}

      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            ref={triggerRef}
            type="button"
            role="combobox"
            data-slot="select-trigger"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg border border-border bg-card shadow-xs',
              'px-3 py-2 text-start text-sm font-medium transition-colors',
              'hover:border-primary/45',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary',
              'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
              open && 'border-primary ring-2 ring-primary/15',
              invalid && !open && 'border-destructive ring-2 ring-destructive/20',
            )}
          >
            <bdi
              data-slot="select-value"
              className={cn(
                'block min-w-0 flex-1 truncate text-start',
                selectedOption ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {selectedOption?.label ?? placeholder ?? t('selectPlaceholder')}
            </bdi>

            {clearable && selectedOption && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear"
                onPointerDown={(e) => {
                  // Stop the trigger from toggling the popover open.
                  e.preventDefault();
                  e.stopPropagation();
                  commit('');
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}

            <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground opacity-70" />
          </button>
        </PopoverTrigger>

        <PopoverContent
          ref={panelRef}
          tabIndex={-1}
          align="start"
          sideOffset={4}
          style={
            width
              ? {
                  width,
                  ...(listMinWidth && {
                    minWidth: `min(${listMinWidth}, calc(100vw - 1rem))`,
                    maxWidth: 'calc(100vw - 1rem)',
                  }),
                }
              : undefined
          }
          className="p-0"
          onOpenAutoFocus={(e) => {
            // With a search box on a computer, Radix puts the cursor in it.
            if (showSearch && !isTouchScreen()) return;
            // No search box: nothing inside is tabbable, so Radix would leave
            // focus on the panel and cmdk — which listens on its own root —
            // would never see the arrow keys. On a touch screen, the search box
            // waits to be tapped: focusing it raised the keyboard over the list
            // it was opened to show (owner 2026-10-23/24, the installed app too).
            e.preventDefault();
            // cmdk forwards root focus to its input. Keep touch focus on
            // the panel until the user explicitly taps the search field.
            (showSearch ? panelRef : commandRef).current?.focus();
          }}
        >
          <Command
            ref={commandRef}
            // Filter on the hint too, so an SKU or a cycle status finds its row;
            // Arabic spelling differences forgiven (§3, 2026-10-15).
            filter={(itemValue, search) => {
              const opt = options.find((o) => o.value === itemValue);
              const haystack = `${opt?.label ?? ''} ${opt?.hint ?? ''} ${opt?.keywords ?? ''}`;
              return searchFinds(haystack, search) ? 1 : 0;
            }}
          >
            {showSearch && (
              <CommandInput
                placeholder={searchPlaceholder ?? t('searchList')}
                className="h-9"
                readOnly={isTouchScreen() && !searchArmed}
                onPointerDown={() => setSearchArmed(true)}
              />
            )}
            <CommandList>
              {/* Nothing to choose at all: say so, and why. It used to open
                  as a blank strip — the empty message lived only behind the
                  search box, which a short list does not have (owner,
                  2026-10-15). */}
              {options.length === 0 ? (
                <div data-testid="select-empty">
                  <EmptyState size="compact" icon={null} title={emptyText ?? t('noOptionsYet')} description={emptyHint} />
                </div>
              ) : (
                showSearch && (
                  <CommandEmpty className="p-0">
                    <EmptyState size="compact" icon={null} title={t('noOptionsMatch')} />
                  </CommandEmpty>
                )
              )}
              <CommandGroup>
                {options.map((opt) => (
                  <CommandItem
                    key={opt.value}
                    value={opt.value}
                    disabled={opt.disabled}
                    onSelect={commit}
                    className="gap-2"
                  >
                    <span className="min-w-0 flex-1">
                      <bdi
                        className={cn(
                          'block truncate text-start',
                          opt.value === selected && 'font-medium',
                        )}
                      >
                        {opt.label}
                      </bdi>
                      {opt.hint && (
                        <bdi className="block truncate text-start text-xs text-muted-foreground">
                          {opt.hint}
                        </bdi>
                      )}
                    </span>
                    <Check
                      className={cn(
                        'h-4 w-4 shrink-0 text-primary',
                        opt.value === selected ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {invalid && (
        <p role="alert" data-slot="select-error" className="mt-1 text-xs text-destructive">
          {t('required')}
        </p>
      )}
    </div>
  );
}
