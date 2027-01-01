'use client';

import { useRef, type KeyboardEvent } from 'react';
import {
  Building2,
  Fuel,
  Landmark,
  MapPin,
  Megaphone,
  Package,
  Server,
  Ship,
  Stamp,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Zap,
  type IconComponent,
} from '@/components/ui/icons';
import { useCodeLabel } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { MANUAL_EXPENSE_CATEGORIES, OTHER_INCOME_CATEGORIES } from '@/lib/ledger-categories';

/** One picture per manual category. A category added to the list without one does not compile. */
const ICONS: Record<
  (typeof MANUAL_EXPENSE_CATEGORIES)[number] | (typeof OTHER_INCOME_CATEGORIES)[number],
  IconComponent
> = {
  rent: Building2,
  salaries: Users,
  utilities: Zap,
  transport_delivery: Truck,
  courier: MapPin,
  fuel: Fuel,
  packaging: Package,
  marketing: Megaphone,
  bank_fees: Landmark,
  customs_clearance: Stamp,
  extra_freight: Ship,
  server: Server,
  other_expense: Tag,
  other_income: Wallet,
  interest: TrendingUp,
  income_other: Tag,
};

/** A category's picture, the same wherever an expense is drawn. */
export function CategoryIcon({ category, className }: { category?: string; className?: string }) {
  const Icon = ICONS[category as keyof typeof ICONS] ?? Tag;
  return <Icon aria-hidden="true" className={className} />;
}

/**
 * What a ledger entry was for, one tap each (option B, owner 2026-12-22).
 * A radio group as the browser has it: Tab reaches the chosen tile, the
 * arrows move the choice.
 */
export function CategoryTiles({
  categories,
  value,
  onChange,
  label,
}: {
  categories: readonly string[];
  value: string;
  onChange: (category: string) => void;
  label: string;
}) {
  const codeLabel = useCodeLabel();
  const group = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const step =
      e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
        ? 1
        : e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const tiles = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const from = tiles.indexOf(document.activeElement as HTMLButtonElement);
    const to = (from + step + tiles.length) % tiles.length;
    tiles[to].focus();
    onChange(categories[to]);
  };

  return (
    <div
      ref={group}
      id="ledger-category"
      role="radiogroup"
      aria-label={label}
      aria-required="true"
      onKeyDown={onKeyDown}
      className="grid grid-cols-3 gap-2 sm:grid-cols-4"
    >
      <input type="hidden" name="category" value={value} />
      {categories.map((c, i) => {
        const on = value === c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            data-category={c}
            tabIndex={on || (!categories.includes(value) && i === 0) ? 0 : -1}
            onClick={() => onChange(c)}
            className={cn(
              'flex min-h-20 min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center text-xs font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted',
            )}
          >
            <CategoryIcon category={c} className={cn('size-6', on ? 'text-primary' : 'text-muted-foreground')} />
            <span className="max-w-full break-words">{codeLabel('ledgerCategory', c)}</span>
          </button>
        );
      })}
    </div>
  );
}
