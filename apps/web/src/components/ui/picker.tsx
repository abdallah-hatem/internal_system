'use client';

import { cloneElement, type CSSProperties, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  CalendarClock,
  CalendarDays,
  CoinsIcon,
  Factory,
  FileText,
  Globe,
  HandCoins,
  Handshake,
  History,
  Layers,
  Package,
  Receipt,
  Route,
  Scale,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  User,
  Users,
  Wallet,
  X,
  type IconComponent,
} from '@/components/ui/icons';
import { AuthedImage } from '@/components/ui/authed-image';
import { Dialog } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { initials } from '@/lib/initials';
import { isTouchScreen, useIsPhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';

/**
 * What every dropdown is made of (owner 2026-12-24, picked from mockups: the
 * open list is "B, but white not black", the closed field "C, for every
 * state"). `Select`, `DatePicker`, Filters, Sort and New Order's product search
 * all draw these, so one of them cannot drift from the rest.
 *
 * - **The panel** has its name on top, beside the stripes, and how many there
 *   are. A box under the field on a computer; on a phone the floating sheet
 *   every pop-up is.
 * - **A row** is a mark (a picture, initials, an icon), a name with a line under
 *   it, and a figure at the end. The chosen one is filled with the main colour.
 * - **The field** shows the chosen one the same way: its mark, its name, its
 *   figure. Empty, the mark says what kind of thing goes there.
 */

/** What a dropdown lists: the icon its empty field shows. */
export const PICKER_KINDS = {
  action: History,
  banner: ShoppingBag,
  basis: Scale,
  branch: Store,
  category: Tag,
  channel: ShoppingBag,
  country: Globe,
  currency: CoinsIcon,
  customer: Users,
  cycle: Route,
  date: CalendarDays,
  handover: Handshake,
  lender: HandCoins,
  order: Receipt,
  payment: Wallet,
  period: CalendarClock,
  person: User,
  product: Package,
  provider: Truck,
  record: FileText,
  supplier: Factory,
  type: Layers,
} satisfies Record<string, IconComponent>;

export type PickerKind = keyof typeof PICKER_KINDS;

/** People and companies: told apart by their initials. */
const NAMED: readonly PickerKind[] = ['branch', 'customer', 'lender', 'person', 'provider', 'supplier'];

const CURRENCY_SIGN: Record<string, string> = { CNY: '¥', USD: '$', EGP: 'E£', AED: 'Dh' };

export interface PickerItem {
  value: string;
  label: string;
  /** A product's picture, as the API names it (`primaryImageKey`). */
  imageKey?: string | null;
  icon?: IconComponent;
}

type Mark = { image: string } | { icon: IconComponent } | { letters: string } | null;

/** The mark in front of a choice; none for a kind that would repeat one icon on every row. */
export function markOf(kind: PickerKind, item: PickerItem): Mark {
  if (item.imageKey) return { image: item.imageKey };
  if (item.icon) return { icon: item.icon };
  if (kind === 'product') return { icon: Package };
  if (kind === 'currency' && CURRENCY_SIGN[item.value]) return { letters: CURRENCY_SIGN[item.value] };
  if (NAMED.includes(kind)) return { letters: initials(item.label) };
  return null;
}

/**
 * The mark itself, small in a field and larger in a row. Decoration: the name is
 * right beside it, so it is hidden from a screen reader, and its letters are
 * drawn by CSS so they are never read, searched or copied as part of the name.
 */
export function PickerMark({ mark, large = false, className }: { mark: NonNullable<Mark>; large?: boolean; className?: string }) {
  const box = cn('grid shrink-0 place-items-center overflow-hidden bg-muted', large ? 'size-8.5 rounded-lg' : 'size-6.5 rounded-md', className);
  if ('image' in mark) {
    const none = <Package className={large ? 'size-4.5' : 'size-4'} />;
    return (
      <span aria-hidden="true" data-slot="picker-mark" className={cn(box, 'bg-white text-gray-500')}>
        <AuthedImage objectKey={mark.image} alt="" className="size-full object-cover" fallback={none} />
      </span>
    );
  }
  if ('icon' in mark) {
    const Icon = mark.icon;
    return (
      <span aria-hidden="true" data-slot="picker-mark" className={box}>
        <Icon className={large ? 'size-4.5' : 'size-4'} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-slot="picker-mark"
      data-letters={mark.letters}
      className={cn(box, 'font-bold before:content-[attr(data-letters)]', large ? 'text-[13px]' : 'text-[11px]')}
    />
  );
}

/** How the closed field looks: `Select`'s and `DatePicker`'s trigger. */
export function pickerField({ open, invalid }: { open: boolean; invalid: boolean }) {
  return cn(
    'group flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-card py-[5px] ps-1.5 pe-3 shadow-xs',
    'text-start text-sm font-medium transition-colors hover:border-primary/45',
    'focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:outline-none',
    'disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground',
    open && 'border-primary ring-2 ring-primary/15',
    invalid && !open && 'border-destructive ring-2 ring-destructive/20',
  );
}

const TONES = { muted: 'text-muted-foreground', warning: 'text-warning', loss: 'text-destructive' } as const;
export type EndTone = keyof typeof TONES;

/**
 * The field's words: the name, and its figure at the end when there is room for
 * both. One line high and wrapping, so a figure that does not fit goes to the
 * second line, out of sight, instead of cutting the name short.
 */
export function PickerValue({ children, end, endTone = 'muted' }: { children: ReactNode; end?: string; endTone?: EndTone }) {
  return (
    <span className="flex h-5 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 overflow-hidden leading-5">
      {children}
      {end && (
        <span data-slot="picker-end" className={cn('shrink-0 text-xs leading-5 font-normal whitespace-nowrap', TONES[endTone])}>
          {end}
        </span>
      )}
    </span>
  );
}

/**
 * The ✕ in a field that may be emptied. It acts on the click, not the press: on
 * the press it was gone by the time the finger lifted, and the tap landed on the
 * field under it and opened the list just cleared.
 */
export function PickerClear({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span
      role="button"
      tabIndex={-1}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClear();
      }}
      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <X className="size-3.5" />
    </span>
  );
}

/** A row's figure: "14 left", "Owes 38,600". On the chosen row it takes the row's own colour. */
export function PickerEnd({ children, tone = 'muted', chosen = false }: { children: ReactNode; tone?: EndTone; chosen?: boolean }) {
  return <span className={cn('shrink-0 text-xs whitespace-nowrap', chosen ? 'text-current' : TONES[tone])}>{children}</span>;
}

/** A row that is a plain button: a filter's choice, an order of the list. */
export const pickerRow = (on: boolean) =>
  cn(
    'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-start text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
    on ? 'bg-primary font-bold text-primary-foreground' : 'font-medium text-foreground hover:bg-muted',
  );

/**
 * The name of the field a trigger belongs to, for the panel's title: its own
 * label's, or the one written above it, without the star or "(Optional)".
 */
export function fieldName(trigger: HTMLElement | null): string {
  if (!trigger) return '';
  let label: Element | null = (trigger as HTMLButtonElement).labels?.[0] ?? null;
  for (let el: HTMLElement | null = trigger, up = 0; el && !label && up < 4; el = el.parentElement, up += 1) {
    if (el.matches('form, [data-dialog-body], [data-picker-stop]')) break;
    label = [...(el.parentElement?.children ?? [])].find((c) => c !== el && c.tagName === 'LABEL') ?? null;
  }
  return (label?.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\s*(\*|\([^()]*\))$/, '').trim();
}

/** The name on top of a panel, beside the stripes; on a phone the sheet's own title says it. */
function PanelTitle({ title, count }: { title: string; count?: number }) {
  return (
    <div data-slot="picker-title" className="flex shrink-0 items-center gap-2.5 px-4 pt-3.5 pb-2">
      <span aria-hidden="true" className="race-stripes" />
      <span className="apex-heading min-w-0 flex-1 truncate text-xl leading-tight font-extrabold text-foreground rtl:text-base">{title}</span>
      {count !== undefined && (
        <span aria-hidden="true" className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
    </div>
  );
}

/**
 * What opens from a field or a button: a box under it, and on a phone the
 * floating sheet. The trigger is given its click and its `aria-expanded` here.
 */
export function PickerPanel({
  trigger,
  title,
  count,
  open,
  setOpen,
  footer,
  align = 'start',
  sideOffset = 6,
  className,
  style,
  phoneBody,
  panelRef,
  onOpenAutoFocus,
  children,
  ...data
}: {
  trigger: ReactElement<Record<string, unknown>>;
  title: string;
  /** How many there are to choose from, beside the name. */
  count?: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  footer?: ReactNode;
  align?: 'start' | 'end';
  sideOffset?: number;
  /** The box's own size on a computer. */
  className?: string;
  style?: CSSProperties;
  /** The sheet's body on a phone, when it scrolls something inside it instead of all of itself. */
  phoneBody?: string;
  panelRef?: Ref<HTMLDivElement>;
  onOpenAutoFocus?: (e: Event) => void;
  children: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  const isPhone = useIsPhone();
  if (isPhone) {
    return (
      <>
        {cloneElement(trigger, { onClick: () => setOpen(!open), 'aria-haspopup': 'dialog', 'aria-expanded': open })}
        {open && (
          <Dialog title={title} onClose={() => setOpen(false)} footer={footer} bodyClassName={phoneBody} {...data}>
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
        ref={panelRef}
        tabIndex={-1}
        align={align}
        sideOffset={sideOffset}
        aria-label={title}
        style={style}
        onOpenAutoFocus={
          onOpenAutoFocus ??
          ((e) => {
            // The first thing inside may be a search box: on a touch screen
            // focusing it raises the keyboard over the list.
            if (!isTouchScreen()) return;
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          })
        }
        className={cn('flex max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0', className)}
        {...data}
      >
        <PanelTitle title={title} count={count} />
        {children}
        {footer && <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-3">{footer}</div>}
      </PopoverContent>
    </Popover>
  );
}
