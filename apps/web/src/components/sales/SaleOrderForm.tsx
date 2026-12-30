'use client';
import { localName, otherName } from '@/lib/localized-name';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle, Loader2, Minus, PackageCheck, PackageOpen, Plus, Store, Trash2, Undo2, Walk, Wallet, X } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { isOffered, isSellable } from '@/lib/product-status';
import { selectOnFocus } from '@/lib/select-on-focus';
import { saleOrderTotals } from '@/lib/sale-totals';
import { owesEnd } from '@/components/ui/option-list';
import { Select } from '@/components/ui/select';
import { MoneyInput } from '@/components/ui/money-input';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import { statLabelFace } from '@/components/ui/stat-head';
import { FieldMark } from '@/components/ui/fields';
import { LatinText } from '@/components/ui/latin-text';
import { ProductSearch, type SearchProduct } from '@/components/sales/product-search';
import { invalidFields } from '@/components/ui/validated-form';
import { useCodeLabel } from '@/lib/labels';
import { METHOD_ICONS, PAYMENT_METHODS } from '@/components/payments/RecordPaymentDialog';
import { usePriceCheck } from '@/lib/price-check';
import { listPriceOf, type ListPrices } from '@/lib/list-price';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { paidFromBalance, toCents } from '@/lib/customer-balance';
import { DefaultPriceHint } from '@/components/products/default-price-hint';
import { BelowCostLine, BelowCostTotal } from '@/components/sales/below-cost';
import { PayFromBalance } from '@/components/sales/pay-from-balance';
import { Dialog, DialogCancel } from '@/components/ui/dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useIsPhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import {
  SamplesAtShopHint,
  sampleBranchId,
  splitByBranch,
  useSamplesAtShop,
  type ShopSampleLine,
  type ShopSamplesBranch,
  type ShopSamplesOrder,
} from '@/components/sales/samples-at-shop-hint';
import { useCustomerBranches } from '@/lib/customer-branches';

export interface SaleFormCustomer {
  id: string;
  displayName: string;
  type: string;
  /** What they owe now, in EGP, as the Customers list has it. Left out, nothing is said about it. */
  outstandingBalance?: number | string | null;
  /** His money with us (§7c), in EGP. Left out, there is none to pay from. */
  creditBalance?: number | string | null;
}

export interface SaleFormProduct {
  id: string;
  name: string;
  sku: string;
  status?: string | null;
  /** Its first picture, for the picker. */
  primaryImageKey?: string | null;
  prices?: { channel: string; amount: number | string; effectiveTo?: string | null }[];
  /**
   * Each channel's price as the API resolved it — set, or the default landed +
   * markup (§3, 2026-10-18). What a line starts from; never saved as typed.
   */
  listPrices?: ListPrices | null;
  /** Shown under the name in the picker, where the SKU was, so a short name stays clear (§4, 2026-10-27/29). */
  category?: { name: string; nameAr?: string | null } | null;
}

/**
 * A product as New Order's picker names it (owner 2026-10-27: "product names we
 * just want it simple … maybe with category showing beside it"; 2026-10-29:
 * "instead of the sku … show the category, and remove it from beside the
 * name"): its name alone in the reader's language, and its category in that
 * language to open the line under it (`category`, empty without one). The SKU
 * is no longer shown but still found: the search reads it, and both languages
 * of the name and the category.
 */
export function productPickerOption(p: SaleFormProduct, locale: string) {
  return {
    label: localName(p, locale),
    category: localName(p.category, locale),
    keywords: [p.sku, otherName(p, locale), localName(p.category, locale), otherName(p.category, locale)]
      .filter(Boolean)
      .join(' '),
  };
}

export interface SaleFormStockRow {
  productId: string;
  availableStock?: number | string;
}

interface Line {
  /** Stable across removals, so React does not hand one line's inputs to another. */
  key: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  /**
   * The seller typed this price. A typed price is a decision — a negotiated
   * price is still a price — and is never replaced by a list price, whether
   * the product or the channel changes afterwards.
   */
  priceTyped: boolean;
  /**
   * Bought from samples the shop holds (§4, "Samples into the current order",
   * owner 2026-10-27): the samples order and how many of the product it
   * holds. Sent as `fromSamplesOrderId`; on confirm the server moves those
   * units into this line. Gone when the product is changed or the shop is.
   * `branch` is where they were left (null: the owner), so the line can say
   * when they are another branch's (§7, owner 2026-10-27).
   */
  fromSamples?: { orderId: string; orderNo: string; units: number; branch?: ShopSamplesBranch | null };
}

/**
 * What `onSaved` hands back: the order, whether it went out confirmed, and
 * whether it was a walk-in sale — confirmed and paid in the same step.
 */
export interface SavedOrder {
  /** `fromBalance`: what his balance paid of it, the server's figure (§7c). */
  order: { id: string; orderNo: string; status: string; fromBalance?: string };
  confirmed: boolean;
  walkIn: boolean;
  /** Confirm & paid (§4, owner 2026-10-27): confirmed and paid in full in the same step. */
  paid: boolean;
  /** Samples left at the shop (§4, samples at shops): off the shelf, no sale. */
  samples: boolean;
  /** A samples order completed as a sale ("They're buying", §4 round 2). */
  fromSamples?: boolean;
}

/**
 * An open samples order, as "They're buying" opens the form on it (BUSINESS_LOGIC
 * §4, owner 2026-10-18 round 2): the shop, the channel and currency, and every
 * line that went out with the price noted when it was left.
 */
export interface SamplesSource {
  id: string;
  orderNo: string;
  customerId: string;
  channel: string;
  currency: string;
  /** The Cairo day they were left: the sale cannot be dated before it. */
  leftOn?: string;
  items?: { productId: string; quantity: number | string; unitPrice: number | string }[];
}

let lineSeq = 0;
const emptyLine = (): Line => ({
  key: `line-${++lineSeq}`,
  productId: '',
  quantity: 1,
  unitPrice: 0,
  discount: 0,
  priceTyped: false,
});

/** A product's list price for a channel — set, else the default — or null. */
function listPrice(products: SaleFormProduct[], productId: string, channel: string): number | null {
  // Set, else the default landed + markup (§3, 2026-10-18): the same reading as a new line.
  const price = listPriceOf(products.find((p) => p.id === productId), channel);
  return price ? Number(price.amount) : null;
}

/**
 * The lines "They're buying" opens with (§4 round 2): every line that went
 * out, at its quantity, priced at the price noted when it was left — a typed
 * decision, kept whatever the channel does — else the product's price for the
 * order's channel, else empty.
 */
export function linesFromSamples(source: SamplesSource, products: SaleFormProduct[]): Line[] {
  return (source.items ?? []).map((item) => {
    const noted = Number(item.unitPrice);
    return {
      ...emptyLine(),
      productId: item.productId,
      quantity: Number(item.quantity),
      unitPrice: noted > 0 ? noted : (listPrice(products, item.productId, source.channel) ?? 0),
      priceTyped: noted > 0,
    };
  });
}

/** Units of a product out on the samples order: they count as available to this sale. */
export function outOnSamples(source: SamplesSource | undefined, productId: string): number {
  return (source?.items ?? [])
    .filter((i) => i.productId === productId)
    .reduce((s, i) => s + Number(i.quantity), 0);
}

/**
 * "They're buying" (§4, owner 2026-10-27): each product that went out and is
 * not all on the sale — removed, or lowered — with the units not bought. The
 * popup asks of each: keep as sample (the default) or returned.
 */
export function notBought(
  source: SamplesSource | undefined,
  lines: { productId: string; quantity: number }[],
): { productId: string; units: number }[] {
  const products = [...new Set((source?.items ?? []).map((i) => i.productId))];
  return products
    .map((productId) => ({
      productId,
      units:
        outOnSamples(source, productId) -
        lines.filter((l) => l.productId === productId).reduce((s, l) => s + (Number(l.quantity) || 0), 0),
    }))
    .filter((p) => p.units > 0);
}

/**
 * The new-order form (UX #1, #2; BUSINESS_LOGIC §4).
 *
 * **Fast sheet** (owner 2026-12-22, option B). The products are one table with
 * a search line that is always ready at its foot (`ProductSearch`): type two
 * letters, Enter, the quantity, Enter, the next product. Enter in a line never
 * submits the order. Where the dialog is too narrow for the table, each line is
 * a card and the search sits above them. The total and the buttons are in the
 * dialog's footer, so they never move. Every figure is `saleOrderTotals`, the
 * formula the server stores.
 *
 * What kind of order it is — for a shop, a walk-in, or samples — is one switch
 * of three. On a phone the fields above the products fold to a line once the
 * buyer is known.
 *
 * Two ways out: **Save as draft** (first, so Enter in a field never confirms a
 * sale) and **Create & confirm** (primary), which the server does in one
 * transaction.
 *
 * **Walk-in** (BUSINESS_LOGIC §4, 2026-10-11): a buyer who is not a shop. It
 * hides the customer, fixes the channel to B2C (so
 * untouched lines take the retail price; a typed price stays), and asks how
 * the money came in instead. There is no draft — the one button sells and
 * takes the payment, which the server does in one transaction. Leaving it
 * puts back the channel that was there before; the customer was never cleared. A refusal leaves the form open with every line as typed and
 * the reason shown, translated, above the buttons.
 *
 * **Samples — no charge yet** (BUSINESS_LOGIC §4, samples at shops, owner
 * 2026-10-18): amber, the colour of "not a sale yet". The units leave
 * the shelf and nothing is charged: prices are optional (one typed is noted
 * for the decision), there is no discount and no total, no draft, and the one
 * button reads "Leave samples". Samples go to a shop, so walk-in is not
 * offered beside it; turning samples on turns walk-in off.
 *
 * **From samples** (`fromSamples`, §4, owner 2026-10-18 round 2): "They're
 * buying" opens this same form on the samples order, pre-filled — the shop
 * (fixed: the samples were left with it), today, and every line that went out
 * with its price. Lines can be lowered, removed, raised and added exactly as on
 * a new order; a product's units out on the order count as available to it.
 * One button, "Complete sale", sends the lines to `…/samples/convert`, where
 * the server keeps what went out, puts the rest back and draws anything more.
 *
 * **The shop holds samples** (§4, owner 2026-10-25): picking a shop with
 * samples out shows what it holds above the lines, with a link to that samples
 * order's "They're buying" (`onOpenSamples`). A hint only — a separate
 * purchase while a sample is on trial is valid, so nothing is blocked.
 *
 * **Samples into the current order** (§4, owner 2026-10-27): the hint lists
 * each product with **Add to order** (and **Add all**). The line it adds is
 * tagged "From sample ORD-…" and edits like any line; on confirm the server
 * moves the sample's units into it (more takes the rest from the shelf, fewer
 * leaves the rest a sample). Another shop, walk-in or leaving samples drops
 * those lines. In "They're buying", each product removed or lowered asks
 * **Keep as sample** (the default) or **Returned**.
 *
 * Required pickers are checked the way `ValidatedForm` checks them — the
 * constraint API, so each empty picker shows its own "Required" and the first
 * takes the focus — but the line naming them is worked out from the form's
 * state on every render rather than stored at submit. A picker fires no
 * `input` event, so ValidatedForm's own clearing never saw it chosen, and the
 * banner outlived the problem (UI audit #5).
 */
export function SaleOrderForm({
  customers,
  products,
  stock,
  initialCustomerId,
  onCancel,
  onSaved,
  title,
  fromSamples,
  onOpenSamples,
}: {
  /**
   * The samples hint's link (§4, owner 2026-10-25): leave this form for that
   * samples order's "They're buying". Without it the hint has no link.
   */
  onOpenSamples?: (order: ShopSamplesOrder) => void;
  /** The dialog's title: the form renders in the shared dialog, its actions in the fixed footer. */
  title: string;
  customers: SaleFormCustomer[];
  products: SaleFormProduct[];
  stock: SaleFormStockRow[];
  initialCustomerId?: string;
  onCancel: () => void;
  onSaved: (saved: SavedOrder) => void;
  /** Complete this samples order as a sale ("They're buying", §4 round 2). */
  fromSamples?: SamplesSource;
}) {
  const codeLabel = useCodeLabel();
  const t = useTranslations('sales');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const tv = useTranslations('validation');
  const tb = useTranslations('branches');
  const ts = useTranslations('sales.sheet');
  const isPhone = useIsPhone();
  const { formatDate } = useDateFormat();
  const locale = useLocale();
  const { formatNumber, formatAmount } = useNumberFormat();
  const apiError = useApiError();

  const channelOf = (id: string | undefined) => {
    const type = customers.find((c) => c.id === id)?.type;
    return type === 'B2B' || type === 'B2C' ? type : null;
  };

  const [customerId, setCustomerId] = useState(fromSamples?.customerId ?? initialCustomerId ?? '');
  const [channel, setChannel] = useState<string>(
    () => fromSamples?.channel ?? channelOf(initialCustomerId) ?? 'B2B',
  );
  const [currency, setCurrency] = useState(fromSamples?.currency ?? 'EGP');
  const [lines, setLines] = useState<Line[]>(() =>
    fromSamples ? linesFromSamples(fromSamples, products) : [],
  );
  /** Units that went out on the samples order, for the line under the title. */
  const unitsOut = fromSamples ? (fromSamples.items ?? []).reduce((s, i) => s + Number(i.quantity), 0) : 0;
  /** The server's refusal, translated. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** A submit was stopped for empty required fields, and they are still empty. */
  const [checked, setChecked] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [walkIn, setWalkIn] = useState(false);
  const [samples, setSamples] = useState(false);
  const [method, setMethod] = useState<string>('CASH');
  /** Pay from his balance (§7c): on for every customer, until it is switched off for this one. */
  const [useBalance, setUseBalance] = useState(true);
  /**
   * The day the sale was made (§4, 2026-10-16): today unless an earlier sale
   * is being entered. Never a day that has not come — the picker greys them
   * out and the server refuses them.
   */
  const [orderedOn, setOrderedOn] = useState(businessToday);
  /**
   * The branch it is for (§7, 2026-10-25). Not required: left alone it is the
   * customer's default branch, which is also what the server does with an
   * order that names none. A branch the person picked is kept with the
   * customer it was picked for, and only a branch in the current customer's
   * own list is ever sent — so switching customer can never carry the last
   * one's branch along, even while the new one's branches are loading.
   */
  const [pickedBranch, setPickedBranch] = useState<{ customerId: string; branchId: string } | null>(null);
  const branchesFor = !walkIn && !fromSamples && customerId ? customerId : undefined;
  const { branches: allBranches, open: openBranches, defaultBranch } = useCustomerBranches(branchesFor);
  const branchId =
    pickedBranch && pickedBranch.customerId === customerId ? pickedBranch.branchId : (defaultBranch?.id ?? '');
  const chosenBranch = openBranches.some((b) => b.id === branchId) ? branchId : undefined;
  /** A customer with one branch picks none (§7): the server's default decides. */
  const showBranchPicker = !!branchesFor && openBranches.length > 1;
  /** The channel before walk-in fixed it to B2C, put back when it is turned off. */
  const channelBeforeWalkIn = useRef<string | null>(null);

  // Set synchronously on submit. `isPending` only disables the buttons after
  // React re-renders, and two clicks inside one frame both get through that.
  const submitting = useRef(false);
  const mode = useRef<'draft' | 'confirm' | 'paid'>('draft');

  /**
   * Units of a product available to sell right now: the shelf, plus — when
   * completing samples — the units of it out on that order, which the sale
   * keeps first.
   */
  const stockFor = (productId: string, line?: Line): number => {
    const row = stock.find((r) => r.productId === productId);
    // A line bought from a sample the shop holds has those units too (§4,
    // owner 2026-10-27): they are not on the shelf, they are at the shop.
    const atShop = line?.fromSamples && line.productId === productId ? line.fromSamples.units : 0;
    return (row ? Number(row.availableStock ?? 0) : 0) + outOnSamples(fromSamples, productId) + atShop;
  };

  /**
   * "They're buying" (§4, owner 2026-10-27): the products not all on the
   * sale, and which of them the partner marked Returned. Everything else not
   * bought stays a sample at the shop — the default.
   */
  const [returnedProducts, setReturnedProducts] = useState<string[]>([]);

  /**
   * Lines bought from samples belong to the shop that holds them: a switch to
   * another shop, to walk-in, or to leaving samples takes them off the order
   * (the second visit — CLAUDE.md §0). A line typed by hand stays.
   */
  const dropSampleLines = () =>
    setLines((prev) => {
      const rest = prev.filter((l) => !l.fromSamples);
      return rest.length === prev.length ? prev : rest;
    });

  /**
   * The product's price for a channel — the one set, else the default landed +
   * markup, as the API resolved it (§3, 2026-10-18) — or null when it has none.
   */
  const listFor = (productId: string, ch: string) =>
    listPriceOf(products.find((p) => p.id === productId), ch);
  const priceFor = (productId: string, ch: string): number | null => {
    const price = listFor(productId, ch);
    return price ? Number(price.amount) : null;
  };

  /** Switch channel and re-price every line whose price nobody typed. */
  const applyChannel = (next: string) => {
    setLines((prev) =>
      prev.map((line) =>
        line.productId && !line.priceTyped
          ? { ...line, unitPrice: priceFor(line.productId, next) ?? line.unitPrice }
          : line,
      ),
    );
    setChannel(next);
  };

  /**
   * Choosing a customer sets the channel to the kind of customer they are. A
   * shop is B2B and a walk-in is B2C; it stays changeable — a shop
   * occasionally buys at retail. A customer just made through the `+` is not
   * in `customers` yet, so its own record is read first.
   */
  const onCustomerChange = (id: string, record?: { type?: string }) => {
    // The last customer's branch goes with them, now — not when the next
    // customer's branches arrive.
    if (id !== customerId) {
      setPickedBranch(null);
      setUseBalance(true);
      // The last shop's samples are not this one's to sell.
      dropSampleLines();
    }
    setCustomerId(id);
    const type = record?.type === 'B2B' || record?.type === 'B2C' ? record.type : channelOf(id);
    if (type) applyChannel(type);
  };

  /** Walk-in on: B2C, no customer. Off: the channel it found, and the customer it hid. */
  const toggleWalkIn = () => {
    if (!walkIn) {
      channelBeforeWalkIn.current = channel;
      applyChannel('B2C');
      // A walk-in holds no samples.
      dropSampleLines();
    } else {
      applyChannel(channelBeforeWalkIn.current ?? channelOf(customerId) ?? 'B2B');
      channelBeforeWalkIn.current = null;
    }
    setWalkIn(!walkIn);
    // A refusal was about the other kind of sale.
    setRefusal(null);
  };

  /** Samples on: a shop's order with no charge; walk-in, if it was on, goes off. */
  const toggleSamples = () => {
    if (!samples && walkIn) toggleWalkIn();
    // Samples are left from the shelf, never from other samples.
    if (!samples) dropSampleLines();
    setSamples(!samples);
    setRefusal(null);
  };

  const update = (key: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const totals = useMemo(() => saleOrderTotals(lines), [lines]);

  // Below cost (§4, 2026-10-11): asked of the server as the lines change, and
  // shown under each line and the total. A warning only — neither button
  // looks at it.
  // Only a back-dated sale names its day: today is the server's default.
  // Samples are not sold, so there is no price to check against cost.
  // Completing samples is not checked either: the units kept are costed at
  // what they left at, which the shelf's FIFO cost the check reads is not.
  // A line bought from a sample is not checked either (GUESS, owner
  // 2026-10-27): its units cost what they left at, not the shelf's FIFO cost —
  // sent without its product, it is a line the check does not cost.
  const priceCheck = usePriceCheck(
    lines.map((l) => (l.fromSamples ? { ...l, productId: '' } : l)),
    currency,
    {
      enabled: !samples && !fromSamples,
      orderedOn: orderedOn < businessToday() ? orderedOn : undefined,
    },
  );

  // What the shop already holds as samples (§4, owner 2026-10-25): a hint
  // above the lines, read for the shop on screen — a walk-in has no shop, and
  // completing samples is already that order. Keyed by the shop, so another
  // shop's hint never stays behind. Neither button looks at it.
  const samplesAtShop = useSamplesAtShop(customerId, !walkIn && !fromSamples);
  const heldAtShop = !walkIn && !fromSamples ? samplesAtShop.data : undefined;

  /**
   * Samples by branch (§7, owner 2026-10-27): with branches, the hint shows the
   * order's own branch's samples first and the rest under "At other branches";
   * a sample added from another branch says whose it is. The order's branch is
   * the one it will be saved on — picked, else the default, else the owner —
   * so changing the picker regroups at once. A customer with no branches (and
   * no samples on one) sees the list as before.
   */
  const branchAware = allBranches.length > 0 || !!heldAtShop?.some((o) => o.branch);
  const orderBranchId = chosenBranch ?? null;
  const orderBranch = branchAware
    ? { id: orderBranchId, name: openBranches.find((b) => b.id === orderBranchId)?.name ?? null }
    : undefined;

  /** This sample is on the order already. */
  const isAdded = (orderId: string, productId: string) =>
    lines.some((l) => l.fromSamples?.orderId === orderId && l.productId === productId);

  /**
   * Add to order (§4, owner 2026-10-27): a line of the product, at the units
   * the shop holds and the channel's price, tagged with its samples order.
   * It edits like any line.
   */
  const addFromSample = (order: ShopSamplesOrder, held: ShopSampleLine) => {
    setLines((prev) => {
      if (prev.some((l) => l.fromSamples?.orderId === order.id && l.productId === held.productId)) return prev;
      const units = Number(held.units);
      const line: Line = {
        ...emptyLine(),
        productId: held.productId,
        quantity: units,
        unitPrice: priceFor(held.productId, channel) ?? 0,
        fromSamples: { orderId: order.id, orderNo: order.orderNo, units, branch: order.branch ?? null },
      };
      return [...prev, line];
    });
    setRefusal(null);
  };
  /** Add all: the order's own branch's samples only (GUESS, §7) — another branch's are added one by one. */
  const addAllSamples = () => {
    const held = heldAtShop ?? [];
    const mine = branchAware ? splitByBranch(held, orderBranchId).here : held;
    for (const order of mine) for (const line of order.lines) addFromSample(order, line);
  };

  /** "They're buying": the units not on the sale, product by product. */
  const unbought = fromSamples ? notBought(fromSamples, lines) : [];

  /** A phone folds the fields once the buyer is known, until Change is tapped. */
  const [editing, setEditing] = useState(false);

  /** What kind of order it is. The three share one set of lines. */
  const kind = samples ? 'samples' : walkIn ? 'walkIn' : 'shop';
  const chooseKind = (next: string) => {
    if (next === kind) return;
    if (next === 'samples') toggleSamples();
    else {
      if (samples) toggleSamples();
      if ((next === 'walkIn') !== walkIn) toggleWalkIn();
    }
    setEditing(false);
  };

  const searchRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLUListElement>(null);
  /** The line to put the caret in once it is on screen. */
  const focusLine = useRef<string | null>(null);
  useEffect(() => {
    if (!focusLine.current) return;
    const row = linesRef.current?.querySelector<HTMLElement>(`[data-line="${focusLine.current}"]`);
    focusLine.current = null;
    row?.scrollIntoView?.({ block: 'nearest' });
    // A phone's keyboard would cover the line it was opened for: + and − are
    // right there, so the caret waits to be asked.
    if (isPhone) searchRef.current?.blur();
    else row?.querySelector<HTMLInputElement>('[data-field="quantity"]')?.focus();
  });

  /** From the search line: a new line at the list price, or the line it is already on. */
  const addProduct = (productId: string, again: boolean) => {
    const there = again ? undefined : lines.find((l) => l.productId === productId);
    if (there) {
      focusLine.current = there.key;
      setLines((prev) => [...prev]);
      return;
    }
    const line = { ...emptyLine(), productId, unitPrice: priceFor(productId, channel) ?? 0 };
    focusLine.current = line.key;
    setLines((prev) => [...prev, line]);
  };

  /** Enter in a line goes on to the next product; it never submits the order. */
  const lineEnter = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    searchRef.current?.focus();
  };

  const searchable: SearchProduct[] = products
    // Switched off, it is sold from the shelf until the shelf is empty, then
    // it leaves (§3, owner 2026-10-14).
    .filter((p) => isSellable(p, stockFor(p.id)))
    .map((p) => {
      const available = stockFor(p.id);
      const { category, label, keywords } = productPickerOption(p, locale);
      return {
        id: p.id,
        label,
        keywords,
        sku: p.sku,
        imageKey: p.primaryImageKey,
        // The count belongs where the product is chosen, not in an error after
        // the order is built. Tag last, so a hint in either language still
        // starts with the category.
        hint: `${category ? `${category} · ` : ''}${formatNumber(available)} ${t('inStock')}${isOffered(p) ? '' : ` · ${t('inactiveTag')}`}`,
        price: priceFor(p.id, channel),
        disabled: available <= 0,
        onOrder: lines.filter((l) => l.productId === p.id).reduce((n, l) => n + (Number(l.quantity) || 0), 0),
      };
    });

  const customerOptions = customers.map((c) => {
    const owed = Number(c.outstandingBalance ?? 0);
    return {
      value: c.id,
      label: c.displayName,
      hint: codeLabel('customerType', c.type),
      // Only what is owed: "owes 0" on every other row is noise.
      ...(owed > 0 ? owesEnd(owed, tb('owesAmount', { amount: formatAmount(owed) })) : {}),
    };
  });

  const buyerKnown = walkIn || !!customerId;
  const folded = isPhone && buyerKnown && !editing;
  const customer = customers.find((c) => c.id === customerId);
  /** What the shop owes now (EGP), as the Customers list says it. */
  const owes =
    !walkIn && customer?.outstandingBalance != null && Number.isFinite(Number(customer.outstandingBalance))
      ? Number(customer.outstandingBalance)
      : null;
  /**
   * His money with us (§7c, owner 2026-12-30), when this order can be paid
   * from it: a shop's order in pounds, or the samples it is buying. Samples
   * and a walk-in charge him nothing.
   */
  const creditCents = kind === 'shop' && currency === 'EGP' ? toCents(customer?.creditBalance) : 0;
  const offersBalance = creditCents > 0 && totals.subtotalCents > 0;
  const paysFromBalance = offersBalance && useBalance;
  const fromBalance = paysFromBalance ? paidFromBalance(totals.subtotalCents, creditCents).fromBalance : 0;
  const pieces = lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0);

  // A refusal is written under the lines: on a long order that is off screen.
  const alertRef = useCallback((el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' }), []);

  // What is still empty, from state — never a snapshot taken at submit.
  const missing = [
    !walkIn && !customerId && t('customer'),
    lines.length === 0 && t('product'),
  ].filter((f): f is string => !!f);
  // Once everything is filled the check is spent: a line added afterwards is
  // not nagged about until the next submit.
  if (checked && missing.length === 0) setChecked(false);

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      fromSamples
        ? api.post(`/sales/orders/${fromSamples.id}/samples/convert`, body, {
            // Keeping samples makes a new sale: a retry must not make two.
            headers: { 'Idempotency-Key': idempotencyKey },
          })
        : api.post('/sales/orders', body, { headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: (res, body) => {
      const order = res.data?.data ?? res.data;
      onSaved({
        order,
        confirmed: body.confirm === true || !!fromSamples,
        walkIn: body.walkIn === true,
        paid: body.paid === true,
        samples: body.samples === true,
        fromSamples: !!fromSamples,
      });
    },
    onError: (err) => setRefusal(apiError(err, t('saveFailed'))),
    onSettled: () => {
      submitting.current = false;
    },
  });

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting.current) return;
    if (walkIn || samples || fromSamples) mode.current = 'confirm';
    // The form is noValidate (the browser would answer in English); the
    // pickers' `required` is checked here instead, in the reader's language.
    if (missing.length > 0) {
      // Fires `invalid` on each empty picker, which marks it under itself.
      const invalid = invalidFields(e.currentTarget);
      const first = invalid[0]?.parentElement?.querySelector<HTMLElement>('[role="combobox"]');
      (first ?? searchRef.current)?.focus();
      setRefusal(null);
      setChecked(true);
      return;
    }
    submitting.current = true;
    setChecked(false);
    setRefusal(null);
    const items = lines.map(({ productId, quantity, unitPrice, discount, fromSamples: sample }) => ({
      productId,
      quantity,
      unitPrice,
      discount,
      // Bought from a sample the shop holds (§4, owner 2026-10-27).
      ...(sample ? { fromSamplesOrderId: sample.orderId } : {}),
    }));
    mutation.mutate(
      fromSamples
        ? // Exactly the lines on screen: the server keeps what went out, draws
          // anything more from the shelf, and of what is not here keeps at
          // the shop what is marked "Keep as sample" and puts back the rest.
          {
            customerId,
            channel,
            currency,
            orderedOn,
            items,
            keepAsSample: unbought.map((p) => p.productId).filter((p) => !returnedProducts.includes(p)),
            ...(paysFromBalance ? { payFromBalance: true } : {}),
          }
        : samples
        ? // Left at the shop: a price only where one was typed — it is noted
          // for the decision, nothing is charged — and never a discount.
          {
            samples: true,
            customerId,
            ...(chosenBranch ? { branchId: chosenBranch } : {}),
            channel,
            currency,
            orderedOn,
            items: lines.map(({ productId, quantity, unitPrice }) => ({
              productId,
              quantity,
              ...(Number(unitPrice) > 0 ? { unitPrice } : {}),
            })),
          }
        : walkIn
        ? // No customer and never a draft: the server confirms and records the
          // payment of the full total with the order, or does none of it.
          { walkIn: true, channel: 'B2C', currency, orderedOn, confirm: true, payment: { method }, items }
        : {
            customerId,
            ...(chosenBranch ? { branchId: chosenBranch } : {}),
            channel,
            currency,
            orderedOn,
            confirm: mode.current !== 'draft',
            // Confirm & paid (§4, owner 2026-10-27): the server creates,
            // confirms and records a payment of the full total — cash, Record
            // payment's default — in one transaction, or none of it.
            ...(mode.current === 'paid' ? { paid: true } : {}),
            // His balance first (§7c). A draft is not a sale yet, so it pays nothing.
            ...(paysFromBalance && mode.current !== 'draft' ? { payFromBalance: true } : {}),
            items,
          },
    );
  };

  const pending = mutation.isPending;
  const formId = useId();
  /** Confirm & paid is the one in flight. */
  const paying = mutation.variables?.paid === true;
  const confirming =
    !paying &&
    (mutation.variables?.confirm === true || mutation.variables?.samples === true || !!fromSamples);
  /** One button only: walk-in, samples, and completing samples have no draft. */
  const single = walkIn || samples || !!fromSamples;
  const inputClass =
    'h-11 w-full min-w-0 rounded-lg border bg-card px-2.5 text-start text-base tabular-nums text-foreground focus:outline-none focus:ring-2 @max-4xl:h-12 @max-4xl:pt-4 @4xl:h-9 @4xl:text-sm';
  const fieldState = (bad: boolean) =>
    bad ? 'border-destructive text-destructive focus:ring-destructive' : 'border-border focus:ring-ring';

  const kindSwitch = !fromSamples && (
    <div
      role="radiogroup"
      aria-label={ts('kind')}
      className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted p-1 sm:flex sm:w-auto"
    >
      {(
        [
          { value: 'shop', label: ts('shopOrder'), icon: Store, testId: 'shop-order-switch' },
          { value: 'walkIn', label: t('walkIn'), icon: Walk, testId: 'walk-in-switch' },
          { value: 'samples', label: ts('samples'), icon: PackageOpen, testId: 'samples-switch' },
        ] as const
      ).map(({ value, label, icon: Icon, testId }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={kind === value}
          data-testid={testId}
          onClick={() => chooseKind(value)}
          className={cn(
            'inline-flex min-h-11 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-sm:px-1.5 sm:min-h-8',
            kind === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-4 shrink-0 max-sm:hidden" />
          {label}
        </button>
      ))}
    </div>
  );

  const draftButton = (className: string, label: string) => (
    <button
      type="submit"
      form={formId}
      onClick={() => (mode.current = 'draft')}
      disabled={pending}
      className={className}
    >
      {pending && !confirming && !paying && <Loader2 className="h-4 w-4 animate-spin" />}
      {label}
    </button>
  );

  return (
    <Dialog
      title={title}
      onClose={onCancel}
      size="xl"
      sheet="full"
      busy={pending}
      // The test id names the whole dialog — fields, the refusal and the
      // actions in its fixed footer — as it named the form when they were all
      // inside it.
      cardProps={{ 'data-testid': 'sale-order-form' }}
      headerEnd={
        isPhone
          ? !single &&
            draftButton(
              'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold text-info hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
              t('saveDraft'),
            )
          : kindSwitch
      }
      footer={
        <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-3">
          <div className="me-auto min-w-0 max-sm:flex max-sm:w-full max-sm:items-end max-sm:justify-between max-sm:gap-3">
            <p data-testid="order-total" aria-label={t('orderTotal')} role="group" className="flex flex-wrap items-baseline gap-x-2 text-foreground">
              {samples ? (
                <span className="apex-heading text-xl font-extrabold text-warning">{t('samples.noCharge')}</span>
              ) : (
                <Money
                  value={totals.subtotalCents / 100}
                  currency={currency}
                  className="font-display text-3xl leading-none font-extrabold whitespace-nowrap tabular-nums"
                  currencyClassName="font-sans text-sm font-semibold text-muted-foreground"
                />
              )}
              {walkIn && (
                <span
                  data-testid="walk-in-paid-badge"
                  className="rounded-full bg-success/12 px-2 py-0.5 text-xs font-semibold text-success"
                >
                  {t('paid')}
                </span>
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground max-sm:text-end">
              <span data-testid="order-count" className="whitespace-nowrap">{ts('count', { items: lines.length, pieces: formatNumber(pieces) })}</span>
              {/* A shop's order in pounds: what it owes once this is confirmed. */}
              {kind === 'shop' && owes !== null && currency === 'EGP' && lines.length > 0 && (
                <span data-testid="owes-after" className="max-sm:block">
                  <span className="max-sm:hidden"> · </span>
                  {ts.rich('owesAfter', {
                    amount: () => (
                      <Money value={owes + (totals.subtotalCents - fromBalance) / 100} className="font-semibold whitespace-nowrap text-foreground" />
                    ),
                  })}
                </span>
              )}
            </p>
          </div>

          {!isPhone && (
            <DialogCancel onClick={onCancel} label={tc('cancel')} />
          )}
          {/* The draft is the form's first submit in the DOM (on a phone, in the
              header): implicit submission clicks the first, and Enter must never
              confirm a sale. A walk-in and samples have no draft (§4). */}
          {!isPhone &&
            !single &&
            draftButton(
              'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
              t('saveDraft'),
            )}
          {/* Confirm & paid (§4, owner 2026-10-27): beside Create & confirm, and
              like it never the first submit. Not on a walk-in sale, which is
              already paid on confirm, nor on samples, which are not charged. */}
          {!single && (
            <button
              type="submit"
              form={formId}
              onClick={() => (mode.current = 'paid')}
              disabled={pending}
              title={t('confirmAndPaidHint')}
              data-testid="sale-submit-paid"
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 max-sm:flex-1 max-sm:px-2 sm:min-h-10"
            >
              {pending && paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4 max-sm:hidden" />}
              {t('confirmAndPaid')}
            </button>
          )}
          <button
            type="submit"
            form={formId}
            onClick={() => (mode.current = 'confirm')}
            disabled={pending}
            data-testid="sale-submit"
            className={cn(
              'inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 max-sm:flex-1 max-sm:px-2 sm:min-h-10',
              samples ? 'bg-warning text-background hover:bg-warning/90' : 'bg-primary text-primary-foreground hover:bg-primary/90',
            )}
          >
            {pending && confirming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : fromSamples ? (
              <PackageCheck className="h-4 w-4" />
            ) : samples ? (
              <PackageOpen className="h-4 w-4" />
            ) : walkIn ? (
              <Wallet className="h-4 w-4" />
            ) : (
              <CheckCircle className="h-4 w-4 max-sm:hidden" />
            )}
            {fromSamples
              ? t('samples.complete')
              : samples
                ? t('samples.leave')
                : walkIn
                  ? t('sellAndTakePayment')
                  : t('createAndConfirm')}
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="@container flex flex-col gap-4" data-sale-order-form="">
        {isPhone && kindSwitch}

        {fromSamples ? (
          // Completing samples: say so, and what removing a line means.
          <Note testId="samples-convert-note" icon={PackageCheck}>
            {t('samples.completeNote', { units: unitsOut })}
          </Note>
        ) : (
          samples && (
            <Note testId="samples-note" icon={PackageOpen}>
              <b className="font-semibold">{t('samples.noCharge')}.</b> {t('samples.switchHint')}
            </Note>
          )
        )}

        {folded ? (
          <div data-testid="sale-buyer" className="flex items-center gap-3 rounded-xl bg-muted px-3 py-2.5">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-info/12 text-info">
              {walkIn ? <Walk className="size-5" /> : <Store className="size-5" />}
            </span>
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              <span className="block text-sm font-semibold text-foreground">
                {walkIn ? (
                  `${t('walkIn')} · ${codeLabel('paymentMethod', method)}`
                ) : (
                  <>
                    <LatinText>{customer?.displayName ?? '—'}</LatinText>
                    {chosenBranch && (
                      <>
                        {' · '}
                        <LatinText>{openBranches.find((b) => b.id === chosenBranch)?.name}</LatinText>
                      </>
                    )}
                  </>
                )}
              </span>
              {owes !== null && <Owes amount={owes} />}
              <span className="block">
                {[
                  orderedOn === businessToday() ? ts('today') : formatDate(orderedOn),
                  codeLabel('channel', channel),
                  currency,
                ].join(' · ')}
              </span>
            </span>
            <button
              type="button"
              data-testid="sale-buyer-change"
              onClick={() => setEditing(true)}
              className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg px-2 text-sm font-semibold text-info hover:bg-card"
            >
              {ts('change')}
            </button>
          </div>
        ) : (
          <div
            data-testid="sale-fields"
            className={cn(
              'field-row grid grid-cols-2 gap-x-3 gap-y-4 max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11',
              showBranchPicker
                ? '@4xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.75fr)_minmax(0,0.75fr)]'
                : '@4xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,0.8fr)]',
            )}
          >
            <div className="@max-4xl:col-span-2">
              <label className="mb-1 block text-sm font-medium text-foreground">
                {walkIn ? t('paymentMethod') : t('customer')}
                {!walkIn && <FieldMark required />}
              </label>
              {walkIn ? (
                <Select
                  kind="payment"
                  name="paymentMethod"
                  value={method}
                  placeholder={tph('choosePaymentMethod')}
                  onChange={setMethod}
                  options={PAYMENT_METHODS.map((m) => ({ value: m, label: codeLabel('paymentMethod', m), icon: METHOD_ICONS[m] }))}
                />
              ) : fromSamples ? (
                // The samples were left with this shop: the sale is to it.
                <Select
                  kind="customer"
                  name="customerId"
                  required
                  disabled
                  value={customerId}
                  onChange={() => {}}
                  placeholder={tph('chooseCustomer')}
                  options={customerOptions}
                />
              ) : (
                <FieldWithQuickCreate entity="customer" onCreated={(c) => onCustomerChange(c.id, c)}>
                  <Select
                    kind="customer"
                    name="customerId"
                    required
                    value={customerId}
                    onChange={(id) => onCustomerChange(id)}
                    placeholder={tph('chooseCustomer')}
                    searchPlaceholder={tph('searchCustomers')}
                    options={customerOptions}
                  />
                </FieldWithQuickCreate>
              )}
              {walkIn && (
                <p data-testid="walk-in-paid" className="mt-1 text-xs text-muted-foreground">
                  {t('walkInPaidBy', { method: codeLabel('paymentMethod', method) })}
                </p>
              )}
            </div>
            {showBranchPicker && (
              <div data-testid="sale-branch" className="@max-4xl:col-span-2">
                <label className="mb-1 block text-sm font-medium text-foreground">
                  {tb('column')}
                  <FieldMark optional />
                </label>
                <Select
                  kind="branch"
                  name="branchId"
                  value={chosenBranch ?? ''}
                  onChange={(id) => setPickedBranch({ customerId, branchId: id })}
                  placeholder={tb('noBranch')}
                  options={openBranches.map((b) => ({
                    value: b.id,
                    label: b.isDefault ? `${b.name} · ${tb('defaultTag')}` : b.name,
                    ...owesEnd(Number(b.owed), tb('owesAmount', { amount: formatAmount(b.owed) })),
                  }))}
                />
                <p data-testid="sale-branch-hint" className="mt-1 text-xs text-muted-foreground">
                  {defaultBranch ? (branchId === defaultBranch.id ? tb('pickedDefault') : null) : tb('noDefault')}
                </p>
              </div>
            )}
            <div className="@max-4xl:col-span-2">
              <label htmlFor={`${formId}-ordered-on`} className="mb-1 block text-sm font-medium text-foreground">
                {samples ? t('samples.leftOn') : t('saleDate')}
                <FieldMark required />
              </label>
              <DatePicker
                id={`${formId}-ordered-on`}
                name="orderedOn"
                required
                disableFuture
                // A sale from samples cannot predate the day they were left.
                min={fromSamples?.leftOn}
                value={orderedOn}
                onChange={(day) => {
                  setOrderedOn(day || businessToday());
                  // A refusal about the stock on another day no longer applies.
                  setRefusal(null);
                }}
              />
              {orderedOn < businessToday() && !samples && (
                <p data-testid="back-dated-note" className="mt-1 text-xs text-muted-foreground">
                  {t('backDatedNote')}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{t('channel')}</label>
              <Select
                kind="channel"
                name="channel"
                value={channel}
                placeholder={tph('chooseChannel')}
                onChange={applyChannel}
                // A walk-in buys at retail; the server refuses anything else.
                disabled={walkIn}
                options={[
                  { value: 'B2B', label: t('b2b') },
                  { value: 'B2C', label: t('b2c') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{t('currency')}</label>
              <Select
                kind="currency"
                name="currency"
                value={currency}
                placeholder={tph('chooseCurrency')}
                onChange={setCurrency}
                options={['EGP', 'USD', 'AED'].map((c) => ({ value: c, label: c }))}
              />
            </div>
          </div>
        )}

        {/* Leaving samples adds nothing from samples: the list is only the hint there. */}
        <SamplesAtShopHint
          // Another shop's samples start folded again.
          key={customerId}
          folds
          orders={heldAtShop}
          onOpen={onOpenSamples}
          onAdd={samples ? undefined : addFromSample}
          onAddAll={samples ? undefined : addAllSamples}
          isAdded={isAdded}
          orderBranch={orderBranch}
        />

        <section
          aria-label={t('items')}
          onKeyDown={lineEnter}
          className="flex flex-col @max-4xl:gap-3 @4xl:rounded-xl @4xl:border @4xl:border-border"
        >
          <div
            aria-hidden="true"
            className={cn(
              'hidden rounded-t-[11px] bg-foreground px-3 py-2.5 font-bold text-background dark:bg-background dark:text-muted-foreground @4xl:grid',
              statLabelFace(locale === 'ar'),
              rowColumns(samples),
            )}
          >
            <span>#</span>
            <span>{t('product')}</span>
            <span>{t('quantity')}</span>
            <span>{samples ? t('samples.priceOptional') : t('unitPrice')}</span>
            {!samples && (
              <>
                <span>{t('discount')}</span>
                <span className="text-end">{t('total')}</span>
              </>
            )}
            <span />
          </div>

          {lines.length === 0 && (
            <p
              data-testid="sale-empty"
              className="px-4 py-6 text-center text-sm text-muted-foreground @max-4xl:rounded-xl @max-4xl:border @max-4xl:border-dashed @max-4xl:border-border"
            >
              <span className="@max-4xl:hidden">{ts('empty')}</span>
              <span className="@4xl:hidden">{ts('emptyPhone')}</span>
            </p>
          )}

          <ul ref={linesRef} className={cn('flex flex-col @max-4xl:gap-3', lines.length === 0 && 'hidden')}>
            {lines.map((line, idx) => {
              const inStock = stockFor(line.productId, line);
              const overStock = line.quantity > inStock;
              const lineTotals = totals.lines[idx];
              const discountTooLarge = lineTotals.discountCents > lineTotals.grossCents;
              const listPrice = listFor(line.productId, channel);
              const list = listPrice ? Number(listPrice.amount) : null;
              const product = products.find((p) => p.id === line.productId);
              const name = product ? localName(product, locale) : line.productId;
              const category = product ? localName(product.category, locale) : '';
              const id = `${formId}-${line.key}`;
              return (
                <li
                  key={line.key}
                  data-testid="sale-line"
                  data-line={line.key}
                  data-product-id={line.productId}
                  className={cn(
                    'relative grid gap-x-2 gap-y-2.5 bg-card @max-4xl:rounded-xl @max-4xl:border @max-4xl:border-border @max-4xl:p-3',
                    '@4xl:items-start @4xl:border-t @4xl:border-border @4xl:px-3 @4xl:py-2.5 @4xl:first:border-t-0',
                    // A card: the quantity beside the line's total, the price beside
                    // the discount, each wide enough for its longest value.
                    'grid-cols-2',
                    rowColumns(samples),
                  )}
                >
                  <span aria-hidden="true" className="hidden pt-2 text-xs text-muted-foreground tabular-nums @4xl:block">
                    {formatNumber(idx + 1)}
                  </span>
                  <div className="min-w-0 @max-4xl:col-span-full @max-4xl:pe-10">
                    <p className="text-sm leading-snug font-semibold text-foreground">
                      <LatinText>{name}</LatinText>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {category ? `${category} · ` : ''}
                      {formatNumber(inStock)} {t('inStock')}
                      {product && !isOffered(product) && ` · ${t('inactiveTag')}`}
                      {list == null ? (
                        <> · {t('noChannelPrice', { channel: codeLabel('channel', channel) })}</>
                      ) : Number(line.unitPrice) !== list ? (
                        <>
                          {' · '}
                          {codeLabel('channel', channel)}{' '}
                          <span dir="ltr">{formatNumber(list, { maximumFractionDigits: 2 })}</span>
                        </>
                      ) : (
                        listPrice?.source === 'DEFAULT' && (
                          // The line holds the default: say where it came from.
                          <>
                            {' · '}
                            <DefaultPriceHint price={listPrice} className="" />
                          </>
                        )
                      )}
                    </p>
                    {line.fromSamples &&
                      (() => {
                        const sample = line.fromSamples;
                        const tag = { orderNo: sample.orderNo, units: formatNumber(sample.units) };
                        // Another branch's samples (or the owner's, on a branch's
                        // order) say whose they are, so taking them is deliberate.
                        const otherBranch = branchAware && sampleBranchId({ branch: sample.branch }) !== orderBranchId;
                        return (
                          <p
                            data-testid="sale-line-from-sample"
                            data-other-branch={otherBranch ? 'true' : undefined}
                            className="mt-0.5 flex items-center gap-1 text-xs font-medium text-warning"
                          >
                            <PackageOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            <span className="min-w-0">
                              {!otherBranch
                                ? t('samples.fromSample', tag)
                                : sample.branch
                                  ? t('samples.fromOtherBranch', { ...tag, branch: sample.branch.name })
                                  : t('samples.fromOwnerSamples', tag)}
                            </span>
                          </p>
                        );
                      })()}
                  </div>

                  {/* Two big buttons and a number need the whole row on the narrowest phone. */}
                  <div className="min-w-0 @max-[18rem]:col-span-full">
                    <div
                      className={cn(
                        'flex h-12 overflow-hidden rounded-lg border bg-card focus-within:ring-2 @4xl:h-9',
                        overStock ? 'border-destructive focus-within:ring-destructive' : 'border-border focus-within:ring-ring',
                      )}
                    >
                      <Step
                        label={ts('less')}
                        icon={Minus}
                        disabled={line.quantity <= 1}
                        onClick={() => update(line.key, { quantity: Math.max(1, line.quantity - 1) })}
                      />
                      <label htmlFor={`${id}-qty`} className="sr-only">
                        {t('quantity')}
                      </label>
                      <input
                        id={`${id}-qty`}
                        type="number"
                        placeholder={tph('quantitySmall')}
                        data-field="quantity"
                        value={line.quantity}
                        onChange={(e) => update(line.key, { quantity: Number(e.target.value) })}
                        {...selectOnFocus}
                        aria-invalid={overStock || undefined}
                        className={cn(
                          'min-w-0 flex-1 [appearance:textfield] border-x border-border bg-transparent px-1 text-base font-semibold tabular-nums outline-none! [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none @4xl:px-2 @4xl:text-sm',
                          overStock ? 'text-destructive' : 'text-foreground',
                        )}
                      />
                      <Step label={ts('more')} icon={Plus} onClick={() => update(line.key, { quantity: line.quantity + 1 })} />
                    </div>
                    {overStock && (
                      <p className="mt-1 text-xs text-destructive">
                        {formatNumber(inStock)} {t('inStock')}
                      </p>
                    )}
                  </div>

                  <LineField id={`${id}-price`} label={samples ? t('samples.priceOptional') : t('unitPrice')}>
                    <MoneyInput
                      id={`${id}-price`}
                      placeholder={tph('money')}
                      data-field="unitPrice"
                      value={line.unitPrice || ''}
                      onChange={(raw) => update(line.key, { unitPrice: Number(raw), priceTyped: true })}
                      className={cn(inputClass, fieldState(false))}
                    />
                  </LineField>
                  {!samples && (
                    <LineField id={`${id}-discount`} label={t('discount')}>
                      <MoneyInput
                        id={`${id}-discount`}
                        placeholder={formatNumber(0)}
                        data-field="discount"
                        value={line.discount || ''}
                        onChange={(raw) => update(line.key, { discount: Number(raw) })}
                        aria-invalid={discountTooLarge || undefined}
                        className={cn(inputClass, fieldState(discountTooLarge))}
                      />
                      {discountTooLarge && <p className="mt-1 text-xs text-destructive">{t('discountTooLarge')}</p>}
                    </LineField>
                  )}
                  {/* Samples have no line total: the order says "No charge yet" once. */}
                  {!samples && (
                    <p
                      data-testid="line-total"
                      className="text-end text-sm font-semibold whitespace-nowrap text-foreground tabular-nums @max-4xl:col-start-2 @max-4xl:row-start-2 @max-4xl:self-center @max-[18rem]:col-span-full @max-[18rem]:row-start-auto @max-[18rem]:flex @max-[18rem]:justify-between @4xl:pt-2"
                    >
                      <span className="block text-xs font-normal text-muted-foreground @4xl:sr-only">{t('lineTotal')} </span>
                      <Money value={lineTotals.lineTotalCents / 100} currency={currency} />
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setLines((prev) => prev.filter((l) => l.key !== line.key));
                      if (!isPhone) searchRef.current?.focus();
                    }}
                    aria-label={t('removeItem')}
                    title={t('removeItem')}
                    className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive @max-4xl:absolute @max-4xl:end-0.5 @max-4xl:top-0.5 @4xl:size-9 @4xl:text-destructive"
                  >
                    <X className="size-4.5 @4xl:hidden" />
                    <Trash2 className="hidden size-4 @4xl:block" />
                  </button>
                  {!samples && !line.fromSamples && priceCheck?.lines[idx]?.belowCost && (
                    <div className="col-span-full @4xl:ps-8">
                      <BelowCostLine check={priceCheck.lines[idx]} className="" />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {/* After the lines, as Tab goes; above them where they are cards, so it
              stays in reach however long the order grows. */}
          <div className="@max-4xl:order-first @max-4xl:sticky @max-4xl:-top-6 @max-4xl:z-10 @max-4xl:bg-card @max-4xl:py-1 @4xl:border-t @4xl:border-border">
            <ProductSearch
              products={searchable}
              currency={currency}
              onAdd={addProduct}
              inputRef={searchRef}
              invalid={checked && lines.length === 0}
            />
          </div>
        </section>

        {/* "They're buying" (§4, owner 2026-10-27): what is removed or lowered
            stays a sample unless marked Returned. */}
        {fromSamples && unbought.length > 0 && (
          <Note testId="samples-not-bought" icon={Undo2}>
            <p className="font-semibold">{t('samples.notBoughtTitle')}</p>
            <p className="text-xs">{t('samples.notBoughtHint')}</p>
            <ul className="mt-2 space-y-2">
              {unbought.map((p) => {
                const product = products.find((x) => x.id === p.productId);
                const back = returnedProducts.includes(p.productId);
                const choose = (returned: boolean) =>
                  setReturnedProducts((prev) =>
                    returned ? [...prev.filter((x) => x !== p.productId), p.productId] : prev.filter((x) => x !== p.productId),
                  );
                const name = product ? localName(product, locale) : p.productId;
                const choice = (on: boolean) =>
                  cn(
                    'min-h-11 cursor-pointer rounded-md px-3 py-1 text-xs font-medium sm:min-h-8',
                    on ? 'bg-warning text-background' : 'text-foreground hover:bg-muted',
                  );
                return (
                  <li
                    key={p.productId}
                    data-testid="samples-not-bought-line"
                    data-product-id={p.productId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="min-w-0 break-words">
                      {t('samples.notBoughtLine', { units: formatNumber(p.units), product: name })}
                    </span>
                    <span role="radiogroup" aria-label={name} className="inline-flex rounded-lg border border-warning/40 bg-card p-0.5">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!back}
                        data-testid="samples-keep"
                        onClick={() => choose(false)}
                        className={choice(!back)}
                      >
                        {t('samples.keepAsSample')}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={back}
                        data-testid="samples-return-line"
                        onClick={() => choose(true)}
                        className={choice(back)}
                      >
                        {t('samples.returnedChoice')}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Note>
        )}

        {!samples && <BelowCostTotal result={priceCheck} />}

        {offersBalance && (
          <PayFromBalance
            totalCents={totals.subtotalCents}
            balanceCents={creditCents}
            on={useBalance}
            onChange={setUseBalance}
            canPayRest={!single}
            disabled={pending}
          />
        )}

        {checked && missing.length > 0 ? (
          <p ref={alertRef} role="alert" data-testid="form-problem" className={ALERT}>
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              {tv('requiredNamed', { fields: missing.join(locale === 'ar' ? '، ' : ', ') })}
            </span>
          </p>
        ) : (
          refusal && (
            <p ref={alertRef} role="alert" className={ALERT}>
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">{refusal}</span>
            </p>
          )
        )}
      </form>
    </Dialog>
  );
}

const ALERT =
  'flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive';

/** The table's columns, one definition for its header and its lines. */
const rowColumns = (samples: boolean) =>
  samples
    ? '@4xl:grid-cols-[1.5rem_minmax(0,1fr)_8.5rem_8.5rem_2.25rem] @4xl:gap-x-3'
    : '@4xl:grid-cols-[1.5rem_minmax(0,1fr)_8.5rem_7rem_6.25rem_8.5rem_2.25rem] @4xl:gap-x-3';

/** A line's field: named by the table's header, or inside its own box where a line is a card. */
function LineField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="relative min-w-0">
      <label
        htmlFor={id}
        className="pointer-events-none absolute start-2.5 top-1 max-w-[calc(100%-1.25rem)] truncate text-[11px] leading-4 text-muted-foreground @4xl:sr-only"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function Step({
  label,
  icon: Icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: typeof Plus;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      // The keyboard types the number; Tab goes from it to the price.
      tabIndex={-1}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex w-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-50 @4xl:w-8"
    >
      <Icon className="size-4" />
    </button>
  );
}

function Owes({ amount }: { amount: number }) {
  const ts = useTranslations('sales.sheet');
  return (
    <span data-testid="sale-owes" className="block font-medium text-info">
      {ts.rich('owes', { amount: () => <Money value={amount} className="whitespace-nowrap" /> })}
    </span>
  );
}

/** Amber, the colour of "not a sale yet" (§4, samples at shops). */
function Note({ testId, icon: Icon, children }: { testId: string; icon: typeof Plus; children: ReactNode }) {
  return (
    <div
      data-testid={testId}
      className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
