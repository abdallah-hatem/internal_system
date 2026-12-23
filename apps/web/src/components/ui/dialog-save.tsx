'use client';

import { Check, Loader2, type IconComponent } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * The main button of a redesigned pop-up (owner 2026-12-24): a tick, then what
 * it does — "Lower the price", "Keep open". `DialogPrimary` with an icon, sized
 * as Record payment's: a thumb's height on a phone, where it has the width.
 */
export function DialogSave({
  type = 'submit',
  form,
  onClick,
  disabled,
  pending,
  label,
  icon: Icon = Check,
  destructive,
  testId,
}: {
  type?: 'submit' | 'button';
  /** The form it submits, when that form is in the body rather than the dialog's own. */
  form?: string;
  onClick?: () => void;
  disabled?: boolean;
  pending?: boolean;
  label: string;
  /** `null` for words alone. */
  icon?: IconComponent | null;
  destructive?: boolean;
  testId?: string;
}) {
  return (
    <button
      type={type}
      form={form}
      data-testid={testId}
      onClick={onClick}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={cn(
        'inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-50 max-sm:flex-1 sm:min-h-10 sm:text-sm',
        destructive
          ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
          : 'bg-primary text-primary-foreground hover:bg-primary/90',
      )}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon && <Icon className="h-4 w-4" />}
      {label}
    </button>
  );
}
