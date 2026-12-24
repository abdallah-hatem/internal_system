'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Plus, Search } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { markOf, PickerMark } from '@/components/ui/picker';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { searchFinds } from '@/lib/localized-name';
import { cn } from '@/lib/utils';

export interface SearchProduct {
  id: string;
  /** Its name alone, in the reader's language. */
  label: string;
  /** Under the name: category, what is in stock, switched off. */
  hint: string;
  /** Everything else it is found by: SKU, the other language, the category. */
  keywords: string;
  sku: string;
  /** Its first picture. */
  imageKey?: string | null;
  price: number | null;
  disabled: boolean;
  /** Units of it on the order already; 0 when it is not. */
  onOrder: number;
}

type Choice = { key: string; product: SearchProduct; again: boolean };

/**
 * The line that is always ready at New Order's table ("Fast sheet", owner
 * 2026-12-22): type two letters, Enter, and the product is on the
 * order. It is a combobox: the arrows move through the list, Enter takes the
 * marked one, Escape closes the list and not the form. Enter here never submits
 * the order.
 *
 * A product already on the order takes you to its line instead of adding a
 * second one; "Add on a line of its own" under it still makes one, for the same
 * product at another price.
 */
export function ProductSearch({
  products,
  currency,
  onAdd,
  inputRef,
  invalid,
}: {
  products: SearchProduct[];
  currency: string;
  /** `again`: a second line of a product the order already has. */
  onAdd: (productId: string, again: boolean) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  /** The order was sent with nothing on it. */
  invalid: boolean;
}) {
  const t = useTranslations('sales.sheet');
  const tc = useTranslations('common');
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [marked, setMarked] = useState(0);
  const field = useRef<HTMLDivElement>(null);

  const choices = useMemo(() => {
    const q = query.trim();
    const found = q ? products.filter((p) => searchFinds(`${p.label} ${p.keywords}`, q)) : products;
    // A whole SKU typed or scanned is that product, whatever else it is part of.
    const exact = q.toLowerCase();
    const sorted = q
      ? [...found].sort((a, b) => Number(b.sku.toLowerCase() === exact) - Number(a.sku.toLowerCase() === exact))
      : found;
    return sorted.flatMap((product): Choice[] => [
      { key: product.id, product, again: false },
      ...(product.onOrder > 0 && !product.disabled ? [{ key: `${product.id}:again`, product, again: true }] : []),
    ]);
  }, [products, query]);

  // The marked one, or the first that can be taken: never one out of stock.
  const at = choices[marked] && !choices[marked].product.disabled ? marked : choices.findIndex((c) => !c.product.disabled);

  const take = (choice: Choice | undefined) => {
    if (!choice || choice.product.disabled) return;
    setOpen(false);
    setQuery('');
    setMarked(0);
    onAdd(choice.product.id, choice.again);
  };

  const show = (i: number) => {
    setMarked(i);
    document.getElementById(`${listId}-${i}`)?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      // Never the form's submit, whether or not there is something to add.
      e.preventDefault();
      if (open) take(choices[at]);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    if (!open) {
      setOpen(true);
      return;
    }
    for (let i = at + step; i >= 0 && i < choices.length; i += step) {
      if (!choices[i].product.disabled) return show(i);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={field}
          className={cn(
            'relative flex min-h-12 items-center gap-2.5 bg-muted px-3 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring',
            '@max-4xl:rounded-xl @max-4xl:border @max-4xl:border-border @4xl:rounded-b-xl',
            invalid && 'ring-2 ring-destructive ring-inset',
          )}
        >
          <Search className="size-4.5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open && at >= 0 ? `${listId}-${at}` : undefined}
            aria-autocomplete="list"
            aria-label={t('add')}
            aria-invalid={invalid || undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            data-testid="sale-product-search"
            placeholder={t('add')}
            value={query}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setMarked(0);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none! placeholder:text-muted-foreground @4xl:text-sm"
          />
          {invalid ? (
            <span data-slot="select-error" className="shrink-0 text-xs font-medium text-destructive">
              {tc('required')}
            </span>
          ) : (
            <span aria-hidden="true" className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground @4xl:inline-flex">
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">{t('enterKey')}</kbd>
              {t('enterAdds')}
            </span>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        // The field keeps the caret: the list is worked from there.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (field.current?.contains(e.target as Node)) e.preventDefault();
        }}
        className="scrollbar-clean max-h-[min(20rem,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain p-1.5"
      >
        {choices.length === 0 ? (
          <p role="status" className="px-3 py-4 text-center text-sm text-muted-foreground">
            {t('nothingFound')}
          </p>
        ) : (
          <ul id={listId} role="listbox" aria-label={t('add')}>
            {choices.map((c, i) => (
              <li
                key={c.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === at}
                aria-disabled={c.product.disabled || undefined}
                data-product-id={c.product.id}
                data-again={c.again || undefined}
                onMouseMove={() => !c.product.disabled && i !== marked && setMarked(i)}
                // Keep the caret in the field while it is clicked.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => take(c)}
                className={cn(
                  'flex min-h-12 items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-sm',
                  c.product.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                  i === at && 'bg-muted text-foreground',
                )}
              >
                {c.again ? (
                  <span className="inline-flex items-center gap-1.5 ps-11 text-xs font-medium text-muted-foreground">
                    <Plus className="size-3.5" />
                    {t('addAgain')}
                  </span>
                ) : (
                  <>
                    <PickerMark
                      large
                      mark={markOf('product', { value: c.product.id, label: c.product.label, imageKey: c.product.imageKey })!}
                      className={cn(i === at && !c.product.imageKey && 'bg-card')}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-foreground">
                        <LatinText>{c.product.label}</LatinText>
                      </span>
                      <span className="block text-xs text-muted-foreground">{c.product.hint}</span>
                    </span>
                    <span className="shrink-0 text-end">
                      {c.product.price != null && (
                        <Money value={c.product.price} currency={currency} className="block font-medium whitespace-nowrap" />
                      )}
                      {c.product.onOrder > 0 && (
                        <span className="block text-xs text-info">{t('onOrder', { units: c.product.onOrder })}</span>
                      )}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
