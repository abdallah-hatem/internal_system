'use client';

import type { InputHTMLAttributes, ReactNode } from 'react';
import { Check } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * A checkbox with its label, drawn by us in the app's red. The browser's own
 * box looks like a different app on every system (owner, 2026-12-22: "no
 * native elements"), so `appearance-none` takes it away; the input stays
 * underneath for the keyboard, forms and screen readers. Pages never draw
 * their own (eslint rule 6).
 */
export function Checkbox({
  label,
  className,
  mixed = false,
  ...rest
}: {
  label: ReactNode;
  /** Some of what this one stands for is ticked, not all: a dash instead of the tick. */
  mixed?: boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <label className={cn('flex cursor-pointer items-center gap-2 text-sm text-foreground has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60', className)}>
      <span className="relative grid size-[18px] shrink-0 place-items-center">
        <input
          type="checkbox"
          ref={(el) => {
            if (el) el.indeterminate = mixed && !rest.checked;
          }}
          className="peer size-full cursor-[inherit] appearance-none rounded-[5px] border-[1.5px] border-muted-foreground/60 bg-card transition-colors hover:border-primary checked:border-primary checked:bg-primary indeterminate:border-primary indeterminate:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          {...rest}
        />
        <Check aria-hidden="true" className="pointer-events-none absolute size-3 text-primary-foreground opacity-0 peer-checked:opacity-100" />
        <span aria-hidden="true" className="pointer-events-none absolute h-0.5 w-2 rounded-full bg-primary-foreground opacity-0 peer-indeterminate:opacity-100" />
      </span>
      {label}
    </label>
  );
}
