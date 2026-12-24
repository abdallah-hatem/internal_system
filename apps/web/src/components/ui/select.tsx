'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { isTouchScreen, useIsPhone } from '@/lib/use-phone';
import { OptionList, type SelectOption } from '@/components/ui/option-list';
import { fieldName, markOf, PICKER_KINDS, PickerClear, pickerField, PickerMark, PickerPanel, PickerValue, type PickerKind } from '@/components/ui/picker';

export type { SelectOption } from '@/components/ui/option-list';

/** Lists shorter than this are faster to scan than to search. */
const SEARCH_THRESHOLD = 4;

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
 * `kind` says what it lists: the mark in the empty field and in front of each
 * row (`picker.tsx`). On a phone the list opens as the floating sheet.
 */
export function Select({
  kind,
  title,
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
  kind: PickerKind;
  /** The panel's name, when the label above the field is not it. */
  title?: string;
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
  const [panelTitle, setPanelTitle] = useState('');
  const isPhone = useIsPhone();
  const changeOpen = (next: boolean) => {
    if (next) {
      // Match the panel to the trigger so the control reads as one element rather
      // than a button with an unrelated menu hanging off it.
      setWidth(triggerRef.current?.offsetWidth);
      setPanelTitle(title ?? (fieldName(triggerRef.current) || (placeholder ?? t('selectPlaceholder'))));
    }
    setOpen(next);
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

  // A long list opens at what was chosen, not at its top.
  useEffect(() => {
    if (open) commandRef.current?.querySelector('[data-chosen]')?.scrollIntoView?.({ block: 'nearest' });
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

      <PickerPanel
        title={panelTitle}
        count={options.length || undefined}
        open={open}
        setOpen={changeOpen}
        panelRef={panelRef}
        phoneBody="flex flex-col overflow-hidden"
        style={
          width
            ? {
                width,
                minWidth: `min(${listMinWidth ?? '14rem'}, calc(100vw - 1rem))`,
              }
            : undefined
        }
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
        trigger={
          <button
            id={id}
            ref={triggerRef}
            type="button"
            role="combobox"
            data-slot="select-trigger"
            aria-expanded={open}
            disabled={disabled}
            className={pickerField({ open, invalid })}
          >
            <PickerMark
              mark={(selectedOption && markOf(kind, selectedOption)) ?? { icon: PICKER_KINDS[kind] }}
              className={cn(!selectedOption && 'text-muted-foreground', disabled && 'bg-card')}
            />
            <PickerValue end={selectedOption?.end} endTone={selectedOption?.endTone}>
              <bdi
                data-slot="select-value"
                className={cn(
                  'block max-w-full min-w-0 grow truncate text-start',
                  // Room for nine characters or so, then the figure: a long name gives way to it.
                  selectedOption?.end && 'basis-36',
                  selectedOption && !disabled ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {selectedOption?.label ?? placeholder ?? t('selectPlaceholder')}
              </bdi>
            </PickerValue>

            {clearable && selectedOption && !disabled && <PickerClear label={t('clear')} onClear={() => commit('')} />}

            <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180', disabled && 'invisible')} />
          </button>
        }
      >
        <OptionList
          kind={kind}
          options={options}
          chosen={selected}
          onPick={commit}
          search={showSearch}
          searchPlaceholder={searchPlaceholder}
          label={panelTitle}
          emptyText={emptyText}
          emptyHint={emptyHint}
          commandRef={commandRef}
          className={isPhone ? 'h-auto' : undefined}
          // As tall while it is searched as before, so the sheet does not jump at each letter.
          listClassName={isPhone ? cn('max-h-none min-h-0 flex-1', showSearch && 'min-h-[45dvh]') : undefined}
        />
      </PickerPanel>

      {invalid && (
        <p role="alert" data-slot="select-error" className="mt-1 text-xs text-destructive">
          {t('required')}
        </p>
      )}
    </div>
  );
}

/** Above this many, a column in Filters has a search box over it. */
const COLUMN_SEARCH = 8;
/** cmdk cannot hold an empty value: the "All customers" row's own. */
const ANY = '__any';

/**
 * A long filter: every customer, category or cycle. On a computer its choices
 * are open in their own column, "All customers" first; on a phone, where the
 * columns are stacked, it is a field that opens the list as a sheet.
 */
export function FilterPicker({
  kind,
  value,
  options,
  onChange,
  placeholder,
  searchPlaceholder,
  clearable = true,
}: {
  kind: PickerKind;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** "All customers": what an empty value means. */
  placeholder: string;
  searchPlaceholder?: string;
  /** `false` when the options have their own "everyone". */
  clearable?: boolean;
}) {
  const isPhone = useIsPhone();
  if (isPhone) {
    return (
      <Select
        kind={kind}
        className="w-full"
        value={value}
        onChange={onChange}
        clearable={clearable}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        options={options}
      />
    );
  }
  return (
    <div data-slot="filter-list">
      <OptionList
        kind={kind}
        compact
        options={clearable ? [{ value: ANY, label: placeholder }, ...options] : options}
        chosen={value || ANY}
        onPick={(v) => onChange(v === ANY ? '' : v)}
        search={options.length > COLUMN_SEARCH}
        searchPlaceholder={searchPlaceholder}
        label={placeholder}
        listClassName="max-h-60"
      />
    </div>
  );
}
