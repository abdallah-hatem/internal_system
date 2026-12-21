'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Check, ChevronDown, X, type IconComponent } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

export function OrderFilterMenu({
  icon: Icon,
  label,
  options,
  value,
  onChange,
}: {
  icon: IconComponent;
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations('onlineOrders.filterMenu');
  const selected = options.find((o) => o.value === value);
  const active = !!value && !!selected;
  return (
    <div
      className={cn(
        'flex min-w-0 flex-auto items-center rounded-lg sm:flex-initial border bg-card text-sm font-semibold transition-colors',
        active ? 'border-primary/40 bg-primary/5 text-primary' : 'border-border text-foreground hover:bg-muted',
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={active ? label + ' · ' + selected.label : label}
          className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3"
        >
          <Icon className="hidden size-4 shrink-0 sm:block" />
          <span className="truncate">{active ? selected?.label : label}</span>
          {!active && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={6}
          className="w-56 rounded-xl border border-border bg-card p-1.5 shadow-lg"
        >
          <p className="px-3 py-2 text-xs font-bold text-muted-foreground">{label}</p>
          {options.map((o) => (
            <button
              type="button"
              key={o.value}
              aria-pressed={o.value === value}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
              className={cn(
                'flex min-h-10 w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2 sm:px-3 text-start text-sm hover:bg-muted',
                o.value === value && 'bg-primary/5 font-bold text-primary',
              )}
            >
              {o.label}
              {o.value === value && <Check className="size-4" />}
            </button>
          ))}
        </PopoverContent>
      </Popover>
      {active && (
        <button
          className="grid size-9 shrink-0 cursor-pointer place-items-center"
          aria-label={t('clear', { label })}
          onClick={() => onChange('')}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
